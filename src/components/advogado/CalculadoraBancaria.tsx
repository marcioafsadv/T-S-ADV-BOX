'use client';

import { useState, useMemo } from 'react';
import {
  Landmark,
  Copy,
  Check,
  Printer,
  RefreshCw,
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  TrendingDown,
} from 'lucide-react';
import { parseMoneyInput } from '@/lib/retainerPlans';
import { toDateKey } from '@/lib/businessDays';
import AiDocumentExtractorCard from '@/components/advogado/AiDocumentExtractorCard';
import type { BancariaExtractedData } from '@/lib/calculatorAiTypes';

type BankingModalityId =
  | 'BACEN_VEICULOS'
  | 'BACEN_IMOBILIARIO'
  | 'BACEN_PESSOAL'
  | 'BACEN_CONSIGNADO_INSS'
  | 'BACEN_CARTAO_ROTATIVO'
  | 'BACEN_CHEQUE_ESPECIAL'
  | 'BACEN_CAPITAL_GIRO_PJ';

type AmortizationSystem = 'price' | 'sac' | 'gauss';

const BANKING_MODALITIES: Array<{
  id: BankingModalityId;
  label: string;
  defaultSystem: AmortizationSystem;
  defaultContractRate: string;
  defaultMarketRate: string;
  defaultPrincipal: string;
  defaultMonths: string;
}> = [
  {
    id: 'BACEN_VEICULOS',
    label: 'Financiamento de Veículos (PF)',
    defaultSystem: 'price',
    defaultContractRate: '3.25',
    defaultMarketRate: '1.85',
    defaultPrincipal: '55000',
    defaultMonths: '48',
  },
  {
    id: 'BACEN_IMOBILIARIO',
    label: 'Financiamento Imobiliário (SAC / Price)',
    defaultSystem: 'sac',
    defaultContractRate: '1.15',
    defaultMarketRate: '0.82',
    defaultPrincipal: '320000',
    defaultMonths: '240',
  },
  {
    id: 'BACEN_PESSOAL',
    label: 'Empréstimo Pessoal Não Consignado',
    defaultSystem: 'price',
    defaultContractRate: '7.90',
    defaultMarketRate: '4.80',
    defaultPrincipal: '25000',
    defaultMonths: '36',
  },
  {
    id: 'BACEN_CONSIGNADO_INSS',
    label: 'Empréstimo Consignado INSS',
    defaultSystem: 'price',
    defaultContractRate: '2.85',
    defaultMarketRate: '1.66',
    defaultPrincipal: '18000',
    defaultMonths: '72',
  },
  {
    id: 'BACEN_CARTAO_ROTATIVO',
    label: 'Cartão de Crédito Rotativo / Parcelado',
    defaultSystem: 'price',
    defaultContractRate: '14.50',
    defaultMarketRate: '9.20',
    defaultPrincipal: '12000',
    defaultMonths: '18',
  },
  {
    id: 'BACEN_CHEQUE_ESPECIAL',
    label: 'Cheque Especial (PF)',
    defaultSystem: 'price',
    defaultContractRate: '8.00',
    defaultMarketRate: '7.10',
    defaultPrincipal: '10000',
    defaultMonths: '12',
  },
  {
    id: 'BACEN_CAPITAL_GIRO_PJ',
    label: 'Capital de Giro Empresarial (PJ)',
    defaultSystem: 'price',
    defaultContractRate: '3.10',
    defaultMarketRate: '1.75',
    defaultPrincipal: '120000',
    defaultMonths: '36',
  },
];

