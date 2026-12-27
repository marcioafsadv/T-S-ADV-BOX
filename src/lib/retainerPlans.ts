import { parseLocalDate, toDateKey } from '@/lib/businessDays';

export type RetainerPlanId =
  | 'classic'
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'platinium'
  | 'prime'
  | 'custom';

export interface RetainerPlanDefinition {
  id: RetainerPlanId;
  name: string;
  hoursBudget: number | null; // null = Ilimitado
  hoursLabel: string;
  hourlyRate: number | null;
  extraHourRate: number | null;
  monthlyValue: number;
  badgeClass: string;
}

export const RETAINER_REFERENCE_RATES = {
  horaTecnicaAvulsa: 350.0,
  horaOab: 868.96,
};

export const TS_RETAINER_PLANS: RetainerPlanDefinition[] = [
  {
    id: 'classic',
    name: 'T&S Classic',
    hoursBudget: 4,
    hoursLabel: '4 horas/mês',
    hourlyRate: 405.25,
    extraHourRate: 405.25,
    monthlyValue: 1621.0,
    badgeClass:
      'bg-amber-900/15 text-amber-900 dark:text-amber-300 border border-amber-700/30',
  },
  {
    id: 'bronze',
    name: 'T&S Bronze',
    hoursBudget: 8,
    hoursLabel: '8 horas/mês',
    hourlyRate: 290.0,
    extraHourRate: 290.0,
    monthlyValue: 2320.0,
    badgeClass:
      'bg-orange-500/15 text-orange-800 dark:text-orange-300 border border-orange-500/30',
  },
  {
    id: 'silver',
    name: 'T&S Silver',
    hoursBudget: 12,
    hoursLabel: '12 horas/mês',
    hourlyRate: 285.0,
    extraHourRate: 285.0,
    monthlyValue: 3420.0,
    badgeClass:
      'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-400/40',
  },
  {
    id: 'gold',
    name: 'T&S Gold',
    hoursBudget: 16,
    hoursLabel: '16 horas/mês',
    hourlyRate: 265.0,
    extraHourRate: 265.0,
    monthlyValue: 4250.0,
    badgeClass:
      'bg-yellow-500/20 text-yellow-800 dark:text-yellow-300 border border-yellow-500/40',
  },
  {
    id: 'platinium',
    name: 'T&S Platinium',
    hoursBudget: 20,
    hoursLabel: '20 horas/mês',
    hourlyRate: 250.0,
    extraHourRate: 250.0,
    monthlyValue: 5000.0,
    badgeClass:
      'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/35',
  },
  {
    id: 'prime',
    name: 'T&S Prime',
    hoursBudget: null,
    hoursLabel: 'Ilimitado',
    hourlyRate: null,
    extraHourRate: null,
    monthlyValue: 10000.0,
    badgeClass:
      'bg-[#111111] text-[#e2c690] border border-[#b8975a]/50',
  },
];

export interface RetainerContract {
  id: string;
  client_name: string;
  client_whatsapp: string;
  plan_id: RetainerPlanId;
  plan_name: string;
  monthly_value: number;
  hours_budget: number | null; // null = ilimitado
  extra_hour_rate: number;
  hours_used_current_month: number;
  hours_tracking_month: string; // YYYY-MM
  due_day: number; // 1..28/31
  start_date: string; // YYYY-MM-DD
  duration_months: number;
  end_date: string; // YYYY-MM-DD
  auto_renew: boolean;
  late_fee_percent: number;
  interest_monthly_percent: number;
  status: 'ativo' | 'encerrado' | 'suspenso';
  notes: string;
  created_at: string;
  updated_at?: string;
}

export function getPlanById(id: string): RetainerPlanDefinition | undefined {
  return TS_RETAINER_PLANS.find((p) => p.id === id);
}

/**
 * Calcula a data de término da vigência (ex.: início 21/07/2026 + 12 meses = 20/07/2027).
 */
export function computeContractEndDate(startDateKey: string, durationMonths: number): string {
  const start = parseLocalDate(startDateKey);
  const end = new Date(start.getFullYear(), start.getMonth() + durationMonths, start.getDate() - 1);
  return toDateKey(end);
}

/**
 * Gera a lista de datas de vencimento (YYYY-MM-DD) respeitando o dia fixo escolhido todo mês
 * (ex.: início 21/07/2026, dia fixo 26, 12 meses -> 26/07/2026, 26/08/2026, ..., 26/06/2027).
 */
export function buildMonthlyDueDates(params: {
  startDateKey: string;
  dueDay: number;
  durationMonths: number;
  firstDueDateOverride?: string;
}): string[] {
  const safeDay = Math.max(1, Math.min(31, Math.round(params.dueDay || 10)));
  const count = Math.max(1, Math.min(60, Math.round(params.durationMonths || 12)));

  let baseYear: number;
  let baseMonth: number;

  if (params.firstDueDateOverride && /^\d{4}-\d{2}-\d{2}$/.test(params.firstDueDateOverride)) {
    const first = parseLocalDate(params.firstDueDateOverride);
    baseYear = first.getFullYear();
    baseMonth = first.getMonth();
  } else {
    const start = parseLocalDate(params.startDateKey);
    baseYear = start.getFullYear();
    baseMonth = start.getMonth();
    // Se o dia fixo já passou no mês de início, começa no mês seguinte
    if (safeDay < start.getDate()) {
      baseMonth += 1;
    }
  }

  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    const targetMonthDate = new Date(baseYear, baseMonth + i, 1);
    const lastDayOfMonth = new Date(
      targetMonthDate.getFullYear(),
      targetMonthDate.getMonth() + 1,
      0
    ).getDate();
    const clampedDay = Math.min(safeDay, lastDayOfMonth);
    dates.push(
      toDateKey(new Date(targetMonthDate.getFullYear(), targetMonthDate.getMonth(), clampedDay))
    );
  }

  return dates;
}

/**
 * Quantos dias faltam para o fim da vigência do contrato (negativo se já venceu).
 */
export function daysUntilContractEnd(endDateKey: string, todayKey: string): number {
  const end = parseLocalDate(endDateKey).getTime();
  const today = parseLocalDate(todayKey).getTime();
  return Math.round((end - today) / (1000 * 60 * 60 * 24));
}

/**
 * Converte valores monetários vindos tanto de `<input type="number">` (ponto decimal: "1621.00")
 * quanto de texto no padrão brasileiro ("1.621,00", "1621,50", "R$ 1.621,00") sem multiplicar por 100.
 */
export function parseMoneyInput(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^R\$\s*/i, '')
    .replace(/\s+/g, '');
  if (!cleaned) return 0;

  if (cleaned.includes(',')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  const dotCount = (cleaned.match(/\./g) || []).length;
  if (dotCount > 1) {
    const parsed = Number(cleaned.replace(/\./g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}
