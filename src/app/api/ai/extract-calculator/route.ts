import { NextResponse } from 'next/server';
import zlib from 'zlib';
import type {
  BancariaExtractedData,
  CalculatorAiArea,
  CivelExtractedData,
  PenalExtractedData,
  TrabalhistaExtractedData,
} from '@/lib/calculatorAiTypes';

export const runtime = 'nodejs';

/**
 * Extrai texto plano de um arquivo .docx (ZIP -> word/document.xml) sem bibliotecas externas.
 */
function extractTextFromDocxBuffer(buf: Buffer): string {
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
      const compressionMethod = buf.readUInt16LE(cursor + 10);
      const compressedSize = buf.readUInt32LE(cursor + 20);
      const nameLen = buf.readUInt16LE(cursor + 28);
      const extraLen = buf.readUInt16LE(cursor + 30);
      const commentLen = buf.readUInt16LE(cursor + 32);
      const localHeaderOffset = buf.readUInt32LE(cursor + 42);
      const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');

      if (name === 'word/document.xml') {
        const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
        const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const comp = buf.subarray(dataStart, dataStart + compressedSize);
        const xmlBuf =
          compressionMethod === 0
            ? comp
            : compressionMethod === 8
              ? zlib.inflateRawSync(comp)
              : Buffer.alloc(0);
        const xml = xmlBuf.toString('utf8');
        return xml
          .replace(/<\/w:p>/g, '\n')
          .replace(/<w:br[^>]*\/>/g, '\n')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .replace(/[ \t]+/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }
      cursor += 46 + nameLen + extraLen + commentLen;
    }
  } catch {
    return '';
  }
  return '';
}

