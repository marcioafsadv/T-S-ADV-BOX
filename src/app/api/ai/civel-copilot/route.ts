import crypto from 'crypto';
import zlib from 'zlib';
import { NextResponse } from 'next/server';
import { resolveActiveGeminiConfig } from '@/lib/connectorsServer';
import { CivelCopilotPlanSchema, type CivelCopilotPlan } from '@/lib/civel/schema';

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
          .replace(/<\/w:p>/g, '\n')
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

const CIVEL_COPILOT_SYSTEM_PROMPT = `Você é o Copiloto Jurídico Sênior de Cálculos Cíveis e Execução de Títulos (CPC / art. 523 / contratos de honorários / cláusula penal CC arts. 408-413) do escritório Torres & Silva Advogados Associados.

SUA MISSÃO:
Analisar os múltiplos documentos anexados (ex.: contrato de honorários, ata de audiência/sentença de arquivamento, petição inicial de origem, comprovantes de pagamento, sentença cível) junto com a instrução do advogado e o estado atual da calculadora, e produzir um **PLANO DE CÁLCULO ESTRUTURADO EM JSON**.

REGRAS ABSOLUTAS (PROIBIDO INVENTAR DADOS OU FAZER CONTA FINAL):
1. Responda EXCLUSIVAMENTE com um objeto JSON válido aderente ao schema abaixo (sem markdown, sem texto fora do JSON).
2. NUNCA faça a conta final nem invente valores, datas ou percentuais ausentes nos documentos ou na instrução. Se um dado não estiver explícito, retorne null naquele campo e registre-o em "ambiguousFields" (severity: "missing") ou "assumptions".
3. CONFLITO ENTRE ANEXOS (CRÍTICO):
   - Se dois anexos (ou um anexo e a instrução) trouxerem valores divergentes (ex.: valor da causa diferente entre inicial e ata, ou dois percentuais distintos de multa), NÃO escolha silenciosamente sem avisar! Registre em "ambiguousFields" com "severity": "conflict", listando os valores concorrentes em "candidates" (ex.: ["R$ 59.769,53 (Inicial)", "R$ 52.000,00 (Ata)"]).
4. MULTA CONTRATUAL SOBRE VALOR DA CAUSA (EX.: EXECUÇÃO DE HONORÁRIOS):
   - Quando se tratar de execução de cláusula penal de contrato de honorários (ex.: 15% sobre o valor da causa da ação arquivada por ausência em audiência), defina:
     * detectedBasis.titleType = "contrato_honorarios"
     * detectedBasis.baseAmount = valor da causa original (ex.: 59769.53)
     * contractualPenalties.contractualPenaltyPct = percentual da cláusula penal (ex.: 15)
     * contractualPenalties.penaltyBaseMode = "valor_base_causa"
     * contractualPenalties.penaltySubstitutesPrincipal = true (pois o principal exequendo É a multa de 15% sobre o valor da causa, não o valor da causa somado à multa!)
     * dates.correctionStartDate = data da audiência / inadimplemento / evento (YYYY-MM-DD)
5. SEMPRE informe citações reais: "fileName" (nome exato do anexo), "page" (se identificável, ex.: "pág. 2" ou "cláusula 5ª"), "sourceQuote" (trecho literal curto) e "confidence" (0 a 1).
6. Todas as datas devem ser "YYYY-MM-DD" e todos os números devem ser number puro (ex.: 8965.43, 15, 1.0).

SCHEMA JSON EXATO:
{
  "assistantReply": "string em português claro e técnico resumindo o que foi extraído dos anexos, quais parâmetros foram propostos e se há conflitos ou pontos para revisão do advogado",
  "detectedBasis": {
    "titleType": "judicial" | "extrajudicial" | "contrato_honorarios" | null,
    "label": "string opcional: Ex: Costa & Fonseca x Gilson dos Santos Rocha — Execução Honorários",
    "baseAmount": number | null,
    "basisDescription": "string opcional descrevendo a base encontrada",
    "sourceQuote": "string | null",
    "fileName": "string | null",
    "page": "string | null",
    "confidence": number (0 a 1)
  } | null,
  "contractualPenalties": {
    "contractualPenaltyPct": number | null,
    "penaltyBaseMode": "valor_base_causa" | "principal_corrigido" | "subtotal_com_juros" | null,
    "penaltySubstitutesPrincipal": boolean | null,
    "penaltyCapLegal": number | null,
    "moratoryPenaltyPct": number | null,
    "dailyFineAmount": number | null,
    "dailyFineDays": number | null,
    "sourceQuote": "string | null",
    "fileName": "string | null",
    "page": "string | null",
    "confidence": number (0 a 1)
  } | null,
  "dates": {
    "correctionStartDate": "YYYY-MM-DD" | null,
    "interestStartDate": "YYYY-MM-DD" | null,
    "liquidationDate": "YYYY-MM-DD" | null,
    "eventDescription": "string | null",
    "sourceQuote": "string | null",
    "fileName": "string | null",
    "page": "string | null",
    "confidence": number (0 a 1)
  } | null,
  "indexAndInterest": {
    "indexMode": "IPCA-E" | "INPC" | "IGP-M" | "SELIC" | "manual" | null,
    "monthlyFallbackRatePct": number | null,
    "interestRatePct": number | null,
    "capitalization": "simples" | "composta" | null,
    "sourceQuote": "string | null",
    "fileName": "string | null",
    "page": "string | null",
    "confidence": number (0 a 1)
  } | null,
  "executionRules": {
    "applyArt523Fine": boolean | null,
    "applyArt523Fees": boolean | null,
    "courtCosts": number | null,
    "contractFeePct": number | null,
    "succumbenceFeePct": number | null,
    "partialPayments": [
      {
        "date": "YYYY-MM-DD",
        "amount": number,
        "description": "string",
        "sourceQuote": "string | null",
        "fileName": "string | null"
      }
    ],
    "sourceQuote": "string | null",
    "fileName": "string | null",
    "page": "string | null",
    "confidence": number (0 a 1)
  } | null,
  "ambiguousFields": [
    {
      "fieldPath": "baseAmount | contractualPenaltyPct | correctionStartDate | interestStartDate | indexMode | payments | ...",
      "label": "Nome amigável do campo",
      "reason": "Explicação objetiva da ambiguidade, ausência ou conflito",
      "candidates": ["opcional: lista de valores conflitantes encontrados"],
      "severity": "conflict" | "missing" | "warning"
    }
  ],
  "assumptions": ["Lista de premissas/ressalvas jurídicas aplicadas no plano"]
}`;

