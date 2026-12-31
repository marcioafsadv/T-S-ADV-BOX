'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Scale,
  CreditCard,
  Plus,
  ChevronRight,
  Copy,
  Check,
  X,
  Trash2,
  Pencil,
  UserCheck,
  Wallet,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { parseLocalDate } from '@/lib/businessDays';
import { parseMoneyInput } from '@/lib/retainerPlans';
import {
  addMonthsToMonthKey,
  attachCardDeductionMeta,
  buildMonthClosingDate,
  buildPartnerCardLabel,
  isCardDiscountIncludedInOfficeExpenses,
  parseCardDeductionMeta,
  type MonthlyAccountabilityReport,
  type PartnerAccountabilitySummary,
  type PartnerAdvanceOption,
} from '@/lib/partnerAdvances';
import type { FinancialEntry, FinancialEntryType } from '@/lib/types';

interface PrestacaoContasPanelProps {
  report: MonthlyAccountabilityReport;
  partnerOptions: PartnerAdvanceOption[];
  onCreateCardDeductions: (
    rows: Array<{
      client_name: string;
      client_whatsapp: string;
      process_number: string;
      description: string;
      entry_type: FinancialEntryType;
      amount: number;
      due_date: string;
      status: 'pendente' | 'pago';
      paid_at: string | null;
      installment_label: string;
      notes: string;
    }>
  ) => Promise<void>;
  onOpenNewAdvanceForPartner: (partner: PartnerAdvanceOption) => void;
  onEditEntry: (entry: FinancialEntry) => void;
  onDeleteEntry: (id: string) => Promise<void>;
}