function buildAreaPrompt(area: CalculatorAiArea): string {
  const commonRule =
    'Você é um assistente jurídico sênior brasileiro especialista em liquidação de cálculos judiciais. Analise integralmente o documento enviado (sentença, acórdão, guia de execução, contrato bancário ou TRCT) e responda EXCLUSIVAMENTE com um objeto JSON válido (sem markdown, sem explicações fora do JSON). Omita ou deixe null apenas os campos que realmente não constem no documento. Todas as datas devem estar no formato ISO "YYYY-MM-DD" e todos os números como number puro (ex: 12500.50, 2.45).';

  if (area === 'civel') {
    return `${commonRule}

Área: CALCULADORA CÍVEL (Sentença ou Acórdão de Condenação / Cumprimento de Sentença).
Retorne exatamente este schema JSON:
{
  "label": "string opcional: Autor x Réu — Nº Processo CNJ",
  "principal": number opcional (soma do valor principal da condenação em R$, ex: danos materiais + morais),
  "startDate": "YYYY-MM-DD opcional (termo inicial da correção monetária: data do arbitramento, desembolso ou sentença)",
  "interestStartDate": "YYYY-MM-DD opcional (termo inicial dos juros de mora: citação, evento danoso ou vencimento)",
  "indexMode": "IPCA-E" | "INPC" | "IGP-M" | "SELIC" | "manual",
  "interestRatePct": number opcional (taxa mensal de juros de mora em %, ex: 1.0 para 1% a.m., ou 0 se SELIC englobar juros),
  "applyArt523Fine": boolean opcional (true se for cumprimento de sentença definitivo),
  "applyArt523Fees": boolean opcional,
  "resumoIA": "string curta (2 a 3 frases em português) resumindo o dispositivo da sentença/acórdão e os critérios de correção e juros identificados"
}`;
  }

  if (area === 'penal') {
    return `${commonRule}

Área: CALCULADORA PENAL (Sentença Condenatória, Acórdão Criminal ou Guia de Execução SEEU).
Retorne exatamente este schema JSON:
{
  "caseLabel": "string opcional: Nome do Réu — Nº Processo CNJ",
  "subMode": "dosimetria" | "execucao" (use "execucao" se for guia de execução/SEEU ou sentença com pena definitiva pronta + prisão; use "dosimetria" se detalhar as 3 fases do art. 68 CP),
  "minYears": number opcional (pena mínima em abstrato — anos),
  "minMonths": number opcional (pena mínima em abstrato — meses),
  "maxYears": number opcional (pena máxima em abstrato — anos),
  "maxMonths": number opcional (pena máxima em abstrato — meses),
  "unfavorableIds": array opcional com valores dentre ["culpabilidade","antecedentes","conduta","personalidade","motivos","circunstancias","consequencias","vitima"],
  "aggravatingCount": number opcional,
  "mitigatingCount": number opcional,
  "isRecidivist": boolean opcional,
  "increaseFrac": "0" | "1/6" | "1/4" | "1/3" | "1/2" | "2/3",
  "decreaseFrac": "0" | "1/6" | "1/4" | "1/3" | "1/2" | "2/3",
  "execYears": number opcional (pena definitiva final — anos),
  "execMonths": number opcional (pena definitiva final — meses),
  "execDays": number opcional (pena definitiva final — dias),
  "startDate": "YYYY-MM-DD opcional (data da prisão / início cumprimento / data-base)",
  "detractionDays": number opcional (dias de prisão provisória a detrair),
  "workDays": number opcional,
  "studyHours": number opcional,
  "booksRead": number opcional,
  "progressionId": "16" | "20" | "25" | "30" | "40" | "50" | "60" | "70" (conforme Art. 112 LEP — Pacote Anticrime),
  "paroleId": "1/3" | "1/2" | "2/3" | "vedado",
  "resumoIA": "string curta (2 a 3 frases em português) resumindo o crime, a dosimetria/pena definitiva, regime fixado e fração de progressão"
}`;
  }

  if (area === 'bancaria') {
    return `${commonRule}

Área: CALCULADORA BANCÁRIA REVISIONAL (Contrato de Financiamento, CCB, Empréstimo, Consignado, Imobiliário ou Extrato).
Se o contrato informar apenas a taxa ANUAL (ex: 38% a.a.), converta para taxa MENSAL equivalente usando ((1 + taxaAnual/100)^(1/12) - 1) * 100.
Some em "abusiveFees" todas as tarifas/seguros embutidos identificados (TAC, Tarifa de Cadastro, Avaliação do Bem, Registro de Contrato, Seguro Prestamista, Seguro Proteção Financeira, IOF financiado se separado).
Retorne exatamente este schema JSON:
{
  "caseLabel": "string opcional: Nome do Cliente x Banco — Nº Contrato",
  "modality": "BACEN_VEICULOS" | "BACEN_IMOBILIARIO" | "BACEN_PESSOAL" | "BACEN_CONSIGNADO_INSS" | "BACEN_CARTAO_ROTATIVO" | "BACEN_CHEQUE_ESPECIAL" | "BACEN_CAPITAL_GIRO_PJ",
  "contractSystem": "price" | "sac",
  "principal": number opcional (valor financiado líquido / valor liberado ao cliente em R$),
  "abusiveFees": number opcional (soma das tarifas/seguros embutidos em R$),
  "months": number opcional (quantidade total de parcelas),
  "paidInstallments": number opcional (parcelas já pagas, se constar),
  "contractRate": number opcional (taxa de juros mensal contratada em % a.m., ex: 2.89),
  "contractDate": "YYYY-MM-DD opcional (data de assinatura/emissão do contrato)",
  "resumoIA": "string curta (2 a 3 frases em português) resumindo o banco, taxa mensal/anual encontrada, parcelas e exatamente quais tarifas ou seguros embutidos foram localizados na CCB"
}`;
  }

  return `${commonRule}

Área: CALCULADORA TRABALHISTA (Sentença Trabalhista, Acórdão TRT/TST, TRCT ou Petição Inicial).
Retorne exatamente este schema JSON:
{
  "caseLabel": "string opcional: Reclamante x Reclamada — Nº Processo CNJ",
  "terminationType": "sem_justa_causa" | "rescisao_indireta" | "acordo_484a" | "pedido_demissao" | "justa_causa",
  "salary": number opcional (última remuneração / salário base mensal em R$),
  "admissionDate": "YYYY-MM-DD opcional (data de admissão)",
  "dismissalDate": "YYYY-MM-DD opcional (data de demissão / saída)",
  "noticeIndemnified": boolean opcional,
  "expiredVacations": number opcional (0, 1 ou 2 períodos vencidos),
  "claimMonths": number opcional (quantidade de meses do período condenatório/imprescrito, máx 60),
  "divisor": number opcional (220, 200, 180 ou 150),
  "he50Monthly": number opcional (média estimada de horas extras 50% por mês deferidas),
  "he100Monthly": number opcional (média estimada de horas extras 100% por mês deferidas),
  "nightHoursMonthly": number opcional (média de horas noturnas por mês),
  "hazardMode": "none" | "insal_10" | "insal_20" | "insal_40" | "peric_30",
  "applyArt477": boolean opcional (true se deferida multa do art. 477 §8º CLT),
  "applyArt467": boolean opcional (true se deferida multa do art. 467 CLT),
  "moralDamages": number opcional (valor de danos morais deferidos em R$),
  "sucumbenciaPct": number opcional (percentual de honorários de sucumbência do art. 791-A CLT, ex: 10 ou 15),
  "resumoIA": "string curta (2 a 3 frases em português) listando as principais verbas deferidas na sentença/acórdão ou TRCT"
}`;
}

