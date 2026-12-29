import { NextResponse } from 'next/server';
import { formatCnjMask } from '@/lib/djenUtils';
import { resolveActiveGeminiConfig } from '@/lib/connectorsServer';

export const runtime = 'nodejs';

export interface ScreenshotLawsuitResult {
  detected_system: 'eproc' | 'esaj' | 'pje' | 'projudi' | 'outro';
  process_number: string | null;
  court: string | null;
  comarca: string | null;
  lawsuit_class: string | null;
  value_of_cause: string | null;
  distribution_date: string | null;
  active_parties: string | null;
  passive_parties: string | null;
  movements: Array<{
    title: string;
    description_leiga: string;
    event_date: string;
  }>;
}

const PROMPT_COURT_SCREENSHOT = `Você é um assistente jurídico sênior especialista em sistemas processuais brasileiros (eproc TJSP, eproc TRF/TJRS/TJSC, e-SAJ TJSP, PJe, Projudi, TRT e SEEU).

Analise visualmente a captura de tela (print screen) da consulta processual enviada e extraia os dados estruturados do processo.

REGRAS CRÍTICAS DE PRECISÃO:
1. Responda EXCLUSIVAMENTE com um objeto JSON válido (sem markdown, sem comentários, sem texto fora do JSON).
2. NUNCA invente dados que não estejam visíveis na imagem. Se um campo não aparecer no print, retorne null.
3. PARTES DO PROCESSO (ATENÇÃO MÁXIMA):
   - No eproc, há uma tabela "Partes e Representantes" com DUAS COLUNAS:
     * Coluna da ESQUERDA = Polo Ativo (EXEQUENTE, AUTOR, REQUERENTE, RECLAMANTE, IMPETRANTE, APELANTE, EMBARGANTE).
     * Coluna da DIREITA = Polo Passivo (EXECUTADO, RÉU, REQUERIDO, RECLAMADO, IMPETRADO, APELADO, EMBARGADO).
   - Em "active_parties" e "passive_parties", inclua SOMENTE os nomes das PARTES reais (clientes/empresas/pessoas), separados por vírgula se houver mais de uma parte no mesmo polo.
   - NUNCA inclua advogados, defensores ou procuradores (os nomes que ficam recuados/abaixo da parte acompanhados de número de OAB como "SP432030", "SP385787", "SP465374", "OAB/SP", etc.)!
   - NUNCA inclua CPF, CNPJ, parênteses, "- Pessoa Física", "- Pessoa Jurídica", "DJE" ou textos de ícones/botões.
   - Exemplo correto no eproc:
     * Se na coluna EXEQUENTE aparece "ALONSO, COSTA & FONSECA SOCIEDADE DE ADVOGADOS (18.325.147/0001-17) - Pessoa Jurídica" e abaixo os advogados "ANTONIO WASHINGTON... SP432030" e "MARCIO AUGUSTO... SP385787", então "active_parties" = "ALONSO, COSTA & FONSECA SOCIEDADE DE ADVOGADOS".
     * Se na coluna EXECUTADO aparece "RAMON ALVES DIAS (465.249.348-73) - Pessoa Física" e abaixo o advogado "RODRIGO SOARES... SP465374", então "passive_parties" = "RAMON ALVES DIAS".
4. NÚMERO DO PROCESSO:
   - Extraia o número CNJ PRINCIPAL do processo (campo "Nº do processo" / topo da tela), formato "NNNNNNN-DD.AAAA.J.TR.OOOO". Não confunda com "Processos relacionados".
5. DATA DE AUTUAÇÃO / DISTRIBUIÇÃO:
   - Converta para formato ISO "YYYY-MM-DD" (ex.: "22/10/2026 13:02:57" -> "2026-10-22").
6. VALOR DA CAUSA:
   - Se visível na imagem (ex.: em "Informações Adicionais" ou cabeçalho), retorne formatado em reais (ex.: "R$ 4.616,26"). Se não estiver visível no print, retorne null.
7. COMARCA / UF:
   - Extraia a cidade/comarca e UF a partir do Órgão Julgador / Foro (ex.: "Sorocaba / SP", "São Paulo (Santana) / SP", "Itu / SP"). Se for TJSP (.8.26.) sem cidade explícita, use "TJSP".

Retorne EXATAMENTE este schema JSON:
{
  "detected_system": "eproc" | "esaj" | "pje" | "projudi" | "outro",
  "process_number": "string CNJ ou null",
  "court": "string Órgão Julgador / Vara completa ou null",
  "comarca": "string Cidade / UF ou null",
  "lawsuit_class": "string Classe da ação / Classe processual ou null",
  "value_of_cause": "string ex: R$ 4.616,26 ou null",
  "distribution_date": "YYYY-MM-DD ou null",
  "active_parties": "string nomes das partes do polo ativo separados por vírgula (SEM advogados/CPF/CNPJ) ou null",
  "passive_parties": "string nomes das partes do polo passivo separados por vírgula (SEM advogados/CPF/CNPJ) ou null",
  "movements": [
    {
      "title": "string curta do evento",
      "description_leiga": "string descrição do evento",
      "event_date": "DD/MM/YYYY"
    }
  ]
}`;

