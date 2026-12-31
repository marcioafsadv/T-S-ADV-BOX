import { DEFAULT_PARTNERS } from '@/lib/officeConfig';
import { normalizeClientName } from '@/lib/unifiedClientDirectory';
import type { FinancialEntry, FinancialEntryType, OfficePartner } from '@/lib/types';

export interface PartnerAdvanceOption {
  id: string;
  shortLabel: string;
  fullName: string;
  oab: string;
}

export interface PartnerCardDeductionMeta {
  partnerId?: string;
  includedInOfficeExpenses: boolean;
  installmentNumber?: number;
  totalInstallments?: number;
  groupId?: string;
}

const CARD_META_PREFIX = '__TS_CARD_DEDUCTION_V1__:';

/**
 * Gera um rótulo curto amigável (ex.: "Dr. Washington", "Dr. Márcio") a partir do nome completo do sócio.
 */
export function buildPartnerShortLabel(partner: Pick<OfficePartner, 'id' | 'name'>): string {
  const norm = normalizeClientName(partner.name);
  if (partner.id === 'partner-washington' || norm.includes('washington')) {
    return 'Dr. Washington';
  }
  if (partner.id === 'partner-marcio' || norm.includes('marcio')) {
    return 'Dr. Márcio';
  }
  const firstToken = partner.name.trim().split(/\s+/)[0] || partner.name.trim();
  if (!firstToken) return 'Sócio';
  const capitalized = firstToken.charAt(0).toUpperCase() + firstToken.slice(1).toLowerCase();
  return `Dr. ${capitalized}`;
}

/**
 * Lista normalizada dos sócios configurados no escritório (padrão: Dr. Washington e Dr. Márcio).
 */
export function buildPartnerAdvanceOptions(partners?: OfficePartner[] | null): PartnerAdvanceOption[] {
  const source = Array.isArray(partners) && partners.length > 0 ? partners : DEFAULT_PARTNERS;
  return source
    .filter((p) => p.name && p.name.trim().length > 0)
    .map((p) => ({
      id: p.id,
      shortLabel: buildPartnerShortLabel(p),
      fullName: p.name.trim(),
      oab: p.oab?.trim() || '',
    }));
}

/**
 * Verifica se um tipo de lançamento representa saída/abatimento (não é receita de honorários).
 */
export function isCashOutflowType(entryType: FinancialEntryType): boolean {
  return entryType === 'despesa' || entryType === 'adiantamento' || entryType === 'desconto_cartao';
}

/**
 * Monta o installment_label padronizado para adiantamentos (também usado como fallback seguro de banco).
 */
export function buildPartnerAdvanceLabel(partnerShortLabel?: string): string {
  const clean = (partnerShortLabel || '').trim();
  return clean ? `Adiantamento • ${clean}` : 'Adiantamento Sócio';
}

/**
 * Monta o installment_label padronizado para descontos de cartão PJ / compras pessoais parceladas.
 */
export function buildPartnerCardLabel(
  partnerShortLabel?: string,
  installmentNumber?: number,
  totalInstallments?: number
): string {
  const clean = (partnerShortLabel || '').trim();
  const parcelSuffix =
    installmentNumber && totalInstallments && totalInstallments > 1
      ? ` (${installmentNumber}/${totalInstallments})`
      : '';
  return clean
    ? `Cartão PJ • ${clean}${parcelSuffix}`
    : `Cartão PJ Sócio${parcelSuffix}`;
}

export function isPartnerCardInstallmentLabel(label: unknown): boolean {
  const str = String(label || '');
  return /^cart[aã]o\s*pj\b/i.test(str) || /^desconto\s*cart[aã]o\b/i.test(str);
}

/**
 * Anexa os metadados do desconto de cartão PJ ao campo `notes` preservando anotações legíveis.
 */
export function attachCardDeductionMeta(
  cleanNotes: string,
  meta: PartnerCardDeductionMeta
): string {
  const trimmed = cleanNotes.trim();
  const tag = `${CARD_META_PREFIX}${JSON.stringify(meta)}`;
  return trimmed ? `${trimmed}\n${tag}` : tag;
}

/**
 * Extrai metadados do desconto de cartão PJ de `notes` (retorna também o texto limpo para exibição).
 */