function parsePtMoney(raw: string): number {
  const cleaned = raw.replace(/R\$\s*/gi, '').replace(/\./g, '').replace(',', '.').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function findFirstDateIso(text: string, nearRegex?: RegExp): string | undefined {
  if (nearRegex) {
    const m = text.match(nearRegex);
    if (m && m[1]) {
      const p = m[1].split('/');
      if (p.length === 3) return `${p[2]}-${p[1]}-${p[0]}`;
    }
  }
  const anyDate = text.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (anyDate) return `${anyDate[3]}-${anyDate[2]}-${anyDate[1]}`;
  return undefined;
}

/**
 * Extrator heurístico local (fallback quando GEMINI_API_KEY ainda não estiver configurada).
 * Funciona com .docx, .txt ou texto colado da sentença/contrato.
 */
function runLocalHeuristicExtractor(area: CalculatorAiArea, text: string) {
  const cnj = text.match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/)?.[0] || '';
  const allMoney = Array.from(text.matchAll(/R\$\s*([\d.]+,\d{2})/gi))
    .map((m) => parsePtMoney(m[1]))
    .filter((v) => v > 0);

  if (area === 'civel') {
    const data: CivelExtractedData = {
      label: cnj ? `Processo ${cnj}` : undefined,
      principal: allMoney.length > 0 ? Math.max(...allMoney.slice(0, 8)) : undefined,
      startDate: findFirstDateIso(text),
      indexMode: /selic/i.test(text)
        ? 'SELIC'
        : /ipca/i.test(text)
          ? 'IPCA-E'
          : /inpc/i.test(text)
            ? 'INPC'
            : /igp-?m/i.test(text)
              ? 'IGP-M'
              : 'IPCA-E',
      interestRatePct: /selic/i.test(text) ? 0 : /1%\s*(?:ao\s*m[êe]s|a\.m\.)/i.test(text) ? 1 : 1,
      resumoIA:
        'Extração rápida local realizada sobre o texto. Configure GEMINI_API_KEY para interpretação completa com IA Jurídica (incluindo leitura direta de PDFs e fotos).',
    };
    return data;
  }

  if (area === 'penal') {
    const penaMatch = text.match(
      /(\d{1,2})\s*(?:\([^)]+\))?\s*anos?(?:\s*e\s*(\d{1,2})\s*(?:\([^)]+\))?\s*mes(?:es)?)?(?:\s*e\s*(\d{1,2})\s*dias?)?/i
    );
    const data: PenalExtractedData = {
      caseLabel: cnj ? `Processo ${cnj}` : undefined,
      subMode: penaMatch ? 'execucao' : 'dosimetria',
      execYears: penaMatch ? Number(penaMatch[1]) : undefined,
      execMonths: penaMatch && penaMatch[2] ? Number(penaMatch[2]) : 0,
      execDays: penaMatch && penaMatch[3] ? Number(penaMatch[3]) : 0,
      isRecidivist: /reincidente/i.test(text),
      startDate: findFirstDateIso(text, /(?:pris[ãa]o|data[- ]base)[^0-9]{0,25}(\d{2}\/\d{2}\/\d{4})/i),
      progressionId: /hediond/i.test(text) ? (/reincidente/i.test(text) ? '60' : '40') : /viol[êe]ncia|grave amea[çc]a/i.test(text) ? '25' : '16',
      resumoIA:
        'Extração rápida local realizada sobre o texto penal. Configure GEMINI_API_KEY para leitura completa com IA de sentenças/acórdãos em PDF.',
    };
    return data;
  }

  if (area === 'bancaria') {
    const rateMatch = text.match(/(\d{1,2}[,.]\d{1,4})\s*%\s*(?:a\.m\.|ao\s*m[êe]s)/i);
    const parcelsMatch = text.match(/(\d{1,3})\s*(?:parcelas?|presta[çc][õo]es|meses)/i);
    const data: BancariaExtractedData = {
      caseLabel: cnj ? `Contrato / Processo ${cnj}` : undefined,
      modality: /im[óo]vel|imobili[áa]ri|sfh|sac/i.test(text)
        ? 'BACEN_IMOBILIARIO'
        : /ve[íi]culo|autom[óo]vel|aliena[çc][ãa]o fiduci[áa]ria/i.test(text)
          ? 'BACEN_VEICULOS'
          : /consignado|inss/i.test(text)
            ? 'BACEN_CONSIGNADO_INSS'
            : 'BACEN_PESSOAL',
      contractSystem: /\bsac\b/i.test(text) ? 'sac' : 'price',
      principal: allMoney.length > 0 ? Math.max(...allMoney.slice(0, 10)) : undefined,
      months: parcelsMatch ? Number(parcelsMatch[1]) : undefined,
      contractRate: rateMatch ? Number(rateMatch[1].replace(',', '.')) : undefined,
      contractDate: findFirstDateIso(text),
      resumoIA:
        'Extração rápida local realizada sobre o texto do contrato. Configure GEMINI_API_KEY para a IA ler diretamente PDFs e fotos de CCBs e identificar tarifas embutidas.',
    };
    return data;
  }

  // trabalhista
  const salMatch = text.match(/(?:sal[áa]rio|remunera[çc][ãa]o)[^R$]{0,30}R\$\s*([\d.]+,\d{2})/i);
  const moralMatch = text.match(/(?:danos?\s*morais?)[^R$]{0,40}R\$\s*([\d.]+,\d{2})/i);
  const data: TrabalhistaExtractedData = {
    caseLabel: cnj ? `Processo ${cnj}` : undefined,
    salary: salMatch ? parsePtMoney(salMatch[1]) : undefined,
    admissionDate: findFirstDateIso(text, /admiss[ãa]o[^0-9]{0,20}(\d{2}\/\d{2}\/\d{4})/i),
    dismissalDate: findFirstDateIso(text, /(?:demiss[ãa]o|dispensa|sa[íi]da)[^0-9]{0,20}(\d{2}\/\d{2}\/\d{4})/i),
    terminationType: /rescis[ãa]o indireta/i.test(text)
      ? 'rescisao_indireta'
      : /justa causa/i.test(text) && !/sem justa causa/i.test(text)
        ? 'justa_causa'
        : /pedido de demiss[ãa]o/i.test(text)
          ? 'pedido_demissao'
          : 'sem_justa_causa',
    applyArt477: /477/i.test(text),
    applyArt467: /467/i.test(text),
    hazardMode: /periculosidade/i.test(text)
      ? 'peric_30'
      : /insalubridade.{0,30}40%|grau m[áa]ximo/i.test(text)
        ? 'insal_40'
        : /insalubridade.{0,30}20%|grau m[ée]dio/i.test(text)
          ? 'insal_20'
          : /insalubridade/i.test(text)
            ? 'insal_20'
            : 'none',
    moralDamages: moralMatch ? parsePtMoney(moralMatch[1]) : undefined,
    resumoIA:
      'Extração rápida local realizada sobre o texto trabalhista. Configure GEMINI_API_KEY para leitura completa com IA de sentenças/acórdãos em PDF.',
  };
  return data;
}

