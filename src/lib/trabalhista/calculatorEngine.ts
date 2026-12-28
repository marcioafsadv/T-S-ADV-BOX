import {
  MOTIVO_DESLIGAMENTO_LABELS,
  type ExtractionAuditLog,
  type TrabalhistaFormValues,
} from './schema';

/**
 * ============================================================================
 * MOTOR DE CÁLCULO DETERMINÍSTICO CLT (ARITMÉTICA EXATA EM CENTAVOS INTEIROS)
 * Zero IA na conta • 100% funções puras • Memória auditável linha a linha
 * ============================================================================
 */

export type Cents = number;

export function toCents(reais: number): Cents {
  if (!Number.isFinite(reais)) return 0;
  return Math.round(reais * 100);
}

export function fromCents(cents: Cents): number {
  return Math.round(cents) / 100;
}

export function formatCentsBRL(cents: Cents): string {
  return fromCents(cents).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function mulRatioCents(cents: Cents, numerator: number, denominator: number): Cents {
  if (!Number.isFinite(cents) || denominator === 0) return 0;
  return Math.round((cents * numerator) / denominator);
}

export function applyPctCents(cents: Cents, pct: number): Cents {
  if (!Number.isFinite(cents) || !Number.isFinite(pct)) return 0;
  return Math.round((cents * pct) / 100);
}

// ---------------- DATAS DETERMINÍSTICAS (SEM DRIFT DE FUSO HORÁRIO) ----------------

function parseIsoUtc(iso: string): Date {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date(Date.UTC(2026, 0, 1));
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function formatUtcIso(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatIsoBr(iso: string): string {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseIsoUtc(iso);
  d.setUTCDate(d.getUTCDate() + Math.round(days));
  return formatUtcIso(d);
}

export function calculateFullYears(admissionIso: string, dismissalIso: string): number {
  const adm = parseIsoUtc(admissionIso);
  const dis = parseIsoUtc(dismissalIso);
  if (dis <= adm) return 0;
  let years = dis.getUTCFullYear() - adm.getUTCFullYear();
  const anniversary = new Date(
    Date.UTC(dis.getUTCFullYear(), adm.getUTCMonth(), adm.getUTCDate())
  );
  if (dis < anniversary) years -= 1;
  return Math.max(0, years);
}

export function calculateTotalContractMonths(admissionIso: string, dismissalIso: string): number {
  const adm = parseIsoUtc(admissionIso);
  const dis = parseIsoUtc(dismissalIso);
  if (dis <= adm) return 0;
  const diffDays = Math.round((dis.getTime() - adm.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, Math.round(diffDays / 30));
}

/** Aviso prévio proporcional — Lei 12.506/2011: 30 dias + 3 dias por ano completo (teto 90 dias) */
export function calculateProportionalNoticeDays(
  admissionIso: string,
  dismissalIso: string
): number {
  const fullYears = calculateFullYears(admissionIso, dismissalIso);
  return Math.min(90, 30 + fullYears * 3);
}

/** 13º proporcional no ano da saída — Lei 4.090/62 (fração >= 15 dias = +1/12) */
export function calculateThirteenthAvos(admissionIso: string, effectiveEndIso: string): number {
  const adm = parseIsoUtc(admissionIso);
  const end = parseIsoUtc(effectiveEndIso);
  if (end < adm) return 0;

  const yearStart = new Date(Date.UTC(end.getUTCFullYear(), 0, 1));
  const start = adm > yearStart ? adm : yearStart;

  let avos = 0;
  for (let m = start.getUTCMonth(); m <= end.getUTCMonth(); m++) {
    const firstDay = m === start.getUTCMonth() ? start.getUTCDate() : 1;
    const lastDayOfMonth = new Date(Date.UTC(end.getUTCFullYear(), m + 1, 0)).getUTCDate();
    const lastDay = m === end.getUTCMonth() ? end.getUTCDate() : lastDayOfMonth;
    const daysWorked = lastDay - firstDay + 1;
    if (daysWorked >= 15) avos += 1;
  }
  return Math.min(12, avos);
}

/** Férias proporcionais no período aquisitivo atual — Art. 146 CLT (fração >= 15 dias = +1/12) */
export function calculateProportionalVacationAvos(
  admissionIso: string,
  effectiveEndIso: string
): number {
  const adm = parseIsoUtc(admissionIso);
  const end = parseIsoUtc(effectiveEndIso);
  if (end < adm) return 0;

  let periodStart = new Date(
    Date.UTC(adm.getUTCFullYear(), adm.getUTCMonth(), adm.getUTCDate())
  );
  while (true) {
    const nextYear = new Date(
      Date.UTC(
        periodStart.getUTCFullYear() + 1,
        periodStart.getUTCMonth(),
        periodStart.getUTCDate()
      )
    );
    if (nextYear <= end) {
      periodStart = nextYear;
    } else {
      break;
    }
  }

  let months =
    (end.getUTCFullYear() - periodStart.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - periodStart.getUTCMonth());
  let dayDiff = end.getUTCDate() - periodStart.getUTCDate() + 1;
  if (dayDiff < 0) {
    months -= 1;
    dayDiff += 30;
  }
  if (dayDiff >= 15) months += 1;
  return Math.max(0, Math.min(12, months));
}

/** Tabela progressiva INSS empregado em centavos inteiros */
export function calculateProgressiveInssCents(baseCents: Cents): Cents {
  const val = Math.max(0, Math.round(baseCents));
  if (val === 0) return 0;
  const brackets: Array<{ limitCents: Cents; pct: number }> = [
    { limitCents: 151800, pct: 7.5 },
    { limitCents: 279388, pct: 9.0 },
    { limitCents: 419083, pct: 12.0 },
    { limitCents: 815741, pct: 14.0 },
  ];
  let prev = 0;
  let total = 0;
  for (const b of brackets) {
    if (val <= prev) break;
    const slice = Math.min(val, b.limitCents) - prev;
    if (slice > 0) total += applyPctCents(slice, b.pct);
    prev = b.limitCents;
  }
  return total;
}

// ---------------- TIPOS DE RESULTADO E MEMÓRIA AUDITÁVEL ----------------

export type LiquidationGroup =
  | 'rescisoria'
  | 'fgts_multas'
  | 'merito'
  | 'encargos'
  | 'honorarios';

export const LIQUIDATION_GROUP_LABELS: Record<LiquidationGroup, string> = {
  rescisoria: 'Verbas Rescisórias',
  fgts_multas: 'FGTS e Multas',
  merito: 'Mérito / Reclamação',
  encargos: 'Encargos (Isolados)',
  honorarios: 'Honorários Sucumbenciais',
};

export interface LiquidationLineItem {
  id: string;
  grupo: LiquidationGroup;
  verba: string;
  competenciaOuAvos: string;
  formula: string;
  baseCents: Cents;
  abatimentoCents: Cents;
  subtotalCents: Cents;
  fundamentoLegal: string;
}

export interface TrabalhistaLiquidationResult {
  // Metadados temporais
  anosCompletos: number;
  mesesContratoEstimados: number;
  diasAvisoPrevio: number;
  dataFinalProjetada: string;
  avos13: number;
  avosFeriasProporcionais: number;

  // Totais separados por bloco (em centavos inteiros)
  verbasRescisoriasBrutoCents: Cents;
  fgtsEMultasCents: Cents;
  verbasMeritoReclamacaoCents: Cents;
  encargosInssEmpregadoCents: Cents;
  encargosInssPatronalCents: Cents;
  encargosFgtsIsoladoCents: Cents;
  encargosTotaisCents: Cents;
  honorariosSucumbenciaCents: Cents;

  // Atualização monetária e juros (Leque E)
  principalBrutoCents: Cents; // Rescisórias + FGTS/Multas + Mérito
  correcaoMonetariaCents: Cents;
  jurosMoraCents: Cents;
  totalAtualizadoCents: Cents; // Principal + Correção + Juros
  totalGeralLiquidadoCents: Cents; // Total Atualizado + Honorários (+ INSS Patronal se não isolado)
  creditoLiquidoReclamanteCents: Cents;

  // Memória auditável linha a linha
  linhas: LiquidationLineItem[];
}

/**
 * Executa a liquidação determinística completa dos 5 leques em centavos inteiros.
 */
export function calculateTrabalhistaLiquidation(
  input: TrabalhistaFormValues
): TrabalhistaLiquidationResult {
  const {
    contratoRescisao: a,
    jornadaAdicionais: b,
    diferencasAbatimentos: c,
    indenizacoesMultas: d,
    liquidacaoHonorarios: e,
  } = input;

  const linhas: LiquidationLineItem[] = [];
  const salaryCents = toCents(a.salarioBase);
  const minWageCents = toCents(b.salarioMinimoReferencia);

  const anosCompletos = calculateFullYears(a.dataAdmissao, a.dataDemissao);
  const mesesContratoEstimados = calculateTotalContractMonths(a.dataAdmissao, a.dataDemissao);
  const diasAvisoPrevio = calculateProportionalNoticeDays(a.dataAdmissao, a.dataDemissao);
  const dismissalDay = Math.min(30, parseIsoUtc(a.dataDemissao).getUTCDate());

  const isJustaCausa = a.motivoDesligamento === 'justa_causa';
  const isPedidoDemissao = a.motivoDesligamento === 'pedido_demissao';
  const isAcordo = a.motivoDesligamento === 'acordo_484a';
  const isSemJustaOuIndireta =
    a.motivoDesligamento === 'sem_justa_causa' || a.motivoDesligamento === 'rescisao_indireta';

  // ==================== LEQUE A: VERBAS RESCISÓRIAS (BRUTO) ====================
  const saldoSalarioCents = mulRatioCents(salaryCents, dismissalDay, 30);
  linhas.push({
    id: 'res-saldo-salario',
    grupo: 'rescisoria',
    verba: 'Saldo de Salário',
    competenciaOuAvos: `${dismissalDay}/30 dias`,
    formula: `${formatCentsBRL(salaryCents)} ÷ 30 × ${dismissalDay}d`,
    baseCents: salaryCents,
    abatimentoCents: 0,
    subtotalCents: saldoSalarioCents,
    fundamentoLegal: 'Art. 459 CLT',
  });

  // Aviso prévio proporcional (30d + Lei 12.506/2011)
  let avisoCents = 0;
  let dataFinalProjetada = a.dataDemissao;
  if (a.avisoPrevioIndenizado && (isSemJustaOuIndireta || isAcordo)) {
    const avisoIntegralCents = mulRatioCents(salaryCents, diasAvisoPrevio, 30);
    avisoCents = isAcordo ? mulRatioCents(avisoIntegralCents, 1, 2) : avisoIntegralCents;
    if (a.projetarAvisoPrevio) {
      dataFinalProjetada = addDaysIso(a.dataDemissao, diasAvisoPrevio);
    }
    linhas.push({
      id: 'res-aviso-previo',
      grupo: 'rescisoria',
      verba: isAcordo
        ? 'Aviso Prévio Indenizado (50% — Acordo)'
        : 'Aviso Prévio Proporcional Indenizado',
      competenciaOuAvos: `${diasAvisoPrevio} dias (${anosCompletos}a)`,
      formula: isAcordo
        ? `(${formatCentsBRL(salaryCents)} ÷ 30 × ${diasAvisoPrevio}d) × 50%`
        : `${formatCentsBRL(salaryCents)} ÷ 30 × ${diasAvisoPrevio}d`,
      baseCents: salaryCents,
      abatimentoCents: 0,
      subtotalCents: avisoCents,
      fundamentoLegal: isAcordo ? 'Art. 484-A CLT' : 'Art. 487 CLT + Lei 12.506/2011',
    });
  }

  // 13º Salário Proporcional
  const avos13 = isJustaCausa ? 0 : calculateThirteenthAvos(a.dataAdmissao, dataFinalProjetada);
  const decimoTerceiroCents = mulRatioCents(salaryCents, avos13, 12);
  if (decimoTerceiroCents > 0) {
    linhas.push({
      id: 'res-13-proporcional',
      grupo: 'rescisoria',
      verba: '13º Salário Proporcional',
      competenciaOuAvos: `${avos13}/12 avos`,
      formula: `${formatCentsBRL(salaryCents)} ÷ 12 × ${avos13}${avisoCents > 0 && a.projetarAvisoPrevio ? ' (c/ projeção OJ 82)' : ''}`,
      baseCents: salaryCents,
      abatimentoCents: 0,
      subtotalCents: decimoTerceiroCents,
      fundamentoLegal: 'Lei 4.090/1962 + OJ 82 SDI-1 TST',
    });
  }

  // Férias Vencidas + 1/3
  if (a.feriasVencidasPeriodos > 0) {
    const feriasVencBase = salaryCents * a.feriasVencidasPeriodos;
    const feriasVencTerco = mulRatioCents(feriasVencBase, 1, 3);
    const totalFeriasVenc = feriasVencBase + feriasVencTerco;
    linhas.push({
      id: 'res-ferias-vencidas',
      grupo: 'rescisoria',
      verba: 'Férias Vencidas + 1/3 Constitucional',
      competenciaOuAvos: `${a.feriasVencidasPeriodos} período(s)`,
      formula: `(${formatCentsBRL(salaryCents)} × ${a.feriasVencidasPeriodos}) + 1/3 (${formatCentsBRL(feriasVencTerco)})`,
      baseCents: feriasVencBase,
      abatimentoCents: 0,
      subtotalCents: totalFeriasVenc,
      fundamentoLegal: 'Art. 146 CLT + Art. 7º, XVII, CF',
    });
  }

  // Férias Proporcionais + 1/3 (Súmula 171 TST: não devidas na justa causa)
  const avosFeriasProporcionais = isJustaCausa
    ? 0
    : calculateProportionalVacationAvos(a.dataAdmissao, dataFinalProjetada);
  if (avosFeriasProporcionais > 0) {
    const feriasPropBase = mulRatioCents(salaryCents, avosFeriasProporcionais, 12);
    const feriasPropTerco = mulRatioCents(feriasPropBase, 1, 3);
    const totalFeriasProp = feriasPropBase + feriasPropTerco;
    linhas.push({
      id: 'res-ferias-proporcionais',
      grupo: 'rescisoria',
      verba: 'Férias Proporcionais + 1/3 Constitucional',
      competenciaOuAvos: `${avosFeriasProporcionais}/12 avos`,
      formula: `(${formatCentsBRL(salaryCents)} ÷ 12 × ${avosFeriasProporcionais}) + 1/3 (${formatCentsBRL(feriasPropTerco)})`,
      baseCents: feriasPropBase,
      abatimentoCents: 0,
      subtotalCents: totalFeriasProp,
      fundamentoLegal: 'Art. 146 CLT + Súmula 171 TST',
    });
  }

  const verbasRescisoriasBrutoCents = linhas
    .filter((l) => l.grupo === 'rescisoria')
    .reduce((acc, l) => acc + l.subtotalCents, 0);

  // Acumuladores de base salarial de mérito (para FGTS reflexo e INSS)
  let baseSalarialMeritoParaFgtsCents = 0;
  let baseSalarialMeritoParaInssCents = 0;

  // ==================== LEQUE B: JORNADA E ADICIONAIS ====================
  if (b.incluirVerbasMerito) {
    const months = b.mesesApuracao;
    const divisor = b.divisorMensal;
    const hourlyRateCents = salaryCents / divisor; // usado dentro de Math.round abaixo

    // B1. Horas Extras 50%
    if (b.horasExtras50Mensais > 0) {
      const he50Principal = Math.round(hourlyRateCents * 1.5 * b.horasExtras50Mensais * months);
      const he50Dsr = b.incluirReflexosDsr ? applyPctCents(he50Principal, b.dsrPercentual) : 0;
      const baseRef = he50Principal + he50Dsr;
      const he50Ref13 = mulRatioCents(baseRef, 1, 12);
      const he50RefFerias = mulRatioCents(baseRef, 4, 36); // 1/12 + 1/3
      const subtotal = baseRef + he50Ref13 + he50RefFerias;
      baseSalarialMeritoParaFgtsCents += baseRef + he50Ref13;
      baseSalarialMeritoParaInssCents += baseRef + he50Ref13;

      linhas.push({
        id: 'mer-he-50',
        grupo: 'merito',
        verba: 'Horas Extras 50% + Reflexos (DSR, 13º, Férias+1/3)',
        competenciaOuAvos: `${b.horasExtras50Mensais}h/mês × ${months}m`,
        formula: `(${formatCentsBRL(salaryCents)} ÷ ${divisor} × 1,5 × ${b.horasExtras50Mensais}h × ${months}m) + DSR ${formatCentsBRL(he50Dsr)} + 13º/Férias ${formatCentsBRL(he50Ref13 + he50RefFerias)}`,
        baseCents: he50Principal,
        abatimentoCents: 0,
        subtotalCents: subtotal,
        fundamentoLegal: 'Art. 7º, XVI, CF + Art. 59 CLT + Súmula 172 TST',
      });
    }

    // B2. Horas Extras 100%
    if (b.horasExtras100Mensais > 0) {
      const he100Principal = Math.round(hourlyRateCents * 2.0 * b.horasExtras100Mensais * months);
      const he100Dsr = b.incluirReflexosDsr ? applyPctCents(he100Principal, b.dsrPercentual) : 0;
      const baseRef = he100Principal + he100Dsr;
      const he100Ref13 = mulRatioCents(baseRef, 1, 12);
      const he100RefFerias = mulRatioCents(baseRef, 4, 36);
      const subtotal = baseRef + he100Ref13 + he100RefFerias;
      baseSalarialMeritoParaFgtsCents += baseRef + he100Ref13;
      baseSalarialMeritoParaInssCents += baseRef + he100Ref13;

      linhas.push({
        id: 'mer-he-100',
        grupo: 'merito',
        verba: 'Horas Extras 100% (Dom./Fer.) + Reflexos',
        competenciaOuAvos: `${b.horasExtras100Mensais}h/mês × ${months}m`,
        formula: `(${formatCentsBRL(salaryCents)} ÷ ${divisor} × 2,0 × ${b.horasExtras100Mensais}h × ${months}m) + DSR ${formatCentsBRL(he100Dsr)} + 13º/Férias ${formatCentsBRL(he100Ref13 + he100RefFerias)}`,
        baseCents: he100Principal,
        abatimentoCents: 0,
        subtotalCents: subtotal,
        fundamentoLegal: 'Art. 7º, XVI, CF + Lei 605/1949',
      });
    }

    // B3. Adicional Noturno (Art. 73 CLT — hora reduzida urbana 52m30s)
    if (b.adicionalNoturnoHorasMensais > 0 && b.adicionalNoturnoPercentual > 0) {
      const fatorReducao = b.aplicarHoraNoturnaReduzida ? 60 / 52.5 : 1;
      const horasComputadasMes = b.adicionalNoturnoHorasMensais * fatorReducao;
      const noturnoPrincipal = Math.round(
        hourlyRateCents * (b.adicionalNoturnoPercentual / 100) * horasComputadasMes * months
      );
      const noturnoDsr = b.incluirReflexosDsr ? applyPctCents(noturnoPrincipal, b.dsrPercentual) : 0;
      const baseRef = noturnoPrincipal + noturnoDsr;
      const ref13 = mulRatioCents(baseRef, 1, 12);
      const refFerias = mulRatioCents(baseRef, 4, 36);
      const subtotal = baseRef + ref13 + refFerias;
      baseSalarialMeritoParaFgtsCents += baseRef + ref13;
      baseSalarialMeritoParaInssCents += baseRef + ref13;

      linhas.push({
        id: 'mer-adicional-noturno',
        grupo: 'merito',
        verba: `Adicional Noturno (${b.adicionalNoturnoPercentual}%${b.aplicarHoraNoturnaReduzida ? ', hora 52m30s' : ''}) + Reflexos`,
        competenciaOuAvos: `${b.adicionalNoturnoHorasMensais}h/mês × ${months}m`,
        formula: `(${formatCentsBRL(salaryCents)} ÷ ${divisor} × ${b.adicionalNoturnoPercentual}% × ${horasComputadasMes.toFixed(2)}h × ${months}m) + reflexos`,
        baseCents: noturnoPrincipal,
        abatimentoCents: 0,
        subtotalCents: subtotal,
        fundamentoLegal: 'Art. 73, caput e §1º, CLT + Súmula 60 TST',
      });
    }

    // B4. Insalubridade ou Periculosidade
    let riscoMensalCents = 0;
    let riscoTitulo = '';
    let riscoFundamento = '';
    if (b.adicionalRisco === 'insalubridade_10') {
      riscoMensalCents = applyPctCents(minWageCents, 10);
      riscoTitulo = 'Adicional de Insalubridade — Grau Mínimo (10%)';
      riscoFundamento = 'Art. 192 CLT (base: salário mínimo)';
    } else if (b.adicionalRisco === 'insalubridade_20') {
      riscoMensalCents = applyPctCents(minWageCents, 20);
      riscoTitulo = 'Adicional de Insalubridade — Grau Médio (20%)';
      riscoFundamento = 'Art. 192 CLT (base: salário mínimo)';
    } else if (b.adicionalRisco === 'insalubridade_40') {
      riscoMensalCents = applyPctCents(minWageCents, 40);
      riscoTitulo = 'Adicional de Insalubridade — Grau Máximo (40%)';
      riscoFundamento = 'Art. 192 CLT (base: salário mínimo)';
    } else if (b.adicionalRisco === 'periculosidade_30') {
      riscoMensalCents = applyPctCents(salaryCents, 30);
      riscoTitulo = 'Adicional de Periculosidade (30%)';
      riscoFundamento = 'Art. 193, §1º, CLT (base: salário-base)';
    }

    if (riscoMensalCents > 0) {
      const riscoPrincipal = riscoMensalCents * months;
      const ref13 = mulRatioCents(riscoPrincipal, 1, 12);
      const refFerias = mulRatioCents(riscoPrincipal, 4, 36);
      const subtotal = riscoPrincipal + ref13 + refFerias;
      baseSalarialMeritoParaFgtsCents += riscoPrincipal + ref13;
      baseSalarialMeritoParaInssCents += riscoPrincipal + ref13;

      linhas.push({
        id: 'mer-adicional-risco',
        grupo: 'merito',
        verba: `${riscoTitulo} + Reflexos`,
        competenciaOuAvos: `${months} meses`,
        formula: `(${formatCentsBRL(riscoMensalCents)}/mês × ${months}m) + 13º ${formatCentsBRL(ref13)} + Férias+1/3 ${formatCentsBRL(refFerias)}`,
        baseCents: riscoPrincipal,
        abatimentoCents: 0,
        subtotalCents: subtotal,
        fundamentoLegal: riscoFundamento,
      });
    }

    // B5. Acúmulo / Desvio de Função
    if (b.acumuloDesvioAtivo && b.acumuloDesvioPercentual > 0 && b.acumuloDesvioMeses > 0) {
      const mensalCents = applyPctCents(salaryCents, b.acumuloDesvioPercentual);
      const principal = mensalCents * b.acumuloDesvioMeses;
      const ref13 = mulRatioCents(principal, 1, 12);
      const refFerias = mulRatioCents(principal, 4, 36);
      const subtotal = principal + ref13 + refFerias;
      baseSalarialMeritoParaFgtsCents += principal + ref13;
      baseSalarialMeritoParaInssCents += principal + ref13;

      linhas.push({
        id: 'mer-acumulo-desvio',
        grupo: 'merito',
        verba: `Plus Salarial — Acúmulo / Desvio de Função (${b.acumuloDesvioPercentual}%) + Reflexos`,
        competenciaOuAvos: `${b.acumuloDesvioMeses} meses`,
        formula: `(${formatCentsBRL(salaryCents)} × ${b.acumuloDesvioPercentual}% × ${b.acumuloDesvioMeses}m) + 13º/Férias ${formatCentsBRL(ref13 + refFerias)}`,
        baseCents: principal,
        abatimentoCents: 0,
        subtotalCents: subtotal,
        fundamentoLegal: 'Art. 456 e Art. 468 CLT',
      });
    }
  }

  // ==================== LEQUE C: DIFERENÇAS E ABATIMENTOS POR COMPETÊNCIA ====================
  for (const item of c.itens) {
    const devidoCents = toCents(item.valorDevido);
    const abatidoRawCents = toCents(item.valorAbatido);
    const abatidoCents = Math.min(devidoCents, abatidoRawCents);
    const liquidoCents = Math.max(0, devidoCents - abatidoCents);

    if (item.incideFgts && liquidoCents > 0) {
      baseSalarialMeritoParaFgtsCents += liquidoCents;
      baseSalarialMeritoParaInssCents += liquidoCents;
    }

    linhas.push({
      id: `dif-${item.id}`,
      grupo: 'merito',
      verba: item.descricao || 'Diferença Salarial',
      competenciaOuAvos: item.competencia.split('-').reverse().join('/'),
      formula: `${formatCentsBRL(devidoCents)} − ${formatCentsBRL(abatidoCents)} (abatimento)`,
      baseCents: devidoCents,
      abatimentoCents: abatidoCents,
      subtotalCents: liquidoCents,
      fundamentoLegal: 'Art. 457 CLT + OJ 415 SDI-1 TST (dedução)',
    });
  }

  // ==================== LEQUE D: INDENIZAÇÕES E MULTAS ====================
  // D1. Seguro-Desemprego Indenizado (Súmula 389 TST)
  if (d.seguroDesempregoIndenizado && d.seguroDesempregoParcelas > 0 && d.seguroDesempregoValorParcela > 0) {
    const parcelaCents = toCents(d.seguroDesempregoValorParcela);
    const totalSeguroCents = parcelaCents * d.seguroDesempregoParcelas;
    linhas.push({
      id: 'ind-seguro-desemprego',
      grupo: 'merito',
      verba: 'Indenização Substitutiva — Seguro-Desemprego',
      competenciaOuAvos: `${d.seguroDesempregoParcelas} parcela(s)`,
      formula: `${d.seguroDesempregoParcelas} × ${formatCentsBRL(parcelaCents)}`,
      baseCents: totalSeguroCents,
      abatimentoCents: 0,
      subtotalCents: totalSeguroCents,
      fundamentoLegal: 'Súmula 389, II, TST',
    });
  }

  // D2. Danos Morais
  const danosMoraisCents = toCents(d.danosMorais);
  if (danosMoraisCents > 0) {
    linhas.push({
      id: 'ind-danos-morais',
      grupo: 'merito',
      verba: 'Indenização por Danos Morais / Extrapatrimoniais',
      competenciaOuAvos: 'Verba indenizatória',
      formula: 'Valor arbitrado / pleiteado',
      baseCents: danosMoraisCents,
      abatimentoCents: 0,
      subtotalCents: danosMoraisCents,
      fundamentoLegal: 'Art. 223-G CLT + Art. 5º, X, CF',
    });
  }

  // D3. Outras Indenizações
  const outrasIndCents = toCents(d.outrasIndenizacoes);
  if (outrasIndCents > 0) {
    linhas.push({
      id: 'ind-outras',
      grupo: 'merito',
      verba: d.outrasIndenizacoesDescricao.trim() || 'Outras Indenizações',
      competenciaOuAvos: 'Verba indenizatória',
      formula: 'Valor informado',
      baseCents: outrasIndCents,
      abatimentoCents: 0,
      subtotalCents: outrasIndCents,
      fundamentoLegal: 'Art. 186 e Art. 927 CC c/c Art. 8º CLT',
    });
  }

  // ==================== BLOCO FGTS E MULTAS ====================
  // FGTS 8% sobre rescisórias salariais (saldo + aviso + 13º)
  const baseFgtsRescisorias = saldoSalarioCents + avisoCents + decimoTerceiroCents;
  const fgtsRescisoriasCents =
    !isJustaCausa && !isPedidoDemissao ? applyPctCents(baseFgtsRescisorias, 8) : 0;
  if (fgtsRescisoriasCents > 0) {
    linhas.push({
      id: 'fgts-rescisorias',
      grupo: 'fgts_multas',
      verba: 'FGTS sobre Verbas Rescisórias (8%)',
      competenciaOuAvos: '8% s/ saldo, aviso e 13º',
      formula: `${formatCentsBRL(baseFgtsRescisorias)} × 8%`,
      baseCents: baseFgtsRescisorias,
      abatimentoCents: 0,
      subtotalCents: fgtsRescisoriasCents,
      fundamentoLegal: 'Art. 15 Lei 8.036/1990',
    });
  }

  // FGTS 8% reflexo sobre verbas de mérito/diferenças
  const fgtsMeritoCents = applyPctCents(baseSalarialMeritoParaFgtsCents, 8);
  if (fgtsMeritoCents > 0) {
    linhas.push({
      id: 'fgts-merito',
      grupo: 'fgts_multas',
      verba: 'FGTS Reflexo sobre Verbas Salariais de Mérito (8%)',
      competenciaOuAvos: '8% s/ verbas salariais',
      formula: `${formatCentsBRL(baseSalarialMeritoParaFgtsCents)} × 8%`,
      baseCents: baseSalarialMeritoParaFgtsCents,
      abatimentoCents: 0,
      subtotalCents: fgtsMeritoCents,
      fundamentoLegal: 'Art. 15 Lei 8.036/1990 + Súmula 63 TST',
    });
  }

  // Multa FGTS (40% ou 20% no acordo Art. 484-A)
  const fgtsContratoBaseCents =
    a.saldoFgtsInformado !== null
      ? toCents(a.saldoFgtsInformado)
      : applyPctCents(salaryCents * mesesContratoEstimados, 8);
  const fgtsTotalParaMultaCents = fgtsContratoBaseCents + fgtsRescisoriasCents + fgtsMeritoCents;
  const multaFgtsPct = isSemJustaOuIndireta ? 40 : isAcordo ? 20 : 0;
  const multaFgtsCents = multaFgtsPct > 0 ? applyPctCents(fgtsTotalParaMultaCents, multaFgtsPct) : 0;
  if (multaFgtsCents > 0) {
    linhas.push({
      id: 'fgts-multa',
      grupo: 'fgts_multas',
      verba: `Multa Rescisória do FGTS (${multaFgtsPct}%)`,
      competenciaOuAvos: a.saldoFgtsInformado !== null ? 'Extrato informado' : `${mesesContratoEstimados}m estim.`,
      formula: `${formatCentsBRL(fgtsTotalParaMultaCents)} × ${multaFgtsPct}%`,
      baseCents: fgtsTotalParaMultaCents,
      abatimentoCents: 0,
      subtotalCents: multaFgtsCents,
      fundamentoLegal: isAcordo ? 'Art. 484-A, I, "b", CLT' : 'Art. 18, §1º, Lei 8.036/1990',
    });
  }

  // Multa Art. 477 §8º CLT
  if (d.multaArt477 && salaryCents > 0) {
    linhas.push({
      id: 'multa-art-477',
      grupo: 'fgts_multas',
      verba: 'Multa do Art. 477, §8º, da CLT (Atraso na Quitação)',
      competenciaOuAvos: '1 remuneração',
      formula: `1 × ${formatCentsBRL(salaryCents)}`,
      baseCents: salaryCents,
      abatimentoCents: 0,
      subtotalCents: salaryCents,
      fundamentoLegal: 'Art. 477, §8º, CLT',
    });
  }

  // Multa Art. 467 CLT (50% sobre base incontroversa)
  if (d.multaArt467) {
    const base467Cents =
      d.baseIncontroversaArt467 !== null
        ? toCents(d.baseIncontroversaArt467)
        : verbasRescisoriasBrutoCents;
    const multa467Cents = applyPctCents(base467Cents, 50);
    if (multa467Cents > 0) {
      linhas.push({
        id: 'multa-art-467',
        grupo: 'fgts_multas',
        verba: 'Multa do Art. 467 da CLT (50% Verbas Incontroversas)',
        competenciaOuAvos: d.baseIncontroversaArt467 !== null ? 'Base informada' : 'Base rescisória',
        formula: `${formatCentsBRL(base467Cents)} × 50%`,
        baseCents: base467Cents,
        abatimentoCents: 0,
        subtotalCents: multa467Cents,
        fundamentoLegal: 'Art. 467 CLT',
      });
    }
  }

  const fgtsEMultasCents = linhas
    .filter((l) => l.grupo === 'fgts_multas')
    .reduce((acc, l) => acc + l.subtotalCents, 0);

  const verbasMeritoReclamacaoCents = linhas
    .filter((l) => l.grupo === 'merito')
    .reduce((acc, l) => acc + l.subtotalCents, 0);

  // ==================== LEQUE E: LIQUIDAÇÃO, ENCARGOS E HONORÁRIOS ====================
  const principalBrutoCents =
    verbasRescisoriasBrutoCents + fgtsEMultasCents + verbasMeritoReclamacaoCents;

  // Correção Monetária e Juros de Mora configuráveis
  const correcaoMonetariaCents = applyPctCents(principalBrutoCents, e.correcaoAcumuladaPct);
  const principalCorrigidoCents = principalBrutoCents + correcaoMonetariaCents;
  const jurosTotalPct = e.jurosMoraMensalPct * e.mesesJurosMora;
  const jurosMoraCents = applyPctCents(principalCorrigidoCents, jurosTotalPct);
  const totalAtualizadoCents = principalCorrigidoCents + jurosMoraCents;

  // Encargos: INSS Empregado (retido), INSS Patronal (20% isolado), FGTS vinculado (isolado)
  const baseInssTotalCents =
    saldoSalarioCents + decimoTerceiroCents + baseSalarialMeritoParaInssCents;
  const encargosInssEmpregadoCents =
    calculateProgressiveInssCents(saldoSalarioCents) +
    calculateProgressiveInssCents(decimoTerceiroCents) +
    applyPctCents(baseSalarialMeritoParaInssCents, 9); // estimativa média sobre mérito mensal
  const encargosInssPatronalCents = applyPctCents(baseInssTotalCents, 20);
  const encargosFgtsIsoladoCents = fgtsRescisoriasCents + fgtsMeritoCents;

  if (encargosInssEmpregadoCents > 0) {
    linhas.push({
      id: 'enc-inss-empregado',
      grupo: 'encargos',
      verba: 'Contribuição Previdenciária — Cota Empregado (Retenção)',
      competenciaOuAvos: 'Tabela progressiva',
      formula: `Tabela progressiva s/ saldo/13º + est. 9% s/ mérito (${formatCentsBRL(baseSalarialMeritoParaInssCents)})`,
      baseCents: baseInssTotalCents,
      abatimentoCents: 0,
      subtotalCents: encargosInssEmpregadoCents,
      fundamentoLegal: 'Art. 28 Lei 8.212/1991 + Súmula 368 TST',
    });
  }

  if (encargosInssPatronalCents > 0) {
    linhas.push({
      id: 'enc-inss-patronal',
      grupo: 'encargos',
      verba: `INSS Patronal (20%)${e.isolarInssPatronal ? ' [Isolado — recolhimento GPS/DARF]' : ''}`,
      competenciaOuAvos: '20% s/ base salarial',
      formula: `${formatCentsBRL(baseInssTotalCents)} × 20%`,
      baseCents: baseInssTotalCents,
      abatimentoCents: 0,
      subtotalCents: encargosInssPatronalCents,
      fundamentoLegal: 'Art. 22, I, Lei 8.212/1991',
    });
  }

  if (e.isolarFgtsDepositado && encargosFgtsIsoladoCents > 0) {
    linhas.push({
      id: 'enc-fgts-vinculado',
      grupo: 'encargos',
      verba: 'FGTS a Depositar em Conta Vinculada [Isolado do Líquido Direto]',
      competenciaOuAvos: '8% vinculado',
      formula: `${formatCentsBRL(fgtsRescisoriasCents)} (resc.) + ${formatCentsBRL(fgtsMeritoCents)} (mérito)`,
      baseCents: baseFgtsRescisorias + baseSalarialMeritoParaFgtsCents,
      abatimentoCents: 0,
      subtotalCents: encargosFgtsIsoladoCents,
      fundamentoLegal: 'Art. 26-A Lei 8.036/1990',
    });
  }

  // Honorários Sucumbenciais (Art. 791-A CLT: 5% a 15%)
  const honorariosSucumbenciaCents = e.incluirHonorariosSucumbencia
    ? applyPctCents(totalAtualizadoCents, e.honorariosSucumbenciaPct)
    : 0;
  if (honorariosSucumbenciaCents > 0) {
    linhas.push({
      id: 'hon-sucumbencia',
      grupo: 'honorarios',
      verba: `Honorários Advocatícios Sucumbenciais (${e.honorariosSucumbenciaPct}%)`,
      competenciaOuAvos: `${e.honorariosSucumbenciaPct}% (faixa 5%–15%)`,
      formula: `${formatCentsBRL(totalAtualizadoCents)} × ${e.honorariosSucumbenciaPct}%`,
      baseCents: totalAtualizadoCents,
      abatimentoCents: 0,
      subtotalCents: honorariosSucumbenciaCents,
      fundamentoLegal: 'Art. 791-A da CLT',
    });
  }

  const encargosTotaisCents =
    encargosInssEmpregadoCents +
    (e.isolarInssPatronal ? encargosInssPatronalCents : 0) +
    (e.isolarFgtsDepositado ? encargosFgtsIsoladoCents : 0);

  // Total geral liquidado (condenação total para reclamada)
  const totalGeralLiquidadoCents =
    totalAtualizadoCents +
    honorariosSucumbenciaCents +
    (e.isolarInssPatronal ? 0 : encargosInssPatronalCents);

  // Crédito líquido direto estimado ao reclamante
  const creditoLiquidoReclamanteCents = Math.max(
    0,
    totalAtualizadoCents -
      encargosInssEmpregadoCents -
      (e.isolarFgtsDepositado ? encargosFgtsIsoladoCents : 0)
  );

  return {
    anosCompletos,
    mesesContratoEstimados,
    diasAvisoPrevio,
    dataFinalProjetada,
    avos13,
    avosFeriasProporcionais,
    verbasRescisoriasBrutoCents,
    fgtsEMultasCents,
    verbasMeritoReclamacaoCents,
    encargosInssEmpregadoCents,
    encargosInssPatronalCents,
    encargosFgtsIsoladoCents,
    encargosTotaisCents,
    honorariosSucumbenciaCents,
    principalBrutoCents,
    correcaoMonetariaCents,
    jurosMoraCents,
    totalAtualizadoCents,
    totalGeralLiquidadoCents,
    creditoLiquidoReclamanteCents,
    linhas,
  };
}

/**
 * Gera memória de cálculo completa formatada para petição / liquidação trabalhista,
 * incluindo trilha de auditoria quando houver extração via PDF.
 */
export function formatLiquidationForPetition(
  input: TrabalhistaFormValues,
  result: TrabalhistaLiquidationResult,
  auditLog?: ExtractionAuditLog | null
): string {
  const { contratoRescisao: a, liquidacaoHonorarios: e } = input;
  const lines: string[] = [
    'MEMÓRIA DE CÁLCULO TRABALHISTA (CLT / LIQUIDAÇÃO) — TORRES & SILVA ADVOGADOS ASSOCIADOS',
    a.identificacao.trim() ? `Referência: ${a.identificacao.trim()}` : null,
    `Motivo do Desligamento: ${MOTIVO_DESLIGAMENTO_LABELS[a.motivoDesligamento]}`,
    `Vínculo: ${formatIsoBr(a.dataAdmissao)} a ${formatIsoBr(a.dataDemissao)} (${result.anosCompletos} ano(s) completo(s) | Projeção aviso: ${formatIsoBr(result.dataFinalProjetada)})`,
    `Salário-Base: ${formatCentsBRL(toCents(a.salarioBase))} | Data-base liquidação: ${formatIsoBr(e.dataBaseLiquidacao)}`,
    '',
    '=== RESUMO POR BLOCO ===',
    `1. Verbas Rescisórias (Bruto): ${formatCentsBRL(result.verbasRescisoriasBrutoCents)}`,
    `2. FGTS e Multas (Arts. 477/467 e FGTS): ${formatCentsBRL(result.fgtsEMultasCents)}`,
    `3. Verbas de Mérito / Reclamação: ${formatCentsBRL(result.verbasMeritoReclamacaoCents)}`,
    `Subtotal Principal Bruto: ${formatCentsBRL(result.principalBrutoCents)}`,
    result.correcaoMonetariaCents > 0
      ? `Correção Monetária (${e.indiceCorrecao} • ${e.correcaoAcumuladaPct}%): ${formatCentsBRL(result.correcaoMonetariaCents)}`
      : null,
    result.jurosMoraCents > 0
      ? `Juros de Mora (${e.jurosMoraMensalPct}% a.m. × ${e.mesesJurosMora}m): ${formatCentsBRL(result.jurosMoraCents)}`
      : null,
    `4. Encargos (INSS Empregado: ${formatCentsBRL(result.encargosInssEmpregadoCents)} | INSS Patronal: ${formatCentsBRL(result.encargosInssPatronalCents)} | FGTS Vinc.: ${formatCentsBRL(result.encargosFgtsIsoladoCents)})`,
    `5. Honorários Sucumbenciais (${e.honorariosSucumbenciaPct}% — Art. 791-A CLT): ${formatCentsBRL(result.honorariosSucumbenciaCents)}`,
    '',
    `TOTAL GERAL LIQUIDADO / VALOR DA CAUSA: ${formatCentsBRL(result.totalGeralLiquidadoCents)}`,
    `CRÉDITO LÍQUIDO ESTIMADO DO RECLAMANTE: ${formatCentsBRL(result.creditoLiquidoReclamanteCents)}`,
    '',
    '=== MEMÓRIA ANALÍTICA AUDITÁVEL ===',
    ...result.linhas.map(
      (l, idx) =>
        `${idx + 1}. [${LIQUIDATION_GROUP_LABELS[l.grupo]}] ${l.verba} (${l.competenciaOuAvos}) — Fórmula: ${l.formula}${l.abatimentoCents > 0 ? ` | Abatimento: -${formatCentsBRL(l.abatimentoCents)}` : ''} → ${formatCentsBRL(l.subtotalCents)} (${l.fundamentoLegal})`
    ),
  ].filter((x): x is string => x !== null);

  if (auditLog) {
    lines.push(
      '',
      '=== TRILHA DE AUDITORIA DA EXTRAÇÃO ===',
      `Arquivo: ${auditLog.fileName} | SHA-256: ${auditLog.fileHashSha256}`,
      `Prompt: ${auditLog.promptVersion} | Motor: ${auditLog.engine} (${auditLog.modelUsed})`,
      `Alterações manuais pelo advogado: ${auditLog.manualOverrides.length}`
    );
  }

  return lines.join('\n');
}