function sanitizeString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || /^(null|undefined|n\/a|não informado|nao informado)$/i.test(trimmed)) return null;
  return trimmed;
}

function sanitizePartyNames(val: unknown): string | null {
  const raw = sanitizeString(val);
  if (!raw) return null;
  const parts = raw
    .split(/[\n;]+|(?:\s+,\s+)/)
    .map((p) =>
      p
        .replace(/\(\s*[\d./-]{11,18}\s*\)\s*(?:-\s*Pessoa\s+(?:F[ií]sica|Jur[ií]dica))?.*$/i, '')
        .replace(/\s*-\s*(?:CPF|CNPJ)\s*:\s*[\d./-]+.*$/i, '')
        .replace(/\s*-\s*Pessoa\s+(?:F[ií]sica|Jur[ií]dica)\s*$/i, '')
        .replace(/\s+Tipo\s+de\s+Usu[aá]rio\s*:.*$/i, '')
        .replace(/\s+\b(?:OAB\/?)?(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*\d{4,7}[A-Z]?\b.*$/i, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((p) => p.length >= 2);
  return parts.length > 0 ? parts.join(', ') : null;
}

function normalizeIsoDate(val: unknown): string | null {
  const raw = sanitizeString(val);
  if (!raw) return null;
  const iso = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return null;
}

function inferComarcaFallback(court: string | null, cnj: string | null): string | null {
  const isSp = Boolean(cnj && cnj.includes('.8.26.'));
  if (court) {
    const comarcaMatch = court.match(/Comarca\s+de\s+([^-\n/]+)/i);
    if (comarcaMatch?.[1]?.trim()) {
      const city = comarcaMatch[1].trim();
      return isSp && !/\/sp\b/i.test(city) ? `${city} / SP` : city;
    }
    const regionalMatch = court.match(/Regional\s+[IVX0-9]+\s*-\s*([^-\n/]+)/i);
    if (regionalMatch?.[1]?.trim()) {
      const reg = regionalMatch[1].trim();
      return isSp ? `São Paulo (${reg}) / SP` : reg;
    }
    const foroMatch = court.match(/Foro\s+(?:Regional\s+[IVX0-9]+\s*-\s*)?(?:de\s+)?([^-\n/]+)/i);
    if (foroMatch?.[1]?.trim()) {
      const f = foroMatch[1].trim();
      return isSp && !/\/sp\b/i.test(f) ? `${f} / SP` : f;
    }
  }
  return isSp ? 'TJSP' : null;
}

export async function POST(request: Request) {
  try {
    const activeGemini = await resolveActiveGeminiConfig();
    const geminiKey = activeGemini.apiKey;
    if (!geminiKey) {
      return NextResponse.json(
        {
          success: false,
          needsApiKey: true,
          error:
            'A chave GEMINI_API_KEY não está configurada no servidor nem em Configurações → Conectores. Adicione-a para ativar a leitura de prints por IA.',
        },
        { status: 503 }
      );
    }

    const contentType = request.headers.get('content-type') || '';
    let base64Data = '';
    let mimeType = 'image/png';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('image') as File | null;
      if (!file) {
        return NextResponse.json(
          { success: false, error: 'Nenhuma imagem recebida. Cole ou selecione um print da tela do processo.' },
          { status: 400 }
        );
      }
      if (file.size > 12 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: 'Imagem muito grande (máximo 12 MB). Recorte apenas a área do processo e tente novamente.' },
          { status: 400 }
        );
      }
      const rawMime = (file.type || '').toLowerCase();
      if (rawMime && !rawMime.startsWith('image/')) {
        return NextResponse.json(
          { success: false, error: 'Formato inválido. Envie uma captura de tela (PNG, JPG ou WEBP).' },
          { status: 400 }
        );
      }
      mimeType = rawMime || 'image/png';
      const buf = Buffer.from(await file.arrayBuffer());
      base64Data = buf.toString('base64');
    } else {
      const body = (await request.json().catch(() => ({}))) as {
        imageBase64?: string;
        mimeType?: string;
      };
      const raw = String(body.imageBase64 || '').trim();
      if (!raw) {
        return NextResponse.json(
          { success: false, error: 'Nenhuma imagem recebida no corpo da requisição.' },
          { status: 400 }
        );
      }
      const dataUrlMatch = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (dataUrlMatch) {
        mimeType = dataUrlMatch[1];
        base64Data = dataUrlMatch[2];
      } else {
        mimeType = body.mimeType || 'image/png';
        base64Data = raw;
      }
    }

    if (!base64Data) {
      return NextResponse.json(
        { success: false, error: 'Imagem vazia ou ilegível. Tire o print novamente e tente outra vez.' },
        { status: 400 }
      );
    }

    const parts = [
      { text: PROMPT_COURT_SCREENSHOT },
      { inlineData: { mimeType, data: base64Data } },
    ];

    const preferredModels = Array.from(
      new Set([
        activeGemini.preferredModel,
        process.env.GEMINI_MODEL?.trim(),
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-3.5-flash',
        'gemini-3.5-flash-lite',
        'gemini-3.0-flash',
      ])
    ).filter((m): m is string => Boolean(m));

    const callGeminiModel = async (modelId: string) => {
      const cleanId = modelId.replace(/^models\//, '');
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanId)}:generateContent`;
      return fetch(geminiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.05,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(45000),
      });
    };

    let geminiRes: Response | null = null;
    let usedModel = preferredModels[0];
    let lastErrBody = '';

    for (const candidate of preferredModels) {
      usedModel = candidate;
      const attempt = await callGeminiModel(candidate);
      if (attempt.ok) {
        geminiRes = attempt;
        break;
      }
      lastErrBody = await attempt.text().catch(() => '');
      if (attempt.status !== 404) {
        return NextResponse.json(
          {
            success: false,
            error: `A IA Gemini retornou erro (${attempt.status}). ${lastErrBody.slice(0, 220)}`,
          },
          { status: 502 }
        );
      }
    }

    // Fallback dinâmico via ListModels caso a conta tenha outra nomenclatura de modelo
    if (!geminiRes) {
      try {
        const listRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
          headers: { 'x-goog-api-key': geminiKey },
          signal: AbortSignal.timeout(10000),
        });
        if (listRes.ok) {
          const listJson = (await listRes.json()) as {
            models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
          };
          const available = (listJson.models || []).filter(
            (m) =>
              m.name &&
              Array.isArray(m.supportedGenerationMethods) &&
              m.supportedGenerationMethods.includes('generateContent') &&
              /gemini/i.test(m.name)
          );
          const flashModel = available.find((m) => /flash/i.test(m.name || '')) || available[0];
          if (flashModel?.name) {
            usedModel = flashModel.name.replace(/^models\//, '');
            const dynAttempt = await callGeminiModel(usedModel);
            if (dynAttempt.ok) {
              geminiRes = dynAttempt;
            } else {
              lastErrBody = await dynAttempt.text().catch(() => '');
            }
          }
        }
      } catch {
        // segue para erro padronizado abaixo
      }
    }

    if (!geminiRes) {
      return NextResponse.json(
        {
          success: false,
          error: `Nenhum modelo Gemini compatível respondeu na sua conta. Detalhe: ${lastErrBody.slice(0, 220)}`,
        },
        { status: 502 }
      );
    }

    const geminiJson = await geminiRes.json();
    const rawOutput = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleanJsonText = String(rawOutput)
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    let rawParsed: Record<string, unknown> = {};
    try {
      rawParsed = JSON.parse(cleanJsonText) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: 'Não foi possível interpretar o retorno da IA para este print. Tente um recorte mais nítido da tela do processo.',
        },
        { status: 422 }
      );
    }

    const rawCnj = sanitizeString(rawParsed.process_number);
    const digitsCnj = rawCnj ? rawCnj.replace(/\D/g, '') : '';
    const processNumber = digitsCnj.length === 20 ? formatCnjMask(digitsCnj) : rawCnj;

    const court = sanitizeString(rawParsed.court);
    const comarca = sanitizeString(rawParsed.comarca) || inferComarcaFallback(court, processNumber);
    const lawsuitClass = sanitizeString(rawParsed.lawsuit_class);
    const valueRaw = sanitizeString(rawParsed.value_of_cause);
    const valueOfCause = valueRaw && /\d/.test(valueRaw) ? valueRaw : null;
    const distributionDate = normalizeIsoDate(rawParsed.distribution_date);
    const activeParties = sanitizePartyNames(rawParsed.active_parties);
    const passiveParties = sanitizePartyNames(rawParsed.passive_parties);

    const allowedSystems = new Set(['eproc', 'esaj', 'pje', 'projudi', 'outro']);
    const rawSys = sanitizeString(rawParsed.detected_system)?.toLowerCase() || 'outro';
    const detectedSystem = (allowedSystems.has(rawSys) ? rawSys : 'outro') as ScreenshotLawsuitResult['detected_system'];

    const movements = Array.isArray(rawParsed.movements)
      ? rawParsed.movements
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .map((m) => ({
            title: sanitizeString(m.title)?.slice(0, 140) || '',
            description_leiga: sanitizeString(m.description_leiga || m.title)?.slice(0, 400) || '',
            event_date: sanitizeString(m.event_date) || '',
          }))
          .filter((m) => m.title && m.event_date)
          .slice(0, 15)
      : [];

    const data: ScreenshotLawsuitResult = {
      detected_system: detectedSystem,
      process_number: processNumber,
      court,
      comarca,
      lawsuit_class: lawsuitClass,
      value_of_cause: valueOfCause,
      distribution_date: distributionDate,
      active_parties: activeParties,
      passive_parties: passiveParties,
      movements,
    };

    const fieldsFilled = [
      data.process_number,
      data.court,
      data.comarca,
      data.lawsuit_class,
      data.value_of_cause,
      data.distribution_date,
      data.active_parties,
      data.passive_parties,
    ].filter(Boolean).length;

    return NextResponse.json({
      success: true,
      engine: 'gemini-vision',
      model: usedModel,
      fieldsFilled,
      data,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao processar o print do processo.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
