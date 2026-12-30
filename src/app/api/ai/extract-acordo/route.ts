import { NextResponse } from 'next/server';
import zlib from 'zlib';
import { formatCnjMask } from '@/lib/djenUtils';
import {
  callGeminiGenerateContent,
  formatFriendlyGeminiError,
  resolveActiveGeminiConfig,
} from '@/lib/connectorsServer';

export const runtime = 'nodejs';

export interface ExtractedAgreementInstallment {
  label: string;
  due_date: string; // YYYY-MM-DD
  amount: string;   // ex: "R$ 2.000,00"
}

export interface ExtractedAgreementData {
  process_number: string | null;
  author: string | null;
  defendant: string | null;
  beneficiary: string | null;
  payment_info: string | null;
  penalty_clause: string | null;
  total_amount: string | null;
  summary: string | null;
  installments: ExtractedAgreementInstallment[];
}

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

function cleanStr(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const t = val.trim();
  if (!t || /^(null|undefined|n\/a|não informado|nao informado)$/i.test(t)) return null;
  return t;
}

function normalizeIsoDate(val: unknown): string {
  const s = cleanStr(val);
  if (!s) return '';
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return '';
}

function normalizeMoneyLabel(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
  }
  const s = cleanStr(val);
  if (!s) return '';
  if (/^R\$\s*\d/i.test(s)) return s;
  const num = Number.parseFloat(s.replace(/[^\d.,]/g, '').replace(/\.(?=\d{3})/g, '').replace(',', '.'));
  if (Number.isFinite(num) && num > 0) {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(num);
  }
  return s;
}

const PROMPT_EXTRACT_ACORDO = `Você é um assistente jurídico sênior especialista em atas de audiência, termos de acordo judicial (Trabalhista TRT/TST e Cível) e sentenças homologatórias de acordo no Brasil.

Analise o documento enviado (PDF, imagem/print de ata ou texto) e extraia TODOS os dados do acordo de pagamento.

REGRAS CRÍTICAS:
1. Responda EXCLUSIVAMENTE com um objeto JSON válido (sem markdown, sem comentários, sem texto fora do JSON).
2. NUNCA invente dados ausentes. Se um campo não constar no documento, retorne null.
3. CRONOGRAMA DE PARCELAS ("installments"):
   - Liste TODAS as parcelas do acordo no array "installments" em ordem cronológica!
   - Se a ata disser por exemplo "em 5 parcelas mensais e sucessivas de R$ 2.000,00, vencendo a primeira em 02/01/2027 e as demais no mesmo dia dos meses subsequentes", EXPANDA explicitamente as 5 parcelas no array:
     * 1/5 -> 2027-01-02 -> R$ 2.000,00
     * 2/5 -> 2027-02-02 -> R$ 2.000,00
     * 3/5 -> 2027-03-02 -> R$ 2.000,00
     * 4/5 -> 2027-04-02 -> R$ 2.000,00
     * 5/5 -> 2027-05-02 -> R$ 2.000,00
   - Se houver entrada + parcelas com valores diferentes, liste cada uma com sua data exata e valor exato (ex: "Entrada (1/6)", "2/6", ...).
   - Se for parcela única, retorne 1 item com label "Parcela única".
   - Limite máximo de 60 parcelas.
   - Todas as datas em "due_date" devem estar no formato ISO "YYYY-MM-DD".
   - Todos os valores em "amount" formatados como "R$ 2.000,00".
4. DADOS BANCÁRIOS / PIX ("payment_info"):
   - Extraia de forma completa e pronta para o cliente pagar (ex.: "Pix CPF 123.456.789-00 — Titular: Dr. Fulano / Banco Itaú Ag 0001 CC 12345-6").
5. BENEFICIÁRIO ("beneficiary"):
   - Nome do reclamante/credor/favorecido do pagamento (e advogado se o pagamento for em conta do patrono, ex.: "Ellen Larissa (conta do advogado Dr. ...)").
6. MULTA POR ATRASO ("penalty_clause"):
   - Se houver cláusula penal de atraso (ex.: "Multa de 50% em caso de inadimplemento"), informe em uma frase curta.

Retorne EXATAMENTE este schema JSON:
{
  "process_number": "string CNJ formato NNNNNNN-DD.AAAA.J.TR.OOOO ou null",
  "author": "string nome do autor/reclamante ou null",
  "defendant": "string nome do réu/reclamada ou null",
  "beneficiary": "string nome do beneficiário/favorecido do acordo ou null",
  "payment_info": "string chave Pix ou dados bancários completos para pagamento ou null",
  "penalty_clause": "string curta sobre multa/juros em caso de atraso ou null",
  "total_amount": "string ex: R$ 10.000,00 ou null",
  "summary": "string curta (1 a 2 frases) resumindo o acordo homologado",
  "installments": [
    {
      "label": "1/5",
      "due_date": "YYYY-MM-DD",
      "amount": "R$ 2.000,00"
    }
  ]
}`;

