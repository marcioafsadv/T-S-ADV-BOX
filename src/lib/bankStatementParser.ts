import { parseMoneyInput } from '@/lib/retainerPlans';
import {
  buildPartnerAdvanceOptions,
  isCashOutflowType,
  matchPartnerFromText,
} from '@/lib/partnerAdvances';
import {
  normalizeClientName,
  type UnifiedClientRecord,
} from '@/lib/unifiedClientDirectory';
import type { FinancialEntry, FinancialEntryType } from '@/lib/types';

export interface ParsedBankTransaction {
  fitId: string;
  date: string; // YYYY-MM-DD
  amount: number; // positivo = entrada, negativo = saída
  rawMemo: string;
  counterparty: string;
  description: string;
  isInternalTransfer: boolean;
  sourceFormat: 'ofx' | 'csv';
}

export type ReconcileAction = 'settle_existing' | 'create_new' | 'skip_duplicate';

export interface ReconciledTransactionItem {
  tx: ParsedBankTransaction;
  selected: boolean;
  action: ReconcileAction;
  matchedEntryId: string | null;
  matchedEntryLabel: string | null;
  duplicateReason: string | null;
  // Campos editáveis antes de confirmar
  clientName: string;
  clientWhatsapp: string;
  processNumber: string;
  description: string;
  entryType: FinancialEntryType;
}

export function buildBankTxTag(fitId: string): string {
  return `[BANK_TX:${fitId}]`;
}

function normalizeDateToIso(raw: string): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;

  // Formato OFX: YYYYMMDD ou YYYYMMDDHHMMSS[-3:BRT]
  const ofxMatch = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofxMatch) {
    return `${ofxMatch[1]}-${ofxMatch[2]}-${ofxMatch[3]}`;
  }

  // Formato ISO: YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // Formato brasileiro: DD/MM/YYYY
  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }

  return null;
}

