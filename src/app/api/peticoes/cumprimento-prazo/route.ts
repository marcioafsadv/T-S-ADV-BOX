import crypto from 'crypto';
import zlib from 'zlib';
import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  callGeminiGenerateContent,
  formatFriendlyGeminiError,
  resolveActiveGeminiConfig,
} from '@/lib/connectorsServer';
import {
  downloadDriveFileBuffer,
  refreshGoogleAccessTokenIfNeeded,
} from '@/lib/googleDriveServer';
import { CumprimentoPrazoAiResponseSchema } from '@/lib/peticoes/cumprimentoPrazo';

export const runtime = 'nodejs';
export const maxDuration = 60;

const INLINE_MAX_BYTES = 3_500_000; // Arquivos > 3.5 MB (ex.: Cópia Integral de 8-30 MB) usam Gemini File API
const HARD_MAX_FILE_BYTES = 40 * 1024 * 1024; // 40 MB por arquivo vindo do Google Drive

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

async function uploadBufferToGeminiFileApi(params: {
  apiKey: string;
  buf: Buffer;
  mimeType: string;
  displayName: string;
}): Promise<{ fileUri: string; fileNameResource: string }> {
  const { apiKey, buf, mimeType, displayName } = params;

  // 1. Inicia upload resumable na Gemini File API
  const initRes = await fetch(
    'https://generativelanguage.googleapis.com/upload/v1beta/files',
    {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(buf.length),
        'X-Goog-Upload-Header-Content-Type': mimeType,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        file: { display_name: displayName.slice(0, 120) },
      }),
      signal: AbortSignal.timeout(20000),
    }
  );

  if (!initRes.ok) {
    const errTxt = await initRes.text().catch(() => '');
    throw new Error(`Falha ao iniciar upload na Gemini File API (${initRes.status}): ${errTxt.slice(0, 160)}`);
  }

  const uploadUrl = initRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('Gemini File API não retornou x-goog-upload-url.');
  }

  // 2. Envia bytes do PDF/imagem
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(buf.length),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: new Uint8Array(buf),
    signal: AbortSignal.timeout(45000),
  });

  if (!uploadRes.ok) {
    const errTxt = await uploadRes.text().catch(() => '');
    throw new Error(`Falha ao enviar arquivo "${displayName}" para Gemini (${uploadRes.status}): ${errTxt.slice(0, 160)}`);
  }

  const uploadJson = (await uploadRes.json()) as {
    file?: { name?: string; uri?: string; state?: string };
  };
  const fileUri = uploadJson.file?.uri || '';
  const fileNameResource = uploadJson.file?.name || '';
  if (!fileUri || !fileNameResource) {
    throw new Error(`Gemini File API não retornou URI válida para "${displayName}".`);
  }

  // 3. Aguarda estado ACTIVE (normalmente instantâneo para PDFs)
  let state = uploadJson.file?.state || 'ACTIVE';
  for (let attempt = 0; attempt < 10 && state === 'PROCESSING'; attempt++) {
    await new Promise((r) => setTimeout(r, 1200));
    const checkRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${fileNameResource}`,
      {
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (checkRes.ok) {
      const checkJson = (await checkRes.json()) as { state?: string };
      state = checkJson.state || 'ACTIVE';
      if (state === 'FAILED') {
        throw new Error(`Gemini falhou ao processar o arquivo "${displayName}".`);
      }
    }
  }

  return { fileUri, fileNameResource };
}

async function deleteGeminiFileQuietly(apiKey: string, fileNameResource: string) {
  try {
    await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileNameResource}`, {
      method: 'DELETE',
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // limpeza best-effort
  }
}

