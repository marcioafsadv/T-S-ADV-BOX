import crypto from 'crypto';
import zlib from 'zlib';
import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  callGeminiGenerateContent,
  resolveActiveGeminiConfig,
} from '@/lib/connectorsServer';
import {
  downloadDriveFileBuffer,
  refreshGoogleAccessTokenIfNeeded,
} from '@/lib/googleDriveServer';
import { ExecucaoExtractionSchema } from '@/lib/peticoes/execucaoExtrajudicial';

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

const EXECUCAO_EXTRACTION_PROMPT = `Você é um advogado sênior especialista em Execução de Título Extrajudicial (Contrato de Honorários Advocatícios — Art. 784, XII, CPC c/c Art. 24 da Lei 8.906/94 e Lei 9.099/95) do escritório Torres & Silva Advogados Associados.

SUA MISSÃO:
Ler integralmente TODOS os documentos anexados (ex.: Petição Inicial da Reclamação Trabalhista, Ata de Audiência/Sentença de Arquivamento, Contrato de Honorários Advocatícios, Procuração, Conversas WhatsApp e contexto da pasta) e extrair em JSON ESTRITO todos os campos necessários para preencher automaticamente a petição de Execução de Título Extrajudicial.

REGRAS ABSOLUTAS (NUNCA INVENTE DADOS AUSENTES):
1. Responda EXCLUSIVAMENTE com um objeto JSON válido aderente ao schema abaixo (sem markdown, sem explicações fora do JSON).
2. Se algum dado NÃO constar nos documentos (ex.: RG ou filiação), retorne null naquele campo e inclua o campo em "missingFields" para que o advogado revise antes de protocolar.
3. FORO COMPETENTE (Art. 4º, I, Lei 9.099/95 — Domicílio do Réu/Executado):
   - "comarcaForo" e "ufForo" devem ser extraídos da CIDADE e UF do ENDEREÇO RESIDENCIAL DO EXECUTADO (ex.: se reside em "Buritis/MG", comarcaForo = "Buritis", ufForo = "MG"). NÃO confunda com a comarca do TRT da reclamação trabalhista!
4. QUALIFICAÇÃO DO EXECUTADO:
   - Busque nome completo, gênero ("M" ou "F"), estado civil, profissão, data de nascimento (DD/MM/AAAA), RG, órgão emissor, CPF, filiação e endereço completo (com bairro, cidade/UF e CEP) na Petição Inicial trabalhista, na Procuração, no Contrato de Honorários ou nas notas da pasta.
5. RECLAMAÇÃO TRABALHISTA ORIGINÁRIA & INADIMPLEMENTO:
   - "numeroProcessoOrigem": número CNJ completo da ação trabalhista (ex.: "0011275-32.2026.5.03.0096").
   - "varaTrabalhoOrigem": nome da Vara do Trabalho (ex.: "Vara do Trabalho de Unaí").
   - "comarcaTrabalhoOrigem": cidade/UF da Vara do Trabalho (ex.: "Unaí/MG").
   - "nomeReclamadaOrigem": nome da(s) parte(s) reclamada(s) na ação trabalhista.
   - "dataAssinaturaContrato": data em que o Contrato de Honorários foi assinado (DD/MM/AAAA).
   - "motivoInadimplemento":
     * "ausencia_audiencia" se a ata/sentença arquivou por ausência injustificada do reclamante (art. 844 CLT) -> percentualMultaContratual normalmente 15.
     * "destituicao" se houve revogação/destituição unilateral dos advogados -> percentualMultaContratual normalmente 30.
     * "desistencia" se houve desistência expressa -> percentualMultaContratual normalmente 15.
   - "dataAudienciaOuEventoIso": data EXATA da audiência de arquivamento ou evento do inadimplemento no formato ISO "YYYY-MM-DD" (será o marco inicial da correção monetária e juros!).
   - "valorCausaOriginal": número puro em reais (ex.: 59769.54) do valor atribuído à causa na Petição Inicial trabalhista ou mencionado na Ata de Audiência.
6. CITAÇÕES: para os campos críticos (valorCausaOriginal, percentualMultaContratual, dataAudienciaOuEventoIso, numeroProcessoOrigem, executadoEndereco, executadoCpf), inclua uma entrada em "citations" com o nome exato do arquivo ("fileName"), página/cláusula ("page"), trecho curto literal ("quote") e "confidence" (0 a 1).

SCHEMA JSON EXATO:
{
  "assistantSummary": "string curta em português (2 a 4 frases) resumindo o caso, o motivo do arquivamento/inadimplemento, o valor da causa e a multa identificada",
  "comarcaForo": "string | null",
  "ufForo": "string (2 letras, ex: SP, MG) | null",
  "executadoNome": "string | null",
  "executadoGenero": "M" | "F" | null,
  "executadoEstadoCivil": "string | null",
  "executadoProfissao": "string | null",
  "executadoDataNascimento": "DD/MM/AAAA | null",
  "executadoRg": "string | null",
  "executadoOrgaoRg": "string | null",
  "executadoCpf": "string | null",
  "executadoFiliacao": "string | null",
  "executadoEndereco": "string | null",
  "dataAssinaturaContrato": "DD/MM/AAAA | null",
  "numeroProcessoOrigem": "string | null",
  "varaTrabalhoOrigem": "string | null",
  "comarcaTrabalhoOrigem": "string | null",
  "nomeReclamadaOrigem": "string | null",
  "percentualHonorariosExito": number | null,
  "percentualMultaContratual": number | null,
  "motivoInadimplemento": "ausencia_audiencia" | "desistencia" | "destituicao" | "outro" | null,
  "resumoFaticoInadimplemento": "string curta descrevendo o ocorrido na ata/processo (sem iniciar com maiúscula se for continuar após vírgula, ou frase limpa) | null",
  "dataAudienciaOuEventoIso": "YYYY-MM-DD | null",
  "valorCausaOriginal": number | null,
  "clausulaPenalTexto": "string | null",
  "citations": [
    {
      "field": "string",
      "fileName": "string",
      "page": "string | null",
      "quote": "string",
      "confidence": number
    }
  ],
  "missingFields": [
    {
      "field": "string",
      "label": "string",
      "reason": "string"
    }
  ]
}`;

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const activeGemini = await resolveActiveGeminiConfig();
    if (!activeGemini.apiKey) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Configure a chave GEMINI_API_KEY em Configurações → Conectores (ou na Vercel) para leitura multimodal dos documentos da pasta.',
        },
        { status: 503 }
      );
    }

    const formData = await request.formData();
    const driveAttachmentsRaw = String(formData.get('driveAttachments') || '[]');
    const caseContextRaw = String(formData.get('caseContext') || '').trim();
    const extraInstruction = String(formData.get('extraInstruction') || '').trim();

    let driveItems: Array<{ driveFileId: string; fileName?: string; slot?: string }> = [];
    try {
      const parsed = JSON.parse(driveAttachmentsRaw);
      if (Array.isArray(parsed)) {
        driveItems = parsed.filter(
          (i): i is { driveFileId: string; fileName?: string; slot?: string } =>
            Boolean(i && typeof i.driveFileId === 'string' && i.driveFileId.trim())
        );
      }
    } catch {
      driveItems = [];
    }

    const localFiles = formData
      .getAll('localFiles')
      .filter((f): f is File => f instanceof File);

    if (driveItems.length === 0 && localFiles.length === 0 && !caseContextRaw) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Selecione ao menos um arquivo da pasta do Google Drive (ou anexe um PDF/DOCX local) para gerar a petição.',
        },
        { status: 400 }
      );
    }

    if (driveItems.length + localFiles.length > 8) {
      return NextResponse.json(
        { success: false, error: 'Selecione no máximo 8 documentos por geração.' },
        { status: 400 }
      );
    }

    const binaryParts: Array<{
      fileName: string;
      mimeType: string;
      data: string;
      sha256: string;
      sizeBytes: number;
      source: 'google_drive' | 'upload_local';
    }> = [];
    const textDocs: Array<{
      fileName: string;
      text: string;
      sha256: string;
      sizeBytes: number;
      source: 'google_drive' | 'upload_local';
    }> = [];

    const pushBuffer = (params: {
      fileName: string;
      mimeType: string;
      buf: Buffer;
      source: 'google_drive' | 'upload_local';
    }) => {
      const { fileName, mimeType, buf, source } = params;
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      const lower = fileName.toLowerCase();
      const mime = (mimeType || '').toLowerCase();

      if (lower.endsWith('.docx') || mime.includes('wordprocessingml')) {
        textDocs.push({
          fileName,
          text: extractTextFromDocx(buf),
          sha256,
          sizeBytes: buf.length,
          source,
        });
      } else if (lower.endsWith('.txt') || mime.startsWith('text/')) {
        textDocs.push({
          fileName,
          text: buf.toString('utf8'),
          sha256,
          sizeBytes: buf.length,
          source,
        });
      } else if (lower.endsWith('.pdf') || mime === 'application/pdf' || mime.startsWith('image/')) {
        binaryParts.push({
          fileName,
          mimeType: mime || (lower.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
          data: buf.toString('base64'),
          sha256,
          sizeBytes: buf.length,
          source,
        });
      }
    };

    // 1. Baixa os arquivos selecionados direto do Google Drive do escritório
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
        pushBuffer({
          fileName: item.fileName || downloaded.name,
          mimeType: downloaded.mimeType,
          buf: downloaded.buffer,
          source: 'google_drive',
        });
      }
    }

    // 2. Processa eventuais arquivos locais complementares
    for (const file of localFiles) {
      if (file.size > 15 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: `O arquivo "${file.name}" excede 15 MB.` },
          { status: 400 }
        );
      }
      const buf = Buffer.from(await file.arrayBuffer());
      pushBuffer({
        fileName: file.name,
        mimeType: file.type,
        buf,
        source: 'upload_local',
      });
    }

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      { text: EXECUCAO_EXTRACTION_PROMPT },
    ];

    if (caseContextRaw) {
      parts.push({
        text: `METADADOS JÁ CADASTRADOS NA PASTA "PROCESSOS A DISTRIBUIR":\n${caseContextRaw.slice(0, 8000)}`,
      });
    }

    if (extraInstruction) {
      parts.push({
        text: `INSTRUÇÃO COMPLEMENTAR DO ADVOGADO:\n${extraInstruction}`,
      });
    }

    for (const t of textDocs) {
      parts.push({
        text: `DOCUMENTO TEXTO/DOCX "${t.fileName}":\n${t.text.slice(0, 28000)}`,
      });
    }

    for (const b of binaryParts) {
      parts.push({ text: `DOCUMENTO ANEXO "${b.fileName}" (${b.mimeType}):` });
      parts.push({ inlineData: { mimeType: b.mimeType, data: b.data } });
    }

    const geminiCall = await callGeminiGenerateContent({
      apiKey: activeGemini.apiKey,
      preferredModel: activeGemini.preferredModel,
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.06,
        responseMimeType: 'application/json',
      },
      timeoutMs: 60000,
    });

    if (!geminiCall.ok || !geminiCall.json) {
      return NextResponse.json(
        {
          success: false,
          error: `Gemini retornou erro (${geminiCall.status} · ${geminiCall.model}): ${(geminiCall.error || '').slice(0, 220)}`,
        },
        { status: 502 }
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
            'A IA retornou uma resposta fora do padrão JSON esperado. Tente novamente ou selecione os 3 documentos principais (Ata, Contrato e Inicial).',
        },
        { status: 422 }
      );
    }

    const validated = ExecucaoExtractionSchema.safeParse(parsedRaw);
    if (!validated.success) {
      return NextResponse.json(
        {
          success: false,
          error: `Extração não passou na validação Zod: ${validated.error.issues
            .slice(0, 3)
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; ')}`,
        },
        { status: 422 }
      );
    }

    const fileHashes = [
      ...binaryParts.map((b) => ({
        fileName: b.fileName,
        sha256: b.sha256,
        sizeBytes: b.sizeBytes,
        source: b.source,
      })),
      ...textDocs.map((t) => ({
        fileName: t.fileName,
        sha256: t.sha256,
        sizeBytes: t.sizeBytes,
        source: t.source,
      })),
    ];

    return NextResponse.json({
      success: true,
      model: geminiCall.model,
      fileHashes,
      extracted: validated.data,
    });
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : 'Erro interno ao analisar documentos da execução.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
