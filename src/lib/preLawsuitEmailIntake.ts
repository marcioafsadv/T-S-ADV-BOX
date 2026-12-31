import zlib from 'zlib';
import type { PreLawsuitDocSlot } from './types';

export interface AuthorizedSenderPreset {
  name: string;
  email: string;
}

export const DEFAULT_COSTA_FONSECA_SENDERS: AuthorizedSenderPreset[] = [
  { name: 'Luana Ramires', email: 'luanaadvcostafonseca@gmail.com' },
  { name: 'Fabrício Alves Costa', email: 'fabricio.alvescosta05@gmail.com' },
  { name: 'Rosiene Lima', email: 'rosienelimaadvocacia@gmail.com' },
  { name: 'Caroline Sousa Moreira', email: 'carolineescritorioacf@gmail.com' },
];

export const EMAIL_INTAKE_SENDERS_STORAGE_KEY = 'ts_advbox_prelawsuit_email_senders_v1';

export interface ImapResolvedConfig {
  host: string;
  port: number;
  secure: boolean;
}

export function resolveImapConfigFromSmtp(smtp: {
  providerPreset?: string;
  host?: string;
}): ImapResolvedConfig {
  const host = (smtp.host || '').trim().toLowerCase();
  const preset = (smtp.providerPreset || '').toLowerCase();

  if (preset === 'uol_host' || host.includes('uhserver.com') || host.includes('uol.com.br')) {
    return { host: 'imap.uhserver.com', port: 993, secure: true };
  }
  if (preset === 'gmail' || host.includes('gmail.com')) {
    return { host: 'imap.gmail.com', port: 993, secure: true };
  }
  if (preset === 'outlook' || host.includes('office365.com') || host.includes('outlook.')) {
    return { host: 'outlook.office365.com', port: 993, secure: true };
  }
  if (host) {
    const guessed = host.replace(/^smtps?\./, 'imap.');
    return { host: guessed, port: 993, secure: true };
  }
  return { host: 'imap.uhserver.com', port: 993, secure: true };
}

