import {
  FGTS_RESCISORIO_DEFAULT_LINE_IDS,
  MOTIVO_DESLIGAMENTO_LABELS,
  RESCISORIA_LINE_LABELS,
  type ExtractionAuditLog,
  type MotivoDesligamento,
  type RescisoriaLineId,
  type TrabalhistaFormValues,
} from './schema';

/**
 * ============================================================================
 * MOTOR DE CÁLCULO DETERMINÍSTICO CLT / PJe-CALC (CENTAVOS INTEIROS)
 * Zero IA na conta • 100% funções puras • Memória auditável linha a linha
 * Invariantes garantidas:
 *   1. Salário diário -> mensal (× 30) é a base primária única em todas as linhas
 *   2. Soma das linhas de cada grupo === subtotal do grupo
 *   3. baseFgtsRescisorio, baseMulta467 e baseHonorarios derivam das linhas marcadas (IDs + valores)
 *   4. Reconciliação exata de totalGeralLiquidado e creditoLiquidoReclamante (residual === 0)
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

// ---------------- DATAS E TIMELINE UNIFICADA (UTC DETERMINÍSTICO) ----------------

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

export function formatYmBr(ym: string): string {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  return `${m[2]}/${m[1]}`;
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseIsoUtc(iso);
  d.setUTCDate(d.getUTCDate() + Math.round(days));
  return formatUtcIso(d);
}

function addCalendarMonthsClampedUtc(base: Date, monthsToAdd: number): Date {
  const totalMonths = base.getUTCFullYear() * 12 + base.getUTCMonth() + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12;
  const lastDayOfTarget = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(base.getUTCDate(), lastDayOfTarget);
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay));
}

export function calculateFullYears(admissionIso: string, dismissalIso: string): number {
  const adm = parseIsoUtc(admissionIso);
  const dis = parseIsoUtc(dismissalIso);
  if (dis <= adm) return 0;
  let years = dis.getUTCFullYear() - adm.getUTCFullYear();
  const anniversary = addCalendarMonthsClampedUtc(adm, years * 12);
  if (dis < anniversary) years -= 1;
  return Math.max(0, years);
}

/**
 * Contagem unificada de competências mensais (YYYY-MM) com fração >= 15 dias (padrão CLT / PJe-Calc).
 */
export function calculateCompetenceMonths(admissionIso: string, effectiveEndIso: string): number {
  const adm = parseIsoUtc(admissionIso);
  const end = parseIsoUtc(effectiveEndIso);
  if (end < adm) return 0;

  let count = 0;
  let year = adm.getUTCFullYear();
  let month = adm.getUTCMonth();
  const endYear = end.getUTCFullYear();
  const endMonth = end.getUTCMonth();

  while (year < endYear || (year === endYear && month <= endMonth)) {
    const firstDay =
      year === adm.getUTCFullYear() && month === adm.getUTCMonth() ? adm.getUTCDate() : 1;
    const lastDayOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const lastDay = year === endYear && month === endMonth ? end.getUTCDate() : lastDayOfMonth;
    const daysWorked = lastDay - firstDay + 1;
    if (daysWorked >= 15) count += 1;

    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  return count;
}

export function calculateTotalContractMonths(admissionIso: string, dismissalIso: string): number {
  return Math.max(0, calculateCompetenceMonths(admissionIso, dismissalIso));
}

/** Aviso prévio proporcional — Lei 12.506/2011: 30 dias + 3 dias por ano completo (teto 90 dias) */
export function calculateProportionalNoticeDays(
  admissionIso: string,
  dismissalIso: string
): number {
  const fullYears = calculateFullYears(admissionIso, dismissalIso);
  return Math.min(90, 30 + fullYears * 3);
}

/** 13º proporcional no ano da data final efetiva — Lei 4.090/62 (competências com fração >= 15 dias) */
export function calculateThirteenthAvos(admissionIso: string, effectiveEndIso: string): number {
  const adm = parseIsoUtc(admissionIso);
  const end = parseIsoUtc(effectiveEndIso);
  if (end < adm) return 0;

  const yearStartIso = `${end.getUTCFullYear()}-01-01`;
  const effectiveStartIso = admissionIso > yearStartIso ? admissionIso : yearStartIso;
  return Math.min(12, calculateCompetenceMonths(effectiveStartIso, effectiveEndIso));
}

export interface ThirteenthCivilYearEntry {
  ano: number;
  avos: number;
  incluiProjecao: boolean;
}

export interface ThirteenthByCivilYearResult {
  porAno: ThirteenthCivilYearEntry[];
  totalAvos: number;
  detalhe: string;
}

/**
 * Calcula o 13º salário separado por ano civil (Lei 4.090/1962 + OJ 82 SDI-1 TST):
 * - Se `anosAnterioresQuitados === false`: computa todos os anos civis do vínculo (cada mês com >= 15 dias = 1/12)
 *   somados ao ano final com projeção do aviso prévio indenizado.
 * - Se `anosAnterioresQuitados === true`: computa apenas o ano civil final (com projeção do aviso quando ativa).
 */
export function calculateThirteenthByCivilYear(params: {
  admissionIso: string;
  dismissalIso: string;
  effectiveEndIso: string;
  avisoProjetadoAplicado: boolean;
  anosAnterioresQuitados: boolean;
}): ThirteenthByCivilYearResult {
  const {
    admissionIso,
    dismissalIso,
    effectiveEndIso,
    avisoProjetadoAplicado,
    anosAnterioresQuitados,
  } = params;

  const adm = parseIsoUtc(admissionIso);
  const end = parseIsoUtc(effectiveEndIso);
  if (end < adm) {
    return { porAno: [], totalAvos: 0, detalhe: '0/12 avos' };
  }

  const admYear = adm.getUTCFullYear();
  const endYear = end.getUTCFullYear();
  const startYear = anosAnterioresQuitados ? endYear : admYear;

  const porAno: ThirteenthCivilYearEntry[] = [];
  for (let year = startYear; year <= endYear; year++) {
    const yearStartIso = `${year}-01-01`;
    const yearEndIso = `${year}-12-31`;
    const segStart = year === admYear && admissionIso > yearStartIso ? admissionIso : yearStartIso;
    const segEnd = year === endYear ? effectiveEndIso : yearEndIso;
    const avos = Math.min(12, calculateCompetenceMonths(segStart, segEnd));
    if (avos > 0) {
      const incluiProjecao =
        avisoProjetadoAplicado &&
        year === endYear &&
        effectiveEndIso > dismissalIso;
      porAno.push({ ano: year, avos, incluiProjecao });
    }
  }

  const totalAvos = porAno.reduce((acc, item) => acc + item.avos, 0);
  if (porAno.length === 0) {
    return { porAno: [], totalAvos: 0, detalhe: '0/12 avos' };
  }

  if (porAno.length === 1) {
    const only = porAno[0];
    return {
      porAno,
      totalAvos,
      detalhe: `${only.avos}/12 (${only.ano}${only.incluiProjecao ? ' c/ proj.' : ''})`,
    };
  }

  const parts = porAno.map(
    (item) => `${item.avos}/12 (${item.ano}${item.incluiProjecao ? ' c/ proj.' : ''})`
  );
  return {
    porAno,
    totalAvos,
    detalhe: `${parts.join(' + ')} = ${totalAvos}/12 avos`,
  };
}

export interface NightHoursAssistantInput {
  horaEntrada: string; // "HH:MM"
  horaSaida: string; // "HH:MM"
  diasPorSemana: number; // ex.: 5, 6, 3.5 (12x36)
  excecoesMes?: number; // dias de folga/exceção no mês
  aplicarProrrogacaoSumula60?: boolean; // prorrogação após 05:00 (Súmula 60, II, TST)
}

export interface NightHoursAssistantResult {
  horasRelogioPorTurno: number;
  horasRelogioMensais: number;
  horasComputadasReduzidasMensais: number; // com fator 60/52.5 (52m30s)
  turnosMes: number;
  incluiProrrogacaoSumula60: boolean;
  resumoLabel: string;
}

function parseHhMmToMinutes(hhmm: string): number {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 0;
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return h * 60 + min;
}

/**
 * Assistente determinístico de apuração de horas noturnas (Art. 73 §1º CLT + Súmula 60, II, TST).
 * Calcula minutos na faixa urbana 22:00-05:00 + eventual prorrogação após 05:00 quando o turno atravessa a madrugada.
 */
export function calculateNightHoursAssistant(
  input: NightHoursAssistantInput
): NightHoursAssistantResult {
  const startMin = parseHhMmToMinutes(input.horaEntrada);
  let endMin = parseHhMmToMinutes(input.horaSaida);
  if (endMin <= startMin) {
    endMin += 24 * 60; // turno vira a meia-noite
  }

  // Janela noturna urbana: [22:00, 29:00] (22h às 05h do dia seguinte) e [00:00, 05:00]
  const overlap = (a1: number, a2: number, b1: number, b2: number) =>
    Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));

  const nightMinutesLate = overlap(startMin, endMin, 22 * 60, 29 * 60);
  const nightMinutesEarly = overlap(startMin, endMin, 0, 5 * 60);
  let totalNightMin = nightMinutesLate + nightMinutesEarly;

  // Prorrogação após as 05:00 (Súmula 60, II, TST): aplicável quando cumpriu período noturno até 05:00 e prorrogou
  let incluiProrrogacaoSumula60 = false;
  if (input.aplicarProrrogacaoSumula60 !== false && totalNightMin >= 180) {
    const prorrogAfter29 = endMin > 29 * 60 && startMin < 29 * 60 ? endMin - 29 * 60 : 0;
    const prorrogAfter5 =
      startMin < 5 * 60 && endMin > 5 * 60 && endMin <= 18 * 60 ? endMin - 5 * 60 : 0;
    const prorrogMin = prorrogAfter29 + prorrogAfter5;
    if (prorrogMin > 0) {
      totalNightMin += prorrogMin;
      incluiProrrogacaoSumula60 = true;
    }
  }

  const horasRelogioPorTurno = Math.round((totalNightMin / 60) * 100) / 100;
  const excecoes = Math.max(0, input.excecoesMes ?? 0);
  const turnosMes = Math.max(0, Math.round((input.diasPorSemana * 4.3333 - excecoes) * 10) / 10);
  const horasRelogioMensais = Math.round(horasRelogioPorTurno * turnosMes * 10) / 10;
  const horasComputadasReduzidasMensais =
    Math.round(horasRelogioMensais * (60 / 52.5) * 10) / 10;

  const resumoLabel = `Estimativa assistida (${input.horaEntrada}–${input.horaSaida}, ${input.diasPorSemana}d/sem${incluiProrrogacaoSumula60 ? ', Súmula 60' : ''})`;

  return {
    horasRelogioPorTurno,
    horasRelogioMensais,
    horasComputadasReduzidasMensais,
    turnosMes,
    incluiProrrogacaoSumula60,
    resumoLabel,
  };
}