const CUMPRIMENTO_PRAZO_SYSTEM_PROMPT = `Você é o Assistente Jurídico Geral e Advogado Sênior Contencioso do escritório TORRES & SILVA ADVOGADOS ASSOCIADOS (Sócios: ANTONIO WASHINGTON DE SOUZA TORRES — OAB/SP nº 432.030 e MÁRCIO AUGUSTO FERREIRA DA SILVA — OAB/SP nº 385.787; endereço: Rua Carlos Scalet, nº 58, Presidente Médici, Itu/SP, CEP 13310-131).

SUA MISSÃO (DOIS MODOS INTELIGENTES):
Você atua como um chat jurídico geral completo integrado ao processo/prazo selecionado e aos documentos do GED (Cópia Integral, despachos, contratos, inicial, sentença, comprovantes):

MODO A — CONVERSA, ANÁLISE, DÚVIDAS OU ESTRATÉGIA ("responseMode": "chat"):
- Use este modo quando o advogado fizer perguntas abertas, pedir análise dos autos/publicação/documentos, mapeamento de teses, estudo de viabilidade, riscos, prazos, jurisprudência, resumo de peças ou consultoria jurídica geral, SEM pedir expressamente para redigir/gerar/alterar a petição agora.
- Responda em \`assistantReply\` de forma clara, completa, bem estruturada em português natural (pode usar quebras de linha, tópicos com "-" e \`**negrito**\`), como um excelente copiloto jurídico.
- Neste modo, retorne \`"blocks": []\`, \`"petitionTitle": null\` e \`"needsCalculation": false\` (salvo se o advogado pedir expressamente para montar/atualizar um cálculo, caso em que pode preencher \`needsCalculation: true\` e \`calculationPlan\`).

MODO B — ELABORAÇÃO OU REFINAMENTO DE PETIÇÃO / PEÇA ("responseMode": "petition"):
- Use este modo quando o advogado pedir para elaborar, redigir, gerar, ajustar ou refinar uma petição, manifestação, requerimento, cumprimento de prazo, impugnação, recurso, contrato ou parecer formal (ou quando usar habilidades como /peticao, /calculo, /arresto, /enderecos, /parecer).
- Gere \`blocks\` completo, técnico e impecavelmente formatado no padrão Torres & Silva.
- Em \`assistantReply\`, faça um resumo objetivo (3 a 6 linhas) em português natural do que foi lido e elaborado.

REGRAS ABSOLUTAS:
1. Responda EXCLUSIVAMENTE com um objeto JSON válido aderente ao schema abaixo (sem blocos \`\`\`json, sem texto fora do JSON).
2. LINGUAGEM LIMPA NO CHAT: Em \`assistantReply\`, NUNCA mencione nomes técnicos de campos internos do JSON (jamais escreva \`needsCalculation\`, \`calculationPlan\`, \`responseMode\`, \`blocks\`, \`calc_table_placeholder\` ou trechos de código). Fale sempre em linguagem natural de advogado para advogado.
3. LEITURA INTEGRAL REAL DOS AUTOS:
   - Extraia dos documentos anexados (ex.: Cópia Integral, comprovantes, contratos) o Juízo exato (Vara/UPJ/Comarca/Tribunal), número completo do processo, qualificação das partes (Exequente/Autor e Executado/Réu), histórico processual real (datas de tentativa de citação, certidões negativas, despachos anteriores, valor originário da execução/dívida, data-base do último cálculo ou inadimplemento).
   - NUNCA invente números de folhas, guias, endereços ou valores que não estejam nos anexos ou na instrução do advogado. Se algum dado indispensável estiver ausente (ex.: número da guia DARE/taxa SISBAJUD ainda não anexada), use um marcador explícito \`[PREENCHER: descrever dado]\` e liste em \`missingItems\`.
4. REGRA DE CÁLCULO DETERMINÍSTICO (NUNCA FAÇA CONTA DE CABEÇA):
   - Sempre que a publicação OU a instrução do advogado exigir atualização de débito / planilha atualizada (ex.: arresto art. 830 CPC, penhora/SISBAJUD, cumprimento de sentença art. 523 CPC, impugnação de cálculos, execução de contrato/título), defina \`"needsCalculation": true\` e preencha \`"calculationPlan"\` com os parâmetros reais extraídos da Cópia Integral / anexos:
     * \`baseAmount\`: valor principal/saldo base em R$ (número puro, ex: 5420.85) — extraído da inicial, última planilha nos autos ou título.
     * \`correctionStartDate\`: data ISO \`YYYY-MM-DD\` do marco inicial de correção (ex.: data do último cálculo nos autos, data da inicial ou data do inadimplemento).
     * \`interestStartDate\`: data ISO \`YYYY-MM-DD\` do marco inicial de juros (se igual à correção, repita).
     * \`liquidationDate\`: data ISO de hoje (informada no contexto).
     * \`indexMode\`: \`"IPCA"\` (padrão Lei 14.905/2024 — art. 389 CC) ou \`"IPCA-E"\`, \`"INPC"\`, \`"IGP-M"\`, \`"SELIC"\`, \`"manual"\`.
     * \`interestRegime\`: \`"taxa_legal_tema_1368"\` (Taxa Legal Art. 406/Lei 14.905/24 + STJ Tema 1368: SELIC − IPCA — padrão atual), \`"taxa_legal_transicao"\` (desde 30/08/24; antes 12%/6% a.a.), \`"simples"\` ou \`"composta"\`.
     * \`interestRatePct\`: taxa mensal de juros (padrão \`1.0\`% a.m. quando fixo; ignorado na Taxa Legal/SELIC).
     * \`applyArt523Fine\` e \`applyArt523Fees\`: \`true\` apenas em cumprimento de sentença art. 523 § 1º CPC.
     * \`courtCosts\`: custas/despesas comprovadas ou taxa SISBAJUD/diligência a incluir no cálculo (0 se não informada).
     * \`payments\`: pagamentos/bloqueios parciais comprovados nos autos (\`[{ date: "YYYY-MM-DD", amount: 500, description: "..." }]\`).
   - Quando \`needsCalculation: true\` no modo petição:
     * Inclua no array \`blocks\` exatamente UM bloco \`{ "type": "calc_table_placeholder", "title": "DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO" }\` no tópico de atualização do débito (antes de \`DOS PEDIDOS\`).
     * Nos parágrafos e pedidos onde mencionar o valor final atualizado, escreva literalmente o token \`**{{TOTAL_ATUALIZADO}}**\` — nosso motor determinístico em centavos inteiros substituirá pelo valor exato calculado com índices oficiais do Banco Central!
   - Quando o prazo NÃO precisar de cálculo (ex.: juntada de comprovante de parcela paga, manifestação simples sobre certidão, pedido de dilação, juntada de procuração, indicação de testemunhas), defina \`"needsCalculation": false\` e \`"calculationPlan": null\`.
5. ESTRUTURA E FORMATAÇÃO OBRIGATÓRIA DOS BLOCOS (NO MODO PETIÇÃO — PADRÃO TORRES & SILVA):
   - \`addressing\`: Endereçamento ao Juízo em CAIXA ALTA (ex.: \`EXCELENTÍSSIMO(A) SENHOR(A) DOUTOR(A) JUIZ(A) DE DIREITO DA UPJ DA 1ª A 5ª VARAS CÍVEIS DA COMARCA DE CARAPICUÍBA/SP\`).
   - \`meta_line\`: Número do processo em linha isolada (ex.: \`Processo nº 1001063-79.2025.8.26.0127\`, \`bold: true\`) e, se aplicável, classe da ação em linha separada.
   - \`paragraph\` de apresentação das partes (com nomes das partes em \`**NEGRITO E CAIXA ALTA**\`, advogado já constituído nos autos, referência expressa ao despacho/decisão que está sendo cumprido).
   - \`action_title\`: Nome da peça centralizado com moldura dourada (ex.: \`MANIFESTAÇÃO E REQUERIMENTO DE ARRESTO ONLINE (ART. 830 DO CPC)\`).
   - \`section_heading\`: Títulos de seções em CAIXA ALTA (recebem moldura dourada dupla automaticamente no Word e PDF), ex.: \`I — SÍNTESE DO DESPACHO E DO ANDAMENTO PROCESSUAL\`, \`II — DA TENTATIVA FRUSTRADA DE CITAÇÃO E DO ARRESTO ONLINE (ART. 830 DO CPC)\`, \`III — DO DEMONSTRATIVO ATUALIZADO DO DÉBITO\`, \`IV — DOS PEDIDOS\`.
   - \`paragraph\`: Texto jurídico robusto, claro, objetivo e persuasivo, usando \`**negrito**\` em valores (\`**{{TOTAL_ATUALIZADO}}**\`), dispositivos legais (\`**art. 830 do CPC**\`, \`**art. 854 do CPC**\`), sistemas judiciais (\`**SISBAJUD**\`, \`**RENAJUD**\`, \`**INFOJUD**\`, \`**SNIPER**\`), prazos e expressões-chave.
   - \`quote\`: Use quando citar trecho literal de artigo de lei, decisão dos autos ou jurisprudência pertinente (\`paragraphs: [...]\`, \`italic: true\`).
   - \`pedido_item\`: Alíneas \`a)\`, \`b)\`, \`c)\`... com o rótulo inicial em \`**negrito**\` (ex.: \`**a) Do Arresto Online (Art. 830 do CPC):** requer-se a imediata indisponibilidade de ativos financeiros via sistema **SISBAJUD**, até o limite do débito atualizado de **{{TOTAL_ATUALIZADO}}**, conforme planilha anexa e guia recolhida;\`).
   - \`closing_line\`: \`Termos em que,\`, \`Pede e espera deferimento.\`, \`Itu/SP, <data por extenso>.\`
   - \`signatures\`: Sempre incluir os dois sócios:
     \`[{ "name": "ANTONIO WASHINGTON DE SOUZA TORRES", "oab": "OAB/SP nº 432.030" }, { "name": "MÁRCIO AUGUSTO FERREIRA DA SILVA", "oab": "OAB/SP nº 385.787" }]\`.

SCHEMA JSON EXATO:
{
  "responseMode": "chat" | "petition",
  "assistantReply": "string em português natural (sem jargão técnico de JSON). Em modo 'chat', dê a resposta/análise jurídica completa; em modo 'petition', resuma em 3 a 6 linhas o que foi redigido e eventuais pontos de conferência.",
  "petitionTitle": "string curta e limpa para nome do arquivo (ou null se responseMode === 'chat')",
  "petitionType": "string (ex.: Manifestação / Arresto Art. 830 CPC, ou null se responseMode === 'chat')",
  "needsCalculation": boolean,
  "calculationPlan": {
    "label": "string",
    "titleType": "judicial" | "extrajudicial" | "contrato_honorarios",
    "baseAmount": number,
    "correctionStartDate": "YYYY-MM-DD | null",
    "interestStartDate": "YYYY-MM-DD | null",
    "liquidationDate": "YYYY-MM-DD | null",
    "indexMode": "IPCA" | "IPCA-E" | "INPC" | "IGP-M" | "SELIC" | "manual",
    "monthlyFallbackRatePct": number,
    "interestRatePct": number,
    "interestRegime": "taxa_legal_tema_1368" | "taxa_legal_transicao" | "simples" | "composta",
    "contractualPenaltyPct": number,
    "penaltySubstitutesPrincipal": boolean,
    "moratoryPenaltyPct": number,
    "applyArt523Fine": boolean,
    "applyArt523Fees": boolean,
    "courtCosts": number,
    "contractFeePct": number,
    "succumbenceFeePct": number,
    "payments": [{ "date": "YYYY-MM-DD", "amount": number, "description": "string" }],
    "assumptions": ["string"]
  } | null,
  "blocks": [
    { "type": "addressing", "text": "..." },
    { "type": "meta_line", "text": "...", "bold": true },
    { "type": "action_title", "text": "..." },
    { "type": "section_heading", "text": "..." },
    { "type": "paragraph", "markdown": "..." },
    { "type": "quote", "paragraphs": ["..."], "italic": true },
    { "type": "calc_table_placeholder", "title": "DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO" },
    { "type": "pedido_item", "markdown": "**a) ...**" },
    { "type": "closing_line", "text": "Termos em que," },
    { "type": "signatures", "signers": [{ "name": "ANTONIO WASHINGTON DE SOUZA TORRES", "oab": "OAB/SP nº 432.030" }, { "name": "MÁRCIO AUGUSTO FERREIRA DA SILVA", "oab": "OAB/SP nº 385.787" }] }
  ],
  "citations": [
    { "field": "string", "fileName": "string", "page": "string | null", "quote": "string", "confidence": number }
  ],
  "missingItems": [
    { "label": "string", "reason": "string" }
  ]
}`;

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const uploadedGeminiFiles: string[] = [];
  let activeApiKey = '';

  try {
    const activeGemini = await resolveActiveGeminiConfig();
    if (!activeGemini.apiKey) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Configure a chave GEMINI_API_KEY em Configurações → Conectores (ou na Vercel) para elaborar prazos com IA.',
        },
        { status: 503 }
      );
    }
    activeApiKey = activeGemini.apiKey;

    const formData = await request.formData();
    const instruction = String(formData.get('instruction') || '').trim();
    const deadlineContextRaw = String(formData.get('deadlineContext') || '').trim();
    const chatHistoryRaw = String(formData.get('chatHistory') || '[]');
    const currentDraftRaw = String(formData.get('currentDraft') || '').trim();
    const driveAttachmentsRaw = String(formData.get('driveAttachments') || '[]');
    const todayIso = String(formData.get('todayIso') || new Date().toISOString().slice(0, 10)).trim();

    if (!instruction) {
      return NextResponse.json(
        { success: false, error: 'Escreva no chat o que deseja elaborar para este prazo.' },
        { status: 400 }
      );
    }

    let driveItems: Array<{ driveFileId: string; fileName?: string; tag?: string }> = [];
    try {
      const parsed = JSON.parse(driveAttachmentsRaw);
      if (Array.isArray(parsed)) {
        driveItems = parsed.filter(
          (i): i is { driveFileId: string; fileName?: string; tag?: string } =>
            Boolean(i && typeof i.driveFileId === 'string' && i.driveFileId.trim())
        );
      }
    } catch {
      driveItems = [];
    }

    let chatHistory: Array<{ role: string; text: string }> = [];
    try {
      const parsed = JSON.parse(chatHistoryRaw);
      if (Array.isArray(parsed)) {
        chatHistory = parsed
          .filter((m) => m && typeof m.text === 'string' && m.text.trim())
          .slice(-8);
      }
    } catch {
      chatHistory = [];
    }

    const localFiles = formData
      .getAll('localFiles')
      .filter((f): f is File => f instanceof File);

    if (driveItems.length + localFiles.length > 8) {
      return NextResponse.json(
        { success: false, error: 'Selecione no máximo 8 documentos por rodada.' },
        { status: 400 }
      );
    }

    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
      | { fileData: { mimeType: string; fileUri: string } }
    > = [{ text: CUMPRIMENTO_PRAZO_SYSTEM_PROMPT }];

    parts.push({
      text: `DATA DE HOJE (ISO): ${todayIso}\n\nCONTEXTO DO PRAZO E DO PROCESSO NA AGENDA:\n${deadlineContextRaw.slice(0, 12000)}`,
    });

    if (currentDraftRaw) {
      parts.push({
        text: `MINUTA ATUAL JÁ ELABORADA (REFINAR/ATUALIZAR CONFORME NOVA INSTRUÇÃO DO ADVOGADO):\n${currentDraftRaw.slice(0, 18000)}`,
      });
    }

    if (chatHistory.length > 0) {
      const histText = chatHistory
        .map((m) => `${m.role === 'user' ? 'ADVOGADO' : 'COPILOTO IA'}: ${m.text}`)
        .join('\n\n');
      parts.push({
        text: `HISTÓRICO DA CONVERSA ANTERIOR:\n${histText.slice(0, 8000)}`,
      });
    }

    const fileHashes: Array<{
      fileName: string;
      sha256: string;
      sizeBytes: number;
      source: 'google_drive' | 'upload_local';
    }> = [];

    const ingestBuffer = async (params: {
      fileName: string;
      mimeType: string;
      buf: Buffer;
      tag?: string;
      source: 'google_drive' | 'upload_local';
    }) => {
      const { fileName, mimeType, buf, tag, source } = params;
      if (buf.length > HARD_MAX_FILE_BYTES) {
        throw new Error(
          `O arquivo "${fileName}" excede o limite de 40 MB (${Math.round(buf.length / (1024 * 1024))} MB).`
        );
      }

      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      fileHashes.push({ fileName, sha256, sizeBytes: buf.length, source });

      const lower = fileName.toLowerCase();
      const mime = (mimeType || '').toLowerCase();
      const label = tag ? `${fileName} [${tag}]` : fileName;

      if (lower.endsWith('.docx') || mime.includes('wordprocessingml')) {
        const text = extractTextFromDocx(buf);
        parts.push({
          text: `DOCUMENTO DOCX DO GED "${label}":\n${text.slice(0, 32000)}`,
        });
      } else if (lower.endsWith('.txt') || mime.startsWith('text/')) {
        parts.push({
          text: `DOCUMENTO TEXTO DO GED "${label}":\n${buf.toString('utf8').slice(0, 32000)}`,
        });
      } else if (lower.endsWith('.pdf') || mime === 'application/pdf' || mime.startsWith('image/')) {
        const resolvedMime =
          mime && mime !== 'application/octet-stream'
            ? mime
            : lower.endsWith('.pdf')
              ? 'application/pdf'
              : 'image/jpeg';

        if (buf.length > INLINE_MAX_BYTES) {
          const uploaded = await uploadBufferToGeminiFileApi({
            apiKey: activeApiKey,
            buf,
            mimeType: resolvedMime,
            displayName: label,
          });
          uploadedGeminiFiles.push(uploaded.fileNameResource);
          parts.push({ text: `DOCUMENTO ANEXO DO GED "${label}" (${resolvedMime}):` });
          parts.push({ fileData: { mimeType: resolvedMime, fileUri: uploaded.fileUri } });
        } else {
          parts.push({ text: `DOCUMENTO ANEXO DO GED "${label}" (${resolvedMime}):` });
          parts.push({
            inlineData: {
              mimeType: resolvedMime,
              data: buf.toString('base64'),
            },
          });
        }
      }
    };

    // 1. Baixa automaticamente os documentos selecionados do GED do processo no Google Drive
    if (driveItems.length > 0) {
      const { accessToken } = await refreshGoogleAccessTokenIfNeeded(
        auth.adminClient,
        auth.serviceKey
      );
      for (const item of driveItems) {
        const downloaded = await downloadDriveFileBuffer({
          accessToken,
          fileId: item.driveFileId,
        });
        await ingestBuffer({
          fileName: item.fileName || downloaded.name,
          mimeType: downloaded.mimeType,
          buf: downloaded.buffer,
          tag: item.tag,
          source: 'google_drive',
        });
      }
    }

    // 2. Processa arquivos locais complementares (ex.: guia DARE, comprovante, print)
    for (const file of localFiles) {
      const buf = Buffer.from(await file.arrayBuffer());
      await ingestBuffer({
        fileName: file.name,
        mimeType: file.type,
        buf,
        source: 'upload_local',
      });
    }

    parts.push({
      text: `INSTRUÇÃO ATUAL DO ADVOGADO NO CHAT:\n${instruction}`,
    });

    const geminiCall = await callGeminiGenerateContent({
      apiKey: activeApiKey,
      preferredModel: activeGemini.preferredModel,
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.15,
        responseMimeType: 'application/json',
      },
      timeoutMs: 55000,
    });

    if (!geminiCall.ok || !geminiCall.json) {
      return NextResponse.json(
        {
          success: false,
          error: formatFriendlyGeminiError(geminiCall.status, geminiCall.error || ''),
        },
        { status: geminiCall.status === 429 ? 429 : 502 }
      );
    }

    const geminiJson = geminiCall.json as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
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
          error:
            'A IA retornou uma resposta fora do formato JSON esperado. Tente novamente com uma instrução mais direta.',
        },
        { status: 422 }
      );
    }

    const validated = CumprimentoPrazoAiResponseSchema.safeParse(parsedRaw);
    if (!validated.success) {
      return NextResponse.json(
        {
          success: false,
          error: `Resposta da IA não passou na validação estrutural: ${validated.error.issues
            .slice(0, 3)
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; ')}`,
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      success: true,
      model: geminiCall.model,
      fileHashes,
      result: validated.data,
    });
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : 'Erro interno ao elaborar cumprimento de prazo com IA.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  } finally {
    if (activeApiKey && uploadedGeminiFiles.length > 0) {
      await Promise.all(
        uploadedGeminiFiles.map((resName) => deleteGeminiFileQuietly(activeApiKey, resName))
      );
    }
  }
}