function formatCurrency(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatPct(val: number): string {
  return `${val.toFixed(2).replace('.', ',')}%`;
}

function monthlyToAnnualPct(monthlyPct: number): number {
  const i = monthlyPct / 100;
  return (Math.pow(1 + i, 12) - 1) * 100;
}

interface ScheduleRow {
  month: number;
  contractInstallment: number;
  contractInterest: number;
  contractBalance: number;
  revisedInstallment: number;
  revisedInterest: number;
  revisedBalance: number;
  monthlyDiff: number;
}

function simulateSchedule(params: {
  principal: number;
  months: number;
  monthlyRatePct: number;
  system: AmortizationSystem;
}): {
  firstInstallment: number;
  lastInstallment: number;
  totalPaid: number;
  totalInterest: number;
  rows: Array<{ month: number; installment: number; interest: number; balance: number }>;
} {
  const P = Math.max(0, params.principal);
  const n = Math.max(1, Math.min(420, Math.round(params.months)));
  const i = Math.max(0, params.monthlyRatePct) / 100;

  const rows: Array<{ month: number; installment: number; interest: number; balance: number }> = [];

  if (params.system === 'price') {
    const pmt = i === 0 ? P / n : (P * i) / (1 - Math.pow(1 + i, -n));
    let balance = P;
    let totalPaid = 0;
    let totalInterest = 0;
    for (let m = 1; m <= n; m++) {
      const interest = balance * i;
      const amort = pmt - interest;
      balance = Math.max(0, balance - amort);
      totalPaid += pmt;
      totalInterest += interest;
      rows.push({ month: m, installment: pmt, interest, balance });
    }
    return {
      firstInstallment: pmt,
      lastInstallment: pmt,
      totalPaid,
      totalInterest,
      rows,
    };
  }

  if (params.system === 'sac') {
    const amort = P / n;
    let balance = P;
    let totalPaid = 0;
    let totalInterest = 0;
    for (let m = 1; m <= n; m++) {
      const interest = balance * i;
      const installment = amort + interest;
      balance = Math.max(0, balance - amort);
      totalPaid += installment;
      totalInterest += interest;
      rows.push({ month: m, installment, interest, balance });
    }
    return {
      firstInstallment: rows[0]?.installment || 0,
      lastInstallment: rows[rows.length - 1]?.installment || 0,
      totalPaid,
      totalInterest,
      rows,
    };
  }

  // Método de Gauss (juros simples sem capitalização composta)
  const ip = i === 0 ? 1 : (1 + i * n) / (n + (i * n * (n - 1)) / 2);
  const pmt = i === 0 ? P / n : P * ip;
  const totalPaid = pmt * n;
  const totalInterest = Math.max(0, totalPaid - P);
  let balance = P;
  for (let m = 1; m <= n; m++) {
    const weight = n - m + 1;
    const sumWeights = (n * (n + 1)) / 2;
    const interest = (totalInterest * weight) / sumWeights;
    const amort = pmt - interest;
    balance = Math.max(0, balance - amort);
    rows.push({ month: m, installment: pmt, interest, balance });
  }
  return {
    firstInstallment: pmt,
    lastInstallment: pmt,
    totalPaid,
    totalInterest,
    rows,
  };
}

export default function CalculadoraBancaria() {
  const [caseLabel, setCaseLabel] = useState('');
  const [modality, setModality] = useState<BankingModalityId>('BACEN_VEICULOS');
  const [contractSystem, setContractSystem] = useState<AmortizationSystem>('price');
  const [revisedSystem, setRevisedSystem] = useState<AmortizationSystem>('price');
  const [principalInput, setPrincipalInput] = useState('55000');
  const [abusiveFeesInput, setAbusiveFeesInput] = useState('2450'); // Seguro prestamista / TAC / Avaliação
  const [monthsInput, setMonthsInput] = useState('48');
  const [paidInstallmentsInput, setPaidInstallmentsInput] = useState('14');
  const [contractRateInput, setContractRateInput] = useState('3.25');
  const [marketRateInput, setMarketRateInput] = useState('1.85');
  const [contractDate, setContractDate] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return toDateKey(d);
  });

  const [loadingBacen, setLoadingBacen] = useState(false);
  const [bacenMsg, setBacenMsg] = useState('');
  const [showAllRows, setShowAllRows] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleChangeModality = (nextId: BankingModalityId) => {
    setModality(nextId);
    const meta = BANKING_MODALITIES.find((m) => m.id === nextId);
    if (meta) {
      setContractSystem(meta.defaultSystem);
      setRevisedSystem(meta.defaultSystem);
      setContractRateInput(meta.defaultContractRate);
      setMarketRateInput(meta.defaultMarketRate);
      setPrincipalInput(meta.defaultPrincipal);
      setMonthsInput(meta.defaultMonths);
      setBacenMsg('');
    }
  };

  const fetchBacenRateFor = async (targetModality: BankingModalityId, targetDate: string) => {
    setLoadingBacen(true);
    setBacenMsg('');
    try {
      const base = new Date(`${targetDate}T12:00:00`);
      const startWin = new Date(base.getFullYear(), base.getMonth() - 2, 1);
      const endWin = new Date(base.getFullYear(), base.getMonth() + 1, 28);
      const res = await fetch(
        `/api/bcb/indices?index=${encodeURIComponent(targetModality)}&start=${toDateKey(startWin)}&end=${toDateKey(endWin)}`
      );
      const data = await res.json();
      if (!res.ok || !data.rates) {
        throw new Error(data.error || 'Série indisponível para a data selecionada.');
      }
      const keys = Object.keys(data.rates).sort();
      const targetKey = targetDate.slice(0, 7);
      const chosenKey = data.rates[targetKey] !== undefined ? targetKey : keys[keys.length - 1];
      if (!chosenKey || data.rates[chosenKey] === undefined) {
        throw new Error('Banco Central ainda não divulgou a taxa média para essa competência.');
      }
      const rate = Number(data.rates[chosenKey]);
      setMarketRateInput(rate.toFixed(2));
      setBacenMsg(`Taxa média oficial BACEN (${chosenKey.split('-').reverse().join('/')}): ${formatPct(rate)} a.m. (Série SGS ${data.seriesId}).`);
    } catch (err: unknown) {
      setBacenMsg(
        err instanceof Error
          ? `Aviso BACEN: ${err.message} (você pode ajustar manualmente).`
          : 'Não foi possível consultar o BACEN agora.'
      );
    } finally {
      setLoadingBacen(false);
    }
  };

  const handleFetchBacenRate = async () => {
    await fetchBacenRateFor(modality, contractDate);
  };

  const result = useMemo(() => {
    const principal = Math.max(0, parseMoneyInput(principalInput));
    const abusiveFees = Math.max(0, parseMoneyInput(abusiveFeesInput));
    const months = Math.max(1, Math.min(420, parseInt(monthsInput, 10) || 48));
    const paidInstallments = Math.max(0, Math.min(months, parseInt(paidInstallmentsInput, 10) || 0));
    const contractRate = Math.max(0, parseMoneyInput(contractRateInput));
    const marketRate = Math.max(0, parseMoneyInput(marketRateInput));

    // Contrato original inclui principal + tarifas embutidas financiadas
    const contractSim = simulateSchedule({
      principal: principal + abusiveFees,
      months,
      monthlyRatePct: contractRate,
      system: contractSystem,
    });

    // Contrato revisado expurga tarifas abusivas e aplica taxa média BACEN
    const revisedSim = simulateSchedule({
      principal,
      months,
      monthlyRatePct: marketRate,
      system: revisedSystem,
    });

    const combinedRows: ScheduleRow[] = contractSim.rows.map((cRow, idx) => {
      const rRow = revisedSim.rows[idx] || { installment: 0, interest: 0, balance: 0 };
      return {
        month: cRow.month,
        contractInstallment: cRow.installment,
        contractInterest: cRow.interest,
        contractBalance: cRow.balance,
        revisedInstallment: rRow.installment,
        revisedInterest: rRow.interest,
        revisedBalance: rRow.balance,
        monthlyDiff: cRow.installment - rRow.installment,
      };
    });

    const overpaidSoFar = combinedRows
      .slice(0, paidInstallments)
      .reduce((sum, r) => sum + Math.max(0, r.monthlyDiff), 0);
    const totalEconomy = Math.max(0, contractSim.totalPaid - revisedSim.totalPaid);
    const doubleRestitution = overpaidSoFar * 2; // Art. 42, parágrafo único, CDC

    // Percentual de excesso frente à taxa média BACEN
    const excessRatioPct = marketRate > 0 ? ((contractRate - marketRate) / marketRate) * 100 : 0;
    const abusivenessLevel: 'forte' | 'moderada' | 'regular' =
      excessRatioPct >= 50 ? 'forte' : excessRatioPct >= 15 ? 'moderada' : 'regular';

    const currentBalanceContract =
      paidInstallments > 0
        ? combinedRows[paidInstallments - 1]?.contractBalance || 0
        : principal + abusiveFees;
    const currentBalanceRevised =
      paidInstallments > 0
        ? combinedRows[paidInstallments - 1]?.revisedBalance || 0
        : principal;

    return {
      principal,
      abusiveFees,
      months,
      paidInstallments,
      contractRate,
      marketRate,
      contractAnnual: monthlyToAnnualPct(contractRate),
      marketAnnual: monthlyToAnnualPct(marketRate),
      contractSim,
      revisedSim,
      combinedRows,
      overpaidSoFar,
      doubleRestitution,
      totalEconomy,
      excessRatioPct,
      abusivenessLevel,
      currentBalanceContract,
      currentBalanceRevised,
      balanceReduction: Math.max(0, currentBalanceContract - currentBalanceRevised),
    };
  }, [
    principalInput,
    abusiveFeesInput,
    monthsInput,
    paidInstallmentsInput,
    contractRateInput,
    marketRateInput,
    contractSystem,
    revisedSystem,
  ]);

  const activeModalityLabel =
    BANKING_MODALITIES.find((m) => m.id === modality)?.label || 'Contrato Bancário';

  const plainSummary = useMemo(() => {
    return [
      'CÁLCULO REVISIONAL BANCÁRIO — TORRES & SILVA ADVOGADOS',
      caseLabel ? `Cliente / Banco / Contrato: ${caseLabel}` : null,
      `Modalidade: ${activeModalityLabel}`,
      `Data do Contrato: ${contractDate.split('-').reverse().join('/')}`,
      '',
      `Valor Financiado Líquido: ${formatCurrency(result.principal)}`,
      `Tarifas/Seguros Embutidos (expurgados): ${formatCurrency(result.abusiveFees)}`,
      `Prazo: ${result.months} parcelas (${result.paidInstallments} já pagas)`,
      '',
      `Taxa Contratada (${contractSystem.toUpperCase()}): ${formatPct(result.contractRate)} a.m. (${formatPct(result.contractAnnual)} a.a.)`,
      `Taxa Média BACEN (${revisedSystem.toUpperCase()}): ${formatPct(result.marketRate)} a.m. (${formatPct(result.marketAnnual)} a.a.)`,
      `Excesso sobre a média de mercado: +${result.excessRatioPct.toFixed(1).replace('.', ',')}%`,
      '',
      `Parcela Inicial Contratada: ${formatCurrency(result.contractSim.firstInstallment)}`,
      `Parcela Inicial Revisada: ${formatCurrency(result.revisedSim.firstInstallment)}`,
      `Economia Total Projetada no Contrato: ${formatCurrency(result.totalEconomy)}`,
      `Indébito já pago (${result.paidInstallments} parc.) — Restituição Simples: ${formatCurrency(result.overpaidSoFar)}`,
      `Indébito em Dobro (Art. 42, parágrafo único, CDC): ${formatCurrency(result.doubleRestitution)}`,
      `Saldo Devedor Atual: ${formatCurrency(result.currentBalanceContract)} → Revisado: ${formatCurrency(result.currentBalanceRevised)}`,
    ]
      .filter((x) => x !== null)
      .join('\n');
  }, [caseLabel, activeModalityLabel, contractDate, result, contractSystem, revisedSystem]);

  const rowsToRender = showAllRows ? result.combinedRows : result.combinedRows.slice(0, 12);

  return (
    <div className="space-y-5">
      {/* Card de Leitura Automática de Contrato / CCB com IA */}
      <AiDocumentExtractorCard<BancariaExtractedData>
        area="bancaria"
        title="Ler Contrato de Financiamento / Empréstimo (CCB) com IA"
        subtitle="Anexe o PDF ou foto da CCB/contrato bancário para extrair valor financiado, juros mensais, parcelas, tarifas embutidas (TAC/Prestamista) e buscar automaticamente a Taxa Média BACEN da data."
        placeholderText="Cole aqui o quadro resumo da CCB / contrato bancário (ex.: Valor financiado R$ 52.000,00, 48 parcelas, taxa 3,15% a.m., Seguro Prestamista R$ 1.890,00, assinatura em 15/06/2025...)"
        onExtracted={(ai) => {
          const nextModality = ai.modality || modality;
          const nextDate =
            ai.contractDate && /^\d{4}-\d{2}-\d{2}$/.test(ai.contractDate)
              ? ai.contractDate
              : contractDate;
          if (ai.caseLabel) setCaseLabel(ai.caseLabel);
          if (ai.modality) setModality(ai.modality);
          if (ai.contractSystem) {
            setContractSystem(ai.contractSystem);
            setRevisedSystem(ai.contractSystem);
          }
          if (typeof ai.principal === 'number' && ai.principal > 0) {
            setPrincipalInput(String(ai.principal));
          }
          if (typeof ai.abusiveFees === 'number') {
            setAbusiveFeesInput(String(ai.abusiveFees));
          }
          if (typeof ai.months === 'number' && ai.months > 0) {
            setMonthsInput(String(ai.months));
          }
          if (typeof ai.paidInstallments === 'number' && ai.paidInstallments >= 0) {
            setPaidInstallmentsInput(String(ai.paidInstallments));
          }
          if (typeof ai.contractRate === 'number' && ai.contractRate > 0) {
            setContractRateInput(ai.contractRate.toFixed(2));
          }
          if (ai.contractDate && /^\d{4}-\d{2}-\d{2}$/.test(ai.contractDate)) {
            setContractDate(ai.contractDate);
          }
          // Já puxa a taxa média oficial do Banco Central na data do contrato!
          void fetchBacenRateFor(nextModality, nextDate);
        }}
      />

      {/* Barra de ações */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {result.abusivenessLevel === 'forte' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30">
              <ShieldAlert className="h-4 w-4" />
              Abusividade Forte: +{result.excessRatioPct.toFixed(0)}% acima da média BACEN (tese STJ favorável)
            </span>
          ) : result.abusivenessLevel === 'moderada' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
              <AlertTriangle className="h-4 w-4" />
              Taxa acima da média BACEN (+{result.excessRatioPct.toFixed(0)}%) — avaliar tarifas e capitalização
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              <CheckCircle2 className="h-4 w-4" />
              Taxa próxima da média de mercado BACEN
            </span>
          )}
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
            <span>{copied ? 'Copiado!' : 'Copiar p/ Inicial Revisional'}</span>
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

      {/* 4 KPIs Revisional */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Economia Total no Contrato
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {formatCurrency(result.totalEconomy)}
          </span>
          <span className="text-xs text-slate-400">
            de {formatCurrency(result.contractSim.totalPaid)} p/ {formatCurrency(result.revisedSim.totalPaid)}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Parcela Contratada → Revisada
          </span>
          <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {formatCurrency(result.revisedSim.firstInstallment)}
          </span>
          <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
            era {formatCurrency(result.contractSim.firstInstallment)} (−{formatCurrency(Math.max(0, result.contractSim.firstInstallment - result.revisedSim.firstInstallment))}/mês)
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-sky-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Restituição Já Paga ({result.paidInstallments} parc.)
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-sky-600 dark:text-sky-400 mt-1">
            {formatCurrency(result.overpaidSoFar)}
          </span>
          <span className="text-xs text-slate-400">
            Em dobro (Art. 42 CDC): <strong>{formatCurrency(result.doubleRestitution)}</strong>
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-700 dark:border-t-slate-400 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Redução do Saldo Devedor
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {formatCurrency(result.balanceReduction)}
          </span>
          <span className="text-xs text-slate-400">
            saldo revisado: {formatCurrency(result.currentBalanceRevised)}
          </span>
        </div>
      </div>

      {/* Formulário + Comparativo */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-5 bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <Landmark className="h-4 w-4 text-[#b8975a]" />
            <span>Parâmetros do Contrato Bancário</span>
          </h2>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Cliente / Banco / Nº Contrato (opcional)
            </label>
            <input
              type="text"
              value={caseLabel}
              onChange={(e) => setCaseLabel(e.target.value)}
              placeholder="Ex: João Silva x Banco BV — Financiamento Veículo"
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Modalidade do Contrato (Série Oficial BACEN)
            </label>
            <select
              value={modality}
              onChange={(e) => handleChangeModality(e.target.value as BankingModalityId)}
              className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
            >
              {BANKING_MODALITIES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Valor Financiado Líquido (R$)
              </label>
              <input
                type="number"
                step="0.01"
                value={principalInput}
                onChange={(e) => setPrincipalInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Tarifas / Seguros Abusivos (R$)
              </label>
              <input
                type="number"
                step="0.01"
                value={abusiveFeesInput}
                onChange={(e) => setAbusiveFeesInput(e.target.value)}
                placeholder="TAC, Prestamista..."
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Qtd. Parcelas
              </label>
              <input
                type="number"
                min="1"
                max="420"
                value={monthsInput}
                onChange={(e) => setMonthsInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Parcelas Pagas
              </label>
              <input
                type="number"
                min="0"
                max="420"
                value={paidInstallmentsInput}
                onChange={(e) => setPaidInstallmentsInput(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Data Contrato
              </label>
              <input
                type="date"
                value={contractDate}
                onChange={(e) => setContractDate(e.target.value)}
                className="w-full px-2 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
          </div>

          {/* Taxas Contratada vs BACEN */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-red-600 dark:text-red-400 mb-1">
                  Taxa Contratada (% a.m.)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={contractRateInput}
                  onChange={(e) => setContractRateInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-white dark:bg-[#1a1a1a] border border-red-300 dark:border-red-900/60"
                />
                <span className="text-[10px] text-slate-500">
                  = {formatPct(result.contractAnnual)} ao ano
                </span>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400 mb-1">
                  Taxa Média BACEN (% a.m.)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={marketRateInput}
                  onChange={(e) => setMarketRateInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-white dark:bg-[#1a1a1a] border border-emerald-300 dark:border-emerald-900/60"
                />
                <span className="text-[10px] text-slate-500">
                  = {formatPct(result.marketAnnual)} ao ano
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleFetchBacenRate}
              disabled={loadingBacen}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingBacen ? 'animate-spin' : ''}`} />
              <span>
                {loadingBacen
                  ? 'Consultando Banco Central...'
                  : 'Puxar Taxa Média Oficial do Banco Central (BACEN)'}
              </span>
            </button>
            {bacenMsg && (
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">{bacenMsg}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Sistema Contratado
              </label>
              <select
                value={contractSystem}
                onChange={(e) => setContractSystem(e.target.value as AmortizationSystem)}
                className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <option value="price">Tabela Price (Parcela Fixa)</option>
                <option value="sac">Tabela SAC (Imobiliário)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Sistema Revisado (Tese)
              </label>
              <select
                value={revisedSystem}
                onChange={(e) => setRevisedSystem(e.target.value as AmortizationSystem)}
                className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <option value="price">Tabela Price (Taxa Média BACEN)</option>
                <option value="sac">Tabela SAC (Taxa Média BACEN)</option>
                <option value="gauss">Método de Gauss (Juros Simples)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Direita: Resumo Comparativo + Tabela Mês a Mês */}
        <div className="xl:col-span-7 space-y-5">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-emerald-500" />
              <span>Comparativo Contratado × Revisado</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-xl bg-red-50/70 dark:bg-red-950/20 border border-red-200 dark:border-red-900/50 space-y-1.5">
                <span className="text-[10px] font-bold uppercase text-red-700 dark:text-red-300">
                  Cenário Atual (Banco — {contractSystem.toUpperCase()})
                </span>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Capital financiado c/ tarifas</span>
                  <strong>{formatCurrency(result.principal + result.abusiveFees)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Total de juros</span>
                  <strong className="text-red-600 dark:text-red-400">
                    {formatCurrency(result.contractSim.totalInterest)}
                  </strong>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-red-200 dark:border-red-900/50">
                  <span className="font-bold">Total a pagar ao banco</span>
                  <strong className="text-red-700 dark:text-red-300">
                    {formatCurrency(result.contractSim.totalPaid)}
                  </strong>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 space-y-1.5">
                <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                  Cenário Revisado ({revisedSystem.toUpperCase()} — BACEN)
                </span>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Capital líquido (sem tarifas)</span>
                  <strong>{formatCurrency(result.principal)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Total de juros revisados</span>
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(result.revisedSim.totalInterest)}
                  </strong>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-emerald-200 dark:border-emerald-900/50">
                  <span className="font-bold">Total justo a pagar</span>
                  <strong className="text-emerald-700 dark:text-emerald-300">
                    {formatCurrency(result.revisedSim.totalPaid)}
                  </strong>
                </div>
              </div>
            </div>
          </div>

          {/* Tabela Comparativa */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                Planilha de Amortização Comparativa ({result.months} parcelas)
              </h3>
              {result.combinedRows.length > 12 && (
                <button
                  type="button"
                  onClick={() => setShowAllRows((prev) => !prev)}
                  className="text-xs font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                >
                  {showAllRows ? 'Mostrar primeiras 12' : `Ver todas as ${result.combinedRows.length} parcelas`}
                </button>
              )}
            </div>

            <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 px-2">Parc.</th>
                    <th className="py-2 px-2 text-right">Banco</th>
                    <th className="py-2 px-2 text-right">Revisada</th>
                    <th className="py-2 px-2 text-right">Indébito / Mês</th>
                    <th className="py-2 px-2 text-right">Saldo Revisado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {rowsToRender.map((row) => {
                    const isPaid = row.month <= result.paidInstallments;
                    return (
                      <tr
                        key={row.month}
                        className={isPaid ? 'bg-sky-50/40 dark:bg-sky-950/10' : ''}
                      >
                        <td className="py-2 px-2 font-mono">
                          #{row.month}
                          {isPaid && (
                            <span className="ml-1 text-[9px] font-bold text-sky-600 dark:text-sky-400">
                              PAGA
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300">
                          {formatCurrency(row.contractInstallment)}
                        </td>
                        <td className="py-2 px-2 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(row.revisedInstallment)}
                        </td>
                        <td className="py-2 px-2 text-right font-bold text-[#8c6b39] dark:text-[#e2c690]">
                          {formatCurrency(row.monthlyDiff)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-slate-500">
                          {formatCurrency(row.revisedBalance)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