function hashFallbackId(date: string, amount: number, memo: string, index: number): string {
  const base = `${date}|${amount.toFixed(2)}|${memo.slice(0, 60).toLowerCase()}|${index}`;
  let h = 2166136261;
  for (let i = 0; i < base.length; i++) {
    h ^= base.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `auto-${(h >>> 0).toString(16)}`;
}

function detectInternalTransfer(memo: string): boolean {
  const norm = normalizeClientName(memo);
  return (
    norm.includes('aplicacao rdb') ||
    norm.includes('resgate rdb') ||
    norm.includes('dinheiro guardado') ||
    norm.includes('resgate de dinheiro guardado') ||
    norm.includes('caixinha') ||
    norm.includes('rendimento liquido')
  );
}

/**
 * Extrai nome do pagador/favorecido e descrição limpa a partir do texto típico do Nubank PJ / OFX.
 * Ex.: "Transferência recebida pelo Pix - Q TAL BAR E RESTAURANTE LTDA - 12.345.678/0001-99 - NU PAGAMENTOS"
 */
export function extractCounterpartyFromMemo(rawMemo: string, isCredit: boolean): {
  counterparty: string;
  description: string;
} {
  const cleaned = String(rawMemo || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return {
      counterparty: isCredit ? 'Recebimento Bancário' : 'Despesa Bancária',
      description: isCredit ? 'Recebimento via extrato bancário' : 'Pagamento via extrato bancário',
    };
  }

  const parts = cleaned
    .split(/\s+-\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    const prefix = parts[0];
    const candidate = parts[1];
    const isPrefixOperation =
      /transfer[êe]ncia|pix|pagamento|boleto|ted|doc|dep[óo]sito|compra|estorno|cr[ée]dito|d[ée]bito/i.test(
        prefix
      );
    if (isPrefixOperation && candidate && !/^[\d.•/*-]+$/.test(candidate)) {
      return {
        counterparty: candidate.slice(0, 90),
        description: `${prefix} — ${candidate}`.slice(0, 140),
      };
    }
  }

  // Pagamento de fatura / cartão
  if (/pagamento de fatura|fatura cart/i.test(cleaned)) {
    return {
      counterparty: 'CARTÃO DE CRÉDITO',
      description: 'Fatura de Cartão de Crédito (Nubank)',
    };
  }

  // Impostos / DARF / GPS / DAS / Receita
  if (/\b(darf|das|gps|inss|simples nacional|receita federal)\b/i.test(cleaned)) {
    return {
      counterparty: 'RECEITA FEDERAL',
      description: cleaned.slice(0, 140),
    };
  }

  return {
    counterparty: cleaned.slice(0, 80),
    description: cleaned.slice(0, 140),
  };
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

/**
 * Parser de arquivo OFX (Nubank PJ, Itaú, Bradesco, Santander, Inter, BB, Cora, Sicredi).
 * Suporta tanto SGML (tags sem fechamento, comum no Brasil) quanto XML.
 */
export function parseOfxStatement(rawContent: string): ParsedBankTransaction[] {
  const text = String(rawContent || '').replace(/\r\n/g, '\n');
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  const results: ParsedBankTransaction[] = [];

  const getTagValue = (block: string, tag: string): string => {
    const match = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i'));
    return match ? match[1].trim() : '';
  };

  blocks.forEach((rawBlock, idx) => {
    const endIdx = rawBlock.search(/<\/STMTTRN>/i);
    const block = endIdx >= 0 ? rawBlock.slice(0, endIdx) : rawBlock;

    const dtRaw = getTagValue(block, 'DTPOSTED') || getTagValue(block, 'DTUSER');
    const amtRaw = getTagValue(block, 'TRNAMT');
    const fitIdRaw = getTagValue(block, 'FITID');
    const memoRaw = getTagValue(block, 'MEMO');
    const nameRaw = getTagValue(block, 'NAME');

    const date = normalizeDateToIso(dtRaw);
    const amount = parseMoneyInput(amtRaw);
    if (!date || !Number.isFinite(amount) || amount === 0) return;

    const rawMemo = [memoRaw, nameRaw].filter(Boolean).join(' - ') || 'Movimentação bancária';
    const isCredit = amount > 0;
    const { counterparty, description } = extractCounterpartyFromMemo(rawMemo, isCredit);
    const fitId = fitIdRaw || hashFallbackId(date, amount, rawMemo, idx);

    results.push({
      fitId,
      date,
      amount: Number(amount.toFixed(2)),
      rawMemo,
      counterparty,
      description,
      isInternalTransfer: detectInternalTransfer(rawMemo),
      sourceFormat: 'ofx',
    });
  });

  return results;
}

/**
 * Parser de arquivo CSV do Nubank PJ (`Data,Valor,Identificador,Descrição`) e bancos brasileiros similares.
 */
export function parseCsvStatement(rawContent: string): ParsedBankTransaction[] {
  const cleanText = String(rawContent || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = cleanText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  // Detecta delimitador (, ou ;)
  const headerLine = lines[0];
  const delimiter =
    (headerLine.match(/;/g) || []).length > (headerLine.match(/,/g) || []).length ? ';' : ',';

  const headers = splitCsvLine(headerLine, delimiter).map((h) =>
    normalizeClientName(h.replace(/^"|"$/g, ''))
  );

  const dateIdx = headers.findIndex((h) => h.includes('data') || h.includes('date'));
  const amountIdx = headers.findIndex(
    (h) => h.includes('valor') || h.includes('amount') || h.includes('quantia')
  );
  const idIdx = headers.findIndex(
    (h) => h.includes('identificador') || h.includes('id') || h.includes('codigo')
  );
  const descIdx = headers.findIndex(
    (h) =>
      h.includes('descricao') ||
      h.includes('historico') ||
      h.includes('memo') ||
      h.includes('lancamento') ||
      h.includes('titulo')
  );

  const resolvedDateIdx = dateIdx >= 0 ? dateIdx : 0;
  const resolvedAmountIdx = amountIdx >= 0 ? amountIdx : 1;
  const resolvedDescIdx = descIdx >= 0 ? descIdx : headers.length - 1;

  const results: ParsedBankTransaction[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length < 2) continue;

    const date = normalizeDateToIso(cols[resolvedDateIdx] || '');
    const rawAmt = String(cols[resolvedAmountIdx] || '').trim();
    const isNegative = rawAmt.startsWith('-') || rawAmt.includes('(');
    const absAmt = parseMoneyInput(rawAmt.replace(/[()-]/g, ''));
    const amount = isNegative ? -Math.abs(absAmt) : absAmt;

    if (!date || !Number.isFinite(amount) || amount === 0) continue;

    const rawMemo = cols[resolvedDescIdx] || cols[cols.length - 1] || 'Movimentação bancária';
    const rawId = idIdx >= 0 ? (cols[idIdx] || '').trim() : '';
    const isCredit = amount > 0;
    const { counterparty, description } = extractCounterpartyFromMemo(rawMemo, isCredit);
    const fitId = rawId || hashFallbackId(date, amount, rawMemo, i);

    results.push({
      fitId,
      date,
      amount: Number(amount.toFixed(2)),
      rawMemo,
      counterparty,
      description,
      isInternalTransfer: detectInternalTransfer(rawMemo),
      sourceFormat: 'csv',
    });
  }

  return results;
}

export function parseBankStatementFile(fileName: string, content: string): ParsedBankTransaction[] {
  const lowerName = (fileName || '').toLowerCase();
  if (lowerName.endsWith('.ofx') || /<OFX>|<STMTTRN>/i.test(content)) {
    return parseOfxStatement(content);
  }
  return parseCsvStatement(content);
}

function dayDiffAbs(dateA: string, dateB: string): number {
  const tA = new Date(`${dateA}T12:00:00`).getTime();
  const tB = new Date(`${dateB}T12:00:00`).getTime();
  if (Number.isNaN(tA) || Number.isNaN(tB)) return 999;
  return Math.round(Math.abs(tA - tB) / (1000 * 60 * 60 * 24));
}

function namesLookRelated(a: string, b: string): boolean {
  const na = normalizeClientName(a);
  const nb = normalizeClientName(b);
  if (!na || !nb) return false;
  if (na.includes(nb) || nb.includes(na)) return true;

  // Compara palavras relevantes (>= 3 letras)
  const stopWords = new Set(['ltda', 'eireli', 'mei', 'epp', 'dos', 'das', 'para', 'com', 'advogados']);
  const tokensA = na.split(' ').filter((w) => w.length >= 3 && !stopWords.has(w));
  const tokensB = nb.split(' ').filter((w) => w.length >= 3 && !stopWords.has(w));
  if (tokensA.length === 0 || tokensB.length === 0) return false;

  const overlap = tokensA.filter((w) => tokensB.includes(w));
  return overlap.length >= 2 || (overlap.length === 1 && overlap[0].length >= 6);
}

function inferCreditEntryType(rawMemo: string): FinancialEntryType {
  const norm = normalizeClientName(rawMemo);
  if (
    norm.includes('alvara') ||
    norm.includes('mle') ||
    norm.includes('mandado de levantamento') ||
    norm.includes('deposito judicial') ||
    norm.includes('tribunal de justica')
  ) {
    return 'alvara';
  }
  return 'parcela';
}

/**
 * Motor de conciliação:
 * 1. Detecta transações já importadas (por FITID ou por mesma data + valor + nome) -> ignora duplicatas
 * 2. Detecta parcelas/recebimentos em aberto compatíveis (mesmo valor e janela de ±25 dias) -> sugere baixa automática
 * 3. Cruza novas transações com o diretório unificado de clientes para já preencher WhatsApp e Processo
 */
export function reconcileBankTransactions(params: {
  transactions: ParsedBankTransaction[];
  existingEntries: FinancialEntry[];
  unifiedClients: UnifiedClientRecord[];
}): ReconciledTransactionItem[] {
  const { transactions, existingEntries, unifiedClients } = params;
  const claimedOpenIds = new Set<string>();
  const partnerOptions = buildPartnerAdvanceOptions();

  return transactions.map((tx) => {
    const absAmount = Math.abs(tx.amount);
    const isCredit = tx.amount > 0;
    const txTag = buildBankTxTag(tx.fitId);

    // 1. Verifica duplicata exata pelo FITID / Identificador Nubank
    const dupByTag = existingEntries.find((e) => (e.notes || '').includes(txTag));
    if (dupByTag) {
      return {
        tx,
        selected: false,
        action: 'skip_duplicate',
        matchedEntryId: dupByTag.id,
        matchedEntryLabel: `${dupByTag.client_name} (${dupByTag.description})`,
        duplicateReason: 'Já importado anteriormente (mesmo ID bancário)',
        clientName: dupByTag.client_name,
        clientWhatsapp: dupByTag.client_whatsapp || '',
        processNumber: dupByTag.process_number || '',
        description: dupByTag.description,
        entryType: dupByTag.entry_type,
      };
    }

    // 2. Verifica se já existe lançamento PAGO idêntico (mesma data ±1 dia, mesmo valor e mesmo sentido)
    const dupByContent = existingEntries.find((e) => {
      const entryIsCredit = !isCashOutflowType(e.entry_type);
      if (entryIsCredit !== isCredit) return false;
      if (e.status !== 'pago') return false;
      if (Math.abs(Number(e.amount) - absAmount) > 0.02) return false;
      const compareDate = e.paid_at || e.due_date;
      if (dayDiffAbs(compareDate, tx.date) > 2) return false;
      return namesLookRelated(e.client_name, tx.counterparty) || namesLookRelated(e.description, tx.rawMemo);
    });

    if (dupByContent) {
      return {
        tx,
        selected: false,
        action: 'skip_duplicate',
        matchedEntryId: dupByContent.id,
        matchedEntryLabel: `${dupByContent.client_name} (${dupByContent.description})`,
        duplicateReason: 'Lançamento já registrado como pago nesta data',
        clientName: dupByContent.client_name,
        clientWhatsapp: dupByContent.client_whatsapp || '',
        processNumber: dupByContent.process_number || '',
        description: dupByContent.description,
        entryType: dupByContent.entry_type,
      };
    }

    // 3. Procura lançamento EM ABERTO compatível para dar baixa automática (sem duplicar!)
    const openCandidates = existingEntries
      .filter((e) => {
        if (claimedOpenIds.has(e.id)) return false;
        if (e.status !== 'pendente') return false;
        const entryIsCredit = !isCashOutflowType(e.entry_type);
        if (entryIsCredit !== isCredit) return false;
        if (Math.abs(Number(e.amount) - absAmount) > 0.02) return false;
        return dayDiffAbs(e.due_date, tx.date) <= 35;
      })
      .sort((a, b) => {
        const aNameMatch = namesLookRelated(a.client_name, tx.counterparty) ? 0 : 1;
        const bNameMatch = namesLookRelated(b.client_name, tx.counterparty) ? 0 : 1;
        if (aNameMatch !== bNameMatch) return aNameMatch - bNameMatch;
        return dayDiffAbs(a.due_date, tx.date) - dayDiffAbs(b.due_date, tx.date);
      });

    const bestOpenMatch = openCandidates[0] || null;
    if (bestOpenMatch) {
      claimedOpenIds.add(bestOpenMatch.id);
      return {
        tx,
        selected: !tx.isInternalTransfer,
        action: 'settle_existing',
        matchedEntryId: bestOpenMatch.id,
        matchedEntryLabel: `${bestOpenMatch.client_name} • ${bestOpenMatch.description} (venc. ${bestOpenMatch.due_date.split('-').reverse().join('/')})`,
        duplicateReason: null,
        clientName: bestOpenMatch.client_name,
        clientWhatsapp: bestOpenMatch.client_whatsapp || '',
        processNumber: bestOpenMatch.process_number || '',
        description: bestOpenMatch.description,
        entryType: bestOpenMatch.entry_type,
      };
    }

    // 4. Novo lançamento — se for saída para um sócio, sugere Adiantamento Sócio automaticamente
    const matchedPartner = !isCredit
      ? matchPartnerFromText(`${tx.counterparty} ${tx.rawMemo}`, partnerOptions)
      : null;

    const matchedClient = !matchedPartner
      ? unifiedClients.find(
          (c) => namesLookRelated(c.fullName, tx.counterparty) || namesLookRelated(c.fullName, tx.rawMemo)
        ) || null
      : null;

    return {
      tx,
      selected: !tx.isInternalTransfer,
      action: 'create_new',
      matchedEntryId: null,
      matchedEntryLabel: null,
      duplicateReason: null,
      clientName: matchedPartner
        ? matchedPartner.shortLabel
        : matchedClient?.fullName || tx.counterparty,
      clientWhatsapp: matchedClient?.phone || '',
      processNumber: matchedClient?.lawsuits?.[0]?.process_number || '',
      description: matchedPartner ? `Adiantamento Sócio — ${tx.description}` : tx.description,
      entryType: isCredit
        ? inferCreditEntryType(tx.rawMemo)
        : matchedPartner
          ? 'adiantamento'
          : 'despesa',
    };
  });
}
