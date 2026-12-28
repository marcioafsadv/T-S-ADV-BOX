'use client';

import { useState, useMemo } from 'react';
import {
  Briefcase,
  Copy,
  Check,
  Printer,
  Scale,
  AlertTriangle,
  PlusCircle,
} from 'lucide-react';
import { parseMoneyInput } from '@/lib/retainerPlans';
import { parseLocalDate, toDateKey } from '@/lib/businessDays';
import AiDocumentExtractorCard from '@/components/advogado/AiDocumentExtractorCard';
import type { TrabalhistaExtractedData } from '@/lib/calculatorAiTypes';

type TerminationType =
  | 'sem_justa_causa'
  | 'rescisao_indireta'
  | 'acordo_484a'
  | 'pedido_demissao'
  | 'justa_causa';

const TERMINATION_LABELS: Record<TerminationType, string> = {
  sem_justa_causa: 'Dispensa sem Justa Causa',
  rescisao_indireta: 'Rescisão Indireta (Art. 483 CLT)',
  acordo_484a: 'Acordo Mútuo (Art. 484-A CLT)',
  pedido_demissao: 'Pedido de Demissão',
  justa_causa: 'Dispensa por Justa Causa (Art. 482 CLT)',
};

function formatCurrency(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function addDaysToIso(iso: string, days: number): string {
  const d = parseLocalDate(iso);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

/** Estimativa de INSS progressivo sobre base salarial */
function estimateProgressiveInss(base: number): number {
  const val = Math.max(0, base);
  if (val === 0) return 0;
  const brackets = [
    { limit: 1518.0, rate: 0.075 },
    { limit: 2793.88, rate: 0.09 },
    { limit: 4190.83, rate: 0.12 },
    { limit: 8157.41, rate: 0.14 },
  ];
  let prev = 0;
  let total = 0;
  for (const b of brackets) {
    if (val <= prev) break;
    const slice = Math.min(val, b.limit) - prev;
    if (slice > 0) total += slice * b.rate;
    prev = b.limit;
  }
  return total;
}

/** Conta avos de 13º no ano da saída (fração >= 15 dias = +1/12) */
function count13thAvos(admissionIso: string, effectiveEndIso: string): number {
  const adm = parseLocalDate(admissionIso);
  const end = parseLocalDate(effectiveEndIso);
  if (end < adm) return 0;

  const yearStart = new Date(end.getFullYear(), 0, 1);
  const start = adm > yearStart ? adm : yearStart;

  let avos = 0;
  for (let m = start.getMonth(); m <= end.getMonth(); m++) {
    const firstDay = m === start.getMonth() ? start.getDate() : 1;
    const lastDayOfMonth = new Date(end.getFullYear(), m + 1, 0).getDate();
    const lastDay = m === end.getMonth() ? end.getDate() : lastDayOfMonth;
    const daysWorkedInMonth = lastDay - firstDay + 1;
    if (daysWorkedInMonth >= 15) avos += 1;
  }
  return Math.min(12, avos);
}

/** Conta avos de férias proporcionais do período aquisitivo atual (fração >= 15 dias = +1/12) */
function countProportionalVacationAvos(admissionIso: string, effectiveEndIso: string): number {
  const adm = parseLocalDate(admissionIso);
  const end = parseLocalDate(effectiveEndIso);
  if (end < adm) return 0;

  // Encontra o início do último período aquisitivo
  let periodStart = new Date(adm.getFullYear(), adm.getMonth(), adm.getDate());
  while (true) {
    const nextYear = new Date(
      periodStart.getFullYear() + 1,
      periodStart.getMonth(),
      periodStart.getDate()
    );
    if (nextYear <= end) {
      periodStart = nextYear;
    } else {
      break;
    }
  }

  let months =
    (end.getFullYear() - periodStart.getFullYear()) * 12 +
    (end.getMonth() - periodStart.getMonth());
  let dayDiff = end.getDate() - periodStart.getDate() + 1;
  if (dayDiff < 0) {
    months -= 1;
    dayDiff += 30;
  }
  if (dayDiff >= 15) months += 1;
  return Math.max(0, Math.min(12, months));
}

function countFullYears(admissionIso: string, dismissalIso: string): number {
  const adm = parseLocalDate(admissionIso);
  const dis = parseLocalDate(dismissalIso);
  if (dis <= adm) return 0;
  let years = dis.getFullYear() - adm.getFullYear();
  const anniversaryThisYear = new Date(dis.getFullYear(), adm.getMonth(), adm.getDate());
  if (dis < anniversaryThisYear) years -= 1;
  return Math.max(0, years);
}

function countTotalMonths(admissionIso: string, dismissalIso: string): number {
  const adm = parseLocalDate(admissionIso);
  const dis = parseLocalDate(dismissalIso);
  if (dis <= adm) return 0;
  const diffDays = Math.round((dis.getTime() - adm.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, Math.round(diffDays / 30));
}

interface ClaimLineItem {
  category: 'rescisoria' | 'reclamacao';
  label: string;
  detail: string;
  amount: number;
}

export default function CalculadoraTrabalhista() {
  const [caseLabel, setCaseLabel] = useState('');
  const [copied, setCopied] = useState(false);

  // Dados contratuais básicos
  const [salaryInput, setSalaryInput] = useState('3200');
  const [admissionDate, setAdmissionDate] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 2);
    d.setMonth(d.getMonth() - 3);
    return toDateKey(d);
  });
  const [dismissalDate, setDismissalDate] = useState(() => toDateKey(new Date()));
  const [terminationType, setTerminationType] = useState<TerminationType>('sem_justa_causa');
  const [noticeIndemnified, setNoticeIndemnified] = useState(true);
  const [expiredVacations, setExpiredVacations] = useState('0'); // 0, 1 ou 2 períodos vencidos
  const [fgtsBalanceOverride, setFgtsBalanceOverride] = useState(''); // opcional se tiver extrato analítico

  // Pedidos adicionais de Reclamação Trabalhista (Art. 840 §1º CLT)
  const [includeClaimExtras, setIncludeClaimExtras] = useState(true);
  const [claimMonthsInput, setClaimMonthsInput] = useState('24');
  const [divisorInput, setDivisorInput] = useState('220');
  const [he50MonthlyInput, setHe50MonthlyInput] = useState('20');
  const [he100MonthlyInput, setHe100MonthlyInput] = useState('4');
  const [nightHoursMonthlyInput, setNightHoursMonthlyInput] = useState('0');
  const [hazardMode, setHazardMode] = useState<'none' | 'insal_10' | 'insal_20' | 'insal_40' | 'peric_30'>('none');
  const [minWageInput, setMinWageInput] = useState('1621');
  const [applyArt477, setApplyArt477] = useState(true);
  const [applyArt467, setApplyArt467] = useState(false);
  const [moralDamagesInput, setMoralDamagesInput] = useState('10000');
  const [sucumbenciaPctInput, setSucumbenciaPctInput] = useState('15');

  const calc = useMemo(() => {
    const salary = Math.max(0, parseMoneyInput(salaryInput));
    const minWage = Math.max(0, parseMoneyInput(minWageInput));
    const fullYears = countFullYears(admissionDate, dismissalDate);
    const totalContractMonths = countTotalMonths(admissionDate, dismissalDate);
    const dismissalDay = parseLocalDate(dismissalDate).getDate();

    const isJustaCausa = terminationType === 'justa_causa';
    const isPedidoDemissao = terminationType === 'pedido_demissao';
    const isAcordo = terminationType === 'acordo_484a';
    const isSemJustaOuIndireta =
      terminationType === 'sem_justa_causa' || terminationType === 'rescisao_indireta';

    // 1. Saldo de salário
    const salaryBalance = (salary / 30) * Math.min(30, dismissalDay);

    // 2. Aviso Prévio Proporcional (Lei 12.506/2011: 30d + 3d por ano completo, máx. 90d)
    const noticeDaysTotal = Math.min(90, 30 + fullYears * 3);
    let noticeAmount = 0;
    let projectedEndIso = dismissalDate;

    if (noticeIndemnified && (isSemJustaOuIndireta || isAcordo)) {
      const fullNoticeVal = (salary / 30) * noticeDaysTotal;
      noticeAmount = isAcordo ? fullNoticeVal * 0.5 : fullNoticeVal;
      projectedEndIso = addDaysToIso(dismissalDate, noticeDaysTotal);
    }

    // 3. 13º Salário Proporcional (não devido na justa causa)
    const avos13 = isJustaCausa ? 0 : count13thAvos(admissionDate, projectedEndIso);
    const thirteenthAmount = (salary / 12) * avos13;

    // 4. Férias Vencidas + 1/3
    const expCount = Math.max(0, Math.min(3, parseInt(expiredVacations, 10) || 0));
    const expiredVacBase = salary * expCount;
    const expiredVacThird = expiredVacBase / 3;

    // 5. Férias Proporcionais + 1/3 (não devidas na justa causa — Súmula 171 TST)
    const avosVac = isJustaCausa ? 0 : countProportionalVacationAvos(admissionDate, projectedEndIso);
    const propVacBase = (salary / 12) * avosVac;
    const propVacThird = propVacBase / 3;

    // 6. FGTS (8% estimado sobre contrato + verbas salariais rescisórias) e Multa (40% / 20%)
    const fgtsOnRescisory = (salaryBalance + noticeAmount + thirteenthAmount) * 0.08;
    const estimatedContractFgts =
      fgtsBalanceOverride.trim() !== ''
        ? Math.max(0, parseMoneyInput(fgtsBalanceOverride))
        : salary * 0.08 * totalContractMonths;
    const totalFgtsBase = estimatedContractFgts + fgtsOnRescisory;
    const fgtsFineRate = isSemJustaOuIndireta ? 0.4 : isAcordo ? 0.2 : 0;
    const fgtsFineAmount = totalFgtsBase * fgtsFineRate;

    // Desconto INSS estimado (sobre saldo de salário + 13º)
    const inssDiscount = estimateProgressiveInss(salaryBalance) + estimateProgressiveInss(thirteenthAmount);

    const items: ClaimLineItem[] = [];
    items.push({
      category: 'rescisoria',
      label: `Saldo de Salário (${Math.min(30, dismissalDay)} dias)`,
      detail: `${formatCurrency(salary)} ÷ 30 × ${Math.min(30, dismissalDay)}d`,
      amount: salaryBalance,
    });
    if (noticeAmount > 0) {
      items.push({
        category: 'rescisoria',
        label: isAcordo
          ? `Aviso Prévio Indenizado — 50% (Art. 484-A CLT • ${noticeDaysTotal}d)`
          : `Aviso Prévio Proporcional Indenizado (${noticeDaysTotal} dias — Lei 12.506/11)`,
        detail: `${fullYears} ano(s) completo(s) → ${noticeDaysTotal} dias`,
        amount: noticeAmount,
      });
    }
    if (thirteenthAmount > 0) {
      items.push({
        category: 'rescisoria',
        label: `13º Salário Proporcional (${avos13}/12 avos)`,
        detail: noticeAmount > 0 ? 'Com projeção do aviso prévio (OJ 82 SDI-1)' : 'Sem projeção de aviso',
        amount: thirteenthAmount,
      });
    }
    if (expiredVacBase > 0) {
      items.push({
        category: 'rescisoria',
        label: `Férias Vencidas (${expCount} período${expCount > 1 ? 's' : ''}) + 1/3 Constitucional`,
        detail: `${formatCurrency(expiredVacBase)} + ${formatCurrency(expiredVacThird)} (1/3)`,
        amount: expiredVacBase + expiredVacThird,
      });
    }
    if (propVacBase > 0) {
      items.push({
        category: 'rescisoria',
        label: `Férias Proporcionais (${avosVac}/12 avos) + 1/3 Constitucional`,
        detail: `${formatCurrency(propVacBase)} + ${formatCurrency(propVacThird)} (1/3)`,
        amount: propVacBase + propVacThird,
      });
    }
    if (!isJustaCausa && !isPedidoDemissao) {
      items.push({
        category: 'rescisoria',
        label: 'FGTS sobre Verbas Rescisórias (8%)',
        detail: 'Incidência sobre saldo, aviso e 13º',
        amount: fgtsOnRescisory,
      });
    }
    if (fgtsFineAmount > 0) {
      items.push({
        category: 'rescisoria',
        label: `Multa do FGTS (${Math.round(fgtsFineRate * 100)}%)`,
        detail: `Base FGTS ${fgtsBalanceOverride.trim() ? 'informada' : `estimada (${totalContractMonths} meses)`}: ${formatCurrency(totalFgtsBase)}`,
        amount: fgtsFineAmount,
      });
    }

    const totalRescisoryGross = items.reduce((s, it) => s + it.amount, 0);
    const totalRescisoryNet = Math.max(0, totalRescisoryGross - inssDiscount);

    // ---------------- PEDIDOS DE RECLAMAÇÃO TRABALHISTA ----------------
    let totalExtras = 0;
    if (includeClaimExtras) {
      const claimMonths = Math.max(1, Math.min(60, parseInt(claimMonthsInput, 10) || 1));
      const divisor = Math.max(100, parseInt(divisorInput, 10) || 220);
      const hourlyRate = salary / divisor;
      const fgtsReflexMult = isSemJustaOuIndireta ? 0.112 : isAcordo ? 0.096 : 0.08;

      // Horas Extras 50% e 100%
      const he50 = Math.max(0, parseMoneyInput(he50MonthlyInput));
      const he100 = Math.max(0, parseMoneyInput(he100MonthlyInput));
      const hePrincipal =
        (he50 * hourlyRate * 1.5 + he100 * hourlyRate * 2.0) * claimMonths;

      if (hePrincipal > 0) {
        const heDsr = hePrincipal / 6; // DSR ~16,67% (1 dia de descanso / 6 úteis)
        const heBaseWithDsr = hePrincipal + heDsr;
        const he13 = heBaseWithDsr / 12;
        const heVac = (heBaseWithDsr / 12) * (4 / 3);
        const heFgts = (heBaseWithDsr + he13) * fgtsReflexMult;
        const heTotal = hePrincipal + heDsr + he13 + heVac + heFgts;
        items.push({
          category: 'reclamacao',
          label: `Horas Extras (${he50}h a 50% + ${he100}h a 100% / mês × ${claimMonths}m) + Reflexos`,
          detail: `Principal ${formatCurrency(hePrincipal)} + DSR ${formatCurrency(heDsr)} + 13º/Férias+1/3/FGTS ${formatCurrency(he13 + heVac + heFgts)}`,
          amount: heTotal,
        });
        totalExtras += heTotal;
      }

      // Adicional Noturno (20% + redução ficta 60/52,5)
      const nightH = Math.max(0, parseMoneyInput(nightHoursMonthlyInput));
      if (nightH > 0) {
        const reducedHours = nightH * (60 / 52.5);
        const nightPrincipal = reducedHours * hourlyRate * 0.2 * claimMonths;
        const nightReflex = nightPrincipal * (1 / 6 + 1 / 12 + (1 / 12) * (4 / 3) + fgtsReflexMult);
        const nightTotal = nightPrincipal + nightReflex;
        items.push({
          category: 'reclamacao',
          label: `Adicional Noturno 20% (${nightH}h/mês × ${claimMonths}m, hora reduzida) + Reflexos`,
          detail: `Principal ${formatCurrency(nightPrincipal)} + Reflexos ${formatCurrency(nightReflex)}`,
          amount: nightTotal,
        });
        totalExtras += nightTotal;
      }

      // Insalubridade / Periculosidade
      let hazardMonthly = 0;
      let hazardLabel = '';
      if (hazardMode === 'insal_10') {
        hazardMonthly = minWage * 0.1;
        hazardLabel = 'Adicional de Insalubridade — Grau Mínimo (10% s/ Sal. Mín.)';
      } else if (hazardMode === 'insal_20') {
        hazardMonthly = minWage * 0.2;
        hazardLabel = 'Adicional de Insalubridade — Grau Médio (20% s/ Sal. Mín.)';
      } else if (hazardMode === 'insal_40') {
        hazardMonthly = minWage * 0.4;
        hazardLabel = 'Adicional de Insalubridade — Grau Máximo (40% s/ Sal. Mín.)';
      } else if (hazardMode === 'peric_30') {
        hazardMonthly = salary * 0.3;
        hazardLabel = 'Adicional de Periculosidade (30% s/ Salário Base)';
      }

      if (hazardMonthly > 0) {
        const hazardPrincipal = hazardMonthly * claimMonths;
        const hazardReflex = hazardPrincipal * (1 / 12 + (1 / 12) * (4 / 3) + fgtsReflexMult);
        const hazardTotal = hazardPrincipal + hazardReflex;
        items.push({
          category: 'reclamacao',
          label: `${hazardLabel} × ${claimMonths}m + Reflexos`,
          detail: `${formatCurrency(hazardMonthly)}/mês • Principal ${formatCurrency(hazardPrincipal)} + Reflexos ${formatCurrency(hazardReflex)}`,
          amount: hazardTotal,
        });
        totalExtras += hazardTotal;
      }

      // Multa Art. 477 §8º CLT
      if (applyArt477 && salary > 0) {
        items.push({
          category: 'reclamacao',
          label: 'Multa do Art. 477, §8º, da CLT (atraso na quitação)',
          detail: 'Equivalente a 1 remuneração mensal',
          amount: salary,
        });
        totalExtras += salary;
      }

      // Multa Art. 467 CLT (50% verbas rescisórias incontroversas)
      if (applyArt467 && totalRescisoryGross > 0) {
        const fine467 = totalRescisoryGross * 0.5;
        items.push({
          category: 'reclamacao',
          label: 'Multa do Art. 467 da CLT (50% verbas incontroversas)',
          detail: `50% sobre ${formatCurrency(totalRescisoryGross)}`,
          amount: fine467,
        });
        totalExtras += fine467;
      }

      // Danos Morais / Indenizações
      const moral = Math.max(0, parseMoneyInput(moralDamagesInput));
      if (moral > 0) {
        items.push({
          category: 'reclamacao',
          label: 'Indenização por Danos Morais / Extrapatrimoniais',
          detail: 'Art. 223-G da CLT',
          amount: moral,
        });
        totalExtras += moral;
      }
    }

    const totalCauseValue = totalRescisoryGross + totalExtras;
    const sucumbenciaPct = Math.max(0, Math.min(15, parseMoneyInput(sucumbenciaPctInput)));
    const sucumbenciaFees = totalCauseValue * (sucumbenciaPct / 100);

    return {
      salary,
      fullYears,
      totalContractMonths,
      noticeDaysTotal,
      inssDiscount,
      totalRescisoryGross,
      totalRescisoryNet,
      totalExtras,
      totalCauseValue,
      sucumbenciaPct,
      sucumbenciaFees,
      items,
    };
  }, [
    salaryInput,
    minWageInput,
    admissionDate,
    dismissalDate,
    terminationType,
    noticeIndemnified,
    expiredVacations,
    fgtsBalanceOverride,
    includeClaimExtras,
    claimMonthsInput,
    divisorInput,
    he50MonthlyInput,
    he100MonthlyInput,
    nightHoursMonthlyInput,
    hazardMode,
    applyArt477,
    applyArt467,
    moralDamagesInput,
    sucumbenciaPctInput,
  ]);

  const plainSummary = useMemo(() => {
    const lines = [
      'CÁLCULO TRABALHISTA (CLT) — TORRES & SILVA ADVOGADOS',
      caseLabel ? `Reclamante / Reclamada: ${caseLabel}` : null,
      `Modalidade: ${TERMINATION_LABELS[terminationType]}`,
      `Período: ${admissionDate.split('-').reverse().join('/')} a ${dismissalDate.split('-').reverse().join('/')} (${calc.fullYears} ano(s) completo(s))`,
      `Remuneração base: ${formatCurrency(calc.salary)}`,
      '',
      '=== DISCRIMINAÇÃO DOS PEDIDOS LÍQUIDOS (ART. 840, §1º, CLT) ===',
      ...calc.items.map((it, idx) => `${idx + 1}. ${it.label}: ${formatCurrency(it.amount)}`),
      '',
      `Subtotal Verbas Rescisórias (bruto): ${formatCurrency(calc.totalRescisoryGross)} (INSS est.: -${formatCurrency(calc.inssDiscount)})`,
      includeClaimExtras ? `Subtotal Pedidos da Reclamação: ${formatCurrency(calc.totalExtras)}` : null,
      `VALOR TOTAL DA CAUSA: ${formatCurrency(calc.totalCauseValue)}`,
      `Honorários de Sucumbência (${calc.sucumbenciaPct}% — Art. 791-A CLT): ${formatCurrency(calc.sucumbenciaFees)}`,
    ];
    return lines.filter((x) => x !== null).join('\n');
  }, [caseLabel, terminationType, admissionDate, dismissalDate, calc, includeClaimExtras]);

  return (
    <div className="space-y-5">
      {/* Card de Leitura Automática de Sentença / Acórdão Trabalhista ou TRCT com IA */}
      <AiDocumentExtractorCard<TrabalhistaExtractedData>
        area="trabalhista"
        title="Ler Sentença, Acórdão Trabalhista ou TRCT com IA"
        subtitle="Anexe o PDF, DOCX ou foto da sentença/acórdão (ou TRCT) para preencher automaticamente admissão, demissão, salário, horas extras, adicionais, multas Arts. 477/467 e danos morais."
        placeholderText="Cole aqui o dispositivo da sentença/acórdão trabalhista ou dados do TRCT (ex.: Admissão 10/02/2023, dispensa sem justa causa em 15/11/2025, salário R$ 3.500,00, deferidas horas extras 50%, insalubridade 20%, multa art. 477 e danos morais de R$ 8.000,00...)"
        onExtracted={(ai) => {
          if (ai.caseLabel) setCaseLabel(ai.caseLabel);
          if (ai.terminationType) setTerminationType(ai.terminationType);
          if (typeof ai.salary === 'number' && ai.salary > 0) setSalaryInput(String(ai.salary));
          if (ai.admissionDate && /^\d{4}-\d{2}-\d{2}$/.test(ai.admissionDate)) {
            setAdmissionDate(ai.admissionDate);
          }
          if (ai.dismissalDate && /^\d{4}-\d{2}-\d{2}$/.test(ai.dismissalDate)) {
            setDismissalDate(ai.dismissalDate);
          }
          if (typeof ai.noticeIndemnified === 'boolean') setNoticeIndemnified(ai.noticeIndemnified);
          if (typeof ai.expiredVacations === 'number') {
            setExpiredVacations(String(Math.max(0, Math.min(2, Math.round(ai.expiredVacations)))));
          }
          if (typeof ai.claimMonths === 'number' && ai.claimMonths > 0) {
            setClaimMonthsInput(String(ai.claimMonths));
          }
          if (typeof ai.divisor === 'number' && ai.divisor > 0) {
            setDivisorInput(String(ai.divisor));
          }
          if (typeof ai.he50Monthly === 'number') setHe50MonthlyInput(String(ai.he50Monthly));
          if (typeof ai.he100Monthly === 'number') setHe100MonthlyInput(String(ai.he100Monthly));
          if (typeof ai.nightHoursMonthly === 'number') {
            setNightHoursMonthlyInput(String(ai.nightHoursMonthly));
          }
          if (ai.hazardMode) setHazardMode(ai.hazardMode);
          if (typeof ai.applyArt477 === 'boolean') setApplyArt477(ai.applyArt477);
          if (typeof ai.applyArt467 === 'boolean') setApplyArt467(ai.applyArt467);
          if (typeof ai.moralDamages === 'number') setMoralDamagesInput(String(ai.moralDamages));
          if (typeof ai.sucumbenciaPct === 'number') {
            setSucumbenciaPctInput(String(ai.sucumbenciaPct));
          }
        }}
      />

      {/* Barra de ações */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="px-2.5 py-1 rounded-lg bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] font-bold">
            Art. 840, §1º, CLT — Pedidos Líquidos
          </span>
          <span className="hidden sm:inline text-slate-500">
            Rescisão (Lei 12.506/11) + Horas Extras, Adicionais, Reflexos e Multas CLT.
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(plainSummary);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copiado!' : 'Copiar Pedidos p/ Inicial'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-sm cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {/* 4 KPIs Trabalhistas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-900 dark:border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Valor Total da Causa
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {formatCurrency(calc.totalCauseValue)}
          </span>
          <span className="text-xs text-slate-400">{calc.items.length} verba(s) liquidada(s)</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Verbas Rescisórias (Bruto)
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {formatCurrency(calc.totalRescisoryGross)}
          </span>
          <span className="text-xs text-slate-400">
            Líquido est.: {formatCurrency(calc.totalRescisoryNet)} (INSS −{formatCurrency(calc.inssDiscount)})
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Verbas da Reclamação
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {formatCurrency(calc.totalExtras)}
          </span>
          <span className="text-xs text-slate-400">HE, adicionais, reflexos, multas e danos</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-sky-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Sucumbência (Art. 791-A CLT)
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-sky-600 dark:text-sky-400 mt-1">
            {formatCurrency(calc.sucumbenciaFees)}
          </span>
          <span className="text-xs text-slate-400">{calc.sucumbenciaPct}% sobre o proveito econômico</span>
        </div>
      </div>

      {/* Formulário + Memória de Verbas */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Esquerda: Parâmetros */}
        <div className="xl:col-span-5 space-y-4">
          {/* Bloco 1: Contrato e Rescisão */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
            <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
              <Briefcase className="h-4 w-4 text-[#b8975a]" />
              <span>1. Dados do Contrato &amp; Rescisão</span>
            </h2>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Reclamante / Empresa (opcional)
              </label>
              <input
                type="text"
                value={caseLabel}
                onChange={(e) => setCaseLabel(e.target.value)}
                placeholder="Ex: Kassiane Guedes x Empresa X"
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Motivo do Desligamento
              </label>
              <select
                value={terminationType}
                onChange={(e) => setTerminationType(e.target.value as TerminationType)}
                className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                {Object.entries(TERMINATION_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Salário Base (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={salaryInput}
                  onChange={(e) => setSalaryInput(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Admissão
                </label>
                <input
                  type="date"
                  value={admissionDate}
                  onChange={(e) => setAdmissionDate(e.target.value)}
                  className="w-full px-2 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Demissão
                </label>
                <input
                  type="date"
                  value={dismissalDate}
                  onChange={(e) => setDismissalDate(e.target.value)}
                  className="w-full px-2 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Férias Vencidas (períodos)
                </label>
                <select
                  value={expiredVacations}
                  onChange={(e) => setExpiredVacations(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                >
                  <option value="0">Nenhuma vencida</option>
                  <option value="1">1 período vencido (+1/3)</option>
                  <option value="2">2 períodos vencidos (+1/3)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Saldo FGTS (opcional)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={fgtsBalanceOverride}
                  onChange={(e) => setFgtsBalanceOverride(e.target.value)}
                  placeholder="Automático (8%/mês)"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={noticeIndemnified}
                onChange={(e) => setNoticeIndemnified(e.target.checked)}
                className="accent-[#b8975a] h-4 w-4"
              />
              <span>
                Aviso prévio <strong>indenizado</strong> ({calc.noticeDaysTotal} dias — Lei 12.506/11 com projeção no 13º e férias)
              </span>
            </label>
          </div>

          {/* Bloco 2: Pedidos da Reclamação Trabalhista */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <PlusCircle className="h-4 w-4 text-[#b8975a]" />
                <span>2. Verbas de Reclamação Trabalhista</span>
              </h2>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeClaimExtras}
                  onChange={(e) => setIncludeClaimExtras(e.target.checked)}
                  className="accent-[#b8975a] h-4 w-4"
                />
                <span>Incluir</span>
              </label>
            </div>

            {includeClaimExtras && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Meses Reclamados
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      value={claimMonthsInput}
                      onChange={(e) => setClaimMonthsInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Divisor Mensal
                    </label>
                    <select
                      value={divisorInput}
                      onChange={(e) => setDivisorInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <option value="220">220h (44h/sem)</option>
                      <option value="200">200h (40h/sem)</option>
                      <option value="180">180h (36h/sem)</option>
                      <option value="150">150h (30h/sem)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Sucumbência (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="15"
                      value={sucumbenciaPctInput}
                      onChange={(e) => setSucumbenciaPctInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      HE 50% (h/mês)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={he50MonthlyInput}
                      onChange={(e) => setHe50MonthlyInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      HE 100% (h/mês)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={he100MonthlyInput}
                      onChange={(e) => setHe100MonthlyInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Noturnas (h/mês)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={nightHoursMonthlyInput}
                      onChange={(e) => setNightHoursMonthlyInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Insalubridade / Periculosidade
                    </label>
                    <select
                      value={hazardMode}
                      onChange={(e) => setHazardMode(e.target.value as typeof hazardMode)}
                      className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <option value="none">Nenhum</option>
                      <option value="insal_10">Insalubridade 10% (Grau Mín.)</option>
                      <option value="insal_20">Insalubridade 20% (Grau Méd.)</option>
                      <option value="insal_40">Insalubridade 40% (Grau Máx.)</option>
                      <option value="peric_30">Periculosidade 30% (s/ Salário)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Salário Mínimo Ref. (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={minWageInput}
                      onChange={(e) => setMinWageInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Danos Morais / Outras Indenizações (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={moralDamagesInput}
                    onChange={(e) => setMoralDamagesInput(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>

                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyArt477}
                      onChange={(e) => setApplyArt477(e.target.checked)}
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Multa Art. 477, §8º CLT (1 sal.)</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyArt467}
                      onChange={(e) => setApplyArt467(e.target.checked)}
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Multa Art. 467 CLT (+50%)</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Direita: Planilha Liquidada dos Pedidos */}
        <div className="xl:col-span-7 bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#b8975a]" />
              <span>Planilha de Liquidação de Pedidos (Art. 840, §1º, CLT)</span>
            </h3>
            <span className="text-[11px] font-semibold text-slate-500">
              {calc.fullYears} ano(s) • {calc.totalContractMonths} meses
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Verba / Pedido</th>
                  <th className="py-2 pr-3">Grupo</th>
                  <th className="py-2 text-right">Valor Liquidado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {calc.items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 pr-3">
                      <span className="block font-bold text-slate-900 dark:text-white">{it.label}</span>
                      <span className="block text-[10px] text-slate-500">{it.detail}</span>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                          it.category === 'rescisoria'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]'
                        }`}
                      >
                        {it.category === 'rescisoria' ? 'Rescisória' : 'Reclamação'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-bold whitespace-nowrap text-slate-900 dark:text-white">
                      {formatCurrency(it.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-slate-200 dark:border-slate-700 text-xs">
                <tr>
                  <td colSpan={2} className="py-3 font-bold text-slate-900 dark:text-white">
                    VALOR TOTAL DA CAUSA (LÍQUIDO P/ INICIAL)
                  </td>
                  <td className="py-3 text-right text-base font-extrabold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                    {formatCurrency(calc.totalCauseValue)}
                  </td>
                </tr>
                <tr className="text-slate-500">
                  <td colSpan={2} className="pb-2">
                    Honorários Sucumbenciais Estimados ({calc.sucumbenciaPct}% — Art. 791-A CLT)
                  </td>
                  <td className="pb-2 text-right font-bold text-sky-600 dark:text-sky-400">
                    {formatCurrency(calc.sucumbenciaFees)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/50 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              Estimativa preliminar para liquidação de petição inicial (Art. 840, §1º, CLT) e acordos. Para liquidação definitiva de sentença no PJe-Calc, confira cartões de ponto, convenções coletivas (CCT) e evolução salarial.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