export async function POST(request: Request) {
  try {
    const activeGemini = await resolveActiveGeminiConfig();
    if (!activeGemini.apiKey) {
      return NextResponse.json(
        {
          success: false,
          needsApiKey: true,
          error:
            'A chave GEMINI_API_KEY não está configurada. Configure em Configurações → Conectores para ler atas com IA.',
        },
        { status: 503 }
      );
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json(
        { success: false, error: 'Nenhum arquivo recebido. Envie um PDF, DOCX ou print da Ata de Audiência.' },
        { status: 400 }
      );
    }

    if (file.size > 12 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Arquivo acima de 12 MB. Envie apenas as páginas do acordo ou um print.' },
        { status: 400 }
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const lowerName = (file.name || '').toLowerCase();
    const rawMime = (file.type || '').toLowerCase();

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      { text: PROMPT_EXTRACT_ACORDO },
    ];

    if (lowerName.endsWith('.docx') || rawMime.includes('wordprocessingml')) {
      const text = extractTextFromDocxBuffer(buf);
      if (!text) {
        return NextResponse.json(
          { success: false, error: 'Não foi possível extrair texto deste arquivo DOCX.' },
          { status: 400 }
        );
      }
      parts.push({ text: `CONTEÚDO DA ATA / ACORDO:\n${text.slice(0, 60000)}` });
    } else if (lowerName.endsWith('.txt') || rawMime.startsWith('text/')) {
      parts.push({ text: `CONTEÚDO DA ATA / ACORDO:\n${buf.toString('utf8').slice(0, 60000)}` });
    } else if (
      lowerName.endsWith('.pdf') ||
      rawMime === 'application/pdf' ||
      rawMime.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif)$/i.test(lowerName)
    ) {
      const mimeType =
        rawMime ||
        (lowerName.endsWith('.pdf')
          ? 'application/pdf'
          : lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')
            ? 'image/jpeg'
            : lowerName.endsWith('.webp')
              ? 'image/webp'
              : 'image/png');
      parts.push({ inlineData: { mimeType, data: buf.toString('base64') } });
    } else {
      return NextResponse.json(
        { success: false, error: 'Formato não suportado. Envie PDF, PNG, JPG, WEBP ou DOCX.' },
        { status: 400 }
      );
    }

    const geminiAttempt = await callGeminiGenerateContent({
      apiKey: activeGemini.apiKey,
      preferredModel: activeGemini.preferredModel,
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.05,
        responseMimeType: 'application/json',
      },
      timeoutMs: 45000,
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

    const geminiJson = geminiAttempt.json as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawOut = String(geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '')
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawOut) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: 'Não foi possível interpretar o retorno da IA para esta ata. Tente um print mais nítido ou o PDF original.',
        },
        { status: 422 }
      );
    }

    const rawCnj = cleanStr(parsed.process_number);
    const cnjDigits = rawCnj ? rawCnj.replace(/\D/g, '') : '';
    const processNumber = cnjDigits.length === 20 ? formatCnjMask(cnjDigits) : rawCnj;

    const rawInstallments = Array.isArray(parsed.installments) ? parsed.installments : [];
    const installments: ExtractedAgreementInstallment[] = rawInstallments
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .map((it, idx) => ({
        label: cleanStr(it.label) || `${idx + 1}/${rawInstallments.length}`,
        due_date: normalizeIsoDate(it.due_date),
        amount: normalizeMoneyLabel(it.amount),
      }))
      .filter((it) => it.due_date || it.amount)
      .slice(0, 60);

    const data: ExtractedAgreementData = {
      process_number: processNumber,
      author: cleanStr(parsed.author),
      defendant: cleanStr(parsed.defendant),
      beneficiary: cleanStr(parsed.beneficiary) || cleanStr(parsed.author),
      payment_info: cleanStr(parsed.payment_info),
      penalty_clause: cleanStr(parsed.penalty_clause),
      total_amount: normalizeMoneyLabel(parsed.total_amount) || null,
      summary: cleanStr(parsed.summary),
      installments,
    };

    return NextResponse.json({
      success: true,
      model: geminiAttempt.model,
      data,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao ler a ata de acordo.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