function parseBrMoneyToNumber(raw: string): number | null {
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return null;
  let norm = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    norm = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    norm = cleaned.replace(',', '.');
  }
  const n = Number.parseFloat(norm);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseBrDateToIso(raw: string): string | null {
  const m = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * Fallback determinístico para instruções textuais diretas quando o usuário usa chips
 * sem anexos binários ou quando a API Gemini está indisponível.
 */
function buildHeuristicCopilotPlan(instruction: string, docText: string): CivelCopilotPlan {
  const combined = `${instruction}\n${docText}`;
  const lower = combined
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const plan: CivelCopilotPlan = {
    assistantReply:
      'Analisei sua instrução no modo local rápido. Revise os parâmetros propostos abaixo antes de aplicar no motor determinístico.',
    ambiguousFields: [],
    assumptions: [],
  };

  // Detecta multa contratual %
  const fineMatch = combined.match(/multa[^\d%]{0,30}(\d{1,3}(?:[.,]\d{1,2})?)\s*%/i) || combined.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s*(?:sobre|de\s+multa|valor\s+da\s+causa)/i);
  const isPenaltyOnCause = /multa\s+contratual|clausula\s+penal|valor\s+da\s+causa|execucao\s+de\s+honorarios/i.test(lower);
  if (fineMatch || isPenaltyOnCause) {
    const pct = fineMatch ? Number.parseFloat(fineMatch[1].replace(',', '.')) : 15;
    plan.contractualPenalties = {
      contractualPenaltyPct: Number.isFinite(pct) ? pct : 15,
      penaltyBaseMode: 'valor_base_causa',
      penaltySubstitutesPrincipal: /valor\s+da\s+causa|honorarios/i.test(lower),
      confidence: fineMatch ? 0.85 : 0.65,
      sourceQuote: fineMatch?.[0] || instruction.slice(0, 120),
    };
    if (/honorarios/i.test(lower)) {
      plan.detectedBasis = {
        titleType: 'contrato_honorarios',
        confidence: 0.8,
        sourceQuote: instruction.slice(0, 120),
      };
    }
    plan.assumptions.push(
      'Cláusula penal / multa contratual parametrizada sobre o valor base informado (revisar cláusula expressa do contrato).'
    );
  }

  // Detecta valor monetário citado
  const moneyMatch = combined.match(/R\$\s*([\d.]+,\d{2})/);
  if (moneyMatch) {
    const val = parseBrMoneyToNumber(moneyMatch[1]);
    if (val) {
      plan.detectedBasis = {
        ...(plan.detectedBasis || { confidence: 0.78 }),
        baseAmount: val,
        sourceQuote: moneyMatch[0],
        confidence: 0.82,
      };
    }
  }

  // Detecta data de audiência / marco inicial
  const dateMatch = combined.match(/(\d{2}\/\d{2}\/\d{4})/);
  if (dateMatch) {
    const iso = parseBrDateToIso(dateMatch[1]);
    if (iso) {
      plan.dates = {
        correctionStartDate: iso,
        interestStartDate: iso,
        eventDescription: /audiencia/i.test(lower)
          ? 'Data da audiência / arquivamento'
          : 'Marco inicial identificado',
        sourceQuote: dateMatch[0],
        confidence: 0.8,
      };
    }
  } else if (/audiencia/i.test(lower)) {
    plan.ambiguousFields.push({
      fieldPath: 'correctionStartDate',
      label: 'Data da Audiência (Marco Inicial)',
      reason: 'Você pediu o marco inicial na data da audiência, mas a data exata (DD/MM/AAAA) não foi encontrada no texto.',
      severity: 'missing',
    });
  }

  // Detecta Art. 523 CPC
  if (/523|cumprimento\s+de\s+sentenca/i.test(lower)) {
    plan.executionRules = {
      ...(plan.executionRules || { confidence: 0.9 }),
      applyArt523Fine: true,
      applyArt523Fees: true,
      confidence: 0.92,
      sourceQuote: 'Art. 523, § 1º do CPC (multa 10% + honorários 10%)',
    };
    plan.assumptions.push('Incluídos multa de 10% e honorários de 10% do art. 523, § 1º do CPC.');
  }

  // Detecta índice
  if (/ipca-?e/i.test(lower)) {
    plan.indexAndInterest = { indexMode: 'IPCA-E', interestRatePct: 1, confidence: 0.88 };
  } else if (/inpc/i.test(lower)) {
    plan.indexAndInterest = { indexMode: 'INPC', interestRatePct: 1, confidence: 0.88 };
  } else if (/igp-?m/i.test(lower)) {
    plan.indexAndInterest = { indexMode: 'IGP-M', interestRatePct: 1, confidence: 0.88 };
  } else if (/selic/i.test(lower)) {
    plan.indexAndInterest = { indexMode: 'SELIC', interestRatePct: 0, confidence: 0.88 };
  }

  // Detecta abatimento mencionado sem comprovante numérico
  if (/abater|pagamento\s+parcial|amortiz/i.test(lower) && !plan.executionRules?.partialPayments?.length) {
    plan.ambiguousFields.push({
      fieldPath: 'payments',
      label: 'Abatimentos / Pagamentos Parciais',
      reason: 'Anexe o comprovante de pagamento parcial ou informe data e valor pago (ex.: "abater R$ 1.500,00 pago em 10/11/2026").',
      severity: 'missing',
    });
  }

  return plan;
}

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get('content-type') || '';
    let instruction = '';
    let currentCalcStateRaw = '';
    let conversationHistoryRaw = '';
    const binaryParts: Array<{
      fileName: string;
      mimeType: string;
      data: string;
      sha256: string;
      sizeBytes: number;
    }> = [];
    const textDocs: Array<{ fileName: string; text: string; sha256: string; sizeBytes: number }> =
      [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      instruction = String(formData.get('instruction') || '').trim();
      currentCalcStateRaw = String(formData.get('currentCalcState') || '').trim();
      conversationHistoryRaw = String(formData.get('conversationHistory') || '').trim();

      const files = formData.getAll('files').filter((f): f is File => f instanceof File);
      if (files.length > 8) {
        return NextResponse.json(
          { success: false, error: 'Envie no máximo 8 anexos por análise.' },
          { status: 400 }
        );
      }

      for (const file of files) {
        if (file.size > 15 * 1024 * 1024) {
          return NextResponse.json(
            { success: false, error: `O arquivo "${file.name}" excede 15 MB.` },
            { status: 400 }
          );
        }
        const buf = Buffer.from(await file.arrayBuffer());
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        const mime = (file.type || '').toLowerCase();
        const lowerName = file.name.toLowerCase();

        if (lowerName.endsWith('.docx')) {
          textDocs.push({
            fileName: file.name,
            text: extractTextFromDocx(buf),
            sha256,
            sizeBytes: buf.length,
          });
        } else if (lowerName.endsWith('.txt') || mime.startsWith('text/')) {
          textDocs.push({
            fileName: file.name,
            text: buf.toString('utf8'),
            sha256,
            sizeBytes: buf.length,
          });
        } else if (
          lowerName.endsWith('.pdf') ||
          mime === 'application/pdf' ||
          mime.startsWith('image/')
        ) {
          binaryParts.push({
            fileName: file.name,
            mimeType: mime || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
            data: buf.toString('base64'),
            sha256,
            sizeBytes: buf.length,
          });
        } else {
          return NextResponse.json(
            {
              success: false,
              error: `Formato não suportado em "${file.name}". Use PDF, DOCX, TXT ou imagem (PNG/JPG/WEBP).`,
            },
            { status: 400 }
          );
        }
      }
    } else {
      const body = (await request.json().catch(() => ({}))) as {
        instruction?: string;
        currentCalcState?: unknown;
        conversationHistory?: unknown;
      };
      instruction = String(body.instruction || '').trim();
      currentCalcStateRaw = body.currentCalcState ? JSON.stringify(body.currentCalcState) : '';
      conversationHistoryRaw = body.conversationHistory
        ? JSON.stringify(body.conversationHistory)
        : '';
    }

    if (!instruction && binaryParts.length === 0 && textDocs.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Envie uma instrução no chat ou anexe ao menos um documento (PDF, DOCX ou imagem).',
        },
        { status: 400 }
      );
    }

    const fileHashes = [
      ...binaryParts.map((b) => ({ fileName: b.fileName, sha256: b.sha256, sizeBytes: b.sizeBytes })),
      ...textDocs.map((t) => ({ fileName: t.fileName, sha256: t.sha256, sizeBytes: t.sizeBytes })),
    ];

    const activeGemini = await resolveActiveGeminiConfig();

    if (activeGemini.apiKey) {
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: CIVEL_COPILOT_SYSTEM_PROMPT },
      ];

      if (currentCalcStateRaw) {
        parts.push({
          text: `ESTADO ATUAL DA CALCULADORA CÍVEL:\n${currentCalcStateRaw.slice(0, 8000)}`,
        });
      }

      if (conversationHistoryRaw) {
        parts.push({
          text: `HISTÓRICO ANTERIOR DA CONVERSA:\n${conversationHistoryRaw.slice(0, 8000)}`,
        });
      }

      if (instruction) {
        parts.push({
          text: `INSTRUÇÃO ATUAL DO ADVOGADO:\n${instruction}`,
        });
      }

      for (const tDoc of textDocs) {
        parts.push({
          text: `ANEXO TEXTO/DOCX "${tDoc.fileName}":\n${tDoc.text.slice(0, 25000)}`,
        });
      }

      for (const bDoc of binaryParts) {
        parts.push({ text: `ANEXO BINÁRIO "${bDoc.fileName}" (${bDoc.mimeType}):` });
        parts.push({ inlineData: { mimeType: bDoc.mimeType, data: bDoc.data } });
      }

      const models = Array.from(
        new Set([
          activeGemini.preferredModel,
          'gemini-2.5-flash',
          'gemini-2.5-flash-lite',
          'gemini-3.0-flash',
        ])
      ).filter(Boolean);

      let geminiRes: Response | null = null;
      let usedModel = models[0];
      let lastErr = '';

      for (const model of models) {
        usedModel = model;
        const cleanId = model.replace(/^models\//, '');
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanId)}:generateContent`;
        const attempt = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': activeGemini.apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.08,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(55000),
        });

        if (attempt.ok) {
          geminiRes = attempt;
          break;
        }
        lastErr = await attempt.text().catch(() => `HTTP ${attempt.status}`);
        if (attempt.status !== 404) {
          return NextResponse.json(
            {
              success: false,
              error: `Gemini retornou erro (${attempt.status}): ${lastErr.slice(0, 220)}`,
            },
            { status: 502 }
          );
        }
      }

      if (geminiRes) {
        const geminiJson = await geminiRes.json();
        const rawOut = String(geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '')
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();

        let parsedRaw: unknown;
        try {
          parsedRaw = JSON.parse(rawOut);
        } catch {
          return NextResponse.json(
            {
              success: false,
              error: 'A IA retornou uma resposta fora do formato JSON esperado. Tente reformular a instrução.',
            },
            { status: 422 }
          );
        }

        const validated = CivelCopilotPlanSchema.safeParse(parsedRaw);
        if (!validated.success) {
          return NextResponse.json(
            {
              success: false,
              error: `Plano retornado pela IA não passou na validação Zod: ${validated.error.issues
                .slice(0, 3)
                .map((i) => `${i.path.join('.')}: ${i.message}`)
                .join('; ')}`,
            },
            { status: 422 }
          );
        }

        return NextResponse.json({
          success: true,
          engine: 'gemini',
          model: usedModel,
          fileHashes,
          plan: validated.data,
        });
      }
    }

    // Fallback heurístico quando sem chave Gemini (ou para comandos de texto puro)
    if (binaryParts.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Configure a chave GEMINI_API_KEY em Configurações → Conectores (ou na Vercel) para leitura multimodal de PDFs e imagens no Copiloto.',
        },
        { status: 503 }
      );
    }

    const combinedText = textDocs.map((t) => t.text).join('\n\n');
    const localPlan = buildHeuristicCopilotPlan(instruction, combinedText);
    const validatedLocal = CivelCopilotPlanSchema.parse(localPlan);

    return NextResponse.json({
      success: true,
      engine: 'local',
      model: 'heuristic-local',
      fileHashes,
      plan: validatedLocal,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno no Copiloto Cível.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
