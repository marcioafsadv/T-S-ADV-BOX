'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Calculator,
  Copy,
  Check,
  Printer,
  Save,
  History,
  RefreshCw,
  AlertTriangle,
  X,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { parseLocalDate, toDateKey } from '@/lib/businessDays';
import AiDocumentExtractorCard from '@/components/advogado/AiDocumentExtractorCard';
import type { CivelExtractedData } from '@/lib/calculatorAiTypes';
import type { CalculationParams, CalculationRecord } from '@/lib/types';

const STORAGE_KEY = 'ts_advbox_value_calculations_v1';
const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function formatCurrency(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatPct(val: number): string {
  return `${val.toFixed(2).replace('.', ',')}%`;
}

function safeDateBr(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  return parseLocalDate(iso).toLocaleDateString('pt-BR');
}

function buildDefaultParams(): CalculationParams {
  return {
    label: '',
    principal: 0,
    startDate: '',
    endDate: toDateKey(new Date()),
    indexMode: 'manual',
    monthlyRatePct: 0,
    interestRatePct: 1.0,
    interestStartDate: '',
    applyArt523Fine: false,
    applyArt523Fees: false,
    contractFeePct: 30,
  };
}

interface MonthMemoryRow {
  competence: string;
  monthKey: string;
  ratePct: number | null;
  factor: number;
  correctedPrincipal: number;
  interestPctAccum: number;
  interestValue: number;
  subtotal: number;
  source: 'base' | 'bcb' | 'manual';
}

export default function CalculadoraAtualizacao({
  embedded = false,
  initialCalculoId = null,
}: {
  embedded?: boolean;
  initialCalculoId?: string | null;
}) {
  const [params, setParams] = useState<CalculationParams>(() => buildDefaultParams());
  const [bcbRates, setBcbRates] = useState<Record<string, number>>({});
  const [loadingBcb, setLoadingBcb] = useState(false);
  const [bcbStatusMsg, setBcbStatusMsg] = useState('');

  const [history, setHistory] = useState<CalculationRecord[]>([]);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [showHistory, setShowHistory] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const handleResetCalculation = () => {
    setParams(buildDefaultParams());
    setBcbRates({});
    setBcbStatusMsg('');
  };

  useEffect(() => {
    const loadHistory = async () => {
      let loaded: CalculationRecord[] = [];
      if (isSupabaseConfigured) {
        try {
          const { data, error } = await supabase
            .from('value_calculations')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(30);
          if (error) throw error;
          setStorageMode('supabase');
          loaded = (data || []).map((r: Record<string, unknown>) => ({
            id: String(r.id),
            label: String(r.label || 'Cálculo'),
            principal_amount: Number(r.principal_amount || 0),
            total_due: Number(r.total_due || 0),
            client_net: Number(r.client_net || 0),
            params: r.params as CalculationParams,
            created_at: String(r.created_at || ''),
          }));
          setHistory(loaded);
          if (initialCalculoId) {
            const explicit = loaded.find((item) => item.id === initialCalculoId);
            if (explicit?.params) setParams(explicit.params);
          }
          return;
        } catch {
          // fallback local
        }
      }
      setStorageMode('local');
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          loaded = JSON.parse(raw) as CalculationRecord[];
          setHistory(loaded);
          if (initialCalculoId) {
            const explicit = loaded.find((item) => item.id === initialCalculoId);
            if (explicit?.params) setParams(explicit.params);
          }
        }
      } catch {
        setHistory([]);
      }
    };
    void loadHistory();
  }, [initialCalculoId]);

  const handleFetchBcb = async (indexName: CalculationParams['indexMode']) => {
    if (indexName === 'manual') {
      setBcbRates({});
      setBcbStatusMsg('');
      return;
    }
    setLoadingBcb(true);
    setBcbStatusMsg('');
    try {
      const res = await fetch(
        `/api/bcb/indices?index=${encodeURIComponent(indexName)}&start=${encodeURIComponent(params.startDate)}&end=${encodeURIComponent(params.endDate)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao buscar índices.');
      setBcbRates(data.rates || {});
      setBcbStatusMsg(
        `${data.count || 0} competências oficiais de ${indexName} carregadas do Banco Central (meses ainda não divulgados usam o percentual de fallback).`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setBcbStatusMsg(`Aviso: ${msg} — mantendo taxa manual como fallback.`);
    } finally {
      setLoadingBcb(false);
    }
  };

  // Motor de Cálculo Jurídico Mês a Mês
  const result = useMemo(() => {
    const principal = Math.max(0, Number(params.principal) || 0);
    const rows: MonthMemoryRow[] = [];
    const msPerDay = 24 * 60 * 60 * 1000;

    if (!params.startDate || !params.endDate || principal <= 0) {
      return {
        rows,
        factor: 1,
        correctedPrincipal: principal,
        correctionAmount: 0,
        correctionPct: 0,
        interestMonths: 0,
        interestPct: 0,
        interestAmount: 0,
        subtotal: principal,
        art523Fine: 0,
        art523Fees: 0,
        totalDue: principal,
        clientCredit: principal,
        contractFees: 0,
        officeTotal: 0,
        clientNet: principal,
      };
    }

    const start = parseLocalDate(params.startDate);
    const end = parseLocalDate(params.endDate);
    const intStart = parseLocalDate(params.interestStartDate || params.startDate);

    if (end < start) {
      return {
        rows,
        factor: 1,
        correctedPrincipal: principal,
        correctionAmount: 0,
        correctionPct: 0,
        interestMonths: 0,
        interestPct: 0,
        interestAmount: 0,
        subtotal: principal,
        art523Fine: 0,
        art523Fees: 0,
        totalDue: principal,
        clientCredit: principal,
        contractFees: 0,
        officeTotal: 0,
        clientNet: principal,
      };
    }

    // Linha base
    rows.push({
      competence: `${start.toLocaleDateString('pt-BR')} • base`,
      monthKey: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`,
      ratePct: null,
      factor: 1,
      correctedPrincipal: principal,
      interestPctAccum: 0,
      interestValue: 0,
      subtotal: principal,
      source: 'base',
    });

    let factor = 1;
    let cursorYear = start.getFullYear();
    let cursorMonth = start.getMonth() + 1; // começa no mês seguinte à data base
    if (cursorMonth > 11) {
      cursorMonth = 0;
      cursorYear += 1;
    }

    const endYear = end.getFullYear();
    const endMonth = end.getMonth();
    let safety = 0;

    while ((cursorYear < endYear || (cursorYear === endYear && cursorMonth <= endMonth)) && safety < 360) {
      safety += 1;
      const monthKey = `${cursorYear}-${String(cursorMonth + 1).padStart(2, '0')}`;
      const isLastMonth = cursorYear === endYear && cursorMonth === endMonth;
      const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();
      const refDate = isLastMonth ? end : new Date(cursorYear, cursorMonth, daysInMonth);

      const useBcb = params.indexMode !== 'manual' && bcbRates[monthKey] !== undefined;
      const rawMonthRate = useBcb ? bcbRates[monthKey] : Number(params.monthlyRatePct) || 0;
      // Pró-rata no último mês se não fechar o mês inteiro
      const effectiveRate = isLastMonth ? rawMonthRate * (end.getDate() / daysInMonth) : rawMonthRate;

      factor *= 1 + effectiveRate / 100;
      const corrected = principal * factor;

      // Juros simples pró-rata a partir de interestStartDate até refDate
      let interestMonths = 0;
      if (refDate > intStart) {
        const diffDays = Math.max(0, Math.round((refDate.getTime() - intStart.getTime()) / msPerDay));
        interestMonths = diffDays / 30;
      }
      const interestPctAccum = interestMonths * (Number(params.interestRatePct) || 0);
      const interestValue = corrected * (interestPctAccum / 100);

      rows.push({
        competence: `${MONTH_SHORT[cursorMonth]}/${cursorYear}`,
        monthKey,
        ratePct: rawMonthRate,
        factor,
        correctedPrincipal: corrected,
        interestPctAccum,
        interestValue,
        subtotal: corrected + interestValue,
        source: useBcb ? 'bcb' : 'manual',
      });

      cursorMonth += 1;
      if (cursorMonth > 11) {
        cursorMonth = 0;
        cursorYear += 1;
      }
    }

    const correctedPrincipal = principal * factor;
    const correctionAmount = correctedPrincipal - principal;
    const correctionPct = (factor - 1) * 100;

    const totalInterestDays = end > intStart ? Math.max(0, Math.round((end.getTime() - intStart.getTime()) / msPerDay)) : 0;
    const interestMonths = totalInterestDays / 30;
    const interestPct = interestMonths * (Number(params.interestRatePct) || 0);
    const interestAmount = correctedPrincipal * (interestPct / 100);

    const subtotal = correctedPrincipal + interestAmount;
    const art523Fine = params.applyArt523Fine ? subtotal * 0.1 : 0;
    const art523Fees = params.applyArt523Fees ? subtotal * 0.1 : 0;
    const totalDue = subtotal + art523Fine + art523Fees;

    // Prestação de contas: Crédito do cliente = subtotal + multa art. 523 (honorários art. 523 são do advogado)
    const clientCredit = subtotal + art523Fine;
    const contractFees = clientCredit * ((Number(params.contractFeePct) || 0) / 100);
    const officeTotal = contractFees + art523Fees;
    const clientNet = clientCredit - contractFees;

    return {
      rows,
      factor,
      correctedPrincipal,
      correctionAmount,
      correctionPct,
      interestMonths,
      interestPct,
      interestAmount,
      subtotal,
      art523Fine,
      art523Fees,
      totalDue,
      clientCredit,
      contractFees,
      officeTotal,
      clientNet,
    };
  }, [params, bcbRates]);

  const plainSummary = useMemo(() => {
    const startFmt = safeDateBr(params.startDate);
    const endFmt = safeDateBr(params.endDate);
    const idxDesc =
      params.indexMode === 'manual'
        ? `${params.monthlyRatePct}% a.m. (manual)`
        : `${params.indexMode} (Banco Central / fallback ${params.monthlyRatePct}% a.m.)`;

    return [
      'TORRES & SILVA ADVOGADOS — MEMÓRIA DE CÁLCULO E ATUALIZAÇÃO',
      params.label ? `Referência: ${params.label}` : '',
      `Período: ${startFmt} a ${endFmt} | Índice: ${idxDesc}`,
      '',
      `Valor principal: ${formatCurrency(params.principal)}`,
      `Correção monetária (${formatPct(result.correctionPct)}): ${formatCurrency(result.correctionAmount)}`,
      `Principal corrigido (fator ${result.factor.toFixed(6)}): ${formatCurrency(result.correctedPrincipal)}`,
      `Juros de mora simples (${formatPct(result.interestPct)} em ${result.interestMonths.toFixed(2)} meses): ${formatCurrency(result.interestAmount)}`,
      `Subtotal (corrigido + juros): ${formatCurrency(result.subtotal)}`,
      params.applyArt523Fine ? `Multa art. 523, §1º CPC (10%): ${formatCurrency(result.art523Fine)}` : '',
      params.applyArt523Fees ? `Honorários art. 523, §1º CPC (10%): ${formatCurrency(result.art523Fees)}` : '',
      `TOTAL DEVIDO: ${formatCurrency(result.totalDue)}`,
      '',
      'PRESTAÇÃO DE CONTAS / REPASSE',
      `Crédito do cliente (subtotal + multa): ${formatCurrency(result.clientCredit)}`,
      `Honorários contratuais (${params.contractFeePct}%): - ${formatCurrency(result.contractFees)}`,
      params.applyArt523Fees ? `Honorários sucumbenciais/cumprimento art. 523 (do advogado): ${formatCurrency(result.art523Fees)}` : '',
      `Total do escritório: ${formatCurrency(result.officeTotal)}`,
      `REPASSE LÍQUIDO AO CLIENTE: ${formatCurrency(result.clientNet)}`,
    ]
      .filter(Boolean)
      .join('\n');
  }, [params, result]);

  const handleSaveCalculation = async () => {
    const label = params.label.trim() || `Cálculo ${safeDateBr(params.endDate)}`;
    const recBase = {
      label,
      principal_amount: params.principal,
      total_due: Number(result.totalDue.toFixed(2)),
      client_net: Number(result.clientNet.toFixed(2)),
      params: { ...params, label },
    };

    try {
      if (storageMode === 'supabase') {
        const { data, error } = await supabase
          .from('value_calculations')
          .insert(recBase)
          .select()
          .single();
        if (error) throw error;
        setHistory((prev) => [
          {
            id: String(data.id),
            label: String(data.label),
            principal_amount: Number(data.principal_amount),
            total_due: Number(data.total_due),
            client_net: Number(data.client_net),
            params: data.params as CalculationParams,
            created_at: String(data.created_at),
          },
          ...prev,
        ]);
      } else {
        const localRec: CalculationRecord = {
          id: `calc-${Date.now()}`,
          ...recBase,
          created_at: new Date().toISOString(),
        };
        const next = [localRec, ...history].slice(0, 30);
        setHistory(next);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      }
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao salvar cálculo: ' + msg);
    }
  };

  const handleDeleteHistory = async (id: string) => {
    const next = history.filter((h) => h.id !== id);
    setHistory(next);
    if (storageMode === 'supabase' && !id.startsWith('calc-')) {
      await supabase.from('value_calculations').delete().eq('id', id);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  };

  const Wrapper = embedded ? 'div' : 'main';

  return (
    <Wrapper className={embedded ? 'space-y-5' : 'flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto'}>
      {/* Cabeçalho */}
      <div className="no-print flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Calculadora de Atualização de Valores
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Correção monetária, juros de mora, art. 523 do CPC, memória mês a mês e prestação de contas do repasse ao cliente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetCalculation}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Novo Cálculo</span>
          </button>

          <button
            onClick={() => setShowHistory(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Histórico ({history.length})</span>
          </button>

          <button
            onClick={() => {
              navigator.clipboard?.writeText(plainSummary);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copiado!' : 'Copiar resumo'}</span>
          </button>

          <button
            onClick={handleSaveCalculation}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white border border-[#b8975a]/30 cursor-pointer"
          >
            {savedFeedback ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Save className="h-3.5 w-3.5 text-[#b8975a]" />}
            <span>{savedFeedback ? 'Salvo!' : 'Salvar'}</span>
          </button>

          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {/* Card de Leitura Automática de Sentença / Acórdão com IA */}
      <AiDocumentExtractorCard<CivelExtractedData>
        area="civel"
        title="Ler Sentença ou Acórdão Cível com IA"
        subtitle="Anexe o PDF, DOCX ou foto da sentença/acórdão (ou cole o dispositivo) para preencher automaticamente valor da condenação, correção monetária e juros."
        placeholderText="Cole aqui o dispositivo da sentença ou acórdão cível (ex.: Condeno o réu ao pagamento de R$ 15.000,00 corrigidos pelo IPCA-E desde 10/03/2025 e juros de 1% a.m. desde a citação...)"
        onExtracted={(ai) => {
          setParams((prev) => ({
            ...prev,
            label: ai.label || prev.label,
            principal: typeof ai.principal === 'number' && ai.principal > 0 ? ai.principal : prev.principal,
            startDate: ai.startDate && /^\d{4}-\d{2}-\d{2}$/.test(ai.startDate) ? ai.startDate : prev.startDate,
            interestStartDate:
              ai.interestStartDate && /^\d{4}-\d{2}-\d{2}$/.test(ai.interestStartDate)
                ? ai.interestStartDate
                : ai.startDate && /^\d{4}-\d{2}-\d{2}$/.test(ai.startDate)
                  ? ai.startDate
                  : prev.interestStartDate,
            indexMode: ai.indexMode || prev.indexMode,
            interestRatePct:
              typeof ai.interestRatePct === 'number' ? ai.interestRatePct : prev.interestRatePct,
            applyArt523Fine:
              typeof ai.applyArt523Fine === 'boolean' ? ai.applyArt523Fine : prev.applyArt523Fine,
            applyArt523Fees:
              typeof ai.applyArt523Fees === 'boolean' ? ai.applyArt523Fees : prev.applyArt523Fees,
          }));
        }}
      />

      {/* 4 KPIs */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-900 dark:border-t-white border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Devido</span>
          <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {formatCurrency(result.totalDue)}
          </span>
          <span className="text-xs text-slate-400">
            em {safeDateBr(params.endDate)}
            {params.applyArt523Fine || params.applyArt523Fees ? ' • com art. 523' : ''}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Principal Corrigido</span>
          <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {formatCurrency(result.correctedPrincipal)}
          </span>
          <span className="text-xs text-slate-400">
            fator {result.factor.toFixed(6)} • +{formatPct(result.correctionPct)}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-amber-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Juros de Mora</span>
          <span className="block text-2xl sm:text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {formatCurrency(result.interestAmount)}
          </span>
          <span className="text-xs text-slate-400">
            {formatPct(result.interestPct)} em {result.interestMonths.toFixed(2).replace('.', ',')} meses
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Líquido ao Cliente</span>
          <span className="block text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {formatCurrency(result.clientNet)}
          </span>
          <span className="text-xs text-slate-400">
            após {params.contractFeePct}% de honorários contratuais
          </span>
        </div>
      </div>

      {/* Layout 2 colunas */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Parâmetros (Esquerda — oculto na impressão) */}
        <div className="no-print xl:col-span-4 bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Calculator className="h-4 w-4 text-[#b8975a]" />
            <span>Parâmetros do Cálculo</span>
          </h2>

          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              Você pode usar uma taxa mensal fixa para estimativa rápida ou puxar séries oficiais (IPCA-E, INPC, IGP-M, SELIC) direto do Banco Central. Confira sempre os parâmetros da sentença/acordo.
            </span>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Cliente / Processo</label>
            <input
              type="text"
              value={params.label}
              onChange={(e) => setParams({ ...params, label: e.target.value })}
              placeholder="Ex: Carlos Eduardo x Empresa X"
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Valor principal (R$)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={params.principal}
              onChange={(e) => setParams({ ...params, principal: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data base (correção)</label>
              <input
                type="date"
                value={params.startDate}
                onChange={(e) => setParams({ ...params, startDate: e.target.value })}
                className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data final</label>
              <input
                type="date"
                value={params.endDate}
                onChange={(e) => setParams({ ...params, endDate: e.target.value })}
                className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
          </div>

          {/* Índice de correção */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="block text-[11px] font-bold uppercase text-slate-500">Correção Monetária</label>
            <div className="flex gap-2">
              <select
                value={params.indexMode}
                onChange={(e) => {
                  const nextMode = e.target.value as CalculationParams['indexMode'];
                  setParams({ ...params, indexMode: nextMode });
                  if (nextMode !== 'manual') handleFetchBcb(nextMode);
                  else {
                    setBcbRates({});
                    setBcbStatusMsg('');
                  }
                }}
                className="flex-1 px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <option value="manual">Taxa mensal manual (% a.m.)</option>
                <option value="IPCA-E">IPCA-E oficial (Banco Central)</option>
                <option value="INPC">INPC oficial (Banco Central)</option>
                <option value="IGP-M">IGP-M oficial (Banco Central)</option>
                <option value="SELIC">SELIC oficial (Banco Central)</option>
              </select>
              {params.indexMode !== 'manual' && (
                <button
                  type="button"
                  onClick={() => handleFetchBcb(params.indexMode)}
                  disabled={loadingBcb}
                  title="Recarregar índices do Banco Central"
                  className="px-3 py-2 rounded-lg bg-slate-900 text-[#e2c690] hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingBcb ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>

            {bcbStatusMsg && (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400">{bcbStatusMsg}</p>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                {params.indexMode === 'manual' ? 'Índice mensal (% a.m.)' : 'Taxa fallback para mês ainda não divulgado (% a.m.)'}
              </label>
              <input
                type="number"
                step="0.01"
                value={params.monthlyRatePct}
                onChange={(e) => setParams({ ...params, monthlyRatePct: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
          </div>

          {/* Juros de mora */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="block text-[11px] font-bold uppercase text-slate-500">Juros de Mora (Simples)</label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Taxa (% a.m.)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  value={params.interestRatePct}
                  onChange={(e) => setParams({ ...params, interestRatePct: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Contam a partir de</label>
                <input
                  type="date"
                  value={params.interestStartDate}
                  onChange={(e) => setParams({ ...params, interestStartDate: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
              </div>
            </div>
          </div>

          {/* Art. 523 CPC */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="block text-[11px] font-bold uppercase text-slate-500">Art. 523, §1º, CPC</label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={params.applyArt523Fine}
                onChange={(e) => setParams({ ...params, applyArt523Fine: e.target.checked })}
                className="accent-[#b8975a] h-4 w-4 rounded"
              />
              <span>Multa de 10% (não pagou em 15 dias)</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={params.applyArt523Fees}
                onChange={(e) => setParams({ ...params, applyArt523Fees: e.target.checked })}
                className="accent-[#b8975a] h-4 w-4 rounded"
              />
              <span>Honorários de 10% da fase de cumprimento</span>
            </label>
          </div>

          {/* Repasse */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              Honorários Contratuais sobre o crédito (%)
            </label>
            <input
              type="number"
              step="1"
              min="0"
              max="50"
              value={params.contractFeePct}
              onChange={(e) => setParams({ ...params, contractFeePct: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            />
          </div>
        </div>

        {/* Resumo + Memória Mês a Mês (Direita — imprimível em A4 limpo!) */}
        <div className="xl:col-span-8 print-only-document space-y-5">
          {/* Cabeçalho exclusivo de impressão */}
          <div className="hidden print:block border-b-2 border-[#b8975a] pb-3 mb-4">
            <h1 className="text-lg font-serif font-bold uppercase tracking-widest">
              TORRES & SILVA ADVOGADOS ASSOCIADOS
            </h1>
            <p className="text-xs text-slate-600">
              Demonstrativo de Atualização Monetária e Prestação de Contas • {params.label || 'Cálculo Judicial'}
            </p>
          </div>

          {/* Card Resumo + Repasse */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-serif font-bold text-slate-900 dark:text-white">
                Resumo do Cálculo
              </h2>
              <span className="text-xs text-slate-500">
                {safeDateBr(params.startDate)} a {safeDateBr(params.endDate)}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              {/* Esquerda: Débito atualizado */}
              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Valor principal</span>
                  <strong className="text-slate-900 dark:text-white">{formatCurrency(params.principal)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    Correção monetária ({params.indexMode === 'manual' ? `${params.monthlyRatePct}% a.m.` : params.indexMode})
                  </span>
                  <strong className="text-slate-900 dark:text-white">{formatCurrency(result.correctionAmount)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Juros de mora ({formatPct(result.interestPct)})</span>
                  <strong className="text-slate-900 dark:text-white">{formatCurrency(result.interestAmount)}</strong>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800 font-semibold">
                  <span className="text-slate-700 dark:text-slate-300">Subtotal (corrigido + juros)</span>
                  <span className="text-slate-900 dark:text-white">{formatCurrency(result.subtotal)}</span>
                </div>
                {params.applyArt523Fine && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Multa art. 523 (10%)</span>
                    <strong className="text-slate-900 dark:text-white">{formatCurrency(result.art523Fine)}</strong>
                  </div>
                )}
                {params.applyArt523Fees && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Honorários art. 523 (10%)</span>
                    <strong className="text-slate-900 dark:text-white">{formatCurrency(result.art523Fees)}</strong>
                  </div>
                )}
                <div className="flex justify-between pt-2.5 border-t-2 border-slate-900 dark:border-slate-600 text-sm font-bold">
                  <span className="text-slate-900 dark:text-white">Total devido</span>
                  <span className="text-[#8c6b39] dark:text-[#e2c690]">{formatCurrency(result.totalDue)}</span>
                </div>
              </div>

              {/* Direita: Repasse ao cliente */}
              <div className="space-y-2 md:border-l md:border-slate-100 md:dark:border-slate-800 md:pl-6">
                <div className="flex justify-between">
                  <span className="text-slate-500">Crédito do cliente (subtotal + multa)</span>
                  <strong className="text-slate-900 dark:text-white">{formatCurrency(result.clientCredit)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Honorários contratuais ({params.contractFeePct}%)</span>
                  <strong className="text-red-600 dark:text-red-400">- {formatCurrency(result.contractFees)}</strong>
                </div>
                {params.applyArt523Fees && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Honorários art. 523 (do advogado)</span>
                    <strong className="text-slate-900 dark:text-white">{formatCurrency(result.art523Fees)}</strong>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Total do escritório</span>
                  <strong className="text-slate-900 dark:text-white">{formatCurrency(result.officeTotal)}</strong>
                </div>
                <div className="flex justify-between pt-2.5 border-t-2 border-emerald-600 text-sm font-bold">
                  <span className="text-emerald-700 dark:text-emerald-400">Repasse líquido ao cliente</span>
                  <span className="text-emerald-700 dark:text-emerald-400">{formatCurrency(result.clientNet)}</span>
                </div>
                <p className="text-[10px] text-slate-400 pt-1 leading-relaxed">
                  Honorários contratuais calculados sobre o crédito do cliente; honorários do art. 523 pertencem ao advogado (art. 23, Lei 8.906/94).
                </p>
              </div>
            </div>
          </div>

          {/* Memória de Cálculo Mês a Mês */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <h2 className="text-base font-serif font-bold text-slate-900 dark:text-white">
              Memória de Cálculo Mês a Mês ({result.rows.length} linhas)
            </h2>

            <div className="overflow-x-auto max-h-[420px] print:max-h-none overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 px-2">Competência</th>
                    <th className="py-2 px-2 text-right">Índice</th>
                    <th className="py-2 px-2 text-right">Fator Acum.</th>
                    <th className="py-2 px-2 text-right">Valor Corrigido</th>
                    <th className="py-2 px-2 text-right">Juros Acum.</th>
                    <th className="py-2 px-2 text-right">Juros (R$)</th>
                    <th className="py-2 px-2 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono text-[11px]">
                  {result.rows.map((r, idx) => (
                    <tr key={`${r.monthKey}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                      <td className="py-2 px-2 font-sans font-medium text-slate-800 dark:text-slate-200">
                        {r.competence}
                        {r.source === 'bcb' && (
                          <span className="ml-1.5 text-[9px] font-bold px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                            BCB
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-500">
                        {r.ratePct === null ? '—' : formatPct(r.ratePct)}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-400">
                        {r.factor.toFixed(6).replace('.', ',')}
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-slate-900 dark:text-white">
                        {formatCurrency(r.correctedPrincipal)}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-500">
                        {r.interestPctAccum === 0 ? '—' : formatPct(r.interestPctAccum)}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-700 dark:text-slate-300">
                        {r.interestValue === 0 ? '—' : formatCurrency(r.interestValue)}
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-[#8c6b39] dark:text-[#e2c690]">
                        {formatCurrency(r.subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Histórico */}
      {showHistory && (
        <div className="no-print fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[85vh] flex flex-col">
            <button
              onClick={() => setShowHistory(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-4">
              Cálculos Salvos
            </h3>

            <div className="overflow-y-auto space-y-2.5 flex-1">
              {history.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-10">Nenhum cálculo salvo ainda.</p>
              ) : (
                history.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="block text-sm font-bold text-slate-900 dark:text-white truncate">
                        {item.label}
                      </span>
                      <span className="block text-xs text-slate-500">
                        Total: <strong>{formatCurrency(item.total_due)}</strong> • Líquido cliente:{' '}
                        <strong className="text-emerald-600">{formatCurrency(item.client_net)}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          if (item.params) setParams(item.params);
                          setShowHistory(false);
                        }}
                        className="px-3 py-1.5 text-xs font-bold rounded-lg bg-[#b8975a] text-[#111111] cursor-pointer"
                      >
                        Abrir
                      </button>
                      <button
                        onClick={() => handleDeleteHistory(item.id)}
                        className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </Wrapper>
  );
}