export interface NightHoursCompetenceRow {
  competencia: string; // YYYY-MM
  turnosBase: number;
  datasExcluidas: string[]; // YYYY-MM-DD pertencentes exatamente a esta competência
  turnosEfetivos: number;
  horasRelogio: number;
  horasReduzidas: number;
}

export interface NightHoursByCompetenceResult {
  startYm: string;
  endYm: string;
  horasRelogioPorTurno: number;
  incluiProrrogacaoSumula60: boolean;
  competencias: NightHoursCompetenceRow[];
  totalCompetencias: number;
  totalDatasExcluidasAplicadas: number;
  datasExcluidasForaPeriodo: string[];
  totalHorasRelogio: number;
  totalHorasReduzidas: number;
  mediaHorasRelogioPorCompetencia: number;
  mediaHorasReduzidasPorCompetencia: number;
  resumoAuditoria: string;
}

/**
 * Apuração de horas noturnas competência a competência (YYYY-MM) com desconto exato
 * de "Datas excluídas específicas (YYYY-MM-DD)" apenas na competência correspondente.
 * Ex.: 2023-11-01 reduz 1 dia/turno exclusivamente em 11/2023.
 */
export function calculateNightHoursByCompetence(params: {
  horaEntrada: string;
  horaSaida: string;
  diasPorSemana: number;
  aplicarProrrogacaoSumula60?: boolean;
  startYm: string;
  endYm: string;
  admissionIso?: string;
  dismissalIso?: string;
  datasExcluidas?: string[];
}): NightHoursByCompetenceResult {
  const {
    horaEntrada,
    horaSaida,
    diasPorSemana,
    aplicarProrrogacaoSumula60 = true,
    startYm,
    endYm,
    admissionIso,
    dismissalIso,
    datasExcluidas = [],
  } = params;

  const baseShift = calculateNightHoursAssistant({
    horaEntrada,
    horaSaida,
    diasPorSemana,
    excecoesMes: 0,
    aplicarProrrogacaoSumula60,
  });

  const safeStart = /^\d{4}-\d{2}$/.test(startYm) ? startYm : '2026-01';
  const safeEnd = /^\d{4}-\d{2}$/.test(endYm) && endYm >= safeStart ? endYm : safeStart;

  const uniqueExcluidas = Array.from(
    new Set(datasExcluidas.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
  ).sort();

  const [sy, sm] = safeStart.split('-').map(Number);
  const [ey, em] = safeEnd.split('-').map(Number);
  const admYm = admissionIso && /^\d{4}-\d{2}-\d{2}$/.test(admissionIso) ? admissionIso.slice(0, 7) : null;
  const disYm = dismissalIso && /^\d{4}-\d{2}-\d{2}$/.test(dismissalIso) ? dismissalIso.slice(0, 7) : null;
  const admDay = admYm && admissionIso ? parseIsoUtc(admissionIso).getUTCDate() : 1;
  const disDay = disYm && dismissalIso ? parseIsoUtc(dismissalIso).getUTCDate() : 31;

  const competencias: NightHoursCompetenceRow[] = [];
  const appliedSet = new Set<string>();
  const turnosMesCheio = Math.round(diasPorSemana * 4.3333 * 10) / 10;

  let y = sy;
  let m = sm;
  let guard = 0;
  while ((y < ey || (y === ey && m <= em)) && guard < 120) {
    guard += 1;
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const firstActiveDay = admYm === ym ? Math.min(admDay, daysInMonth) : 1;
    const lastActiveDay = disYm === ym ? Math.min(disDay, daysInMonth) : daysInMonth;
    const activeDays = Math.max(0, lastActiveDay - firstActiveDay + 1);

    const turnosBase =
      activeDays === daysInMonth
        ? turnosMesCheio
        : Math.round(turnosMesCheio * (activeDays / daysInMonth) * 10) / 10;

    // Desconta cada data excluída EXATAMENTE da competência correspondente
    const exclNaComp = uniqueExcluidas.filter((d) => {
      if (!d.startsWith(`${ym}-`)) return false;
      const dayNum = Number(d.slice(8, 10));
      return dayNum >= firstActiveDay && dayNum <= lastActiveDay;
    });
    for (const d of exclNaComp) appliedSet.add(d);

    const turnosEfetivos = Math.max(
      0,
      Math.round((turnosBase - exclNaComp.length) * 10) / 10
    );
    const horasRelogio =
      Math.round(baseShift.horasRelogioPorTurno * turnosEfetivos * 100) / 100;
    const horasReduzidas = Math.round(horasRelogio * (60 / 52.5) * 100) / 100;

    competencias.push({
      competencia: ym,
      turnosBase,
      datasExcluidas: exclNaComp,
      turnosEfetivos,
      horasRelogio,
      horasReduzidas,
    });

    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }

  const totalCompetencias = competencias.length;
  const totalHorasRelogio =
    Math.round(competencias.reduce((acc, r) => acc + r.horasRelogio, 0) * 100) / 100;
  const totalHorasReduzidas =
    Math.round(competencias.reduce((acc, r) => acc + r.horasReduzidas, 0) * 100) / 100;
  const mediaHorasRelogioPorCompetencia =
    totalCompetencias > 0
      ? Math.round((totalHorasRelogio / totalCompetencias) * 10) / 10
      : 0;
  const mediaHorasReduzidasPorCompetencia =
    totalCompetencias > 0
      ? Math.round((totalHorasReduzidas / totalCompetencias) * 10) / 10
      : 0;

  const datasExcluidasForaPeriodo = uniqueExcluidas.filter((d) => !appliedSet.has(d));
  const totalDatasExcluidasAplicadas = appliedSet.size;

  const exclSummaryParts = competencias
    .filter((r) => r.datasExcluidas.length > 0)
    .map(
      (r) =>
        `${formatYmBr(r.competencia)}: -${r.datasExcluidas.length}d (${r.datasExcluidas.map(formatIsoBr).join(', ')})`
    );
  const resumoAuditoria =
    exclSummaryParts.length > 0
      ? `${formatYmBr(safeStart)} a ${formatYmBr(safeEnd)} | Média ${mediaHorasRelogioPorCompetencia}h/mês | Exclusões: ${exclSummaryParts.join('; ')}`
      : `${formatYmBr(safeStart)} a ${formatYmBr(safeEnd)} | Média ${mediaHorasRelogioPorCompetencia}h/mês (sem datas excluídas)`;

  return {
    startYm: safeStart,
    endYm: safeEnd,
    horasRelogioPorTurno: baseShift.horasRelogioPorTurno,
    incluiProrrogacaoSumula60: baseShift.incluiProrrogacaoSumula60,
    competencias,
    totalCompetencias,
    totalDatasExcluidasAplicadas,
    datasExcluidasForaPeriodo,
    totalHorasRelogio,
    totalHorasReduzidas,
    mediaHorasRelogioPorCompetencia,
    mediaHorasReduzidasPorCompetencia,
    resumoAuditoria,
  };
}

/** Meses calendário decorridos entre duas datas ISO (para pré-preenchimento de regime no Leque E) */
export function calculateMonthsBetweenIso(startIso: string, endIso: string): number {
  const s = parseIsoUtc(startIso);
  const e = parseIsoUtc(endIso);
  if (e <= s) return 0;
  const months =
    (e.getUTCFullYear() - s.getUTCFullYear()) * 12 + (e.getUTCMonth() - s.getUTCMonth());
  const extra = e.getUTCDate() >= s.getUTCDate() ? 0 : -1;
  return Math.max(0, months + extra);
}

/**
 * Férias proporcionais no período aquisitivo corrente — Art. 146 CLT (ciclos mensais exatos + fração >= 15 dias).
 */
export function calculateProportionalVacationAvos(
  admissionIso: string,
  effectiveEndIso: string
): number {
  const adm = parseIsoUtc(admissionIso);
  const end = parseIsoUtc(effectiveEndIso);
  if (end < adm) return 0;

  // Avança anos completos até o início do período aquisitivo corrente
  let yearsElapsed = 0;
  while (addCalendarMonthsClampedUtc(adm, (yearsElapsed + 1) * 12) <= end) {
    yearsElapsed += 1;
  }
  const periodStart = addCalendarMonthsClampedUtc(adm, yearsElapsed * 12);

  // Conta meses completos dentro do período aquisitivo corrente
  let fullMonths = 0;
  while (
    fullMonths < 12 &&
    addCalendarMonthsClampedUtc(periodStart, fullMonths + 1) <= end
  ) {
    fullMonths += 1;
  }

  // Dias trabalhados na fração restante (inclusivo)
  const remainderStart = addCalendarMonthsClampedUtc(periodStart, fullMonths);
  const remainderDays =
    Math.round((end.getTime() - remainderStart.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  const avos = fullMonths + (remainderDays >= 15 ? 1 : 0);
  return Math.max(0, Math.min(12, avos));
}

export interface PeriodCompetenceCalculation {
  competenciasIntegrais: number;
  diasProporcionaisRescisao: number; // 0 se não houver mês de rescisão parcial
  totalCompetencias: number;
  principalCents: Cents;
  labelPeriodo: string;
}

/**
 * Calcula o plus salarial para um período específico (ex.: 08/2023 a 01/2024),
 * respeitando o número exato de competências e a proporcionalidade (dias/30) no mês de rescisão.
 */
export function calculatePeriodCompetenceUnits(params: {
  startYm: string;
  endYm: string;
  dismissalIso: string;
  mensalCents: Cents;
}): PeriodCompetenceCalculation {
  const { startYm, endYm, dismissalIso, mensalCents } = params;
  const [sy, sm] = startYm.split('-').map(Number);
  const [ey, em] = endYm.split('-').map(Number);
  const dismissalYm = dismissalIso.slice(0, 7);
  const dismissalDay = Math.min(30, parseIsoUtc(dismissalIso).getUTCDate());

  let y = sy;
  let m = sm;
  let competenciasIntegrais = 0;
  let diasProporcionaisRescisao = 0;
  let principalCents = 0;

  while (y < ey || (y === ey && m <= em)) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    if (ym === dismissalYm && dismissalDay < 30) {
      diasProporcionaisRescisao = dismissalDay;
      principalCents += mulRatioCents(mensalCents, dismissalDay, 30);
    } else {
      competenciasIntegrais += 1;
      principalCents += mensalCents;
    }

    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }

  const totalCompetencias = competenciasIntegrais + (diasProporcionaisRescisao > 0 ? 1 : 0);
  const detail =
    diasProporcionaisRescisao > 0
      ? `${competenciasIntegrais}m + ${diasProporcionaisRescisao}/30d`
      : `${competenciasIntegrais} comp.`;
  const labelPeriodo = `${formatYmBr(startYm)} a ${formatYmBr(endYm)} (${detail})`;

  return {
    competenciasIntegrais,
    diasProporcionaisRescisao,
    totalCompetencias,
    principalCents,
    labelPeriodo,
  };
}

export interface ContractTimeline {
  anosCompletos: number;
  diasAvisoPrevio: number;
  avisoProjetadoAplicado: boolean;
  dataFinalProjetada: string;
  mesesContratoCompetencias: number;
  avos13: number;
  avos13PorAno: ThirteenthCivilYearEntry[];
  avos13Detalhe: string;
  avosFeriasProporcionais: number;
}

/**
 * Fonte única de verdade para avos, competências e projeção de aviso prévio.
 * Garante o mesmo número de avos e a mesma base na linha e no card.
 */
export function computeContractTimeline(params: {
  dataAdmissao: string;
  dataDemissao: string;
  motivoDesligamento: MotivoDesligamento;
  avisoPrevioIndenizado: boolean;
  projetarAvisoPrevio: boolean;
  decimoTerceiroAnosAnterioresQuitado?: boolean;
}): ContractTimeline {
  const {
    dataAdmissao,
    dataDemissao,
    motivoDesligamento,
    avisoPrevioIndenizado,
    projetarAvisoPrevio,
    decimoTerceiroAnosAnterioresQuitado = true,
  } = params;

  const isJustaCausa = motivoDesligamento === 'justa_causa';
  const supportsIndemnifiedNotice =
    motivoDesligamento === 'sem_justa_causa' ||
    motivoDesligamento === 'rescisao_indireta' ||
    motivoDesligamento === 'acordo_484a';

  const anosCompletos = calculateFullYears(dataAdmissao, dataDemissao);
  const diasAvisoPrevio = supportsIndemnifiedNotice
    ? calculateProportionalNoticeDays(dataAdmissao, dataDemissao)
    : 0;
  const avisoProjetadoAplicado =
    supportsIndemnifiedNotice && avisoPrevioIndenizado && projetarAvisoPrevio && diasAvisoPrevio > 0;

  const dataFinalProjetada = avisoProjetadoAplicado
    ? addDaysIso(dataDemissao, diasAvisoPrevio)
    : dataDemissao;

  const mesesContratoCompetencias = calculateCompetenceMonths(dataAdmissao, dataFinalProjetada);
  const thirteenth = isJustaCausa
    ? { porAno: [], totalAvos: 0, detalhe: '0/12 avos' }
    : calculateThirteenthByCivilYear({
        admissionIso: dataAdmissao,
        dismissalIso: dataDemissao,
        effectiveEndIso: dataFinalProjetada,
        avisoProjetadoAplicado,
        anosAnterioresQuitados: decimoTerceiroAnosAnterioresQuitado,
      });

  const avosFeriasProporcionais = isJustaCausa
    ? 0
    : calculateProportionalVacationAvos(dataAdmissao, dataFinalProjetada);

  return {
    anosCompletos,
    diasAvisoPrevio,
    avisoProjetadoAplicado,
    dataFinalProjetada,
    mesesContratoCompetencias,
    avos13: thirteenth.totalAvos,
    avos13PorAno: thirteenth.porAno,
    avos13Detalhe: thirteenth.detalhe,
    avosFeriasProporcionais,
  };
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

// ---------------- TIPOS DE RESULTADO, AUDITORIA DE BASES E RECONCILIAÇÃO ----------------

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
  isEstimativa?: boolean;
  auditBadge?: string;
}

export interface BaseAuditLineRef {
  id: string;
  grupo: LiquidationGroup;
  verba: string;
  subtotalCents: Cents;
}

export interface BaseAuditBreakdown {
  totalBaseCents: Cents;
  linhas: BaseAuditLineRef[];
  extraCents: Array<{ label: string; cents: Cents }>;
}

export interface LiquidationReconciliation {
  principalBrutoCents: Cents;
  correcaoMonetariaCents: Cents;
  jurosMoraCents: Cents;
  totalAtualizadoCents: Cents;
  honorariosSucumbenciaCents: Cents;
  inssPatronalIntegradoCents: Cents;
  totalGeralLiquidadoCents: Cents;
  deducaoInssEmpregadoCents: Cents;
  deducaoFgtsVinculadoCents: Cents;
  creditoLiquidoReclamanteCents: Cents;
  diferencaResidualTotalGeralCents: Cents;
  diferencaResidualLiquidoCents: Cents;
}

export type HonorariosBaseLineSummary = BaseAuditLineRef;

export interface TrabalhistaLiquidationResult {
  // Metadados temporais unificados
  anosCompletos: number;
  mesesContratoEstimados: number;
  diasAvisoPrevio: number;
  avisoProjetadoAplicado: boolean;
  dataFinalProjetada: string;
  avos13: number;
  avos13PorAno: ThirteenthCivilYearEntry[];
  avos13Detalhe: string;
  avosFeriasProporcionais: number;

  // Normalização diário -> mensal e Base composta de cálculo
  salarioUnidade: 'mensal' | 'diario';
  salarioDiarioCents: Cents | null;
  salarioMensalReferenciaCents: Cents;
  salarioBaseCents: Cents;
  plusAcumuloBaseRescisoriaCents: Cents;
  adicionalRiscoBaseRescisoriaCents: Cents;
  remuneracaoBaseRescisoriaCents: Cents;
  baseCompostaDescricao: string;

  // Auditoria completa das 3 bases derivadas das linhas marcadas (IDs + valores)
  baseFgtsRescisorioAudit: BaseAuditBreakdown;
  baseMulta467Audit: BaseAuditBreakdown;
  baseHonorariosAudit: BaseAuditBreakdown;

  // Retrocompatibilidade de campos de base
  baseIncontroversaArt467ComputadaCents: Cents;
  linhasIncontroversasArt467Usadas: string[];

  // Totais rigorosamente iguais à soma das linhas por grupo
  totaisPorGrupoCents: Record<LiquidationGroup, Cents>;
  verbasRescisoriasBrutoCents: Cents;
  fgtsEMultasCents: Cents;
  verbasMeritoReclamacaoCents: Cents;
  encargosInssEmpregadoCents: Cents;
  encargosInssPatronalCents: Cents;
  encargosFgtsIsoladoCents: Cents;
  fgtsIsoladoDoLiquido: boolean;
  encargosTotaisCents: Cents;

  // Honorários sucumbenciais auditáveis (percentual * base_computavel)
  honorariosBaseLinhas: HonorariosBaseLineSummary[];
  honorariosBaseComputavelCents: Cents;
  honorariosSucumbenciaCents: Cents;

  // Atualização monetária, juros, reconciliação exata e bloqueio sem atualização
  principalBrutoCents: Cents;
  correcaoMonetariaCents: Cents;
  jurosMoraCents: Cents;
  totalAtualizadoCents: Cents;
  totalGeralLiquidadoCents: Cents;
  creditoLiquidoReclamanteCents: Cents;
  reconciliacao: LiquidationReconciliation;
  semAtualizacaoMonetaria: boolean;
  avisoAtualizacaoMonetaria: string | null;

  // Obrigações de fazer / alvará (desligadas do crédito líquido direto) e alerta de duplicidade
  obrigacoesFazerAtivas: string[];
  seguroDesempregoDuplicado: boolean;
  adicionalNoturnoCompetenciasAudit: NightHoursByCompetenceResult | null;

  // Memória auditável linha a linha
  linhas: LiquidationLineItem[];
}

function sumGroupCents(linhas: LiquidationLineItem[], grupo: LiquidationGroup): Cents {
  return linhas.filter((l) => l.grupo === grupo).reduce((acc, l) => acc + l.subtotalCents, 0);
}

/** Formata tooltip auditável listando IDs e valores somados em uma base */
export function formatBaseAuditTooltip(title: string, breakdown: BaseAuditBreakdown): string {
  const parts: string[] = [title];
  for (const l of breakdown.linhas) {
    parts.push(`• [${l.id}] ${l.verba}: ${formatCentsBRL(l.subtotalCents)}`);
  }
  for (const ex of breakdown.extraCents) {
    parts.push(`• ${ex.label}: +${formatCentsBRL(ex.cents)}`);
  }
  parts.push(`= Total da Base: ${formatCentsBRL(breakdown.totalBaseCents)}`);
  return parts.join('\n');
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

  // ==================== 1. NORMALIZAÇÃO SALÁRIO-BASE (DIÁRIO -> MENSAL) ====================
  const isDaily =
    a.salarioUnidade === 'diario' &&
    a.salarioDiarioInformado !== null &&
    a.salarioDiarioInformado > 0;
  const salarioDiarioCents = isDaily ? toCents(a.salarioDiarioInformado!) : null;
  const salarioMensalReferenciaCents = isDaily
    ? salarioDiarioCents! * 30
    : toCents(a.salarioBase);
  const salarioBaseCents = salarioMensalReferenciaCents;
  const minWageCents = toCents(b.salarioMinimoReferencia);

  // ==================== 2. BASE COMPOSTA DE CÁLCULO ====================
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
    riscoMensalCents = applyPctCents(salarioBaseCents, 30);
    riscoTitulo = 'Adicional de Periculosidade (30%)';
    riscoFundamento = 'Art. 193, §1º, CLT (base: salário-base normalizado)';
  }

  const acumuloMensalCents =
    b.incluirVerbasMerito && b.acumuloDesvioAtivo && b.acumuloDesvioPercentual > 0
      ? applyPctCents(salarioBaseCents, b.acumuloDesvioPercentual)
      : 0;

  const plusAcumuloBaseRescisoriaCents =
    b.incluirVerbasMerito && b.acumuloDesvioAtivo && b.acumuloCompoeBaseRescisoria
      ? acumuloMensalCents
      : 0;
  const adicionalRiscoBaseRescisoriaCents =
    b.incluirVerbasMerito && b.adicionalRiscoCompoeBaseRescisoria && riscoMensalCents > 0
      ? riscoMensalCents
      : 0;

  const remuneracaoBaseRescisoriaCents =
    salarioBaseCents + plusAcumuloBaseRescisoriaCents + adicionalRiscoBaseRescisoriaCents;

  const baseParts: string[] = [
    isDaily
      ? `Salário-base ${formatCentsBRL(salarioBaseCents)} (${formatCentsBRL(salarioDiarioCents!)}/dia × 30)`
      : `Salário-base ${formatCentsBRL(salarioBaseCents)}`,
  ];
  if (plusAcumuloBaseRescisoriaCents > 0) {
    baseParts.push(
      `+ Acúmulo/Desvio ${b.acumuloDesvioPercentual}% (${formatCentsBRL(plusAcumuloBaseRescisoriaCents)})`
    );
  }
  if (adicionalRiscoBaseRescisoriaCents > 0) {
    baseParts.push(`+ Adicional de risco (${formatCentsBRL(adicionalRiscoBaseRescisoriaCents)})`);
  }
  const baseCompostaDescricao =
    baseParts.length > 1
      ? `${baseParts.join(' ')} = ${formatCentsBRL(remuneracaoBaseRescisoriaCents)}`
      : baseParts[0];

  // ==================== 3. TIMELINE UNIFICADA (AVOS POR ANO CIVIL & PROJEÇÃO) ====================
  const timeline = computeContractTimeline({
    dataAdmissao: a.dataAdmissao,
    dataDemissao: a.dataDemissao,
    motivoDesligamento: a.motivoDesligamento,
    avisoPrevioIndenizado: a.avisoPrevioIndenizado,
    projetarAvisoPrevio: a.projetarAvisoPrevio,
    decimoTerceiroAnosAnterioresQuitado: a.decimoTerceiroAnosAnterioresQuitado ?? true,
  });

  const {
    anosCompletos,
    diasAvisoPrevio,
    avisoProjetadoAplicado,
    dataFinalProjetada,
    mesesContratoCompetencias: mesesContratoEstimados,
    avos13,
    avos13PorAno,
    avos13Detalhe,
    avosFeriasProporcionais,
  } = timeline;

  const dismissalDay = Math.min(30, parseIsoUtc(a.dataDemissao).getUTCDate());
  const isJustaCausa = a.motivoDesligamento === 'justa_causa';
  const isPedidoDemissao = a.motivoDesligamento === 'pedido_demissao';
  const isAcordo = a.motivoDesligamento === 'acordo_484a';
  const isSemJustaOuIndireta =
    a.motivoDesligamento === 'sem_justa_causa' || a.motivoDesligamento === 'rescisao_indireta';

  // ==================== LEQUE A: VERBAS RESCISÓRIAS (BRUTO) ====================
  const saldoSalarioCents = mulRatioCents(remuneracaoBaseRescisoriaCents, dismissalDay, 30);
  linhas.push({
    id: 'res-saldo-salario',
    grupo: 'rescisoria',
    verba: 'Saldo de Salário',
    competenciaOuAvos: `${dismissalDay}/30 dias`,
    formula: `${formatCentsBRL(remuneracaoBaseRescisoriaCents)} ÷ 30 × ${dismissalDay}d`,
    baseCents: remuneracaoBaseRescisoriaCents,
    abatimentoCents: 0,
    subtotalCents: saldoSalarioCents,
    fundamentoLegal:
      remuneracaoBaseRescisoriaCents > salarioBaseCents
        ? 'Art. 459 CLT (base composta c/ reflexos)'
        : 'Art. 459 CLT',
  });

  let avisoCents = 0;
  if (a.avisoPrevioIndenizado && (isSemJustaOuIndireta || isAcordo) && diasAvisoPrevio > 0) {
    const avisoIntegralCents = mulRatioCents(remuneracaoBaseRescisoriaCents, diasAvisoPrevio, 30);
    avisoCents = isAcordo ? mulRatioCents(avisoIntegralCents, 1, 2) : avisoIntegralCents;
    linhas.push({
      id: 'res-aviso-previo',
      grupo: 'rescisoria',
      verba: isAcordo
        ? 'Aviso Prévio Indenizado (50% — Acordo)'
        : 'Aviso Prévio Proporcional Indenizado',
      competenciaOuAvos: `${diasAvisoPrevio} dias (${anosCompletos}a)`,
      formula: isAcordo
        ? `(${formatCentsBRL(remuneracaoBaseRescisoriaCents)} ÷ 30 × ${diasAvisoPrevio}d) × 50%`
        : `${formatCentsBRL(remuneracaoBaseRescisoriaCents)} ÷ 30 × ${diasAvisoPrevio}d`,
      baseCents: remuneracaoBaseRescisoriaCents,
      abatimentoCents: 0,
      subtotalCents: avisoCents,
      fundamentoLegal: isAcordo ? 'Art. 484-A CLT' : 'Art. 487 CLT + Lei 12.506/2011',
    });
  }

  const decimoTerceiroCents = mulRatioCents(remuneracaoBaseRescisoriaCents, avos13, 12);
  if (decimoTerceiroCents > 0) {
    linhas.push({
      id: 'res-13-proporcional',
      grupo: 'rescisoria',
      verba:
        avos13PorAno.length > 1
          ? '13º Salário (Anos Anteriores + Proporcional)'
          : '13º Salário Proporcional',
      competenciaOuAvos: avos13Detalhe,
      formula: `${formatCentsBRL(remuneracaoBaseRescisoriaCents)} ÷ 12 × ${avos13} [${avos13Detalhe}]`,
      baseCents: remuneracaoBaseRescisoriaCents,
      abatimentoCents: 0,
      subtotalCents: decimoTerceiroCents,
      fundamentoLegal: 'Lei 4.090/1962 + OJ 82 SDI-1 TST',
    });
  }

  if (a.feriasVencidasPeriodos > 0) {
    const feriasVencBase = remuneracaoBaseRescisoriaCents * a.feriasVencidasPeriodos;
    const feriasVencTerco = mulRatioCents(feriasVencBase, 1, 3);
    const totalFeriasVenc = feriasVencBase + feriasVencTerco;
    linhas.push({
      id: 'res-ferias-vencidas',
      grupo: 'rescisoria',
      verba: 'Férias Vencidas + 1/3 Constitucional',
      competenciaOuAvos: `${a.feriasVencidasPeriodos} período(s)`,
      formula: `(${formatCentsBRL(remuneracaoBaseRescisoriaCents)} × ${a.feriasVencidasPeriodos}) + 1/3 (${formatCentsBRL(feriasVencTerco)})`,
      baseCents: feriasVencBase,
      abatimentoCents: 0,
      subtotalCents: totalFeriasVenc,
      fundamentoLegal: 'Art. 146 CLT + Art. 7º, XVII, CF',
    });
  }

  if (avosFeriasProporcionais > 0) {
    const feriasPropValor = mulRatioCents(remuneracaoBaseRescisoriaCents, avosFeriasProporcionais, 12);
    const feriasPropTerco = mulRatioCents(feriasPropValor, 1, 3);
    const totalFeriasProp = feriasPropValor + feriasPropTerco;
    linhas.push({
      id: 'res-ferias-proporcionais',
      grupo: 'rescisoria',
      verba: 'Férias Proporcionais + 1/3 Constitucional',
      competenciaOuAvos: `${avosFeriasProporcionais}/12 avos`,
      formula: `(${formatCentsBRL(remuneracaoBaseRescisoriaCents)} ÷ 12 × ${avosFeriasProporcionais}) + 1/3 (${formatCentsBRL(feriasPropTerco)})${avisoProjetadoAplicado ? ` (projeção até ${formatIsoBr(dataFinalProjetada)})` : ''}`,
      baseCents: remuneracaoBaseRescisoriaCents,
      abatimentoCents: 0,
      subtotalCents: totalFeriasProp,
      fundamentoLegal: 'Art. 146 CLT + Súmula 171 TST',
    });
  }

  // Acumuladores de base salarial de mérito (para FGTS reflexo e INSS)
  let baseSalarialMeritoParaFgtsCents = 0;
  let baseSalarialMeritoParaInssCents = 0;
  let adicionalNoturnoCompetenciasAudit: NightHoursByCompetenceResult | null = null;

  // ==================== LEQUE B: JORNADA E ADICIONAIS ====================
  if (b.incluirVerbasMerito) {
    const months = b.mesesApuracao;
    const divisor = b.divisorMensal;
    const hourlyRateCents = remuneracaoBaseRescisoriaCents / divisor;

    // B1. Horas Extras 50%
    if (b.horasExtras50Mensais > 0) {
      const he50Principal = Math.round(hourlyRateCents * 1.5 * b.horasExtras50Mensais * months);
      const he50Dsr = b.incluirReflexosDsr ? applyPctCents(he50Principal, b.dsrPercentual) : 0;
      const baseRef = he50Principal + he50Dsr;
      const he50Ref13 = mulRatioCents(baseRef, 1, 12);
      const he50RefFerias = mulRatioCents(baseRef, 4, 36);
      const subtotal = baseRef + he50Ref13 + he50RefFerias;
      baseSalarialMeritoParaFgtsCents += baseRef + he50Ref13;
      baseSalarialMeritoParaInssCents += baseRef + he50Ref13;

      linhas.push({
        id: 'mer-he-50',
        grupo: 'merito',
        verba: 'Horas Extras 50% + Reflexos (DSR, 13º, Férias+1/3)',
        competenciaOuAvos: `${b.horasExtras50Mensais}h/mês × ${months}m`,
        formula: `(${formatCentsBRL(remuneracaoBaseRescisoriaCents)} ÷ ${divisor} × 1,5 × ${b.horasExtras50Mensais}h × ${months}m) + DSR ${formatCentsBRL(he50Dsr)} + 13º/Férias ${formatCentsBRL(he50Ref13 + he50RefFerias)}`,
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
        formula: `(${formatCentsBRL(remuneracaoBaseRescisoriaCents)} ÷ ${divisor} × 2,0 × ${b.horasExtras100Mensais}h × ${months}m) + DSR ${formatCentsBRL(he100Dsr)} + 13º/Férias ${formatCentsBRL(he100Ref13 + he100RefFerias)}`,
        baseCents: he100Principal,
        abatimentoCents: 0,
        subtotalCents: subtotal,
        fundamentoLegal: 'Art. 7º, XVI, CF + Lei 605/1949',
      });
    }

    // B3. Adicional Noturno (Art. 73 CLT — Média automática por competência c/ datas excluídas OR Override manual)
    const modoNoturno = b.adicionalNoturnoModo || 'override_manual';
    if (modoNoturno === 'media_competencia' && b.adicionalNoturnoPercentual > 0) {
      const startYm = b.adicionalNoturnoPeriodoInicio || a.dataAdmissao.slice(0, 7);
      const endYm = b.adicionalNoturnoPeriodoFim || a.dataDemissao.slice(0, 7);
      const compAudit = calculateNightHoursByCompetence({
        horaEntrada: b.adicionalNoturnoHoraEntrada || '22:00',
        horaSaida: b.adicionalNoturnoHoraSaida || '06:00',
        diasPorSemana: b.adicionalNoturnoDiasSemana ?? 5,
        aplicarProrrogacaoSumula60: b.adicionalNoturnoProrrogacaoSumula60 ?? true,
        startYm,
        endYm,
        admissionIso: a.dataAdmissao,
        dismissalIso: a.dataDemissao,
        datasExcluidas: b.adicionalNoturnoDatasExcluidas || [],
      });
      adicionalNoturnoCompetenciasAudit = compAudit;

      const totalHorasComputadas = b.aplicarHoraNoturnaReduzida
        ? compAudit.totalHorasReduzidas
        : compAudit.totalHorasRelogio;

      if (totalHorasComputadas > 0) {
        const noturnoPrincipal = Math.round(
          hourlyRateCents * (b.adicionalNoturnoPercentual / 100) * totalHorasComputadas
        );
        const noturnoDsr = b.incluirReflexosDsr ? applyPctCents(noturnoPrincipal, b.dsrPercentual) : 0;
        const baseRef = noturnoPrincipal + noturnoDsr;
        const ref13 = mulRatioCents(baseRef, 1, 12);
        const refFerias = mulRatioCents(baseRef, 4, 36);
        const subtotal = baseRef + ref13 + refFerias;
        baseSalarialMeritoParaFgtsCents += baseRef + ref13;
        baseSalarialMeritoParaInssCents += baseRef + ref13;

        const exclTag =
          compAudit.totalDatasExcluidasAplicadas > 0
            ? `, -${compAudit.totalDatasExcluidasAplicadas}d excl.`
            : '';

        linhas.push({
          id: 'mer-adicional-noturno',
          grupo: 'merito',
          verba: `Adicional Noturno (${b.adicionalNoturnoPercentual}%${b.aplicarHoraNoturnaReduzida ? ', hora 52m30s' : ''}) + Reflexos [Estimativa assistida]`,
          competenciaOuAvos: `${formatYmBr(compAudit.startYm)} a ${formatYmBr(compAudit.endYm)} (${compAudit.mediaHorasRelogioPorCompetencia}h/mês${exclTag})`,
          formula: `(${formatCentsBRL(remuneracaoBaseRescisoriaCents)} ÷ ${divisor} × ${b.adicionalNoturnoPercentual}% × ${totalHorasComputadas.toFixed(2)}h totais em ${compAudit.totalCompetencias} comp.) + reflexos`,
          baseCents: noturnoPrincipal,
          abatimentoCents: 0,
          subtotalCents: subtotal,
          fundamentoLegal: `Art. 73, §1º, CLT + Súmula 60 TST (${compAudit.resumoAuditoria})`,
          isEstimativa: true,
          auditBadge:
            compAudit.totalDatasExcluidasAplicadas > 0
              ? `Média p/ competência (-${compAudit.totalDatasExcluidasAplicadas} data(s) excl.)`
              : 'Média automática por competência',
        });
      }
    } else if (b.adicionalNoturnoHorasMensais > 0 && b.adicionalNoturnoPercentual > 0) {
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

      const isEst = Boolean(b.adicionalNoturnoEstimativaAtiva);
      const estSuffix = isEst
        ? ` [Estimativa${b.adicionalNoturnoEstimativaLabel ? `: ${b.adicionalNoturnoEstimativaLabel}` : ''}]`
        : '';

      linhas.push({
        id: 'mer-adicional-noturno',
        grupo: 'merito',
        verba: `Adicional Noturno (${b.adicionalNoturnoPercentual}%${b.aplicarHoraNoturnaReduzida ? ', hora 52m30s' : ''}) + Reflexos${estSuffix}`,
        competenciaOuAvos: `${b.adicionalNoturnoHorasMensais}h/mês × ${months}m`,
        formula: `(${formatCentsBRL(remuneracaoBaseRescisoriaCents)} ÷ ${divisor} × ${b.adicionalNoturnoPercentual}% × ${horasComputadasMes.toFixed(2)}h × ${months}m) + reflexos`,
        baseCents: noturnoPrincipal,
        abatimentoCents: 0,
        subtotalCents: subtotal,
        fundamentoLegal: isEst
          ? 'Art. 73, §1º, CLT + Súmula 60 TST (horas sob Estimativa — sujeito a cartões de ponto)'
          : 'Art. 73, caput e §1º, CLT + Súmula 60 TST',
        isEstimativa: isEst,
        auditBadge: 'Override manual (h/mês)',
      });
    }

    // B4. Insalubridade ou Periculosidade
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

    // B5. Acúmulo / Desvio de Função (sempre sobre salarioBaseCents normalizado + período exato c/ dias/30)
    const hasExplicitPeriod = Boolean(
      b.acumuloPeriodoInicio &&
        b.acumuloPeriodoFim &&
        b.acumuloPeriodoInicio <= b.acumuloPeriodoFim
    );
    if (
      b.acumuloDesvioAtivo &&
      acumuloMensalCents > 0 &&
      (hasExplicitPeriod || b.acumuloDesvioMeses > 0)
    ) {
      let principal = 0;
      let compLabel = '';
      let periodFormulaPart = '';

      if (hasExplicitPeriod) {
        const periodCalc = calculatePeriodCompetenceUnits({
          startYm: b.acumuloPeriodoInicio!,
          endYm: b.acumuloPeriodoFim!,
          dismissalIso: a.dataDemissao,
          mensalCents: acumuloMensalCents,
        });
        principal = periodCalc.principalCents;
        compLabel = periodCalc.labelPeriodo;
        periodFormulaPart =
          periodCalc.diasProporcionaisRescisao > 0
            ? `${periodCalc.competenciasIntegrais}m + ${periodCalc.diasProporcionaisRescisao}/30d`
            : `${periodCalc.competenciasIntegrais}m`;
      } else {
        principal = acumuloMensalCents * b.acumuloDesvioMeses;
        compLabel = `${b.acumuloDesvioMeses} meses`;
        periodFormulaPart = `${b.acumuloDesvioMeses}m`;
      }

      const ref13 = mulRatioCents(principal, 1, 12);
      const refFerias = mulRatioCents(principal, 4, 36);
      const subtotal = principal + ref13 + refFerias;
      baseSalarialMeritoParaFgtsCents += principal + ref13;
      baseSalarialMeritoParaInssCents += principal + ref13;

      linhas.push({
        id: 'mer-acumulo-desvio',
        grupo: 'merito',
        verba: `Plus Salarial — Acúmulo / Desvio de Função (${b.acumuloDesvioPercentual}%) + Reflexos`,
        competenciaOuAvos: compLabel,
        formula: `(${formatCentsBRL(salarioBaseCents)} × ${b.acumuloDesvioPercentual}% = ${formatCentsBRL(acumuloMensalCents)}/mês × ${periodFormulaPart}) + 13º/Férias ${formatCentsBRL(ref13 + refFerias)}`,
        baseCents: principal,
        abatimentoCents: 0,
        subtotalCents: subtotal,
        fundamentoLegal: b.acumuloCompoeBaseRescisoria
          ? 'Art. 456 e Art. 468 CLT (integra base rescisória)'
          : 'Art. 456 e Art. 468 CLT',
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

  // ==================== LEQUE D: INDENIZAÇÕES, MULTAS E OBRIGAÇÕES DE FAZER ====================
  const obrigacoesFazerAtivas: string[] = [];
  if (d.obrigacoesFazerAlvara?.anotacaoCtps) {
    obrigacoesFazerAtivas.push('Retificação / Anotação e Baixa em CTPS (obrigação de fazer)');
  }
  if (d.obrigacoesFazerAlvara?.fgtsDepositoAlvara) {
    obrigacoesFazerAtivas.push(
      'Depósito / Liberação de FGTS em Conta Vinculada via Alvará (isolado do líquido)'
    );
  }
  if (d.obrigacoesFazerAlvara?.seguroDesempregoGuias) {
    obrigacoesFazerAtivas.push(
      'Entrega de Guias / Alvará para Habilitação no Seguro-Desemprego (sem indenização direta)'
    );
  }
  if (d.obrigacoesFazerAlvara?.observacao?.trim()) {
    obrigacoesFazerAtivas.push(d.obrigacoesFazerAlvara.observacao.trim());
  }

  if (
    d.seguroDesempregoIndenizado &&
    d.seguroDesempregoParcelas > 0 &&
    d.seguroDesempregoValorParcela > 0
  ) {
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

  // ==================== BLOCO FGTS E MULTAS (BASES AUDITÁVEIS POR LINHA) ====================
  // 1. baseFGTSRescisorio derivada diretamente das linhas marcadas em linhasBaseFgtsRescisorio
  const fgtsRescIds = new Set(
    e.linhasBaseFgtsRescisorio && e.linhasBaseFgtsRescisorio.length > 0
      ? e.linhasBaseFgtsRescisorio
      : FGTS_RESCISORIO_DEFAULT_LINE_IDS
  );
  const linhasBaseFgtsRescisorio: BaseAuditLineRef[] = linhas
    .filter((l) => l.grupo === 'rescisoria' && fgtsRescIds.has(l.id))
    .map((l) => ({ id: l.id, grupo: l.grupo, verba: l.verba, subtotalCents: l.subtotalCents }));

  const baseFgtsRescisorioCents = linhasBaseFgtsRescisorio.reduce(
    (acc, l) => acc + l.subtotalCents,
    0
  );
  const baseFgtsRescisorioAudit: BaseAuditBreakdown = {
    totalBaseCents: baseFgtsRescisorioCents,
    linhas: linhasBaseFgtsRescisorio,
    extraCents: [],
  };

  const fgtsRescisoriasCents =
    !isJustaCausa && !isPedidoDemissao ? applyPctCents(baseFgtsRescisorioCents, 8) : 0;
  if (fgtsRescisoriasCents > 0) {
    linhas.push({
      id: 'fgts-rescisorias',
      grupo: 'fgts_multas',
      verba: 'FGTS sobre Verbas Rescisórias (8%)',
      competenciaOuAvos: `${linhasBaseFgtsRescisorio.length} linha(s) base`,
      formula: `${formatCentsBRL(baseFgtsRescisorioCents)} × 8% (${linhasBaseFgtsRescisorio.map((l) => l.id).join(' + ')})`,
      baseCents: baseFgtsRescisorioCents,
      abatimentoCents: 0,
      subtotalCents: fgtsRescisoriasCents,
      fundamentoLegal: 'Art. 15 Lei 8.036/1990',
    });
  }

  // FGTS 8% reflexo sobre verbas salariais de mérito/diferenças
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
      : applyPctCents(remuneracaoBaseRescisoriaCents * mesesContratoEstimados, 8);
  const fgtsTotalParaMultaCents = fgtsContratoBaseCents + fgtsRescisoriasCents + fgtsMeritoCents;
  const multaFgtsPct = isSemJustaOuIndireta ? 40 : isAcordo ? 20 : 0;
  const multaFgtsCents = multaFgtsPct > 0 ? applyPctCents(fgtsTotalParaMultaCents, multaFgtsPct) : 0;
  if (multaFgtsCents > 0) {
    linhas.push({
      id: 'fgts-multa',
      grupo: 'fgts_multas',
      verba: `Multa Rescisória do FGTS (${multaFgtsPct}%)`,
      competenciaOuAvos:
        a.saldoFgtsInformado !== null ? 'Extrato informado' : `${mesesContratoEstimados} comp.`,
      formula: `${formatCentsBRL(fgtsTotalParaMultaCents)} × ${multaFgtsPct}%`,
      baseCents: fgtsTotalParaMultaCents,
      abatimentoCents: 0,
      subtotalCents: multaFgtsCents,
      fundamentoLegal: isAcordo ? 'Art. 484-A, I, "b", CLT' : 'Art. 18, §1º, Lei 8.036/1990',
    });
  }

  // Multa Art. 477 §8º CLT (1 remuneração base)
  if (d.multaArt477 && remuneracaoBaseRescisoriaCents > 0) {
    linhas.push({
      id: 'multa-art-477',
      grupo: 'fgts_multas',
      verba: 'Multa do Art. 477, §8º, da CLT (Atraso na Quitação)',
      competenciaOuAvos: '1 remuneração',
      formula: `1 × ${formatCentsBRL(remuneracaoBaseRescisoriaCents)}`,
      baseCents: remuneracaoBaseRescisoriaCents,
      abatimentoCents: 0,
      subtotalCents: remuneracaoBaseRescisoriaCents,
      fundamentoLegal: 'Art. 477, §8º, CLT',
    });
  }

  // 2. baseMulta467 derivada diretamente das linhas rescisórias marcadas (ou base manual)
  const selectedIds467 = new Set(d.linhasIncontroversasArt467 || []);
  const linhasRescisoriasMarcadas467: BaseAuditLineRef[] = linhas
    .filter((l) => l.grupo === 'rescisoria' && selectedIds467.has(l.id))
    .map((l) => ({ id: l.id, grupo: l.grupo, verba: l.verba, subtotalCents: l.subtotalCents }));

  const dynamicBase467Cents = linhasRescisoriasMarcadas467.reduce(
    (acc, l) => acc + l.subtotalCents,
    0
  );
  const isManualBase467 = d.baseIncontroversaArt467 !== null;
  const baseIncontroversaArt467ComputadaCents = isManualBase467
    ? toCents(d.baseIncontroversaArt467!)
    : dynamicBase467Cents;
  const linhasIncontroversasArt467Usadas = isManualBase467
    ? ['Base manual informada']
    : linhasRescisoriasMarcadas467.map(
        (l) => RESCISORIA_LINE_LABELS[l.id as RescisoriaLineId] || l.verba
      );

  const baseMulta467Audit: BaseAuditBreakdown = {
    totalBaseCents: baseIncontroversaArt467ComputadaCents,
    linhas: isManualBase467 ? [] : linhasRescisoriasMarcadas467,
    extraCents: isManualBase467
      ? [{ label: 'Base manual incontroversa informada', cents: baseIncontroversaArt467ComputadaCents }]
      : [],
  };

  if (d.multaArt467) {
    const multa467Cents = applyPctCents(baseIncontroversaArt467ComputadaCents, 50);
    if (multa467Cents > 0) {
      linhas.push({
        id: 'multa-art-467',
        grupo: 'fgts_multas',
        verba: 'Multa do Art. 467 da CLT (50% Verbas Incontroversas)',
        competenciaOuAvos: isManualBase467
          ? 'Base manual'
          : `${linhasRescisoriasMarcadas467.length} verba(s) marcada(s)`,
        formula: `${formatCentsBRL(baseIncontroversaArt467ComputadaCents)} × 50% (${linhasIncontroversasArt467Usadas.join(' + ')})`,
        baseCents: baseIncontroversaArt467ComputadaCents,
        abatimentoCents: 0,
        subtotalCents: multa467Cents,
        fundamentoLegal: 'Art. 467 CLT',
      });
    }
  }

  // ==================== LEQUE E: LIQUIDAÇÃO, ENCARGOS, HONORÁRIOS E RECONCILIAÇÃO ====================
  const honorariosBaseLinhas: BaseAuditLineRef[] = linhas
    .filter((l) => l.grupo === 'rescisoria' || l.grupo === 'fgts_multas' || l.grupo === 'merito')
    .map((l) => ({
      id: l.id,
      grupo: l.grupo,
      verba: l.verba,
      subtotalCents: l.subtotalCents,
    }));

  const principalBrutoCents = honorariosBaseLinhas.reduce((acc, l) => acc + l.subtotalCents, 0);

  const correcaoMonetariaCents = applyPctCents(principalBrutoCents, e.correcaoAcumuladaPct);
  const principalCorrigidoCents = principalBrutoCents + correcaoMonetariaCents;
  const jurosTotalPct = e.jurosMoraMensalPct * e.mesesJurosMora;
  const jurosMoraCents = applyPctCents(principalCorrigidoCents, jurosTotalPct);
  const totalAtualizadoCents = principalCorrigidoCents + jurosMoraCents;

  // Verificação de liquidação posterior à demissão sem atualização monetária
  const semAtualizacaoMonetaria =
    e.dataBaseLiquidacao > a.dataDemissao && e.correcaoAcumuladaPct === 0;
  const avisoAtualizacaoMonetaria = semAtualizacaoMonetaria
    ? `Liquidação em ${formatIsoBr(e.dataBaseLiquidacao)} (posterior à demissão em ${formatIsoBr(a.dataDemissao)}) sem atualização monetária (correção acumulada = 0%). Informe o índice no Leque E antes de exportar.`
    : null;

  // Encargos: INSS Empregado (retido), INSS Patronal (20%), FGTS vinculado/alvará (isolado do líquido)
  const baseInssTotalCents =
    saldoSalarioCents + decimoTerceiroCents + baseSalarialMeritoParaInssCents;
  const encargosInssEmpregadoCents =
    calculateProgressiveInssCents(saldoSalarioCents) +
    calculateProgressiveInssCents(decimoTerceiroCents) +
    applyPctCents(baseSalarialMeritoParaInssCents, 9);
  const encargosInssPatronalCents = applyPctCents(baseInssTotalCents, 20);
  const fgtsIsoladoDoLiquido =
    e.isolarFgtsDepositado || Boolean(d.obrigacoesFazerAlvara?.fgtsDepositoAlvara);
  const encargosFgtsIsoladoCents = fgtsIsoladoDoLiquido
    ? fgtsRescisoriasCents + fgtsMeritoCents
    : 0;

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
      verba: `INSS Patronal (20%)${e.isolarInssPatronal ? ' [Isolado — recolhimento GPS/DARF]' : ' [Integrado ao total da condenação]'}`,
      competenciaOuAvos: '20% s/ base salarial',
      formula: `${formatCentsBRL(baseInssTotalCents)} × 20%`,
      baseCents: baseInssTotalCents,
      abatimentoCents: 0,
      subtotalCents: encargosInssPatronalCents,
      fundamentoLegal: 'Art. 22, I, Lei 8.212/1991',
    });
  }

  if (fgtsIsoladoDoLiquido && encargosFgtsIsoladoCents > 0) {
    linhas.push({
      id: 'enc-fgts-vinculado',
      grupo: 'encargos',
      verba: d.obrigacoesFazerAlvara?.fgtsDepositoAlvara
        ? 'FGTS em Conta Vinculada / Alvará [Separado do Líquido Direto]'
        : 'FGTS a Depositar em Conta Vinculada [Isolado do Líquido Direto]',
      competenciaOuAvos: '8% vinculado',
      formula: `${formatCentsBRL(fgtsRescisoriasCents)} (resc.) + ${formatCentsBRL(fgtsMeritoCents)} (mérito)`,
      baseCents: baseFgtsRescisorioCents + baseSalarialMeritoParaFgtsCents,
      abatimentoCents: 0,
      subtotalCents: encargosFgtsIsoladoCents,
      fundamentoLegal: 'Art. 26-A Lei 8.036/1990',
    });
  }

  // 3. baseHonorarios derivada diretamente das linhas computáveis + correção + juros
  const honorariosExtraCents: Array<{ label: string; cents: Cents }> = [];
  if (correcaoMonetariaCents > 0) {
    honorariosExtraCents.push({
      label: `Correção Monetária (${e.indiceCorrecao} ${e.correcaoAcumuladaPct}%)`,
      cents: correcaoMonetariaCents,
    });
  }
  if (jurosMoraCents > 0) {
    honorariosExtraCents.push({
      label: `Juros de Mora (${e.jurosMoraMensalPct}% a.m. × ${e.mesesJurosMora}m)`,
      cents: jurosMoraCents,
    });
  }

  const honorariosBaseComputavelCents =
    principalBrutoCents + correcaoMonetariaCents + jurosMoraCents;
  const baseHonorariosAudit: BaseAuditBreakdown = {
    totalBaseCents: honorariosBaseComputavelCents,
    linhas: honorariosBaseLinhas,
    extraCents: honorariosExtraCents,
  };

  const honorariosSucumbenciaCents = e.incluirHonorariosSucumbencia
    ? applyPctCents(honorariosBaseComputavelCents, e.honorariosSucumbenciaPct)
    : 0;
  if (honorariosSucumbenciaCents > 0) {
    linhas.push({
      id: 'hon-sucumbencia',
      grupo: 'honorarios',
      verba: `Honorários Advocatícios Sucumbenciais (${e.honorariosSucumbenciaPct}%)`,
      competenciaOuAvos: `${e.honorariosSucumbenciaPct}% (faixa 5%–15%)`,
      formula: `${formatCentsBRL(honorariosBaseComputavelCents)} × ${e.honorariosSucumbenciaPct}% (${honorariosBaseLinhas.length} verba(s) computável(is))`,
      baseCents: honorariosBaseComputavelCents,
      abatimentoCents: 0,
      subtotalCents: honorariosSucumbenciaCents,
      fundamentoLegal: 'Art. 791-A da CLT',
    });
  }

  // Invariante estrita: subtotal de cada grupo === soma das linhas do grupo
  const totaisPorGrupoCents: Record<LiquidationGroup, Cents> = {
    rescisoria: sumGroupCents(linhas, 'rescisoria'),
    fgts_multas: sumGroupCents(linhas, 'fgts_multas'),
    merito: sumGroupCents(linhas, 'merito'),
    encargos: sumGroupCents(linhas, 'encargos'),
    honorarios: sumGroupCents(linhas, 'honorarios'),
  };

  // Reconciliação matemática exata (zero diferenças residuais inexplicadas)
  const inssPatronalIntegradoCents = e.isolarInssPatronal ? 0 : encargosInssPatronalCents;
  const totalGeralLiquidadoCents =
    totalAtualizadoCents + totaisPorGrupoCents.honorarios + inssPatronalIntegradoCents;

  const deducaoInssEmpregadoCents = Math.min(totalAtualizadoCents, encargosInssEmpregadoCents);
  const saldoAposInssCents = totalAtualizadoCents - deducaoInssEmpregadoCents;
  const deducaoFgtsVinculadoCents = fgtsIsoladoDoLiquido
    ? Math.min(saldoAposInssCents, encargosFgtsIsoladoCents)
    : 0;
  const creditoLiquidoReclamanteCents = saldoAposInssCents - deducaoFgtsVinculadoCents;

  const diferencaResidualTotalGeralCents =
    totalGeralLiquidadoCents -
    (principalBrutoCents +
      correcaoMonetariaCents +
      jurosMoraCents +
      totaisPorGrupoCents.honorarios +
      inssPatronalIntegradoCents);
  const diferencaResidualLiquidoCents =
    creditoLiquidoReclamanteCents +
    deducaoInssEmpregadoCents +
    deducaoFgtsVinculadoCents -
    totalAtualizadoCents;

  const reconciliacao: LiquidationReconciliation = {
    principalBrutoCents,
    correcaoMonetariaCents,
    jurosMoraCents,
    totalAtualizadoCents,
    honorariosSucumbenciaCents: totaisPorGrupoCents.honorarios,
    inssPatronalIntegradoCents,
    totalGeralLiquidadoCents,
    deducaoInssEmpregadoCents,
    deducaoFgtsVinculadoCents,
    creditoLiquidoReclamanteCents,
    diferencaResidualTotalGeralCents,
    diferencaResidualLiquidoCents,
  };

  const seguroDesempregoDuplicado = Boolean(
    d.seguroDesempregoIndenizado && d.obrigacoesFazerAlvara?.seguroDesempregoGuias
  );

  return {
    anosCompletos,
    mesesContratoEstimados,
    diasAvisoPrevio,
    avisoProjetadoAplicado,
    dataFinalProjetada,
    avos13,
    avos13PorAno,
    avos13Detalhe,
    avosFeriasProporcionais,
    salarioUnidade: isDaily ? 'diario' : 'mensal',
    salarioDiarioCents,
    salarioMensalReferenciaCents,
    salarioBaseCents,
    plusAcumuloBaseRescisoriaCents,
    adicionalRiscoBaseRescisoriaCents,
    remuneracaoBaseRescisoriaCents,
    baseCompostaDescricao,
    baseFgtsRescisorioAudit,
    baseMulta467Audit,
    baseHonorariosAudit,
    baseIncontroversaArt467ComputadaCents,
    linhasIncontroversasArt467Usadas,
    totaisPorGrupoCents,
    verbasRescisoriasBrutoCents: totaisPorGrupoCents.rescisoria,
    fgtsEMultasCents: totaisPorGrupoCents.fgts_multas,
    verbasMeritoReclamacaoCents: totaisPorGrupoCents.merito,
    encargosInssEmpregadoCents,
    encargosInssPatronalCents,
    encargosFgtsIsoladoCents,
    fgtsIsoladoDoLiquido,
    encargosTotaisCents: totaisPorGrupoCents.encargos,
    honorariosBaseLinhas,
    honorariosBaseComputavelCents,
    honorariosSucumbenciaCents: totaisPorGrupoCents.honorarios,
    principalBrutoCents,
    correcaoMonetariaCents,
    jurosMoraCents,
    totalAtualizadoCents,
    totalGeralLiquidadoCents,
    creditoLiquidoReclamanteCents,
    reconciliacao,
    semAtualizacaoMonetaria,
    avisoAtualizacaoMonetaria,
    obrigacoesFazerAtivas,
    seguroDesempregoDuplicado,
    adicionalNoturnoCompetenciasAudit,
    linhas,
  };
}

/**
 * Gera memória de cálculo completa formatada para petição / liquidação trabalhista,
 * incluindo reconciliação exata, obrigações de fazer e trilha de auditoria.
 */
export function formatLiquidationForPetition(
  input: TrabalhistaFormValues,
  result: TrabalhistaLiquidationResult,
  auditLog?: ExtractionAuditLog | null
): string {
  const { contratoRescisao: a, liquidacaoHonorarios: e } = input;
  const r = result.reconciliacao;
  const lines: string[] = [
    'MEMÓRIA DE CÁLCULO TRABALHISTA (CLT / PJe-CALC) — TORRES & SILVA ADVOGADOS ASSOCIADOS',
    a.identificacao.trim() ? `Referência: ${a.identificacao.trim()}` : null,
    `Motivo do Desligamento: ${MOTIVO_DESLIGAMENTO_LABELS[a.motivoDesligamento]}`,
    `Vínculo: ${formatIsoBr(a.dataAdmissao)} a ${formatIsoBr(a.dataDemissao)} (${result.anosCompletos} ano(s) completo(s) | ${result.mesesContratoEstimados} competência(s) | Projeção aviso: ${formatIsoBr(result.dataFinalProjetada)})`,
    `Base Salarial Rescisória: ${result.baseCompostaDescricao} | Data-base liquidação: ${formatIsoBr(e.dataBaseLiquidacao)}`,
    result.semAtualizacaoMonetaria ? `ATENÇÃO: ${result.avisoAtualizacaoMonetaria}` : null,
    '',
    '=== RESUMO POR BLOCO E RECONCILIAÇÃO EXATA ===',
    `1. Verbas Rescisórias (Bruto): ${formatCentsBRL(result.verbasRescisoriasBrutoCents)}`,
    `2. FGTS e Multas (Arts. 477/467 e FGTS): ${formatCentsBRL(result.fgtsEMultasCents)}`,
    `3. Verbas de Mérito / Reclamação: ${formatCentsBRL(result.verbasMeritoReclamacaoCents)}`,
    `Subtotal Principal Bruto: ${formatCentsBRL(r.principalBrutoCents)}`,
    r.correcaoMonetariaCents > 0
      ? `(+) Correção Monetária (${e.indiceCorrecao} • ${e.correcaoAcumuladaPct}%): ${formatCentsBRL(r.correcaoMonetariaCents)}`
      : null,
    r.jurosMoraCents > 0
      ? `(+) Juros de Mora (${e.jurosMoraMensalPct}% a.m. × ${e.mesesJurosMora}m): ${formatCentsBRL(r.jurosMoraCents)}`
      : null,
    `(=) Total Atualizado (Base Honorários): ${formatCentsBRL(r.totalAtualizadoCents)}`,
    `(+) Honorários Sucumbenciais (${e.honorariosSucumbenciaPct}% — Art. 791-A CLT): ${formatCentsBRL(r.honorariosSucumbenciaCents)}`,
    r.inssPatronalIntegradoCents > 0
      ? `(+) INSS Patronal Integrado (20%): ${formatCentsBRL(r.inssPatronalIntegradoCents)}`
      : null,
    `(=) TOTAL GERAL LIQUIDADO / VALOR DA CAUSA: ${formatCentsBRL(r.totalGeralLiquidadoCents)}`,
    '',
    `Reconciliação do Crédito Líquido Direto: ${formatCentsBRL(r.totalAtualizadoCents)} (atualizado) − ${formatCentsBRL(r.deducaoInssEmpregadoCents)} (INSS empregado)${r.deducaoFgtsVinculadoCents > 0 ? ` − ${formatCentsBRL(r.deducaoFgtsVinculadoCents)} (FGTS vinculado/alvará)` : ''} = ${formatCentsBRL(r.creditoLiquidoReclamanteCents)}`,
  ].filter((x): x is string => x !== null);

  if (result.obrigacoesFazerAtivas.length > 0) {
    lines.push(
      '',
      '=== OBRIGAÇÕES DE FAZER / ALVARÁ (FORA DO CRÉDITO LÍQUIDO DIRETO) ===',
      ...result.obrigacoesFazerAtivas.map((ob, i) => `${i + 1}. ${ob}`)
    );
  }

  lines.push(
    '',
    '=== MEMÓRIA ANALÍTICA AUDITÁVEL ===',
    ...result.linhas.map(
      (l, idx) =>
        `${idx + 1}. [${LIQUIDATION_GROUP_LABELS[l.grupo]}] ${l.verba} (${l.competenciaOuAvos}) — Base: ${formatCentsBRL(l.baseCents)} | Fórmula: ${l.formula}${l.abatimentoCents > 0 ? ` | Abatimento: -${formatCentsBRL(l.abatimentoCents)}` : ''} → ${formatCentsBRL(l.subtotalCents)} (${l.fundamentoLegal})`
    )
  );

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
