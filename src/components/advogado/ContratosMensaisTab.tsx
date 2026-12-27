'use client';

import { useState, useMemo } from 'react';
import {
  Repeat,
  Plus,
  Clock,
  Calendar,
  AlertTriangle,
  RefreshCw,
  MessageCircle,
  Pencil,
  Trash2,
  X,
  CheckCircle2,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { formatWhatsAppUrl, parseLocalDate } from '@/lib/businessDays';
import {
  RETAINER_REFERENCE_RATES,
  TS_RETAINER_PLANS,
  buildMonthlyDueDates,
  computeContractEndDate,
  daysUntilContractEnd,
  getPlanById,
  parseMoneyInput,
  type RetainerContract,
  type RetainerPlanId,
} from '@/lib/retainerPlans';
import type { UnifiedClientRecord } from '@/lib/unifiedClientDirectory';

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

interface ContratosMensaisTabProps {
  contracts: RetainerContract[];
  clients: UnifiedClientRecord[];
  todayKey: string;
  currentMonthKey: string;
  pixKey: string;
  officeName: string;
  showNewModalExternal?: boolean;
  onCloseNewModalExternal?: () => void;
  onCreateContract: (params: {
    contract: Omit<RetainerContract, 'id' | 'created_at'>;
    generateInstallments: boolean;
    markPastMonthsPaid: boolean;
  }) => Promise<void>;
  onUpdateContract: (id: string, patch: Partial<RetainerContract>) => Promise<void>;
  onDeleteContract: (id: string) => Promise<void>;
  onRenewContract: (contract: RetainerContract) => Promise<void>;
  onBillExtraHours: (contract: RetainerContract, extraHours: number, extraValue: number) => Promise<void>;
}

export default function ContratosMensaisTab({
  contracts,
  clients,
  todayKey,
  currentMonthKey,
  pixKey,
  officeName,
  showNewModalExternal,
  onCloseNewModalExternal,
  onCreateContract,
  onUpdateContract,
  onDeleteContract,
  onRenewContract,
  onBillExtraHours,
}: ContratosMensaisTabProps) {
  const [showTableRef, setShowTableRef] = useState(false);
  const [showModalInternal, setShowModalInternal] = useState(false);
  const [editingContract, setEditingContract] = useState<RetainerContract | null>(null);
  const [saving, setSaving] = useState(false);

  const createDefaultForm = () => ({
    client_name: '',
    client_whatsapp: '',
    plan_id: 'classic' as RetainerPlanId,
    plan_name: 'T&S Classic',
    monthly_value: '1621.00',
    hours_budget: '4',
    extra_hour_rate: '405.25',
    due_day: '26',
    start_date: todayKey,
    duration_months: '12',
    auto_renew: true,
    late_fee_percent: '20',
    interest_monthly_percent: '1',
    status: 'ativo' as 'ativo' | 'encerrado' | 'suspenso',
    notes: '',
    generateInstallments: true,
    markPastMonthsPaid: true,
  });

  const [form, setForm] = useState(createDefaultForm);

  const isModalOpen = showModalInternal || !!showNewModalExternal;

  const closeModal = () => {
    setShowModalInternal(false);
    setEditingContract(null);
    setForm(createDefaultForm());
    onCloseNewModalExternal?.();
  };

  const applyPlanToForm = (planId: RetainerPlanId) => {
    if (planId === 'custom') {
      setForm((prev) => ({ ...prev, plan_id: 'custom', plan_name: 'Plano Personalizado' }));
      return;
    }
    const plan = getPlanById(planId);
    if (!plan) return;
    setForm((prev) => ({
      ...prev,
      plan_id: plan.id,
      plan_name: plan.name,
      monthly_value: plan.monthlyValue.toFixed(2),
      hours_budget: plan.hoursBudget === null ? '' : String(plan.hoursBudget),
      extra_hour_rate: plan.extraHourRate === null ? '0' : plan.extraHourRate.toFixed(2),
    }));
  };

  const openCreateModal = () => {
    setEditingContract(null);
    setForm({
      client_name: '',
      client_whatsapp: '',
      plan_id: 'classic',
      plan_name: 'T&S Classic',
      monthly_value: '1621.00',
      hours_budget: '4',
      extra_hour_rate: '405.25',
      due_day: '26',
      start_date: todayKey,
      duration_months: '12',
      auto_renew: true,
      late_fee_percent: '20',
      interest_monthly_percent: '1',
      status: 'ativo',
      notes: '',
      generateInstallments: true,
      markPastMonthsPaid: true,
    });
    setShowModalInternal(true);
  };

  const openEditModal = (c: RetainerContract) => {
    setEditingContract(c);
    setForm({
      client_name: c.client_name,
      client_whatsapp: c.client_whatsapp || '',
      plan_id: c.plan_id,
      plan_name: c.plan_name,
      monthly_value: String(c.monthly_value),
      hours_budget: c.hours_budget === null ? '' : String(c.hours_budget),
      extra_hour_rate: String(c.extra_hour_rate || 0),
      due_day: String(c.due_day),
      start_date: c.start_date,
      duration_months: String(c.duration_months),
      auto_renew: c.auto_renew,
      late_fee_percent: String(c.late_fee_percent ?? 20),
      interest_monthly_percent: String(c.interest_monthly_percent ?? 1),
      status: c.status,
      notes: c.notes || '',
      generateInstallments: false,
      markPastMonthsPaid: false,
    });
    setShowModalInternal(true);
  };

  const mrrStats = useMemo(() => {
    const active = contracts.filter((c) => c.status === 'ativo');
    const mrr = active.reduce((sum, c) => sum + Number(c.monthly_value || 0), 0);
    const expiringSoon = active.filter((c) => {
      const days = daysUntilContractEnd(c.end_date, todayKey);
      return days <= 60;
    });
    return {
      activeCount: active.length,
      mrr,
      arr: mrr * 12,
      expiringSoonCount: expiringSoon.length,
    };
  }, [contracts, todayKey]);

  const computedEndDate = useMemo(() => {
    const dur = Math.max(1, parseInt(form.duration_months, 10) || 12);
    return computeContractEndDate(form.start_date || todayKey, dur);
  }, [form.start_date, form.duration_months, todayKey]);

  const previewDueDates = useMemo(() => {
    const dur = Math.max(1, Math.min(60, parseInt(form.duration_months, 10) || 12));
    const day = Math.max(1, Math.min(31, parseInt(form.due_day, 10) || 26));
    return buildMonthlyDueDates({
      startDateKey: form.start_date || todayKey,
      dueDay: day,
      durationMonths: dur,
    });
  }, [form.start_date, form.due_day, form.duration_months, todayKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !form.client_name.trim()) return;
    setSaving(true);
    try {
      const monthlyValue = parseMoneyInput(form.monthly_value);
      const durationMonths = Math.max(1, Math.min(60, parseInt(form.duration_months, 10) || 12));
      const dueDay = Math.max(1, Math.min(31, parseInt(form.due_day, 10) || 26));
      const hoursBudget =
        form.plan_id === 'prime' || !form.hours_budget.trim()
          ? null
          : parseMoneyInput(form.hours_budget) || null;
      const extraHourRate = parseMoneyInput(form.extra_hour_rate);
      const endDate = computeContractEndDate(form.start_date, durationMonths);

      if (editingContract) {
        await onUpdateContract(editingContract.id, {
          client_name: form.client_name.trim(),
          client_whatsapp: form.client_whatsapp.trim(),
          plan_id: form.plan_id,
          plan_name: form.plan_name.trim() || 'Plano Assessoria',
          monthly_value: monthlyValue,
          hours_budget: hoursBudget,
          extra_hour_rate: extraHourRate,
          due_day: dueDay,
          start_date: form.start_date,
          duration_months: durationMonths,
          end_date: endDate,
          auto_renew: form.auto_renew,
          late_fee_percent: Number(form.late_fee_percent) || 20,
          interest_monthly_percent: Number(form.interest_monthly_percent) || 1,
          status: form.status,
          notes: form.notes.trim(),
        });
      } else {
        await onCreateContract({
          contract: {
            client_name: form.client_name.trim(),
            client_whatsapp: form.client_whatsapp.trim(),
            plan_id: form.plan_id,
            plan_name: form.plan_name.trim() || 'Plano Assessoria',
            monthly_value: monthlyValue,
            hours_budget: hoursBudget,
            extra_hour_rate: extraHourRate,
            hours_used_current_month: 0,
            hours_tracking_month: currentMonthKey,
            due_day: dueDay,
            start_date: form.start_date,
            duration_months: durationMonths,
            end_date: endDate,
            auto_renew: form.auto_renew,
            late_fee_percent: Number(form.late_fee_percent) || 20,
            interest_monthly_percent: Number(form.interest_monthly_percent) || 1,
            status: 'ativo',
            notes: form.notes.trim(),
          },
          generateInstallments: form.generateInstallments,
          markPastMonthsPaid: form.markPastMonthsPaid,
        });
      }
      closeModal();
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustHours = async (c: RetainerContract, delta: number) => {
    const isSameMonth = c.hours_tracking_month === currentMonthKey;
    const base = isSameMonth ? Number(c.hours_used_current_month || 0) : 0;
    const next = Math.max(0, Number((base + delta).toFixed(2)));
    await onUpdateContract(c.id, {
      hours_used_current_month: next,
      hours_tracking_month: currentMonthKey,
    });
  };

  return (
    <div className="space-y-5">
      {/* 4 KPIs de Receita Recorrente (MRR) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Receita Mensal Fixa (MRR)
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {formatCurrency(mrrStats.mrr)}
          </span>
          <span className="text-xs text-slate-400">contratos recorrentes ativos</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Projeção Anual (ARR)
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {formatCurrency(mrrStats.arr)}
          </span>
          <span className="text-xs text-slate-400">MRR × 12 meses</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-700 dark:border-t-slate-400 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Clientes em Assessoria
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {mrrStats.activeCount}
          </span>
          <span className="text-xs text-slate-400">planos mensais em vigência</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-amber-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Renovações Próximas
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-amber-600 dark:text-amber-400 mt-1">
            {mrrStats.expiringSoonCount}
          </span>
          <span className="text-xs text-slate-400">vencem nos próximos 60 dias</span>
        </div>
      </div>

      {/* Tabela Oficial de Planos T&S (Colapsável) */}
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setShowTableRef((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#b8975a]" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
              Tabela Oficial de Planos de Assessoria Empresarial (T&amp;S Classic → Prime)
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
            {showTableRef ? 'Ocultar tabela' : 'Ver os 6 planos'}
            {showTableRef ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>

        {showTableRef && (
          <div className="px-5 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
              {TS_RETAINER_PLANS.map((plan) => (
                <div
                  key={plan.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5"
                >
                  <span className={`inline-block text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${plan.badgeClass}`}>
                    {plan.name}
                  </span>
                  <span className="block text-base font-bold text-slate-900 dark:text-white">
                    {formatCurrency(plan.monthlyValue)}
                    <span className="text-[10px] font-normal text-slate-400">/mês</span>
                  </span>
                  <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Budget: {plan.hoursLabel}
                  </span>
                  <span className="block text-[10px] text-slate-400">
                    {plan.extraHourRate
                      ? `Hora adic.: ${formatCurrency(plan.extraHourRate)}`
                      : 'Sem limite de horas'}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">
              Referência contratual: Hora Técnica avulsa{' '}
              <strong>{formatCurrency(RETAINER_REFERENCE_RATES.horaTecnicaAvulsa)}</strong> • Hora OAB{' '}
              <strong>{formatCurrency(RETAINER_REFERENCE_RATES.horaOab)}</strong>.
            </p>
          </div>
        )}
      </div>

      {/* Lista de Contratos Recorrentes */}
      {contracts.length === 0 ? (
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-3">
          <Repeat className="h-10 w-10 text-[#b8975a] mx-auto" />
          <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white">
            Nenhum contrato mensal de assessoria cadastrado ainda
          </h3>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Cadastre contratos recorrentes (como o <strong>Q Tal Bar e Restaurante — T&amp;S Classic</strong>) para controlar vigência de 12 meses, renovação automática, horas consumidas no mês e lançar automaticamente todas as mensalidades no financeiro!
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Cadastrar 1º Contrato Mensal</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {contracts.map((c) => {
            const planMeta = getPlanById(c.plan_id);
            const daysLeft = daysUntilContractEnd(c.end_date, todayKey);
            const isExpiringSoon = c.status === 'ativo' && daysLeft >= 0 && daysLeft <= 60;
            const isExpired = c.status === 'ativo' && daysLeft < 0;

            const hoursUsed =
              c.hours_tracking_month === currentMonthKey
                ? Number(c.hours_used_current_month || 0)
                : 0;
            const hasLimit = c.hours_budget !== null && c.hours_budget > 0;
            const hoursPct = hasLimit ? Math.min(100, Math.round((hoursUsed / c.hours_budget!) * 100)) : 0;
            const extraHours = hasLimit ? Math.max(0, Number((hoursUsed - c.hours_budget!).toFixed(2))) : 0;
            const extraValue = extraHours * Number(c.extra_hour_rate || 0);

            const waMsg =
              `Olá! Passando para lembrar da mensalidade do plano *${c.plan_name}* (${formatCurrency(c.monthly_value)}), com vencimento todo dia ${c.due_day}, referente à assessoria jurídica empresarial — ${officeName}.` +
              (pixKey.trim() ? `\n\nChave PIX: ${pixKey.trim()}` : '');
            const waUrl = formatWhatsAppUrl(c.client_whatsapp, waMsg);

            return (
              <div
                key={c.id}
                className={`bg-white dark:bg-[#1a1a1a] rounded-xl border shadow-sm p-5 space-y-4 ${
                  isExpired
                    ? 'border-red-300 dark:border-red-900/60'
                    : isExpiringSoon
                      ? 'border-amber-300 dark:border-amber-800/60'
                      : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Cabeçalho do Card */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                          planMeta?.badgeClass ||
                          'bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30'
                        }`}
                      >
                        {c.plan_name}
                      </span>

                      {c.status === 'ativo' ? (
                        isExpired ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400">
                            <AlertTriangle className="h-3 w-3" /> Vigência expirada
                          </span>
                        ) : isExpiringSoon ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3" /> Renova em {daysLeft} dias
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> Ativo
                          </span>
                        )
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 uppercase">
                          {c.status}
                        </span>
                      )}

                      {c.auto_renew && c.status === 'ativo' && (
                        <span className="text-[10px] font-semibold text-slate-400">• Renovação auto.</span>
                      )}
                    </div>

                    <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white truncate">
                      {c.client_name}
                    </h3>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="block text-lg font-bold text-slate-900 dark:text-white">
                      {formatCurrency(c.monthly_value)}
                    </span>
                    <span className="block text-[10px] font-semibold text-[#8c6b39] dark:text-[#e2c690]">
                      todo dia {c.due_day}
                    </span>
                  </div>
                </div>

                {/* Vigência */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <Calendar className="h-3.5 w-3.5 text-[#b8975a]" />
                    <span>
                      Vigência:{' '}
                      <strong>{parseLocalDate(c.start_date).toLocaleDateString('pt-BR')}</strong> até{' '}
                      <strong>{parseLocalDate(c.end_date).toLocaleDateString('pt-BR')}</strong> ({c.duration_months}m)
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    Multa {c.late_fee_percent}% • Juros {c.interest_monthly_percent}% a.m.
                  </span>
                </div>

                {/* Controle de Budget de Horas do Mês */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                      <Clock className="h-3.5 w-3.5 text-[#b8975a]" />
                      <span>
                        Budget do mês:{' '}
                        {hasLimit ? (
                          <>
                            <strong>{hoursUsed}h</strong> / {c.hours_budget}h
                          </>
                        ) : (
                          <>
                            <strong>{hoursUsed}h</strong> (Ilimitado)
                          </>
                        )}
                      </span>
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleAdjustHours(c, -0.5)}
                        className="px-2 py-0.5 text-[10px] font-bold rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        -0,5h
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjustHours(c, 0.5)}
                        className="px-2 py-0.5 text-[10px] font-bold rounded bg-[#b8975a]/15 hover:bg-[#b8975a]/30 text-[#8c6b39] dark:text-[#e2c690] cursor-pointer"
                      >
                        +0,5h
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjustHours(c, 1)}
                        className="px-2 py-0.5 text-[10px] font-bold rounded bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] cursor-pointer"
                      >
                        +1h
                      </button>
                    </div>
                  </div>

                  {hasLimit && (
                    <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        style={{ width: `${hoursPct}%` }}
                        className={`h-full rounded-full transition-all ${
                          extraHours > 0
                            ? 'bg-red-500'
                            : hoursPct >= 80
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                        }`}
                      />
                    </div>
                  )}

                  {extraHours > 0 && (
                    <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-red-700 dark:text-red-300">
                      <span>
                        <strong>Excedente: +{extraHours}h</strong> ({formatCurrency(extraValue)} a{' '}
                        {formatCurrency(c.extra_hour_rate)}/h)
                      </span>
                      <button
                        type="button"
                        onClick={() => onBillExtraHours(c, extraHours, extraValue)}
                        className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white font-bold text-[10px] cursor-pointer"
                      >
                        Lançar Hora Extra
                      </button>
                    </div>
                  )}
                </div>

                {/* Ações do Contrato */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onRenewContract(c)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Renovar +{c.duration_months}m</span>
                    </button>

                    <a
                      href={waUrl || `https://wa.me/?text=${encodeURIComponent(waMsg)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      <MessageCircle className="h-3 w-3" />
                      <span>Cobrar PIX</span>
                    </a>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      title="Editar contrato"
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteContract(c.id)}
                      title="Excluir contrato"
                      className="p-1.5 rounded-lg hover:bg-red-500/10 text-slate-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL: NOVO / EDITAR CONTRATO MENSAL DE ASSESSORIA */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[92vh] overflow-y-auto">
            <button
              type="button"
              onClick={closeModal}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">
              {editingContract ? 'Editar Contrato Mensal' : 'Novo Contrato de Assessoria Mensal'}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Escolha o plano T&amp;S, defina a vigência e o dia fixo de vencimento — o sistema gera automaticamente todas as mensalidades no financeiro.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Seleção Visual dos Planos T&S */}
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1.5">
                  Plano de Assessoria Jurídica
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {TS_RETAINER_PLANS.map((plan) => {
                    const active = form.plan_id === plan.id;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => applyPlanToForm(plan.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-[#b8975a]/15 border-[#b8975a] ring-1 ring-[#b8975a]'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50'
                        }`}
                      >
                        <span className="block text-xs font-extrabold text-slate-900 dark:text-white">
                          {plan.name}
                        </span>
                        <span className="block text-[10px] text-slate-500">{plan.hoursLabel}</span>
                        <span className="block text-xs font-bold text-[#8c6b39] dark:text-[#e2c690] mt-0.5">
                          {formatCurrency(plan.monthlyValue)}
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => applyPlanToForm('custom')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      form.plan_id === 'custom'
                        ? 'bg-[#b8975a]/15 border-[#b8975a] ring-1 ring-[#b8975a]'
                        : 'bg-slate-50 dark:bg-slate-900 border-dashed border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    <span className="block text-xs font-extrabold text-slate-900 dark:text-white">
                      Personalizado
                    </span>
                    <span className="block text-[10px] text-slate-500">Valor e horas livres</span>
                  </button>
                </div>
              </div>

              {/* Importar Cliente Cadastrado */}
              {clients.length > 0 && !editingContract && (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Importar cliente cadastrado (opcional)
                  </label>
                  <select
                    onChange={(e) => {
                      const found = clients.find((c) => c.key === e.target.value);
                      if (found) {
                        setForm((prev) => ({
                          ...prev,
                          client_name: found.fullName,
                          client_whatsapp: found.phone || prev.client_whatsapp,
                        }));
                      }
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="">Selecione um cliente (Cadastro + Pasta do Cliente)...</option>
                    {clients.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.fullName}
                        {c.phone ? ` — ${c.phone}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Empresa / Cliente *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.client_name}
                    onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                    placeholder="Ex: Q TAL BAR E RESTAURANTE LTDA"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    WhatsApp (cobrança mensal)
                  </label>
                  <input
                    type="text"
                    value={form.client_whatsapp}
                    onChange={(e) => setForm({ ...form, client_whatsapp: e.target.value })}
                    placeholder="11 98234-9099"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              {/* Valores e Budget */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Valor Mensal (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.monthly_value}
                    onChange={(e) => setForm({ ...form, monthly_value: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                  <span className="block text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                    = {formatCurrency(parseMoneyInput(form.monthly_value))} / mês
                  </span>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Budget Horas/Mês (vazio = ilimitado)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={form.hours_budget}
                    onChange={(e) => setForm({ ...form, hours_budget: e.target.value })}
                    placeholder="Ilimitado"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Hora Adicional (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.extra_hour_rate}
                    onChange={(e) => setForm({ ...form, extra_hour_rate: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                  {parseMoneyInput(form.extra_hour_rate) > 0 && (
                    <span className="block text-[10px] text-slate-500 mt-1">
                      = {formatCurrency(parseMoneyInput(form.extra_hour_rate))} / hora
                    </span>
                  )}
                </div>
              </div>

              {/* Vigência e Dia de Vencimento */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Início da Vigência *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.start_date}
                    onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Vigência (meses) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    required
                    value={form.duration_months}
                    onChange={(e) => setForm({ ...form, duration_months: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Dia Fixo de Vencimento *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={form.due_day}
                    onChange={(e) => setForm({ ...form, due_day: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              {/* Resumo automático da Vigência */}
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-[#b8975a]/40 text-xs text-slate-700 dark:text-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Término previsto da vigência:{' '}
                  <strong>{parseLocalDate(computedEndDate).toLocaleDateString('pt-BR')}</strong>
                </span>
                {previewDueDates.length > 0 && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    1ª mensalidade:{' '}
                    <strong>{parseLocalDate(previewDueDates[0]).toLocaleDateString('pt-BR')}</strong> → Última:{' '}
                    <strong>
                      {parseLocalDate(previewDueDates[previewDueDates.length - 1]).toLocaleDateString('pt-BR')}
                    </strong>
                  </span>
                )}
              </div>

              {/* Opções de Renovação e Geração Automática */}
              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.auto_renew}
                    onChange={(e) => setForm({ ...form, auto_renew: e.target.checked })}
                    className="accent-[#b8975a] h-4 w-4 rounded"
                  />
                  <span>
                    <strong>Renovação automática</strong> (exibe alerta 60 dias antes do término da vigência)
                  </span>
                </label>

                {!editingContract && (
                  <>
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.generateInstallments}
                        onChange={(e) =>
                          setForm({ ...form, generateInstallments: e.target.checked })
                        }
                        className="accent-[#b8975a] h-4 w-4 rounded"
                      />
                      <span>
                        <strong>Gerar automaticamente todas as {form.duration_months || 12} mensalidades</strong> na aba Lançamentos &amp; Caixa
                      </span>
                    </label>

                    {form.generateInstallments && (
                      <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer pl-6">
                        <input
                          type="checkbox"
                          checked={form.markPastMonthsPaid}
                          onChange={(e) =>
                            setForm({ ...form, markPastMonthsPaid: e.target.checked })
                          }
                          className="accent-emerald-600 h-4 w-4 rounded"
                        />
                        <span>
                          Marcar mensalidades com vencimento anterior a hoje como <strong>já recebidas</strong> (ideal p/ contratos em andamento)
                        </span>
                      </label>
                    )}
                  </>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 text-xs font-bold rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer disabled:opacity-60"
                >
                  {saving
                    ? 'Salvando...'
                    : editingContract
                      ? 'Salvar Alterações'
                      : 'Cadastrar Contrato & Gerar Mensalidades'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