export function normalizeTextLoose(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeDriveSegment(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesAuthorizedSender(params: {
  fromEmail: string;
  fromName?: string;
  subject?: string;
  bodySnippet?: string;
  authorizedEmails: string[];
  includeForwarded?: boolean;
}): {
  matched: boolean;
  matchedSenderEmail: string | null;
  viaForward: boolean;
} {
  const fromLower = (params.fromEmail || '').trim().toLowerCase();
  const normalizedList = params.authorizedEmails
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (normalizedList.length === 0) {
    return { matched: true, matchedSenderEmail: fromLower || null, viaForward: false };
  }

  // 1. Correspondência direta no cabeçalho From
  for (const allowed of normalizedList) {
    if (allowed.startsWith('@')) {
      if (fromLower.endsWith(allowed)) {
        return { matched: true, matchedSenderEmail: fromLower, viaForward: false };
      }
    } else if (fromLower === allowed) {
      return { matched: true, matchedSenderEmail: allowed, viaForward: false };
    }
  }

  // 2. E-mails encaminhados (Fwd: / ENC:) de outra caixa (ex.: marcio@ -> contato@)
  if (params.includeForwarded !== false) {
    const haystack = `${params.subject || ''}\n${params.bodySnippet || ''}`.toLowerCase();
    for (const allowed of normalizedList) {
      if (haystack.includes(allowed)) {
        return { matched: true, matchedSenderEmail: allowed, viaForward: true };
      }
    }

    // Também reconhece pelos nomes completos cadastrados dos 4 colaboradores quando encaminhado pelo Outlook
    const hayNorm = normalizeTextLoose(haystack);
    for (const preset of DEFAULT_COSTA_FONSECA_SENDERS) {
      if (
        normalizedList.includes(preset.email.toLowerCase()) &&
        hayNorm.includes(normalizeTextLoose(preset.name))
      ) {
        return { matched: true, matchedSenderEmail: preset.email.toLowerCase(), viaForward: true };
      }
    }
  }

  return { matched: false, matchedSenderEmail: null, viaForward: false };
}

export function classifyPreLawsuitAttachmentSlot(fileName: string): PreLawsuitDocSlot {
  const norm = normalizeTextLoose(fileName);
  if (/contrato|honorar/.test(norm)) return 'contrato_honorarios';
  if (/procurac|substab/.test(norm)) return 'procuracao';
  if (/conversa|whats|zap|print|captura|screenshot|mensagem|chat|\.(png|jpg|jpeg|webp)$/i.test(norm)) {
    return 'conversas_whatsapp';
  }
  if (/ata|sentenc|arquiv|extinc|audienc|decis|termo/.test(norm)) return 'ata_sentenca';
  if (/inicial|petic|reclamat|trt|exordial/.test(norm)) return 'peticao_inicial_origem';
  if (/notific|cobran|extrato/.test(norm)) return 'notificacao_cobranca';
  if (/calcul|planilh|memori|demonstrat/.test(norm)) return 'calculo_planilha';
  return 'outros';
}

export function isLikelyEmailSignatureNoise(params: {
  fileName: string;
  contentType?: string;
  sizeBytes: number;
  contentDisposition?: string;
}): boolean {
  const lower = (params.fileName || '').toLowerCase();
  const ct = (params.contentType || '').toLowerCase();
  if (lower.endsWith('.pdf') || lower.endsWith('.docx') || lower.endsWith('.doc') || lower.endsWith('.zip')) {
    return false;
  }
  // Ignora ícones / assinaturas minúsculas inline (< 15 KB)
  if (ct.startsWith('image/') && params.sizeBytes < 15_000) {
    if (
      params.contentDisposition === 'inline' ||
      /^image\d{3}\.(png|jpg|jpeg|gif)$/i.test(lower) ||
      /logo|assinatura|signature|banner|icon|outlook/i.test(lower)
    ) {
      return true;
    }
  }
  if (lower.endsWith('.ics') || lower.endsWith('.vcf') || lower.endsWith('.p7s')) {
    return true;
  }
  return false;
}

export interface ExtractedZipEntry {
  fileName: string;
  buffer: Buffer;
  mimeType: string;
}

function guessMimeFromName(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

/**
 * Descompacta arquivos .zip anexados nos e-mails (ex.: pacote com os 5 PDFs do executado)
 * usando apenas o módulo nativo `zlib` do Node.js.
 */
export function extractFilesFromZipBuffer(
  buf: Buffer,
  maxFiles = 20,
  maxEntryBytes = 25 * 1024 * 1024
): ExtractedZipEntry[] {
  const results: ExtractedZipEntry[] = [];
  try {
    let eocdOffset = -1;
    const minOffset = Math.max(0, buf.length - 65557);
    for (let i = buf.length - 22; i >= minOffset; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return results;

    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    let cursor = buf.readUInt32LE(eocdOffset + 16);

    for (let i = 0; i < totalEntries && results.length < maxFiles; i++) {
      if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) break;
      const method = buf.readUInt16LE(cursor + 10);
      const compSize = buf.readUInt32LE(cursor + 20);
      const uncompSize = buf.readUInt32LE(cursor + 24);
      const nameLen = buf.readUInt16LE(cursor + 28);
      const extraLen = buf.readUInt16LE(cursor + 30);
      const commentLen = buf.readUInt16LE(cursor + 32);
      const localOffset = buf.readUInt32LE(cursor + 42);
      const rawName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
      cursor += 46 + nameLen + extraLen + commentLen;

      if (
        !rawName ||
        rawName.endsWith('/') ||
        rawName.includes('__MACOSX') ||
        rawName.startsWith('.') ||
        uncompSize <= 0 ||
        uncompSize > maxEntryBytes
      ) {
        continue;
      }

      const baseName = rawName.split('/').pop() || rawName;
      if (baseName.startsWith('.')) continue;

      if (localOffset + 30 > buf.length) continue;
      const lName = buf.readUInt16LE(localOffset + 26);
      const lExtra = buf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lName + lExtra;
      if (dataStart + compSize > buf.length) continue;

      const compSlice = buf.subarray(dataStart, dataStart + compSize);
      let outBuf: Buffer | null = null;
      if (method === 0) {
        outBuf = Buffer.from(compSlice);
      } else if (method === 8) {
        try {
          outBuf = zlib.inflateRawSync(compSlice);
        } catch {
          outBuf = null;
        }
      }

      if (outBuf && outBuf.length > 0) {
        results.push({
          fileName: baseName,
          buffer: outBuf,
          mimeType: guessMimeFromName(baseName),
        });
      }
    }
  } catch {
    return results;
  }
  return results;
}

export interface HeuristicEmailExtraction {
  opposingPartyName: string;
  opposingPartyCpfCnpj: string | null;
  originProcessNumber: string | null;
  estimatedValue: string | null;
  finePercent: string | null;
}

function cleanSubjectForPersonName(rawSubject: string): string {
  let s = String(rawSubject || '').trim();
  // Remove prefixos de resposta/encaminhamento repetidos
  s = s.replace(/^((?:fwd?|enc|res|re)\s*:\s*)+/gi, '').trim();
  // Remove números CNJ
  s = s.replace(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/g, ' ');
  // Remove palavras genéricas do fluxo de execução e nomes de documentos
  s = s.replace(
    /\b(execu[cç][aã]o(\s+de\s+t[ií]tulo\s+extrajudicial)?|executar|cobran[cç]a(\s+de\s+honor[aá]rios)?|honor[aá]rios|costa\s*(&|e)\s*fonseca|alonso|processo(\s+a\s+distribuir)?|documentos|docs|arquivamento|arquivado|definitivo|certid[aã]o|ata(\s+da\s+audi[eê]ncia)?|contrato|procura[cç][aã]o|prints?|conversas?|desist[eê]ncia|destitui[cç][aã]o|reclama[cç][aã]o\s+trabalhista|novo\s+caso|envio|encaminhamento|cliente|executad[oa]|reclamante|reclamad[oa]|multa|justificar|aus[eê]ncia|prazo|dias)\b/gi,
    ' '
  );
  // Remove separadores sobrando
  s = s.replace(/[-–—|:/\\()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s;
}

function looksLikeCompanyName(candidate: string): boolean {
  return /\b(ltda|s\.?a\.?|s\/a|eireli|me|epp|comercio|com[ée]rcio|industria|ind[úu]stria|alimentos|foods|restaurante|supermercado|construtora|transportes|servi[cç]os|hospital|clinica|cl[íi]nica|sociedade|banco)\b/i.test(
    candidate
  );
}

function looksLikePersonName(candidate: string): boolean {
  const clean = candidate.trim();
  if (clean.length < 5 || clean.length > 75) return false;
  if (/\d{3,}/.test(clean)) return false;
  if (looksLikeCompanyName(clean)) return false;
  const words = clean.split(/\s+/).filter((w) => w.length >= 2);
  return words.length >= 2 && words.length <= 7;
}

export function extractCaseHeuristicFromEmail(params: {
  subject: string;
  bodyText: string;
  attachmentNames: string[];
}): HeuristicEmailExtraction {
  const combined = `${params.subject || ''}\n${params.bodyText || ''}`;

  const cnjMatch = combined.match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/);
  const cpfMatch = combined.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/);
  const cnpjMatch = combined.match(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/);
  const valMatch = combined.match(/R\$\s*\d{1,3}(?:\.\d{3})*,\d{2}/);
  const fineMatch = combined.match(/\b(15|20|30)\s*%/);

  // 1. Tenta extrair nome explícito do corpo (ex.: "Executado: GILSON...", "Reclamante: ...")
  let name = '';
  const labeledMatch = combined.match(
    /(?:executad[oa]|reclamante|devedor(?:a)?|cliente|nome(?:\s+completo)?)\s*[:\-–]\s*([A-ZÀ-Úa-zà-ú][A-ZÀ-Úa-zà-ú\s]{4,68})/i
  );
  if (labeledMatch && labeledMatch[1]) {
    const firstLine = labeledMatch[1].split(/[\r\n,;(|]/)[0].trim();
    if (looksLikePersonName(firstLine) && !/costa\s*(&|e)\s*fonseca/i.test(firstLine)) {
      name = firstLine;
    }
  }

  // 2. Tenta extrair do assunto limpo
  if (!name) {
    const fromSubj = cleanSubjectForPersonName(params.subject || '');
    if (looksLikePersonName(fromSubj)) {
      name = fromSubj;
    }
  }

  // 3. Tenta extrair do nome de algum anexo (ex.: "CONTRATO - GILSON DOS SANTOS ROCHA.pdf")
  if (!name) {
    for (const fn of params.attachmentNames) {
      const noExt = fn.replace(/\.[^.]+$/, '');
      const cleaned = cleanSubjectForPersonName(noExt);
      if (looksLikePersonName(cleaned)) {
        name = cleaned;
        break;
      }
    }
  }

  // Fallback seguro com trecho do assunto
  if (!name) {
    const fallback = (params.subject || 'Novo Executado')
      .replace(/^((?:fwd?|enc|res|re)\s*:\s*)+/gi, '')
      .trim()
      .slice(0, 60);
    name = fallback || 'NOVO EXECUTADO (REVISAR)';
  }

  // Evita confundir o CNPJ do próprio Costa & Fonseca (18.325.147/0001-17) com o CPF do executado
  const resolvedDoc =
    cpfMatch?.[0] ||
    (cnpjMatch?.[0] && cnpjMatch[0] !== '18.325.147/0001-17' ? cnpjMatch[0] : null);

  return {
    opposingPartyName: name.toUpperCase(),
    opposingPartyCpfCnpj: resolvedDoc,
    originProcessNumber: cnjMatch?.[0] || null,
    estimatedValue: valMatch?.[0] || null,
    finePercent: fineMatch ? `${fineMatch[1]}%` : '15%',
  };
}