function countNonEmptyFields(obj: Record<string, unknown>): number {
  return Object.entries(obj).filter(
    ([k, v]) => k !== 'resumoIA' && v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0)
  ).length;
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const rawArea = String(formData.get('area') || 'civel');
    const area: CalculatorAiArea =
      rawArea === 'penal' || rawArea === 'bancaria' || rawArea === 'trabalhista'
        ? rawArea
        : 'civel';

    const file = formData.get('file') as File | null;
    const rawTextInput = String(formData.get('rawText') || '').trim();

    if (!file && !rawTextInput) {
      return NextResponse.json(
        { success: false, error: 'Envie um arquivo (PDF, DOCX, imagem ou TXT) ou cole o texto da sentença/contrato.' },
        { status: 400 }
      );
    }

    let extractedText = rawTextInput;
    let inlineBinaryPart: { mimeType: string; data: string } | null = null;

    if (file) {
      const fileName = file.name.toLowerCase();
      const mime = (file.type || '').toLowerCase();
      const arrBuf = await file.arrayBuffer();
      const buf = Buffer.from(arrBuf);

      if (buf.length > 4_300_000) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Arquivo acima de 4 MB. Para PDFs muito grandes, envie apenas as páginas do dispositivo/quadro resumo ou cole o texto abaixo.',
          },
          { status: 400 }
        );
      }

      if (fileName.endsWith('.docx') || mime.includes('wordprocessingml')) {
        extractedText = [extractedText, extractTextFromDocxBuffer(buf)].filter(Boolean).join('\n\n');
      } else if (fileName.endsWith('.txt') || mime.startsWith('text/')) {
        extractedText = [extractedText, buf.toString('utf8')].filter(Boolean).join('\n\n');
      } else if (
        fileName.endsWith('.pdf') ||
        mime === 'application/pdf' ||
        mime.startsWith('image/')
      ) {
        const resolvedMime =
          mime || (fileName.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
        inlineBinaryPart = {
          mimeType: resolvedMime,
          data: buf.toString('base64'),
        };
      } else {
        return NextResponse.json(
          {
            success: false,
            error: 'Formato não suportado. Use PDF, DOCX, PNG, JPG, WEBP ou TXT.',
          },
          { status: 400 }
        );
      }
    }

    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();

    // 1. MODO PRINCIPAL: Google Gemini (multimodal nativo para PDF, Foto de Contrato, DOCX e Texto)
    if (geminiKey) {
      const prompt = buildAreaPrompt(area);
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: prompt },
      ];

      if (inlineBinaryPart) {
        parts.push({ inlineData: inlineBinaryPart });
      }
      if (extractedText) {
        parts.push({
          text: `CONTEÚDO DO DOCUMENTO:\n${extractedText.slice(0, 60000)}`,
        });
      }

      const preferredModels = [
        process.env.GEMINI_MODEL?.trim(),
        'gemini-3.5-flash-lite',
        'gemini-3.5-flash',
        'gemini-3.0-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.5-flash',
      ].filter((m): m is string => Boolean(m));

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
              temperature: 0.1,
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
        // Só tenta o próximo modelo em caso de 404 (modelo indisponível/descontinuado)
        if (attempt.status !== 404) {
          return NextResponse.json(
            {
              success: false,
              error: `A IA Gemini retornou erro (${attempt.status}). ${lastErrBody.slice(0, 240)}`,
            },
            { status: 502 }
          );
        }
      }

      // Se nenhum modelo fixo estiver disponível na conta, descobre dinamicamente via ListModels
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
            const flashModel =
              available.find((m) => /flash/i.test(m.name || '')) || available[0];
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
          // ignora e reporta último erro
        }
      }

      if (!geminiRes) {
        return NextResponse.json(
          {
            success: false,
            error: `Nenhum modelo Gemini compatível respondeu na sua conta. Detalhe: ${lastErrBody.slice(0, 240)}`,
          },
          { status: 502 }
        );
      }

      const geminiJson = await geminiRes.json();
      const rawOutput =
        geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const cleanJsonText = String(rawOutput)
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      const parsedData = JSON.parse(cleanJsonText) as Record<string, unknown>;
      return NextResponse.json({
        success: true,
        engine: 'gemini',
        model: usedModel,
        area,
        data: parsedData,
        fieldsFilled: countNonEmptyFields(parsedData),
      });
    }

    // 2. FALLBACK LOCAL (quando GEMINI_API_KEY ainda não foi adicionada ao .env.local / Vercel)
    if (inlineBinaryPart && !extractedText) {
      return NextResponse.json({
        success: false,
        engine: 'local',
        area,
        needsApiKey: true,
        error:
          'Para a IA ler arquivos PDF e fotos de contratos automaticamente, adicione a chave gratuita GEMINI_API_KEY (Google AI Studio) no .env.local e na Vercel. Enquanto isso, você já pode enviar arquivos .DOCX/.TXT ou clicar em "Colar texto da sentença/contrato" abaixo!',
      });
    }

    const localData = runLocalHeuristicExtractor(area, extractedText);
    return NextResponse.json({
      success: true,
      engine: 'local',
      area,
      data: localData,
      fieldsFilled: countNonEmptyFields(localData as unknown as Record<string, unknown>),
      warning:
        'Modo leitor rápido local (sem chave GEMINI_API_KEY). Para precisão jurídica máxima e leitura direta de PDFs/fotos, adicione GEMINI_API_KEY (gratuita no Google AI Studio).',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao analisar documento.';
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}
