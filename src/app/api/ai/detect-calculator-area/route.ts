import { NextResponse } from 'next/server';
import zlib from 'zlib';
import { resolveActiveGeminiConfig } from '@/lib/connectorsServer';
import {
  isValidCalculatorModuleId,
  type CalculatorModuleId,
} from '@/modules/calculadoras/registry';

export const runtime = 'nodejs';

function extractTextFromDocx(buf: Buffer): string {
  try {
    let eocdOffset = -1;
    const minOffset = Math.max(0, buf.length - 65557);
    for (let i = buf.length - 22; i >= minOffset; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return '';
    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    let cursor = buf.readUInt32LE(eocdOffset + 16);
    for (let i = 0; i < totalEntries; i++) {
      if (buf.readUInt32LE(cursor) !== 0x02014b50) break;
      const method = buf.readUInt16LE(cursor + 10);
      const compSize = buf.readUInt32LE(cursor + 20);
      const nameLen = buf.readUInt16LE(cursor + 28);
      const extraLen = buf.readUInt16LE(cursor + 30);
      const commentLen = buf.readUInt16LE(cursor + 32);
      const localOffset = buf.readUInt32LE(cursor + 42);
      const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
      if (name === 'word/document.xml') {
        const lName = buf.readUInt16LE(localOffset + 26);
        const lExtra = buf.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + 30 + lName + lExtra;
        const comp = buf.subarray(dataStart, dataStart + compSize);
        const xmlBuf =
          method === 0 ? comp : method === 8 ? zlib.inflateRawSync(comp) : Buffer.alloc(0);
        return xmlBuf
          .toString('utf8')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      }
      cursor += 46 + nameLen + extraLen + commentLen;
    }
  } catch {
    return '';
  }
  return '';
}

function heuristicClassify(text: string): {
  suggestedModuleId: CalculatorModuleId;
  confidence: number;
  reason: string;
  signals: string[];
} {
  const norm = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const rules: Array<{ id: CalculatorModuleId; label: string; patterns: Array<[RegExp, string]> }> =
    [
      {
        id: 'trabalhista',
        label: 'Calculadora Trabalhista',
        patterns: [
          [/\b(?:trt|tst|clt|reclamante|reclamada|reclamatoria)\b/, 'Termos da Justiça do Trabalho / CLT'],
          [/\b(?:fgts|verbas rescisorias|aviso previo|horas extras|adicional noturno|trct|ctps)\b/, 'Verbas rescisórias / jornada CLT'],
          [/\b(?:art\.?\s*477|art\.?\s*467|adc\s*58|pje-?calc)\b/, 'Fundamentação trabalhista'],
        ],
      },
      {
        id: 'penal',
        label: 'Calculadora Penal',
        patterns: [
          [/\b(?:dosimetria|pena-?base|reclusao|detencao|regime fechado|semiaberto|seeu)\b/, 'Termos de dosimetria / execução penal'],
          [/\b(?:detracao|remicao|progressao de regime|livramento condicional|art\.?\s*112\s*lep)\b/, 'Institutos da LEP / CP'],
          [/\b(?:codigo penal|art\.?\s*59|art\.?\s*68|sentenca condenatoria criminal)\b/, 'Dispositivos do Código Penal'],
        ],
      },
      {
        id: 'bancaria',
        label: 'Calculadora Bancária',
        patterns: [
          [/\b(?:ccb|cedula de credito bancario|financiamento de veiculo|alienacao fiduciaria)\b/, 'Contrato bancário / CCB'],
          [/\b(?:tabela price|sistema sac|juros abusivos|taxa media bacen|seguro prestamista|cet)\b/, 'Cláusulas de juros / amortização'],
          [/\b(?:emprestimo consignado|cartao rotativo|cheque especial|capital de giro)\b/, 'Modalidade bancária BACEN'],
        ],
      },
      {
        id: 'familia_sucessoes',
        label: 'Família & Sucessões',
        patterns: [
          [/\b(?:pensao alimenticia|alimentos|exoneratoria|revisional de alimentos|art\.?\s*528)\b/, 'Ação de alimentos'],
          [/\b(?:inventario|partilha de bens|itcmd|espolio|meacao|herdeiro|divorcio)\b/, 'Inventário / partilha / sucessões'],
        ],
      },
      {
        id: 'previdenciaria',
        label: 'Previdenciária',
        patterns: [
          [/\b(?:cnis|inss|aposentadoria|rmi|carencia|tempo de contribuicao|ec\s*103)\b/, 'Termos previdenciários / INSS'],
          [/\b(?:loas|bpc|beneficio de prestacao continuada|auxilio-?doenca|incapacidade)\b/, 'Benefício assistencial / incapacidade'],
        ],
      },
      {
        id: 'condominial',
        label: 'Condominial',
        patterns: [
          [/\b(?:condominio|taxa condominial|cota condominial|fracao ideal|art\.?\s*1\.?336)\b/, 'Cobrança / rateio condominial'],
          [/\b(?:assembleia condominial|despesa ordinaria|despesa extraordinaria|sindico)\b/, 'Termos de condomínio edilício'],
        ],
      },
      {
        id: 'consumidor_juizados',
        label: 'Consumidor / Juizados',
        patterns: [
          [/\b(?:repeticao de indebito|art\.?\s*42\s*do?\s*cdc|astreintes|multa diaria|juizado especial)\b/, 'CDC / Juizado Especial'],
          [/\b(?:codigo de defesa do consumidor|relacao de consumo|negativacao indevida)\b/, 'Direito do Consumidor'],
        ],
      },
      {
        id: 'honorarios_repasse',
        label: 'Honorários & Repasse',
        patterns: [
          [/\b(?:contrato de honorarios|execucao de honorarios|tabela oab|honorarios de exito|repasse ao cliente)\b/, 'Honorários advocatícios / repasse'],
        ],
      },
    ];

  let best: { id: CalculatorModuleId; score: number; signals: string[]; label: string } = {
    id: 'civel',
    score: 0,
    signals: [],
    label: 'Calculadora Cível',
  };

  for (const rule of rules) {
    const matchedSignals: string[] = [];
    for (const [re, desc] of rule.patterns) {
      if (re.test(norm)) matchedSignals.push(desc);
    }
    if (matchedSignals.length > best.score) {
      best = {
        id: rule.id,
        score: matchedSignals.length,
        signals: matchedSignals,
        label: rule.label,
      };
    }
  }

  if (best.score === 0) {
    return {
      suggestedModuleId: 'civel',
      confidence: 0.62,
      reason: 'Documento identificado como atualização/cobrança cível geral (sem indicadores específicos de outra esfera).',
      signals: ['Atualização monetária / cobrança cível'],
    };
  }

  return {
    suggestedModuleId: best.id,
    confidence: Math.min(0.96, 0.72 + best.score * 0.08),
    reason: `Detectados elementos compatíveis com ${best.label}: ${best.signals.join('; ')}.`,
    signals: best.signals,
  };
}

const DETECT_PROMPT = `Você é um triador jurídico brasileiro. Analise o documento enviado (PDF, imagem ou texto) e APENAS classifique qual módulo de calculadora jurídica é o mais indicado. NÃO faça cálculos.

Os IDs válidos são EXATAMENTE um destes 9 valores:
- "civel" (sentença/acórdão cível geral, cumprimento de sentença art. 523 CPC, atualização de dívida/execução)
- "penal" (sentença condenatória criminal, dosimetria art. 68 CP, guia de execução penal SEEU, remição/detração)
- "bancaria" (CCB, financiamento de veículo/imóvel, empréstimo pessoal/consignado, juros abusivos BACEN, Price/SAC)
- "trabalhista" (reclamação trabalhista, sentença/acórdão TRT/TST, TRCT, verbas rescisórias CLT, horas extras, FGTS)
- "familia_sucessoes" (pensão alimentícia, execução de alimentos, divórcio, partilha de bens, inventário, ITCMD)
- "previdenciaria" (CNIS, INSS, aposentadoria, LOAS/BPC, auxílio-doença/incapacidade, tempo de contribuição)
- "condominial" (cotas condominiais em atraso, rateio ordinário/extraordinário, condomínio edilício)
- "consumidor_juizados" (CDC, repetição de indébito em dobro, danos morais consumidor, astreintes, JEC)
- "honorarios_repasse" (contrato de honorários advocatícios, tabela OAB/SP, prestação de contas e repasse ao cliente)

Responda EXCLUSIVAMENTE em JSON válido:
{
  "suggestedModuleId": "um dos 9 IDs acima",
  "confidence": number entre 0 e 1,
  "reason": "1 frase curta em português explicando por que esse módulo foi sugerido",
  "signals": ["até 3 evidências curtas encontradas no documento"]
}`;

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get('content-type') || '';
    let textContent = '';
    let inlinePart: { mimeType: string; data: string } | null = null;
    let fileName = '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file') as File | null;
      const pasted = String(formData.get('text') || '').trim();
      if (pasted) textContent = pasted;

      if (file) {
        if (file.size > 15 * 1024 * 1024) {
          return NextResponse.json(
            { success: false, error: 'Arquivo acima de 15 MB. Envie um arquivo menor.' },
            { status: 400 }
          );
        }
        fileName = file.name;
        const mime = (file.type || '').toLowerCase();
        const lowerName = file.name.toLowerCase();
        const buf = Buffer.from(await file.arrayBuffer());

        if (lowerName.endsWith('.docx')) {
          textContent = extractTextFromDocx(buf) || textContent;
        } else if (lowerName.endsWith('.txt') || mime.startsWith('text/')) {
          textContent = buf.toString('utf8');
        } else if (lowerName.endsWith('.pdf') || mime === 'application/pdf' || mime.startsWith('image/')) {
          inlinePart = {
            mimeType: mime || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
            data: buf.toString('base64'),
          };
        } else {
          return NextResponse.json(
            { success: false, error: 'Formato não suportado. Use PDF, DOCX, TXT ou imagem.' },
            { status: 400 }
          );
        }
      }
    } else {
      const body = (await request.json().catch(() => ({}))) as { text?: string };
      textContent = String(body.text || '').trim();
    }

    if (!textContent && !inlinePart) {
      return NextResponse.json(
        { success: false, error: 'Envie um arquivo (PDF/DOCX/imagem) ou cole o texto para detectar o módulo.' },
        { status: 400 }
      );
    }

    const activeGemini = await resolveActiveGeminiConfig();
    if (activeGemini.apiKey) {
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: DETECT_PROMPT },
      ];
      if (inlinePart) parts.push({ inlineData: inlinePart });
      if (textContent) parts.push({ text: `TRECHO DO DOCUMENTO:\n${textContent.slice(0, 25000)}` });

      const models = Array.from(
        new Set([activeGemini.preferredModel, 'gemini-2.5-flash-lite', 'gemini-2.5-flash'])
      ).filter(Boolean);

      for (const model of models) {
        const cleanId = model.replace(/^models\//, '');
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanId)}:generateContent`;
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': activeGemini.apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.05,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(30000),
        });

        if (!res.ok) {
          if (res.status === 404) continue;
          break;
        }

        const json = await res.json();
        const rawText = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || '')
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();

        try {
          const parsed = JSON.parse(rawText) as {
            suggestedModuleId?: string;
            confidence?: number;
            reason?: string;
            signals?: unknown;
          };
          if (isValidCalculatorModuleId(parsed.suggestedModuleId)) {
            const signals = Array.isArray(parsed.signals)
              ? parsed.signals.map((s) => String(s)).filter(Boolean).slice(0, 4)
              : [];
            return NextResponse.json({
              success: true,
              engine: 'gemini',
              fileName: fileName || null,
              suggestedModuleId: parsed.suggestedModuleId,
              confidence:
                typeof parsed.confidence === 'number'
                  ? Math.max(0, Math.min(1, parsed.confidence))
                  : 0.85,
              reason: parsed.reason || 'Módulo sugerido pela análise do documento.',
              signals,
            });
          }
        } catch {
          // cai para fallback heurístico
        }
      }
    }

    // Fallback heurístico determinístico (funciona mesmo sem chave Gemini para DOCX/TXT/texto colado)
    if (textContent) {
      const result = heuristicClassify(textContent);
      return NextResponse.json({
        success: true,
        engine: 'heuristic',
        fileName: fileName || null,
        ...result,
      });
    }

    return NextResponse.json(
      {
        success: false,
        error:
          'Não foi possível detectar o módulo automaticamente para este PDF sem a IA ativa. Selecione manualmente a área acima.',
      },
      { status: 422 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao detectar módulo do documento.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
