import { parseLocalDate } from '../businessDays';
import type { CivelFormState } from './schema';

export type Cents = number;

export function toCents(amount: number): Cents {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromCents(cents: Cents): number {
  return cents / 100;
}

export function applyPctCents(baseCents: Cents, pct: number): Cents {
  if (!Number.isFinite(baseCents) || !Number.isFinite(pct) || pct === 0) return 0;
  return Math.round((baseCents * pct) / 100);
}

export function formatCentsBRL(cents: Cents): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function formatIsoDateBr(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export interface CivelMemoryLine {
  id: string;
  label: string;
  formula: string;
  referenceDate: string;
  baseCents: Cents;
  deductionCents: Cents;
  subtotalCents: Cents;
  category: 'principal' | 'correcao' | 'juros' | 'multa' | 'abatimento' | 'execucao' | 'repasse';
}

export interface CivelMonthlyRow {
  competence: string;
  monthKey: string;
  ratePct: number | null;
  factor: number;
  correctedPrincipalCents: Cents;
  interestPctAccum: number;
  interestValueCents: Cents;
  subtotalCents: Cents;
  source: 'base' | 'bcb' | 'manual';
}

export interface CivelCalculationResult {
  hasInput: boolean;
  rawBaseCents: Cents;
  effectivePrincipalCents: Cents;
  correctionFactor: number;
  correctionPct: number;
  correctionAmountCents: Cents;
  correctedPrincipalCents: Cents;
  interestMonths: number;
  interestPct: number;
  interestAmountCents: Cents;
  contractualPenaltyCents: Cents;
  moratoryPenaltyCents: Cents;
  dailyFineCents: Cents;
  courtCostsCents: Cents;
  subtotalBeforeDeductionsCents: Cents;
  totalDeductionsCents: Cents;
  subtotalAfterDeductionsCents: Cents;
  art523FineCents: Cents;
  art523FeesCents: Cents;
  succumbenceFeesCents: Cents;
  penaltiesAndChargesTotalCents: Cents;
  totalDueCents: Cents;
  clientCreditCents: Cents;
  contractFeesCents: Cents;
  officeTotalCents: Cents;
  clientNetCents: Cents;
  reconciliationDeltaCents: Cents;
  art413Warning: string | null;
  lines: CivelMemoryLine[];
  monthlyRows: CivelMonthlyRow[];
}

const MONTH_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

function computeCorrectionChain(params: {
  principalCents: Cents;
  startIso: string;
  endIso: string;
  interestStartIso: string;
  indexMode: CivelFormState['indexMode'];
  monthlyFallbackRatePct: number;
  interestRatePct: number;
  capitalization: CivelFormState['capitalization'];
  bcbRates: Record<string, number>;
}): {
  factor: number;
  correctedPrincipalCents: Cents;
  interestMonths: number;
  interestPct: number;
  interestAmountCents: Cents;
  monthlyRows: CivelMonthlyRow[];
} {
  const {
    principalCents,
    startIso,
    endIso,
    interestStartIso,
    indexMode,
    monthlyFallbackRatePct,
    interestRatePct,
    capitalization,
    bcbRates,
  } = params;

  if (!startIso || !endIso || principalCents <= 0) {
    return {
      factor: 1,
      correctedPrincipalCents: principalCents,
      interestMonths: 0,
      interestPct: 0,
      interestAmountCents: 0,
      monthlyRows: [],
    };
  }

  const start = parseLocalDate(startIso);
  const end = parseLocalDate(endIso);
  const intStart = parseLocalDate(interestStartIso || startIso);
  if (end < start) {
    return {
      factor: 1,
      correctedPrincipalCents: principalCents,
      interestMonths: 0,
      interestPct: 0,
      interestAmountCents: 0,
      monthlyRows: [],
    };
  }

  const msPerDay = 24 * 60 * 60 * 1000;
  const rows: CivelMonthlyRow[] = [];
  let factor = 1;
  let curYear = start.getFullYear();
  let curMonth = start.getMonth();
  const endYear = end.getFullYear();
  const endMonth = end.getMonth();
  let guard = 0;

  while ((curYear < endYear || (curYear === endYear && curMonth <= endMonth)) && guard < 600) {
    guard++;
    const key = `${curYear}-${String(curMonth + 1).padStart(2, '0')}`;
    const isFirst = curYear === start.getFullYear() && curMonth === start.getMonth();
    const isLast = curYear === endYear && curMonth === endMonth;

    let ratePct: number | null = null;
    let source: 'base' | 'bcb' | 'manual' = 'manual';

    if (isFirst) {
      source = 'base';
      ratePct = 0;
    } else if (indexMode === 'manual') {
      source = 'manual';
      ratePct = Number(monthlyFallbackRatePct) || 0;
      factor *= 1 + ratePct / 100;
    } else if (typeof bcbRates[key] === 'number') {
      source = 'bcb';
      ratePct = bcbRates[key];
      factor *= 1 + ratePct / 100;
    } else {
      source = 'manual';
      ratePct = Number(monthlyFallbackRatePct) || 0;
      factor *= 1 + ratePct / 100;
    }

    const refDate = isLast ? end : new Date(curYear, curMonth + 1, 0);
    const daysInt = Math.max(0, Math.round((refDate.getTime() - intStart.getTime()) / msPerDay));
    const monthsInt = daysInt / 30;
    const effectiveRate = indexMode === 'SELIC' ? 0 : Math.max(0, Number(interestRatePct) || 0);
    const intPctAccum =
      capitalization === 'composta' && effectiveRate > 0
        ? (Math.pow(1 + effectiveRate / 100, monthsInt) - 1) * 100
        : monthsInt * effectiveRate;

    const correctedCents = Math.round(principalCents * factor);
    const intValCents = Math.round((correctedCents * intPctAccum) / 100);

    rows.push({
      competence: `${MONTH_SHORT[curMonth]}/${curYear}`,
      monthKey: key,
      ratePct,
      factor,
      correctedPrincipalCents: correctedCents,
      interestPctAccum: intPctAccum,
      interestValueCents: intValCents,
      subtotalCents: correctedCents + intValCents,
      source,
    });

    curMonth++;
    if (curMonth > 11) {
      curMonth = 0;
      curYear++;
    }
  }

  const correctedPrincipalCents = Math.round(principalCents * factor);
  const totalDaysInt = Math.max(0, Math.round((end.getTime() - intStart.getTime()) / msPerDay));
  const interestMonths = totalDaysInt / 30;
  const effectiveInterestRate =
    indexMode === 'SELIC' ? 0 : Math.max(0, Number(interestRatePct) || 0);
  const interestPct =
    capitalization === 'composta' && effectiveInterestRate > 0
      ? (Math.pow(1 + effectiveInterestRate / 100, interestMonths) - 1) * 100
      : interestMonths * effectiveInterestRate;
  const interestAmountCents = Math.round((correctedPrincipalCents * interestPct) / 100);

  return {
    factor,
    correctedPrincipalCents,
    interestMonths,
    interestPct,
    interestAmountCents,
    monthlyRows: rows,
  };
}

/**
 * Motor determinístico de cálculos cíveis e execução de títulos (100% em centavos inteiros).
 */
export function calculateCivelExecution(
  state: CivelFormState,
  bcbRates: Record<string, number> = {}
): CivelCalculationResult {
  const baseCents = Math.max(0, toCents(state.baseAmount));
  const subItemsCents = (state.subItems || []).reduce(
    (acc, item) => acc + Math.max(0, toCents(item.amount)),
    0
  );
  const rawBaseCents = baseCents + subItemsCents;

  const hasInput = rawBaseCents > 0;
  const lines: CivelMemoryLine[] = [];

  // 1. Determina principal efetivo vs. cláusula penal substitutiva (ex.: multa 15% sobre valor da causa)
  const capCents =
    typeof state.penaltyCapLegal === 'number' && state.penaltyCapLegal > 0
      ? toCents(state.penaltyCapLegal)
      : null;

  let effectivePrincipalCents = rawBaseCents;
  let substitutedPenaltyUncappedCents = 0;

  if (state.penaltySubstitutesPrincipal && state.contractualPenaltyPct > 0 && rawBaseCents > 0) {
    substitutedPenaltyUncappedCents = applyPctCents(rawBaseCents, state.contractualPenaltyPct);
    effectivePrincipalCents =
      capCents !== null
        ? Math.min(substitutedPenaltyUncappedCents, capCents)
        : substitutedPenaltyUncappedCents;

    lines.push({
      id: 'principal-multa-contratual',
      label: `Principal Exequendo — Multa Contratual (${state.contractualPenaltyPct}% sobre Valor Base)`,
      formula: `${formatCentsBRL(rawBaseCents)} × ${state.contractualPenaltyPct}%${
        capCents !== null && substitutedPenaltyUncappedCents > capCents
          ? ` (limitado ao teto legal ${formatCentsBRL(capCents)})`
          : ''
      }`,
      referenceDate: formatIsoDateBr(state.correctionStartDate),
      baseCents: rawBaseCents,
      deductionCents: 0,
      subtotalCents: effectivePrincipalCents,
      category: 'principal',
    });
  } else if (rawBaseCents > 0) {
    lines.push({
      id: 'principal-base',
      label:
        state.titleType === 'contrato_honorarios'
          ? 'Principal — Contrato de Honorários'
          : state.titleType === 'extrajudicial'
            ? 'Principal — Título Extrajudicial'
            : 'Principal — Valor Base / Condenação',
      formula:
        subItemsCents > 0
          ? `${formatCentsBRL(baseCents)} + ${formatCentsBRL(subItemsCents)} (sub-rubricas)`
          : `${formatCentsBRL(rawBaseCents)}`,
      referenceDate: formatIsoDateBr(state.correctionStartDate),
      baseCents: rawBaseCents,
      deductionCents: 0,
      subtotalCents: rawBaseCents,
      category: 'principal',
    });
  }

  // 2. Correção monetária e juros sobre o principal efetivo
  const chain = computeCorrectionChain({
    principalCents: effectivePrincipalCents,
    startIso: state.correctionStartDate,
    endIso: state.liquidationDate,
    interestStartIso: state.interestStartDate || state.correctionStartDate,
    indexMode: state.indexMode,
    monthlyFallbackRatePct: state.monthlyFallbackRatePct,
    interestRatePct: state.interestRatePct,
    capitalization: state.capitalization,
    bcbRates,
  });

  const correctionAmountCents = Math.max(0, chain.correctedPrincipalCents - effectivePrincipalCents);
  const correctionPct = (chain.factor - 1) * 100;

  if (correctionAmountCents > 0) {
    lines.push({
      id: 'correcao-monetaria',
      label: `Correção Monetária (${state.indexMode === 'manual' ? `Manual ${state.monthlyFallbackRatePct}% a.m.` : state.indexMode})`,
      formula: `${formatCentsBRL(effectivePrincipalCents)} × (fator ${chain.factor.toFixed(6)} - 1) = +${correctionPct.toFixed(2).replace('.', ',')}%`,
      referenceDate: `${formatIsoDateBr(state.correctionStartDate)} → ${formatIsoDateBr(state.liquidationDate)}`,
      baseCents: effectivePrincipalCents,
      deductionCents: 0,
      subtotalCents: correctionAmountCents,
      category: 'correcao',
    });
  }

  if (chain.interestAmountCents > 0) {
    lines.push({
      id: 'juros-mora',
      label: `Juros de Mora (${state.capitalization === 'composta' ? 'Compostos' : 'Simples'} ${state.interestRatePct}% a.m.)`,
      formula: `${formatCentsBRL(chain.correctedPrincipalCents)} × ${chain.interestPct.toFixed(2).replace('.', ',')}% (${chain.interestMonths.toFixed(2).replace('.', ',')} meses)`,
      referenceDate: `${formatIsoDateBr(state.interestStartDate || state.correctionStartDate)} → ${formatIsoDateBr(state.liquidationDate)}`,
      baseCents: chain.correctedPrincipalCents,
      deductionCents: 0,
      subtotalCents: chain.interestAmountCents,
      category: 'juros',
    });
  }

  // 3. Multa contratual aditiva (quando NÃO substitui o principal)
  let contractualPenaltyCents = 0;
  if (!state.penaltySubstitutesPrincipal && state.contractualPenaltyPct > 0 && rawBaseCents > 0) {
    const penaltyBaseCents =
      state.penaltyBaseMode === 'principal_corrigido'
        ? chain.correctedPrincipalCents
        : state.penaltyBaseMode === 'subtotal_com_juros'
          ? chain.correctedPrincipalCents + chain.interestAmountCents
          : rawBaseCents;

    const uncapped = applyPctCents(penaltyBaseCents, state.contractualPenaltyPct);
    contractualPenaltyCents = capCents !== null ? Math.min(uncapped, capCents) : uncapped;

    lines.push({
      id: 'multa-contratual-aditiva',
      label: `Cláusula Penal / Multa Contratual (${state.contractualPenaltyPct}%)`,
      formula: `${formatCentsBRL(penaltyBaseCents)} × ${state.contractualPenaltyPct}%${
        capCents !== null && uncapped > capCents ? ` (teto ${formatCentsBRL(capCents)})` : ''
      }`,
      referenceDate: formatIsoDateBr(state.liquidationDate),
      baseCents: penaltyBaseCents,
      deductionCents: 0,
      subtotalCents: contractualPenaltyCents,
      category: 'multa',
    });
  }

  // 4. Multa moratória + astreintes (multa diária) + custas
  const moratoryPenaltyCents =
    state.moratoryPenaltyPct > 0
      ? applyPctCents(chain.correctedPrincipalCents, state.moratoryPenaltyPct)
      : 0;
  if (moratoryPenaltyCents > 0) {
    lines.push({
      id: 'multa-moratoria',
      label: `Multa Moratória (${state.moratoryPenaltyPct}%)`,
      formula: `${formatCentsBRL(chain.correctedPrincipalCents)} × ${state.moratoryPenaltyPct}%`,
      referenceDate: formatIsoDateBr(state.liquidationDate),
      baseCents: chain.correctedPrincipalCents,
      deductionCents: 0,
      subtotalCents: moratoryPenaltyCents,
      category: 'multa',
    });
  }

  const dailyFineCents =
    state.dailyFineAmount > 0 && state.dailyFineDays > 0
      ? toCents(state.dailyFineAmount) * Math.round(state.dailyFineDays)
      : 0;
  if (dailyFineCents > 0) {
    lines.push({
      id: 'multa-diaria-astreintes',
      label: `Multa Diária / Astreintes (${Math.round(state.dailyFineDays)} dias)`,
      formula: `${formatCentsBRL(toCents(state.dailyFineAmount))}/dia × ${Math.round(state.dailyFineDays)} dias`,
      referenceDate: formatIsoDateBr(state.liquidationDate),
      baseCents: toCents(state.dailyFineAmount),
      deductionCents: 0,
      subtotalCents: dailyFineCents,
      category: 'multa',
    });
  }

  const courtCostsCents = Math.max(0, toCents(state.courtCosts));
  if (courtCostsCents > 0) {
    lines.push({
      id: 'custas-despesas',
      label: 'Custas e Despesas Processuais Reembolsáveis',
      formula: `Valor lançado: ${formatCentsBRL(courtCostsCents)}`,
      referenceDate: formatIsoDateBr(state.liquidationDate),
      baseCents: courtCostsCents,
      deductionCents: 0,
      subtotalCents: courtCostsCents,
      category: 'execucao',
    });
  }

  const subtotalBeforeDeductionsCents =
    chain.correctedPrincipalCents +
    chain.interestAmountCents +
    contractualPenaltyCents +
    moratoryPenaltyCents +
    dailyFineCents +
    courtCostsCents;

  // 5. Abatimentos / Pagamentos Parciais
  let totalDeductionsCents = 0;
  for (const p of state.payments || []) {
    const paidCents = Math.max(0, toCents(p.amount));
    if (paidCents <= 0) continue;
    totalDeductionsCents += paidCents;
    lines.push({
      id: `abatimento-${p.id}`,
      label: `Abatimento — ${p.description || 'Pagamento Parcial'}`,
      formula: `(-) Pagamento comprovado em ${formatIsoDateBr(p.date)}`,
      referenceDate: formatIsoDateBr(p.date),
      baseCents: paidCents,
      deductionCents: paidCents,
      subtotalCents: -paidCents,
      category: 'abatimento',
    });
  }

  const subtotalAfterDeductionsCents = Math.max(
    0,
    subtotalBeforeDeductionsCents - totalDeductionsCents
  );

  // 6. Encargos de Cumprimento (Art. 523 §1º CPC) + Sucumbência
  const art523FineCents = state.applyArt523Fine
    ? applyPctCents(subtotalAfterDeductionsCents, 10)
    : 0;
  if (art523FineCents > 0) {
    lines.push({
      id: 'multa-art-523',
      label: 'Multa Art. 523, § 1º do CPC (10%)',
      formula: `${formatCentsBRL(subtotalAfterDeductionsCents)} × 10%`,
      referenceDate: formatIsoDateBr(state.liquidationDate),
      baseCents: subtotalAfterDeductionsCents,
      deductionCents: 0,
      subtotalCents: art523FineCents,
      category: 'execucao',
    });
  }

  const art523FeesCents = state.applyArt523Fees
    ? applyPctCents(subtotalAfterDeductionsCents, 10)
    : 0;
  if (art523FeesCents > 0) {
    lines.push({
      id: 'honorarios-art-523',
      label: 'Honorários Art. 523, § 1º do CPC (10%)',
      formula: `${formatCentsBRL(subtotalAfterDeductionsCents)} × 10%`,
      referenceDate: formatIsoDateBr(state.liquidationDate),
      baseCents: subtotalAfterDeductionsCents,
      deductionCents: 0,
      subtotalCents: art523FeesCents,
      category: 'execucao',
    });
  }

  const succumbenceFeesCents =
    state.succumbenceFeePct > 0
      ? applyPctCents(subtotalAfterDeductionsCents, state.succumbenceFeePct)
      : 0;
  if (succumbenceFeesCents > 0) {
    lines.push({
      id: 'honorarios-sucumbenciais',
      label: `Honorários Sucumbenciais (${state.succumbenceFeePct}%)`,
      formula: `${formatCentsBRL(subtotalAfterDeductionsCents)} × ${state.succumbenceFeePct}%`,
      referenceDate: formatIsoDateBr(state.liquidationDate),
      baseCents: subtotalAfterDeductionsCents,
      deductionCents: 0,
      subtotalCents: succumbenceFeesCents,
      category: 'execucao',
    });
  }

  const totalDueCents =
    subtotalAfterDeductionsCents + art523FineCents + art523FeesCents + succumbenceFeesCents;

  // 7. Prestação de Contas / Repasse Líquido ao Cliente
  // Honorários art. 523 e sucumbência pertencem ao advogado (Art. 23, Lei 8.906/94)
  const clientCreditCents = subtotalAfterDeductionsCents + art523FineCents;
  const contractFeesCents = applyPctCents(
    clientCreditCents,
    Math.max(0, Math.min(100, Number(state.contractFeePct) || 0))
  );
  const officeTotalCents = contractFeesCents + art523FeesCents + succumbenceFeesCents;
  const clientNetCents = Math.max(0, clientCreditCents - contractFeesCents);

  // Reconciliação exata: Total Devido === Líquido Cliente + Total Escritório
  const reconciliationDeltaCents = totalDueCents - (clientNetCents + officeTotalCents);

  const penaltiesAndChargesTotalCents =
    contractualPenaltyCents +
    moratoryPenaltyCents +
    dailyFineCents +
    art523FineCents +
    art523FeesCents +
    succumbenceFeesCents +
    courtCostsCents;

  // Alerta jurídico Art. 412 / 413 CC (Redução equitativa de cláusula penal)
  let art413Warning: string | null = null;
  if (state.contractualPenaltyPct > 20 || (rawBaseCents > 0 && contractualPenaltyCents > rawBaseCents)) {
    art413Warning =
      state.contractualPenaltyPct > 100 || (rawBaseCents > 0 && contractualPenaltyCents > rawBaseCents)
        ? 'Alerta Art. 412/413 CC: A cláusula penal excede o valor da obrigação principal. Verifique teto legal ou risco de redução equitativa judicial.'
        : `Alerta Art. 413 CC: Cláusula penal de ${state.contractualPenaltyPct}% pode sofrer questionamento de redução equitativa se houver adimplemento parcial ou excesso manifesto.`;
  }

  return {
    hasInput,
    rawBaseCents,
    effectivePrincipalCents,
    correctionFactor: chain.factor,
    correctionPct,
    correctionAmountCents,
    correctedPrincipalCents: chain.correctedPrincipalCents,
    interestMonths: chain.interestMonths,
    interestPct: chain.interestPct,
    interestAmountCents: chain.interestAmountCents,
    contractualPenaltyCents,
    moratoryPenaltyCents,
    dailyFineCents,
    courtCostsCents,
    subtotalBeforeDeductionsCents,
    totalDeductionsCents,
    subtotalAfterDeductionsCents,
    art523FineCents,
    art523FeesCents,
    succumbenceFeesCents,
    penaltiesAndChargesTotalCents,
    totalDueCents,
    clientCreditCents,
    contractFeesCents,
    officeTotalCents,
    clientNetCents,
    reconciliationDeltaCents,
    art413Warning,
    lines,
    monthlyRows: chain.monthlyRows,
  };
}

export async function computeTextSha256(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(input);
    const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return 'sha256-unavailable';
}

export function buildCivelPetitionSummary(params: {
  state: CivelFormState;
  result: CivelCalculationResult;
  assumptions: string[];
  auditHash?: string | null;
  chatInstructions?: string[];
}): string {
  const { state, result, assumptions, auditHash, chatInstructions = [] } = params;
  const linesText = result.lines.map(
    (l) =>
      `• ${l.label} [${l.referenceDate}]: ${l.formula} => ${
        l.subtotalCents < 0 ? `-${formatCentsBRL(Math.abs(l.subtotalCents))}` : formatCentsBRL(l.subtotalCents)
      }`
  );

  return [
    'TORRES & SILVA ADVOGADOS ASSOCIADOS — MEMÓRIA DE CÁLCULO CÍVEL / EXECUÇÃO',
    state.label ? `Referência: ${state.label}` : '',
    `Tipo de Título: ${
      state.titleType === 'contrato_honorarios'
        ? 'Contrato de Honorários'
        : state.titleType === 'extrajudicial'
          ? 'Título Executivo Extrajudicial'
          : 'Título Judicial / Cumprimento de Sentença'
    }`,
    `Período: ${formatIsoDateBr(state.correctionStartDate)} a ${formatIsoDateBr(state.liquidationDate)} | Índice: ${state.indexMode}`,
    '',
    'MEMÓRIA DISCRIMINADA:',
    ...linesText,
    '',
    `TOTAL DEVIDO ATUALIZADO: ${formatCentsBRL(result.totalDueCents)}`,
    '',
    'PRESTAÇÃO DE CONTAS / REPASSE:',
    `• Crédito do Cliente: ${formatCentsBRL(result.clientCreditCents)}`,
    `• Honorários Contratuais (${state.contractFeePct}%): -${formatCentsBRL(result.contractFeesCents)}`,
    result.art523FeesCents > 0
      ? `• Honorários Art. 523, § 1º CPC (Advogado): ${formatCentsBRL(result.art523FeesCents)}`
      : '',
    result.succumbenceFeesCents > 0
      ? `• Honorários Sucumbenciais (${state.succumbenceFeePct}%): ${formatCentsBRL(result.succumbenceFeesCents)}`
      : '',
    `• Total do Escritório: ${formatCentsBRL(result.officeTotalCents)}`,
    `• REPASSE LÍQUIDO AO CLIENTE: ${formatCentsBRL(result.clientNetCents)}`,
    assumptions.length > 0 ? '\nPREMISSAS E RESSALVAS DO CÁLCULO:\n' + assumptions.map((a) => `- ${a}`).join('\n') : '',
    chatInstructions.length > 0
      ? '\nINSTRUÇÕES REGISTRADAS NO COPILOTO:\n' + chatInstructions.map((i, idx) => `${idx + 1}. ${i}`).join('\n')
      : '',
    auditHash ? `\nAUDITORIA SHA-256: ${auditHash}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