export function parseCardDeductionMeta(notes?: string | null): {
  cleanNotes: string;
  meta: PartnerCardDeductionMeta | null;
} {
  if (!notes || typeof notes !== 'string') {
    return { cleanNotes: '', meta: null };
  }
  const idx = notes.indexOf(CARD_META_PREFIX);
  if (idx === -1) {
    return { cleanNotes: notes.trim(), meta: null };
  }
  const before = notes.slice(0, idx).trim();
  const jsonPart = notes.slice(idx + CARD_META_PREFIX.length).trim();
  // Pode haver outra tag após uma quebra de linha
  const firstLine = jsonPart.split('\n')[0];
  const after = jsonPart.slice(firstLine.length).trim();
  const cleanNotes = [before, after].filter(Boolean).join('\n').trim();

  try {
    const parsed = JSON.parse(firstLine) as Partial<PartnerCardDeductionMeta>;
    return {
      cleanNotes,
      meta: {
        partnerId: parsed.partnerId,
        includedInOfficeExpenses: parsed.includedInOfficeExpenses !== false,
        installmentNumber: parsed.installmentNumber,
        totalInstallments: parsed.totalInstallments,
        groupId: parsed.groupId,
      },
    };
  } catch {
    return { cleanNotes, meta: { includedInOfficeExpenses: true } };
  }
}

export function isCardDiscountIncludedInOfficeExpenses(entry: Pick<FinancialEntry, 'entry_type' | 'notes'>): boolean {
  if (entry.entry_type !== 'desconto_cartao') return false;
  const { meta } = parseCardDeductionMeta(entry.notes);
  return meta ? meta.includedInOfficeExpenses : true;
}

/**
 * Identifica qual sócio recebeu o adiantamento/desconto a partir de um texto.
 */
export function matchPartnerFromText(
  text: string,
  options: PartnerAdvanceOption[]
): PartnerAdvanceOption | null {
  const norm = normalizeClientName(text);
  if (!norm) return null;

  for (const opt of options) {
    const shortNorm = normalizeClientName(opt.shortLabel).replace(/^dr\s+/, '');
    const fullNorm = normalizeClientName(opt.fullName);
    if (shortNorm && norm.includes(shortNorm)) return opt;
    if (fullNorm && norm.includes(fullNorm)) return opt;

    const tokens = fullNorm.split(' ').filter((t) => t.length >= 4);
    const hits = tokens.filter((t) => norm.includes(t));
    if (hits.length >= 2) return opt;
  }

  return null;
}

export function resolvePartnerForEntry(
  entry: Pick<FinancialEntry, 'client_name' | 'installment_label' | 'description' | 'notes'>,
  options: PartnerAdvanceOption[]
): PartnerAdvanceOption | null {
  const { meta } = parseCardDeductionMeta(entry.notes);
  if (meta?.partnerId) {
    const byId = options.find((o) => o.id === meta.partnerId);
    if (byId) return byId;
  }

  const combined = [
    entry.client_name,
    entry.installment_label,
    entry.description,
    entry.notes,
  ]
    .filter(Boolean)
    .join(' ');
  return matchPartnerFromText(combined, options);
}

/**
 * Retorna a data do dia 30 do mês (ou último dia do mês em fevereiro, ex.: 28/02).
 */