const MONTH_FULL_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_SHORT_PT = [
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

function formatCurrency(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatMonthLong(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const m = Number(mStr) || 1;
  return `${MONTH_FULL_PT[Math.max(0, Math.min(11, m - 1))]} de ${yStr}`;
}

function formatMonthShort(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const m = Number(mStr) || 1;
  return `${MONTH_SHORT_PT[Math.max(0, Math.min(11, m - 1))]}/${yStr}`;
}

export default function PrestacaoContasPanel({
  report,
  partnerOptions,
  onCreateCardDeductions,
  onOpenNewAdvanceForPartner,
  onEditEntry,
  onDeleteEntry,
}: PrestacaoContasPanelProps) {
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [showCardModal, setShowCardModal] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savingCard, setSavingCard] = useState(false);

  const [cardForm, setCardForm] = useState({
    partnerId: partnerOptions[1]?.id || partnerOptions[0]?.id || '',
    description: '',
    amount: '',
    startInstallment: '1',
    totalInstallments: '10',
    startMonth: report.monthKey,
    includedInOfficeExpenses: true,
    notes: '',
  });

  // Fechar modais com ESC
  useEffect(() => {
    if (!selectedPartnerId && !showCardModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showCardModal) setShowCardModal(false);
        else setSelectedPartnerId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedPartnerId, showCardModal]);

  const selectedPartnerSummary: PartnerAccountabilitySummary | null = useMemo(
    () => report.partners.find((p) => p.partner.id === selectedPartnerId) || null,
    [report.partners, selectedPartnerId]
  );

  const balancesExactly = Math.abs(report.totalNetPayable - report.saldoDisponivel) < 0.02;

  const openCardModal = (preferredPartnerId?: string) => {
    setCardForm({
      partnerId:
        preferredPartnerId || partnerOptions[1]?.id || partnerOptions[0]?.id || '',
      description: '',
      amount: '',
      startInstallment: '1',
      totalInstallments: '10',
      startMonth: report.monthKey,
      includedInOfficeExpenses: true,
      notes: '',
    });
    setShowCardModal(true);
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      alert(text);
    }
  };

  const buildFullReportWhatsApp = () => {
    const lines: string[] = [
      `📊 *PRESTAÇÃO DE CONTAS — TORRES & SILVA*`,
      `📅 Competência: *${formatMonthLong(report.monthKey)}* (Fechamento dia 30)`,
      ``,
      `• Recebido no mês: *${formatCurrency(report.recebidoMes)}*`,
      report.descontosCartaoEmbutidos > 0
        ? `• Despesas reais do escritório: *${formatCurrency(report.despesasReaisEscritorio)}* _(Fatura/despesas ${formatCurrency(report.despesasPagasBrutas)} − ${formatCurrency(report.descontosCartaoEmbutidos)} compras pessoais no cartão PJ)_`
        : `• Despesas pagas do escritório: *${formatCurrency(report.despesasReaisEscritorio)}*`,
      `• *Base Líquida p/ Rateio (50/50):* *${formatCurrency(report.baseRateio)}*`,
      ``,
    ];

    for (const p of report.partners) {
      lines.push(`👤 *${p.partner.shortLabel}* (${p.sharePercent}%)`);
      lines.push(`   • Cota bruta: ${formatCurrency(p.grossShare)}`);
      if (p.advancesTotal > 0) {
        lines.push(`   • Adiantamentos retirados (${p.advances.length}): -${formatCurrency(p.advancesTotal)}`);
      }
      if (p.cardDiscountsTotal > 0) {
        lines.push(`   • Cartão PJ / descontos (${p.cardDiscounts.length}): -${formatCurrency(p.cardDiscountsTotal)}`);
      }
      lines.push(`   ✅ *Direito líquido dia 30: ${formatCurrency(p.netPayable)}*`);
      lines.push(``);
    }

    lines.push(`🏦 *Total a repassar:* ${formatCurrency(report.totalNetPayable)} | *Saldo Disponível em conta:* ${formatCurrency(report.saldoDisponivel)}`);
    return lines.join('\n');
  };

  const buildPartnerWhatsApp = (summary: PartnerAccountabilitySummary) => {
    const lines: string[] = [
      `📊 *EXTRATO DE PRESTAÇÃO DE CONTAS — ${summary.partner.shortLabel.toUpperCase()}*`,
      `📅 Competência: *${formatMonthLong(report.monthKey)}* (Dia 30)`,
      ``,
      `• Base líquida do escritório: ${formatCurrency(report.baseRateio)}`,
      `• Cota (${summary.sharePercent}%): *${formatCurrency(summary.grossShare)}*`,
    ];

    if (summary.advances.length > 0) {
      lines.push(``);
      lines.push(`💸 *Adiantamentos em conta (-${formatCurrency(summary.advancesTotal)}):*`);
      for (const a of summary.advances) {
        const dt = parseLocalDate(a.due_date).toLocaleDateString('pt-BR');
        lines.push(`  • ${dt} — ${a.description}: -${formatCurrency(a.amount)}`);
      }
    }

    if (summary.cardDiscounts.length > 0) {
      lines.push(``);
      lines.push(`💳 *Descontos / Cartão PJ (-${formatCurrency(summary.cardDiscountsTotal)}):*`);
      for (const c of summary.cardDiscounts) {
        lines.push(`  • ${c.description}: -${formatCurrency(c.amount)}`);
      }
    }

    lines.push(``);
    lines.push(`✅ *Líquido a receber dia 30: ${formatCurrency(summary.netPayable)}*`);
    return lines.join('\n');
  };

  const previewInstallmentsInfo = useMemo(() => {
    const total = Math.max(1, Math.min(48, parseInt(cardForm.totalInstallments, 10) || 1));
    const startNum = Math.max(1, Math.min(total, parseInt(cardForm.startInstallment, 10) || 1));
    const count = total - startNum + 1;
    const endMonth = addMonthsToMonthKey(cardForm.startMonth, count - 1);
    const val = parseMoneyInput(cardForm.amount);
    return {
      total,
      startNum,
      count,
      endMonth,
      totalAmount: val * count,
      unitAmount: val,
    };
  }, [cardForm.totalInstallments, cardForm.startInstallment, cardForm.startMonth, cardForm.amount]);

  const handleSaveCardDeduction = async (e: React.FormEvent) => {
    e.preventDefault();
    const partner = partnerOptions.find((p) => p.id === cardForm.partnerId) || partnerOptions[0];
    if (!partner || !cardForm.description.trim()) return;

    const unitAmount = parseMoneyInput(cardForm.amount);
    if (unitAmount <= 0) {
      alert('Informe um valor de parcela maior que zero.');
      return;
    }

    setSavingCard(true);
    try {
      const { total, startNum, count } = previewInstallmentsInfo;
      const groupId = `card-${Date.now()}`;
      const baseDesc = cardForm.description.trim();

      const rows = Array.from({ length: count }).map((_, idx) => {
        const installmentNumber = startNum + idx;
        const targetMonth = addMonthsToMonthKey(cardForm.startMonth, idx);
        const dueDate = buildMonthClosingDate(targetMonth);
        const parcelText =
          total > 1
            ? ` (${String(installmentNumber).padStart(2, '0')}/${String(total).padStart(2, '0')})`
            : '';

        const notesWithMeta = attachCardDeductionMeta(cardForm.notes.trim(), {
          partnerId: partner.id,
          includedInOfficeExpenses: cardForm.includedInOfficeExpenses,
          installmentNumber,
          totalInstallments: total,
          groupId,
        });

        return {
          client_name: partner.shortLabel,
          client_whatsapp: '',
          process_number: '',
          description: `${baseDesc}${parcelText}`,
          entry_type: 'desconto_cartao' as FinancialEntryType,
          amount: unitAmount,
          due_date: dueDate,
          status: 'pago' as const,
          paid_at: dueDate,
          installment_label: buildPartnerCardLabel(
            partner.shortLabel,
            installmentNumber,
            total
          ),
          notes: notesWithMeta,
        };
      });

      await onCreateCardDeductions(rows);
      setShowCardModal(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao cadastrar desconto no cartão PJ: ' + msg);
    } finally {
      setSavingCard(false);
    }
  };

  return (
    <>
      {/* Painel: Prestação de Contas (Rateio 50/50) */}
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Scale className="h-4 w-4 text-[#b8975a]" />
              <span>Prestação de Contas</span>
              <span className="text-[10px] font-sans font-extrabold px-1.5 py-0.5 rounded-full bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                50/50
              </span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Fechamento dia 30 • {formatMonthLong(report.monthKey)}
            </p>
          </div>

          <button
            type="button"
            onClick={() => openCardModal()}
            title="Lançar compra parcelada no Cartão PJ ou desconto individual de sócio"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 text-[11px] font-bold transition-colors cursor-pointer shrink-0"
          >
            <CreditCard className="h-3 w-3" />
            <span>+ Cartão PJ</span>
          </button>
        </div>

        {/* Resumo Contábil da Base de Rateio */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Recebido no mês</span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400">
              {formatCurrency(report.recebidoMes)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">
              {report.descontosCartaoEmbutidos > 0
                ? 'Despesas reais do escritório'
                : 'Despesas pagas no mês'}
            </span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              − {formatCurrency(report.despesasReaisEscritorio)}
            </span>
          </div>
          {report.descontosCartaoEmbutidos > 0 && (
            <p className="text-[10px] text-amber-700 dark:text-amber-300 leading-snug">
              Fatura/despesas ({formatCurrency(report.despesasPagasBrutas)}) menos{' '}
              <strong>{formatCurrency(report.descontosCartaoEmbutidos)}</strong> de cartão pessoal de sócio.
            </p>
          )}
          <div className="pt-1.5 mt-1 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
            <span className="font-bold text-slate-700 dark:text-slate-200">
              Lucro líquido p/ rateio
            </span>
            <strong className="text-slate-900 dark:text-white">
              {formatCurrency(report.baseRateio)}
            </strong>
          </div>
        </div>

        {/* Cards Clicáveis de Cada Sócio */}
        <div className="space-y-2.5">
          {report.partners.map((p) => (
            <button
              key={p.partner.id}
              type="button"
              onClick={() => setSelectedPartnerId(p.partner.id)}
              className="w-full text-left p-3.5 rounded-xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 hover:border-[#b8975a] hover:shadow-sm transition-all cursor-pointer group"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white group-hover:text-[#8c6b39] dark:group-hover:text-[#e2c690] transition-colors">
                      {p.partner.shortLabel}
                    </span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                      {p.sharePercent}%
                    </span>
                  </div>
                  <span className="block text-[10px] text-slate-400 mt-0.5">
                    Cota bruta: {formatCurrency(p.grossShare)}
                  </span>
                </div>

                <div className="text-right shrink-0 flex items-center gap-1.5">
                  <div>
                    <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                      Dia 30
                    </span>
                    <span
                      className={`block text-sm font-extrabold ${
                        p.netPayable < 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {formatCurrency(p.netPayable)}
                    </span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-[#b8975a] group-hover:translate-x-0.5 transition-all" />
                </div>
              </div>

              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {p.advancesTotal > 0 && (
                    <span className="px-2 py-0.5 rounded-full font-bold bg-violet-500/15 text-violet-700 dark:text-violet-300">
                      Adiant.: −{formatCurrency(p.advancesTotal)} ({p.advances.length})
                    </span>
                  )}
                  {p.cardDiscountsTotal > 0 && (
                    <span className="px-2 py-0.5 rounded-full font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300">
                      Cartão PJ: −{formatCurrency(p.cardDiscountsTotal)} ({p.cardDiscounts.length})
                    </span>
                  )}
                  {p.totalDeductions === 0 && (
                    <span className="text-slate-400">Sem adiantamentos ou descontos no mês</span>
                  )}
                </div>
                <span className="text-[10px] font-semibold text-[#8c6b39] dark:text-[#e2c690]">
                  Ver extrato
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Alerta caso algum adiantamento/desconto não tenha sócio identificado */}
        {report.unassignedDeductions.length > 0 && (
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>
              {report.unassignedDeductions.length} lançamento(s) de adiantamento/cartão sem sócio identificado. Edite o lançamento para vincular ao Dr. Washington ou Dr. Márcio.
            </span>
          </div>
        )}

        {/* Conferência de Caixa + Botão Copiar Fechamento */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 font-medium">Total a repassar dia 30</span>
            <strong className="text-slate-900 dark:text-white">
              {formatCurrency(report.totalNetPayable)}
            </strong>
          </div>

          {balancesExactly && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Bate 100% com o Saldo Disponível em conta ({formatCurrency(report.saldoDisponivel)})</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => copyText('full-report', buildFullReportWhatsApp())}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          >
            {copiedKey === 'full-report' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span>Fechamento copiado p/ WhatsApp!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#b8975a]" />
                <span>Copiar Fechamento do Mês</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* MODAL EXECUTIVO 1: EXTRATO INDIVIDUAL DO SÓCIO                    */}
      {/* ================================================================= */}
      {selectedPartnerSummary && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-md transition-all duration-300">
          <div
            className="absolute inset-0 cursor-default"
            onClick={() => setSelectedPartnerId(null)}
          />

          <div className="relative w-full max-w-2xl max-h-[90vh] bg-white dark:bg-[#13161e] rounded-3xl shadow-[0_30px_90px_-15px_rgba(15,23,42,0.6)] border border-slate-200/80 dark:border-[#b8975a]/25 flex flex-col overflow-hidden z-10">
            {/* Header Executivo Escuro + Dourado */}
            <div className="relative px-6 py-5 bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white border-b border-[#b8975a]/30 shrink-0">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] uppercase font-extrabold text-[#e2c690] tracking-[0.14em]">
                      <Scale className="h-3.5 w-3.5 text-[#b8975a]" />
                      Prestação de Contas • Dia 30
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-slate-200 border border-white/15">
                      {formatMonthLong(report.monthKey)}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                      Cota {selectedPartnerSummary.sharePercent}%
                    </span>
                  </div>

                  <h4 className="text-xl font-bold tracking-tight text-white">
                    {selectedPartnerSummary.partner.shortLabel}
                  </h4>
                  <p className="text-xs text-slate-300 truncate">
                    {selectedPartnerSummary.partner.fullName}
                    {selectedPartnerSummary.partner.oab
                      ? ` • ${selectedPartnerSummary.partner.oab}`
                      : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `partner-${selectedPartnerSummary.partner.id}`,
                        buildPartnerWhatsApp(selectedPartnerSummary)
                      )
                    }
                    className="px-3 py-2 rounded-xl bg-[#b8975a]/20 hover:bg-[#b8975a]/30 text-[#e2c690] border border-[#b8975a]/45 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === `partner-${selectedPartnerSummary.partner.id}` ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-300" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copiar Extrato</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPartnerId(null)}
                    aria-label="Fechar extrato"
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white border border-white/10 transition-colors cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Corpo Rolável */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-slate-50/70 dark:bg-[#0f1218]">
              {/* 3 Cards KPI do Sócio */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                  <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    Cota Bruta ({selectedPartnerSummary.sharePercent}%)
                  </span>
                  <span className="mt-1 block text-lg font-bold text-slate-900 dark:text-white">
                    {formatCurrency(selectedPartnerSummary.grossShare)}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Base: {formatCurrency(report.baseRateio)}
                  </span>
                </div>

                <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                  <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    Total Abatido
                  </span>
                  <span className="mt-1 block text-lg font-bold text-violet-700 dark:text-violet-300">
                    − {formatCurrency(selectedPartnerSummary.totalDeductions)}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {selectedPartnerSummary.advances.length + selectedPartnerSummary.cardDiscounts.length}{' '}
                    lançamento(s) no mês
                  </span>
                </div>

                <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-emerald-300/70 dark:border-emerald-800/60 shadow-xs">
                  <span className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Direito Líquido (Dia 30)
                  </span>
                  <span
                    className={`mt-1 block text-lg font-extrabold ${
                      selectedPartnerSummary.netPayable < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {formatCurrency(selectedPartnerSummary.netPayable)}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Valor a transferir no fechamento
                  </span>
                </div>
              </div>

              {/* Lista 1: Adiantamentos em Conta */}
              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h5 className="text-[11px] font-extrabold text-violet-700 dark:text-violet-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Wallet className="h-3.5 w-3.5" />
                    Adiantamentos Retirados da Conta ({selectedPartnerSummary.advances.length})
                  </h5>
                  <button
                    type="button"
                    onClick={() => {
                      const p = selectedPartnerSummary.partner;
                      setSelectedPartnerId(null);
                      onOpenNewAdvanceForPartner(p);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 text-violet-700 dark:text-violet-300 text-[11px] font-bold cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Lançar Adiantamento</span>
                  </button>
                </div>

                {selectedPartnerSummary.advances.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">
                    Nenhum adiantamento retirado por {selectedPartnerSummary.partner.shortLabel} em{' '}
                    {formatMonthLong(report.monthKey)}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedPartnerSummary.advances.map((item) => (
                      <div
                        key={item.id}
                        className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900 dark:text-white block">
                            {item.description}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {parseLocalDate(item.due_date).toLocaleDateString('pt-BR')}
                            {item.notes ? ` • ${item.notes}` : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-violet-700 dark:text-violet-300">
                            − {formatCurrency(item.amount)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPartnerId(null);
                              onEditEntry(item);
                            }}
                            title="Editar lançamento"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEntry(item.id)}
                            title="Excluir lançamento"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Lista 2: Descontos & Parcelas no Cartão PJ */}
              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h5 className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                    <CreditCard className="h-3.5 w-3.5" />
                    Cartão PJ &amp; Descontos Parcelados ({selectedPartnerSummary.cardDiscounts.length})
                  </h5>
                  <button
                    type="button"
                    onClick={() => openCardModal(selectedPartnerSummary.partner.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-[11px] font-bold cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Lançar Cartão PJ</span>
                  </button>
                </div>

                {selectedPartnerSummary.cardDiscounts.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">
                    Nenhuma parcela de cartão PJ ou desconto individual para{' '}
                    {selectedPartnerSummary.partner.shortLabel} neste mês.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedPartnerSummary.cardDiscounts.map((item) => {
                      const included = isCardDiscountIncludedInOfficeExpenses(item);
                      const { cleanNotes } = parseCardDeductionMeta(item.notes);
                      return (
                        <div
                          key={item.id}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-900 dark:text-white">
                                {item.description}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  included
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                                }`}
                              >
                                {included ? 'Abatido da fatura do escritório' : 'Desconto avulso'}
                              </span>
                            </div>
                            <span className="block text-[11px] text-slate-400">
                              Competência {formatMonthShort(item.due_date.slice(0, 7))}
                              {cleanNotes ? ` • ${cleanNotes}` : ''}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-bold text-amber-700 dark:text-amber-300">
                              − {formatCurrency(item.amount)}
                            </span>
                            <button
                              type="button"
                              onClick={() => onDeleteEntry(item.id)}
                              title="Excluir esta parcela"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Rodapé */}
            <div className="px-6 py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#13161e] flex items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] text-slate-400">
                {formatCurrency(selectedPartnerSummary.grossShare)} −{' '}
                {formatCurrency(selectedPartnerSummary.totalDeductions)} ={' '}
                <strong className="text-slate-900 dark:text-white">
                  {formatCurrency(selectedPartnerSummary.netPayable)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setSelectedPartnerId(null)}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL EXECUTIVO 2: LANÇAR COMPRA NO CARTÃO PJ / DESCONTO PARCELADO */}
      {/* ================================================================= */}
      {showCardModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-md transition-all duration-300">
          <div
            className="absolute inset-0 cursor-default"
            onClick={() => setShowCardModal(false)}
          />

          <div className="relative w-full max-w-lg max-h-[92vh] bg-white dark:bg-[#13161e] rounded-3xl shadow-[0_30px_90px_-15px_rgba(15,23,42,0.6)] border border-slate-200/80 dark:border-[#b8975a]/25 flex flex-col overflow-hidden z-10">
            <div className="relative px-6 py-5 bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white border-b border-[#b8975a]/30 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 text-[10px] uppercase font-extrabold text-[#e2c690] tracking-[0.14em]">
                    <CreditCard className="h-3.5 w-3.5 text-[#b8975a]" />
                    Cartão PJ / Desconto de Sócio
                  </span>
                  <h4 className="text-lg font-bold text-white">
                    Lançar Parcela ou Desconto Individual
                  </h4>
                  <p className="text-xs text-slate-300">
                    Desconta automaticamente do sócio todo mês até a última parcela.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCardModal(false)}
                  aria-label="Fechar"
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white border border-white/10 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <form
              onSubmit={handleSaveCardDeduction}
              className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 bg-slate-50/70 dark:bg-[#0f1218]"
            >
              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
                {/* Sócio */}
                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1">
                    <UserCheck className="h-3.5 w-3.5 text-[#b8975a]" />
                    Sócio responsável pelo desconto *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {partnerOptions.map((partner) => {
                      const active = cardForm.partnerId === partner.id;
                      return (
                        <button
                          key={partner.id}
                          type="button"
                          onClick={() => setCardForm((prev) => ({ ...prev, partnerId: partner.id }))}
                          className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                            active
                              ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] border-[#0f172a] dark:border-[#b8975a] shadow-xs'
                              : 'bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-[#b8975a]'
                          }`}
                        >
                          <span className="block text-xs font-extrabold">{partner.shortLabel}</span>
                          <span
                            className={`block text-[10px] truncate mt-0.5 ${
                              active ? 'opacity-80' : 'text-slate-400'
                            }`}
                          >
                            {partner.fullName}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Descrição */}
                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                    Descrição da Compra / Desconto *
                  </label>
                  <input
                    type="text"
                    required
                    value={cardForm.description}
                    onChange={(e) => setCardForm({ ...cardForm, description: e.target.value })}
                    placeholder="Ex: PlayStation 5 (Cartão Torres & Silva)"
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>

                {/* Valor + Parcelas */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                      Valor Parcela (R$) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={cardForm.amount}
                      onChange={(e) => setCardForm({ ...cardForm, amount: e.target.value })}
                      placeholder="220.00"
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                      Parcela Inicial
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="48"
                      value={cardForm.startInstallment}
                      onChange={(e) => setCardForm({ ...cardForm, startInstallment: e.target.value })}
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                      Total Parcelas
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="48"
                      value={cardForm.totalInstallments}
                      onChange={(e) => setCardForm({ ...cardForm, totalInstallments: e.target.value })}
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                </div>

                {/* Mês da parcela inicial */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                      Mês da Parcela {previewInstallmentsInfo.startNum}/{previewInstallmentsInfo.total} *
                    </label>
                    <input
                      type="month"
                      required
                      value={cardForm.startMonth}
                      onChange={(e) => setCardForm({ ...cardForm, startMonth: e.target.value })}
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                      Observação (opcional)
                    </label>
                    <input
                      type="text"
                      value={cardForm.notes}
                      onChange={(e) => setCardForm({ ...cardForm, notes: e.target.value })}
                      placeholder="Ex: Compra em nov/2026"
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                </div>

                {/* Preview automático das parcelas */}
                {previewInstallmentsInfo.unitAmount > 0 && (
                  <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/50 text-xs text-emerald-900 dark:text-emerald-200">
                    Serão lançadas automaticamente{' '}
                    <strong>{previewInstallmentsInfo.count} parcela(s)</strong> (
                    <strong>
                      {String(previewInstallmentsInfo.startNum).padStart(2, '0')}/
                      {String(previewInstallmentsInfo.total).padStart(2, '0')}
                    </strong>{' '}
                    em {formatMonthShort(cardForm.startMonth)} até{' '}
                    <strong>
                      {String(previewInstallmentsInfo.total).padStart(2, '0')}/
                      {String(previewInstallmentsInfo.total).padStart(2, '0')}
                    </strong>{' '}
                    em {formatMonthShort(previewInstallmentsInfo.endMonth)}) — total restante:{' '}
                    <strong>{formatCurrency(previewInstallmentsInfo.totalAmount)}</strong>.
                  </div>
                )}

                {/* Checkbox: Já incluso na fatura de despesas */}
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cardForm.includedInOfficeExpenses}
                    onChange={(e) =>
                      setCardForm({ ...cardForm, includedInOfficeExpenses: e.target.checked })
                    }
                    className="mt-0.5 accent-[#b8975a] h-4 w-4 shrink-0 cursor-pointer"
                  />
                  <span className="text-xs text-slate-700 dark:text-slate-200 leading-snug">
                    <strong className="block text-amber-900 dark:text-amber-200">
                      Valor já está incluso na fatura do cartão lançada em Despesas
                    </strong>
                    Abate este valor das despesas reais do escritório (para o outro sócio não arcar com 50%) e desconta 100% apenas da cota do sócio selecionado.
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCardModal(false)}
                  className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold rounded-xl text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingCard}
                  className="px-5 py-2.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-extrabold rounded-xl text-xs shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {savingCard ? 'Salvando...' : 'Salvar Parcelas no Rateio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
