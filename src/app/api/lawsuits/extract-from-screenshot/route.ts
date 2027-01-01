import { NextResponse } from 'next/server';
import { formatCnjMask } from '@/lib/djenUtils';
import {
  callGeminiGenerateContent,
  formatFriendlyGeminiError,
  resolveActiveGeminiConfig,
} from '@/lib/connectorsServer';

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
  legal_representative?: string | null;
  status: 'Ativo' | 'Suspenso' | 'Arquivado' | null;
  display_status?: 'Ativo' | 'Suspenso' | 'Extinto' | 'Arquivado' | null;
  is_secret?: boolean;
  parent_process_number?: string | null;
  movements: Array<{
    title: string;
    description_leiga: string;
    event_date: string;
  }>;
}

const PROMPT_COURT_SCREENSHOT = `Você é um assistente jurídico sênior especialista em sistemas processuais brasileiros (eproc TJSP, eproc TRF/TJRS/TJSC, e-SAJ TJSP, PJe, Projudi, TRT e SEEU).

Analise o documento enviado — que pode ser uma captura de tela (print) OU um arquivo PDF completo de consulta processual / movimentações (várias páginas) — e extraia os dados estruturados do processo e TODAS as movimentações visíveis.

REGRAS CRÍTICAS DE PRECISÃO:
1. Responda EXCLUSIVAMENTE com um objeto JSON válido (sem markdown, sem comentários, sem texto fora do JSON).
2. NUNCA invente dados que não estejam visíveis no arquivo. Se um campo não aparecer, retorne null.
3. PARTES DO PROCESSO (ATENÇÃO MÁXIMA):
   - No eproc/e-SAJ/PJe:
     * Polo Ativo = EXEQUENTE, Exeqte, AUTOR, REQUERENTE, RECLAMANTE, IMPETRANTE, APELANTE, EMBARGANTE.
     * Polo Passivo = EXECUTADO, Exectdo, RÉU, REQUERIDO, RECLAMADO, IMPETRADO, APELADO, EMBARGADO.
   - Em "active_parties" e "passive_parties", inclua SOMENTE os nomes das PARTES reais (clientes/empresas/pessoas), separados por vírgula se houver mais de uma parte no mesmo polo.
   - Se houver representante legal explícito (ex.: "RepreLeg: Kassiane Guedes de Mota" em ações de menores), coloque o nome dele em "legal_representative" (sem misturar em active_parties).
   - NUNCA inclua advogados, defensores ou procuradores (nomes acompanhados de "Advogado:", "Advogada:", ou OAB como "SP432030", "SP385787", "OAB/SP", etc.)!
   - NUNCA inclua CPF, CNPJ, parênteses, "- Pessoa Física", "- Pessoa Jurídica", "DJE" ou textos de ícones/botões.
4. NÚMERO DO PROCESSO:
   - Extraia o número CNJ PRINCIPAL do processo exibido na capa/cabeçalho, formato "NNNNNNN-DD.AAAA.J.TR.OOOO".
   - Se houver campo "Processo principal" (comum em Cumprimento de Sentença / Execução de Sentença / Incidentes), extraia o CNJ do processo principal em "parent_process_number"; caso contrário null.
5. DATA DE AUTUAÇÃO / DISTRIBUIÇÃO / RECEBIMENTO:
   - Converta para formato ISO "YYYY-MM-DD" (ex.: "21/01/2025 às 12:59" -> "2025-01-21").
6. VALOR DA CAUSA:
   - Se visível no documento, retorne formatado em reais (ex.: "R$ 4.616,26"). Se não estiver visível, retorne null.
7. COMARCA / UF:
   - Extraia a cidade/comarca e UF a partir do Órgão Julgador / Foro (ex.: "Foro de Sorocaba" -> "Sorocaba / SP", "São Paulo (Santana) / SP", "Itu / SP"). Se for TJSP (.8.26.) sem cidade explícita, use "TJSP".
8. SITUAÇÃO / STATUS E SEGREDO DE JUSTIÇA:
   - Observe o campo "Situação" ou selos coloridos no topo (ex.: "EXTINTO" -> display_status "Extinto" e status "Arquivado"; "BAIXADO" ou "ARQUIVADO" -> "Arquivado"; "SUSPENSO" ou "SOBRESTADO" -> "Suspenso"; em andamento -> "Ativo"). Se não estiver visível, retorne null.
   - Se houver selo/aviso de "Segredo de Justiça" (ou "Sigilo"), retorne "is_secret": true; caso contrário false.
9. MOVIMENTAÇÕES PROCESSUAIS (ATENÇÃO MÁXIMA EM PDFs):
   - Extraia TODAS as entradas da tabela "MOVIMENTAÇÕES" / "Eventos" de TODAS as páginas do documento, na ordem em que aparecem (mais recente primeiro).
   - NÃO misture a tabela "PETIÇÕES DIVERSAS" se já houver a tabela "MOVIMENTAÇÕES" (a menos que não exista tabela de movimentações no arquivo).
   - Em cada item de "movements":
     * "event_date": data no formato "DD/MM/YYYY"
     * "title": título principal do movimento (ex.: "Extinta a Execução/Cumprimento da Sentença pela Satisfação da Obrigação", "Arquivado Definitivamente")
     * "description_leiga": o texto completo/detalhe complementar logo abaixo do título (como o teor da sentença, certidão ou despacho), ou repita o título se não houver subtexto.

Retorne EXATAMENTE este schema JSON:
{
  "detected_system": "eproc" | "esaj" | "pje" | "projudi" | "outro",
  "process_number": "string CNJ ou null",
  "parent_process_number": "string CNJ do processo principal se visível, ou null",
  "court": "string Órgão Julgador / Vara completa ou null",
  "comarca": "string Cidade / UF ou null",
  "lawsuit_class": "string Classe da ação / Classe processual ou null",
  "value_of_cause": "string ex: R$ 4.616,26 ou null",
  "distribution_date": "YYYY-MM-DD ou null",
  "active_parties": "string nomes das partes do polo ativo separados por vírgula (SEM advogados/CPF/CNPJ) ou null",
  "passive_parties": "string nomes das partes do polo passivo separados por vírgula (SEM advogados/CPF/CNPJ) ou null",
  "legal_representative": "string nome do representante legal (RepreLeg) se houver, ou null",
  "status": "Ativo" | "Suspenso" | "Arquivado" | null,
  "display_status": "Ativo" | "Suspenso" | "Extinto" | "Arquivado" | null,
  "is_secret": true | false,
  "movements": [
    {
      "title": "string do título do movimento",
      "description_leiga": "string texto completo ou descrição do movimento",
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
      const file = (formData.get('image') || formData.get('file')) as File | null;
      if (!file) {
        return NextResponse.json(
          { success: false, error: 'Nenhum arquivo recebido. Cole um print ou envie um PDF dos andamentos do processo.' },
          { status: 400 }
        );
      }
      if (file.size > 20 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: 'Arquivo muito grande (máximo 20 MB). Tente exportar apenas as páginas da consulta processual.' },
          { status: 400 }
        );
      }
      const rawMime = (file.type || '').toLowerCase();
      const fileNameLower = (file.name || '').toLowerCase();
      const isPdf = rawMime === 'application/pdf' || fileNameLower.endsWith('.pdf');
      const isImg = rawMime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/.test(fileNameLower);
      if (!isPdf && !isImg) {
        return NextResponse.json(
          { success: false, error: 'Formato inválido. Envie uma captura de tela (PNG, JPG, WEBP) ou um arquivo PDF.' },
          { status: 400 }
        );
      }
      mimeType = isPdf ? 'application/pdf' : rawMime || 'image/png';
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
          { success: false, error: 'Nenhum arquivo recebido no corpo da requisição.' },
          { status: 400 }
        );
      }
      const dataUrlMatch = raw.match(/^data:((?:image\/[a-zA-Z0-9.+-]+)|(?:application\/pdf));base64,(.+)$/);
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
        { success: false, error: 'Arquivo vazio ou ilegível. Envie o print ou PDF novamente.' },
        { status: 400 }
      );
    }

    const parts = [
      { text: PROMPT_COURT_SCREENSHOT },
      { inlineData: { mimeType, data: base64Data } },
    ];

    const isPdfRequest = mimeType === 'application/pdf';
    const geminiAttempt = await callGeminiGenerateContent({
      apiKey: geminiKey,
      preferredModel: activeGemini.preferredModel,
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.05,
        responseMimeType: 'application/json',
      },
      timeoutMs: isPdfRequest ? 90000 : 45000,
    });

    if (!geminiAttempt.ok || !geminiAttempt.json) {
      return NextResponse.json(
        {
          success: false,
          quotaExceeded: geminiAttempt.status === 429,
          error: formatFriendlyGeminiError(geminiAttempt.status, geminiAttempt.error),
        },
        { status: geminiAttempt.status === 429 ? 429 : 502 }
      );
    }

    const usedModel = geminiAttempt.model;
    const geminiJson = geminiAttempt.json as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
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
    const legalRepresentative = sanitizePartyNames(rawParsed.legal_representative);
    const rawStatusStr = sanitizeString(rawParsed.display_status || rawParsed.status)?.toLowerCase() || '';
    const parsedDisplayStatus: ScreenshotLawsuitResult['display_status'] =
      /extint/.test(rawStatusStr)
        ? 'Extinto'
        : /baixad|arquivad/.test(rawStatusStr)
          ? 'Arquivado'
          : /suspens|sobrestad/.test(rawStatusStr)
            ? 'Suspenso'
            : /ativ|andamento|despacho|movimento/.test(rawStatusStr)
              ? 'Ativo'
              : null;
    const parsedStatus: ScreenshotLawsuitResult['status'] =
      parsedDisplayStatus === 'Extinto' ? 'Arquivado' : parsedDisplayStatus;
    const isSecret = Boolean(rawParsed.is_secret);
    const rawParentCnj = sanitizeString(rawParsed.parent_process_number);
    const digitsParentCnj = rawParentCnj ? rawParentCnj.replace(/\D/g, '') : '';
    const parentProcessNumber =
      digitsParentCnj.length === 20 ? formatCnjMask(digitsParentCnj) : rawParentCnj;

    const allowedSystems = new Set(['eproc', 'esaj', 'pje', 'projudi', 'outro']);
    const rawSys = sanitizeString(rawParsed.detected_system)?.toLowerCase() || 'outro';
    const detectedSystem = (allowedSystems.has(rawSys) ? rawSys : 'outro') as ScreenshotLawsuitResult['detected_system'];

    const movements = Array.isArray(rawParsed.movements)
      ? rawParsed.movements
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .map((m) => ({
            title: sanitizeString(m.title)?.slice(0, 200) || '',
            description_leiga: sanitizeString(m.description_leiga || m.title)?.slice(0, 1500) || '',
            event_date: sanitizeString(m.event_date) || '',
          }))
          .filter((m) => m.title && m.event_date)
          .slice(0, 120)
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
      legal_representative: legalRepresentative,
      status: parsedStatus,
      display_status: parsedDisplayStatus,
      is_secret: isSecret,
      parent_process_number: parentProcessNumber,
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