export function buildMonthClosingDate(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || 1;
  const lastDay = new Date(year, month, 0).getDate();
  const day = Math.min(30, lastDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addMonthsToMonthKey(monthKey: string, monthsToAdd: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || 1;
  const dt = new Date(year, month - 1 + monthsToAdd, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export interface PartnerAccountabilitySummary {
  partner: PartnerAdvanceOption;
  sharePercent: number;
  grossShare: number;
  advances: FinancialEntry[];
  advancesTotal: number;
  cardDiscounts: FinancialEntry[];
  cardDiscountsTotal: number;
  totalDeductions: number;
  netPayable: number;
}

export interface MonthlyAccountabilityReport {
  monthKey: string;
  recebidoMes: number;
  despesasPagasBrutas: number;
  descontosCartaoEmbutidos: number;
  descontosCartaoAvulsos: number;
  despesasReaisEscritorio: number;
  baseRateio: number;
  adiantamentosPagosTotal: number;
  saldoDisponivel: number;
  partners: PartnerAccountabilitySummary[];
  unassignedDeductions: FinancialEntry[];
  totalNetPayable: number;
}

function roundCents(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Motor contábil de Prestação de Contas mensal (rateio igualitário entre sócios, 50% / 50% por padrão).
 *
 * Invariante contábil garantido:
 *   Soma(Líquido a receber por sócio) === Saldo Disponível em Conta
 *   (quando todos os adiantamentos e descontos estão atribuídos a um sócio).
 */
export function computeMonthlyAccountability(params: {
  entries: FinancialEntry[];
  monthKey: string;
  partners: PartnerAdvanceOption[];
}): MonthlyAccountabilityReport {
  const { entries, monthKey, partners } = params;
  const inMonth = entries.filter((e) => (e.due_date || '').slice(0, 7) === monthKey);

  const recebidoMes = roundCents(
    inMonth
      .filter((e) => !isCashOutflowType(e.entry_type) && e.status === 'pago')
      .reduce((s, e) => s + Number(e.amount || 0), 0)
  );

  const despesasPagasBrutas = roundCents(
    inMonth
      .filter((e) => e.entry_type === 'despesa' && e.status === 'pago')
      .reduce((s, e) => s + Number(e.amount || 0), 0)
  );

  // Adiantamentos em conta (efetivamente retirados = pago)
  const paidAdvances = inMonth.filter(
    (e) => e.entry_type === 'adiantamento' && e.status === 'pago'
  );
  const adiantamentosPagosTotal = roundCents(
    paidAdvances.reduce((s, e) => s + Number(e.amount || 0), 0)
  );

  // Descontos de Cartão PJ do mês (ativos no fechamento)
  const cardEntries = inMonth.filter((e) => e.entry_type === 'desconto_cartao');
  const descontosCartaoEmbutidos = roundCents(
    cardEntries
      .filter((e) => isCardDiscountIncludedInOfficeExpenses(e))
      .reduce((s, e) => s + Number(e.amount || 0), 0)
  );
  const descontosCartaoAvulsos = roundCents(
    cardEntries
      .filter((e) => !isCardDiscountIncludedInOfficeExpenses(e))
      .reduce((s, e) => s + Number(e.amount || 0), 0)
  );

  // Despesa operacional real do escritório = Faturas/despesas pagas - compras pessoais de sócios embutidas na fatura
  const despesasReaisEscritorio = roundCents(despesasPagasBrutas - descontosCartaoEmbutidos);

  // Base líquida para divisão igualitária (50% / 50%)
  const baseRateio = roundCents(recebidoMes - despesasReaisEscritorio);

  // Dinheiro efetivamente existente na conta PJ após despesas brutas pagas, adiantamentos retirados e descontos avulsos
  const saldoDisponivel = roundCents(
    recebidoMes - despesasPagasBrutas - adiantamentosPagosTotal - descontosCartaoAvulsos
  );

  const safePartners =
    partners.length > 0 ? partners : buildPartnerAdvanceOptions(DEFAULT_PARTNERS);
  const partnerCount = safePartners.length;
  const sharePercent = roundCents(100 / partnerCount);

  // Distribuição exata em centavos para não sobrar nem faltar R$ 0,01 na divisão
  const totalBaseCents = Math.round(baseRateio * 100);
  const baseEachCents = Math.trunc(totalBaseCents / partnerCount);
  const remainderCents = totalBaseCents - baseEachCents * partnerCount;

  const advancesByPartner = new Map<string, FinancialEntry[]>();
  const cardsByPartner = new Map<string, FinancialEntry[]>();
  const unassignedDeductions: FinancialEntry[] = [];

  for (const p of safePartners) {
    advancesByPartner.set(p.id, []);
    cardsByPartner.set(p.id, []);
  }

  for (const adv of paidAdvances) {
    const matched = resolvePartnerForEntry(adv, safePartners);
    if (matched) {
      advancesByPartner.get(matched.id)!.push(adv);
    } else {
      unassignedDeductions.push(adv);
    }
  }

  for (const card of cardEntries) {
    const matched = resolvePartnerForEntry(card, safePartners);
    if (matched) {
      cardsByPartner.get(matched.id)!.push(card);
    } else {
      unassignedDeductions.push(card);
    }
  }

  const partnerSummaries: PartnerAccountabilitySummary[] = safePartners.map((partner, idx) => {
    const extraCent =
      remainderCents > 0
        ? idx < remainderCents
          ? 1
          : 0
        : remainderCents < 0
          ? idx < Math.abs(remainderCents)
            ? -1
            : 0
          : 0;
    const grossShare = (baseEachCents + extraCent) / 100;

    const advances = (advancesByPartner.get(partner.id) || []).sort((a, b) =>
      a.due_date.localeCompare(b.due_date)
    );
    const cardDiscounts = (cardsByPartner.get(partner.id) || []).sort((a, b) =>
      a.due_date.localeCompare(b.due_date)
    );

    const advancesTotal = roundCents(advances.reduce((s, e) => s + Number(e.amount || 0), 0));
    const cardDiscountsTotal = roundCents(
      cardDiscounts.reduce((s, e) => s + Number(e.amount || 0), 0)
    );
    const totalDeductions = roundCents(advancesTotal + cardDiscountsTotal);
    const netPayable = roundCents(grossShare - totalDeductions);

    return {
      partner,
      sharePercent,
      grossShare,
      advances,
      advancesTotal,
      cardDiscounts,
      cardDiscountsTotal,
      totalDeductions,
      netPayable,
    };
  });

  const totalNetPayable = roundCents(
    partnerSummaries.reduce((s, p) => s + p.netPayable, 0)
  );

  return {
    monthKey,
    recebidoMes,
    despesasPagasBrutas,
    descontosCartaoEmbutidos,
    descontosCartaoAvulsos,
    despesasReaisEscritorio,
    baseRateio,
    adiantamentosPagosTotal,
    saldoDisponivel,
    partners: partnerSummaries,
    unassignedDeductions,
    totalNetPayable,
  };
}
