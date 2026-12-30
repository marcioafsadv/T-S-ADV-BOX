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
  Plus,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Scale,
  Percent,
  Calendar,
  Wallet,
  Play,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { readOfficeConfigLocal } from '@/lib/officeConfig';
import { openCivelPdfReport } from '@/lib/civel/civelPdfReport';
import AiDocumentExtractorCard from '@/components/advogado/AiDocumentExtractorCard';
import CivelCopilotChat, {
  type CopilotChatMessage,
  type CopilotFileHash,
} from '@/components/advogado/CivelCopilotChat';
import type { CivelExtractedData } from '@/lib/calculatorAiTypes';
import {
  applyCopilotPlanToCivelState,
  buildEmptyCivelFormState,
  type CivelCopilotPlan,
  type CivelFieldOrigin,
  type CivelFormState,
  type CivelIndexMode,
  type CivelInterestRegime,
  type CivelPenaltyBaseMode,
  type CivelTitleType,
} from '@/lib/civel/schema';
import {
  buildCivelPetitionSummary,
  calculateCivelExecution,
  computeTextSha256,
  formatCentsBRL,
  formatIsoDateBr,
  isTaxaLegalRegime,
  resolveInterestRegime,
} from '@/lib/civel/calculatorEngine';
import type { CalculationParams, CalculationRecord } from '@/lib/types';

const STORAGE_KEY = 'ts_advbox_value_calculations_v1';

function formatPct(val: number): string {
  return `${val.toFixed(2).replace('.', ',')}%`;
}

function OriginBadge({ origin }: { origin?: CivelFieldOrigin }) {
  if (!origin) return null;
  if (origin === 'ia') {
    return (
      <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
        IA
      </span>
    );
  }
  if (origin === 'revisar') {
    return (
      <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-800 dark:text-amber-300">
        Revisar
      </span>
    );
  }
  return (
    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500">
      Manual
    </span>
  );
}

function hydrateFromLegacyOrV2Params(raw: unknown): CivelFormState {
  const empty = buildEmptyCivelFormState();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;
  if ('baseAmount' in obj && 'correctionStartDate' in obj) {
    return {
      ...empty,
      ...(obj as unknown as Partial<CivelFormState>),
      subItems: Array.isArray(obj.subItems) ? (obj.subItems as CivelFormState['subItems']) : [],
      payments: Array.isArray(obj.payments) ? (obj.payments as CivelFormState['payments']) : [],
    };
  }
  // Retrocompatibilidade com registros salvos antes da v2
  const legacy = raw as Partial<CalculationParams>;
  return {
    ...empty,
    label: legacy.label || '',
    baseAmount: Number(legacy.principal) || 0,
    correctionStartDate: legacy.startDate || '',
    interestStartDate: legacy.interestStartDate || legacy.startDate || '',
    liquidationDate: legacy.endDate || empty.liquidationDate,
    indexMode: (legacy.indexMode as CivelIndexMode) || 'manual',
    monthlyFallbackRatePct: Number(legacy.monthlyRatePct) || 0,
    interestRatePct: Number(legacy.interestRatePct) || 1.0,
    applyArt523Fine: Boolean(legacy.applyArt523Fine),
    applyArt523Fees: Boolean(legacy.applyArt523Fees),
    contractFeePct: Number(legacy.contractFeePct ?? 30),
  };
}

type SectionKey = 'A' | 'B' | 'C' | 'D' | 'E';

export default function CalculadoraAtualizacao({
  embedded = false,
  initialCalculoId = null,
}: {
  embedded?: boolean;
  initialCalculoId?: string | null;
}) {
  const [state, setState] = useState<CivelFormState>(() => buildEmptyCivelFormState());
  const [fieldOrigins, setFieldOrigins] = useState<Record<string, CivelFieldOrigin>>({});
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    A: true,
    B: true,
    C: true,
    D: false,
    E: true,
  });

  // BCB
  const [bcbRates, setBcbRates] = useState<Record<string, number>>({});
  const [taxaLegalRates, setTaxaLegalRates] = useState<Record<string, number>>({});
  const [loadingBcb, setLoadingBcb] = useState(false);
  const [bcbStatusMsg, setBcbStatusMsg] = useState('');

  // Copiloto Chat + Premissas + Auditoria
  const [chatMessages, setChatMessages] = useState<CopilotChatMessage[]>([]);
  const [assumptions, setAssumptions] = useState<string[]>([]);
  const [fileHashes, setFileHashes] = useState<CopilotFileHash[]>([]);
  const [auditHash, setAuditHash] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);

  // Sub-rubrica & Abatimento inputs rápidos
  const [newSubLabel, setNewSubLabel] = useState('');
  const [newSubAmount, setNewSubAmount] = useState('');
  const [newPayDate, setNewPayDate] = useState('');
  const [newPayAmount, setNewPayAmount] = useState('');
  const [newPayDesc, setNewPayDesc] = useState('');

  // Histórico e ações
  const [history, setHistory] = useState<CalculationRecord[]>([]);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [showHistory, setShowHistory] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const toggleSection = (key: SectionKey) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const patchField = <K extends keyof CivelFormState>(key: K, value: CivelFormState[K]) => {
    setState((prev) => ({ ...prev, [key]: value }));
    setFieldOrigins((prev) => ({ ...prev, [String(key)]: 'manual' }));
  };

  const handleResetCalculation = () => {
    setState(buildEmptyCivelFormState());
    setFieldOrigins({});
    setBcbRates({});
    setTaxaLegalRates({});
    setBcbStatusMsg('');
    setChatMessages([]);
    setAssumptions([]);
    setFileHashes([]);
    setAuditHash(null);
    setGeneratedAt(null);
  };

  // Carrega histórico (e abre apenas se initialCalculoId explícito for informado)
  useEffect(() => {
    let cancelled = false;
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
          if (cancelled) return;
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
            if (explicit?.params) {
              setState(hydrateFromLegacyOrV2Params(explicit.params));
            }
          }
          return;
        } catch {
          // fallback local
        }
      }
      if (cancelled) return;
      setStorageMode('local');
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          loaded = JSON.parse(raw) as CalculationRecord[];
          setHistory(loaded);
          if (initialCalculoId) {
            const explicit = loaded.find((item) => item.id === initialCalculoId);
            if (explicit?.params) {
              setState(hydrateFromLegacyOrV2Params(explicit.params));
            }
          }
        }
      } catch {
        setHistory([]);
      }
    };
    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [initialCalculoId]);

  const handleFetchTaxaLegal = async (
    startOverride?: string,
    endOverride?: string,
    alsoPopulateIpca = false
  ) => {
    const startDate = startOverride ?? state.interestStartDate ?? state.correctionStartDate;
    const endDate = endOverride ?? state.liquidationDate;
    if (!startDate || !endDate) {
      setBcbStatusMsg(
        'Informe a data inicial de juros e a data de liquidação para consultar a Taxa Legal (SELIC − IPCA) no Banco Central.'
      );
      return;
    }
    setLoadingBcb(true);
    try {
      const res = await fetch(
        `/api/bcb/indices?index=TAXA_LEGAL&start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`
      );
      const data = (await res.json()) as {
        rates?: Record<string, number>;
        ipcaRates?: Record<string, number>;
        count?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Erro ao buscar Taxa Legal no BCB.');
      setTaxaLegalRates(data.rates || {});
      if (alsoPopulateIpca && data.ipcaRates) {
        setBcbRates(data.ipcaRates);
      }
      setBcbStatusMsg(
        `Taxa Legal BCB (SELIC − IPCA · Res. CMN 5.171/24) carregada (${data.count || 0} competências).`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setBcbStatusMsg(`Aviso BCB (Taxa Legal): ${msg}`);
    } finally {
      setLoadingBcb(false);
    }
  };

  const handleFetchBcb = async (
    indexName: CivelIndexMode,
    startOverride?: string,
    endOverride?: string
  ) => {
    const startDate = startOverride ?? state.correctionStartDate;
    const endDate = endOverride ?? state.liquidationDate;
    const needsTaxaLegal = isTaxaLegalRegime(state);
    if (indexName === 'manual') {
      setBcbRates({});
      if (needsTaxaLegal && startDate && endDate) {
        await handleFetchTaxaLegal(state.interestStartDate || startDate, endDate, false);
      } else {
        setBcbStatusMsg('');
      }
      return;
    }
    if (!startDate || !endDate) {
      setBcbStatusMsg('Informe o marco inicial de correção e a data de liquidação para consultar o Banco Central.');
      return;
    }
    setLoadingBcb(true);
    setBcbStatusMsg('');
    try {
      if (needsTaxaLegal && indexName === 'IPCA') {
        const res = await fetch(
          `/api/bcb/indices?index=TAXA_LEGAL&start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao buscar IPCA + Taxa Legal.');
        setBcbRates(data.ipcaRates || {});
        setTaxaLegalRates(data.rates || {});
        setBcbStatusMsg(
          `IPCA (BCB 433) + Taxa Legal (SELIC − IPCA) carregados (${data.count || 0} competências).`
        );
      } else {
        const res = await fetch(
          `/api/bcb/indices?index=${encodeURIComponent(indexName)}&start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao buscar índices.');
        setBcbRates(data.rates || {});
        if (needsTaxaLegal) {
          const tlRes = await fetch(
            `/api/bcb/indices?index=TAXA_LEGAL&start=${encodeURIComponent(state.interestStartDate || startDate)}&end=${encodeURIComponent(endDate)}`
          );
          const tlData = await tlRes.json().catch(() => ({}));
          if (tlRes.ok && tlData.rates) setTaxaLegalRates(tlData.rates);
          setBcbStatusMsg(
            `${data.count || 0} competências de ${indexName} + Taxa Legal (SELIC − IPCA) carregadas do BCB.`
          );
        } else {
          setBcbStatusMsg(
            `${data.count || 0} competências oficiais de ${indexName} carregadas do Banco Central.`
          );
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setBcbStatusMsg(`Aviso BCB: ${msg} — mantendo taxa fallback.`);
    } finally {
      setLoadingBcb(false);
    }
  };

  // Motor determinístico (centavos inteiros)
  const result = useMemo(
    () => calculateCivelExecution(state, bcbRates, taxaLegalRates),
    [state, bcbRates, taxaLegalRates]
  );

  const chatInstructionsLog = useMemo(
    () => chatMessages.filter((m) => m.role === 'user').map((m) => m.text),
    [chatMessages]
  );

  const handleGenerateFinalCalculation = async (): Promise<{ hash: string; timestamp: string }> => {
    const payload = JSON.stringify({
      state,
      totalDueCents: result.totalDueCents,
      clientNetCents: result.clientNetCents,
      fileHashes: fileHashes.map((f) => f.sha256),
      chatInstructions: chatInstructionsLog,
    });
    const hash = await computeTextSha256(payload);
    const timestamp = new Date().toLocaleString('pt-BR');
    setAuditHash(hash);
    setGeneratedAt(timestamp);
    return { hash, timestamp };
  };

  const handleOpenPdfReport = async () => {
    const { hash, timestamp } = await handleGenerateFinalCalculation();
    const office = readOfficeConfigLocal();
    openCivelPdfReport({
      state,
      result,
      office,
      assumptions,
      chatInstructions: chatInstructionsLog,
      attachmentHashes: fileHashes.map((f) => ({ fileName: f.fileName, sha256: f.sha256 })),
      auditHash: hash,
      auditTimestamp: timestamp,
      includeClientStatementDefault: false,
    });
  };

  const handleApplyCopilotPlan = (
    plan: CivelCopilotPlan,
    options: { forceApplyAfterReview?: boolean; messageId: string }
  ) => {
    const outcome = applyCopilotPlanToCivelState(state, fieldOrigins, plan, {
      forceApplyAfterReview: options.forceApplyAfterReview,
    });
    if (!outcome.applied) {
      return { applied: false, blockedByConflict: outcome.blockedByConflict, changedCount: 0 };
    }

    setState(outcome.nextState);
    setFieldOrigins(outcome.nextOrigins);
    if (plan.assumptions && plan.assumptions.length > 0) {
      setAssumptions((prev) => Array.from(new Set([...prev, ...plan.assumptions])));
    }
    // Abre automaticamente a seção D se vieram abatimentos
    if (outcome.nextState.payments.length > 0) {
      setOpenSections((prev) => ({ ...prev, D: true }));
    }
    if (
      outcome.nextState.indexMode !== 'manual' &&
      outcome.nextState.correctionStartDate &&
      outcome.nextState.liquidationDate
    ) {
      void handleFetchBcb(
        outcome.nextState.indexMode,
        outcome.nextState.correctionStartDate,
        outcome.nextState.liquidationDate
      );
    }
    return {
      applied: true,
      blockedByConflict: false,
      changedCount: outcome.changedFields.length,
    };
  };

  const plainSummary = useMemo(
    () =>
      buildCivelPetitionSummary({
        state,
        result,
        assumptions,
        auditHash,
        chatInstructions: chatInstructionsLog,
      }),
    [state, result, assumptions, auditHash, chatInstructionsLog]
  );

  const handleSaveCalculation = async () => {
    await handleGenerateFinalCalculation();
    const label = state.label.trim() || `Cálculo Cível ${formatIsoDateBr(state.liquidationDate)}`;
    const savedState: CivelFormState = { ...state, label };
    const recBase = {
      label,
      principal_amount: result.effectivePrincipalCents / 100,
      total_due: result.totalDueCents / 100,
      client_net: result.clientNetCents / 100,
      params: savedState as unknown as CalculationParams,
    };

    try {
      if (storageMode === 'supabase' && isSupabaseConfigured) {
        const { data, error } = await supabase
          .from('value_calculations')
          .insert([recBase])
          .select('*')
          .single();
        if (error) throw error;
        if (data) {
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
        }
      } else {
        const localRec: CalculationRecord = {
          id: `calc-${Date.now()}`,
          ...recBase,
          created_at: new Date().toISOString(),
        };
        const next = [localRec, ...history];
        setHistory(next);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      }
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2500);
    } catch {
      const localRec: CalculationRecord = {
        id: `calc-${Date.now()}`,
        ...recBase,
        created_at: new Date().toISOString(),
      };
      const next = [localRec, ...history];
      setHistory(next);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignora
      }
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2500);
    }
  };

  const handleDeleteHistory = async (id: string) => {
    if (storageMode === 'supabase' && !id.startsWith('calc-')) {
      await supabase.from('value_calculations').delete().eq('id', id);
    }
    const next = history.filter((h) => h.id !== id);
    setHistory(next);
    if (storageMode === 'local') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignora
      }
    }
  };

  return (
    <div className={`${embedded ? 'space-y-5' : 'flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto'}`}>
      {/* Cabeçalho & Ações */}
      <div className="no-print flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Calculadora Cível &amp; Execução de Títulos
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Atualização monetária BCB, cláusula penal/multas, abatimentos parciais, art. 523 do CPC e prestação de contas.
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
            type="button"
            onClick={() => setShowHistory(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Histórico ({history.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(plainSummary);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copiado!' : 'Copiar p/ Peça'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveCalculation()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white border border-[#b8975a]/30 cursor-pointer"
          >
            {savedFeedback ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Save className="h-3.5 w-3.5 text-[#b8975a]" />}
            <span>{savedFeedback ? 'Salvo!' : 'Salvar'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleOpenPdfReport()}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {/* 1. Card existente: Ler Sentença ou Acórdão Cível com IA */}
      <AiDocumentExtractorCard<CivelExtractedData>
        area="civel"
        title="Ler Sentença ou Acórdão Cível com IA"
        subtitle="Anexe o PDF, DOCX ou foto da sentença/acórdão (ou cole o dispositivo) para preencher automaticamente valor da condenação, correção monetária e juros."
        placeholderText="Cole aqui o dispositivo da sentença ou acórdão cível (ex.: Condeno a ré ao pagamento de R$ 15.000,00 com correção pelo IPCA-E e juros de 1% a.m. desde a citação)..."
        onExtracted={(ai) => {
          setState((prev) => ({
            ...prev,
            label: ai.label || prev.label,
            baseAmount: typeof ai.principal === 'number' && ai.principal > 0 ? ai.principal : prev.baseAmount,
            correctionStartDate: ai.startDate || prev.correctionStartDate,
            interestStartDate: ai.interestStartDate || ai.startDate || prev.interestStartDate,
            indexMode: ai.indexMode || prev.indexMode,
            interestRatePct:
              typeof ai.interestRatePct === 'number' ? ai.interestRatePct : prev.interestRatePct,
            applyArt523Fine:
              typeof ai.applyArt523Fine === 'boolean' ? ai.applyArt523Fine : prev.applyArt523Fine,
            applyArt523Fees:
              typeof ai.applyArt523Fees === 'boolean' ? ai.applyArt523Fees : prev.applyArt523Fees,
          }));
          setFieldOrigins((prev) => ({
            ...prev,
            ...(ai.principal ? { baseAmount: 'ia' } : {}),
            ...(ai.startDate ? { correctionStartDate: 'ia' } : {}),
            ...(ai.indexMode ? { indexMode: 'ia' } : {}),
          }));
        }}
      />

      {/* 2. NOVO: Copiloto Conversacional com Múltiplos Anexos (Estilo JUS IA) */}
      <CivelCopilotChat
        currentState={state}
        messages={chatMessages}
        onMessagesChange={setChatMessages}
        onApplyPlan={handleApplyCopilotPlan}
        onFileHashesAdded={(hashes) =>
          setFileHashes((prev) => {
            const seen = new Set(prev.map((h) => h.sha256));
            return [...prev, ...hashes.filter((h) => !seen.has(h.sha256))];
          })
        }
      />

      {/* 3. 4 Cards de Resumo (Total Devido, Principal Corrigido, Multas/Encargos, Líquido ao Cliente) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-900 dark:border-t-white border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Devido</span>
          <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {formatCentsBRL(result.totalDueCents)}
          </span>
          <span className="text-xs text-slate-400">
            em {formatIsoDateBr(state.liquidationDate)}
            {result.reconciliationDeltaCents === 0 ? ' • Δ R$ 0,00' : ''}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Principal Corrigido</span>
          <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {formatCentsBRL(result.correctedPrincipalCents)}
          </span>
          <span className="text-xs text-slate-400">
            fator {result.correctionFactor.toFixed(6)} • +{formatPct(result.correctionPct)}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-amber-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Juros, Multas &amp; Encargos
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1 tabular-nums">
            {formatCentsBRL(result.interestAmountCents + result.penaltiesAndChargesTotalCents)}
          </span>
          <span className="text-xs text-slate-400">
            Juros {formatCentsBRL(result.interestAmountCents)} • Encargos{' '}
            {formatCentsBRL(result.penaltiesAndChargesTotalCents)}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Líquido ao Cliente</span>
          <span className="block text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {formatCentsBRL(result.clientNetCents)}
          </span>
          <span className="text-xs text-slate-400">
            após {state.contractFeePct}% contratuais ({formatCentsBRL(result.officeTotalCents)} escritório)
          </span>
        </div>
      </div>

      {/* Alerta Art. 413 CC (se aplicável) */}
      {result.art413Warning && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 px-4 py-3 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <span>{result.art413Warning}</span>
        </div>
      )}

      {/* Layout 2 colunas: Seções Estruturadas A–E (Esquerda) + Memória Auditável (Direita) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* COLUNA ESQUERDA: 5 SEÇÕES COLAPSÁVEIS (A–E) */}
        <div className="no-print xl:col-span-5 space-y-3">
          {/* SEÇÃO A — TÍTULO E BASE */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('A')}
              className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/40"
            >
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Scale className="h-4 w-4 text-[#b8975a]" />
                <span>A. Título e Base de Cálculo</span>
              </span>
              {openSections.A ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
            </button>

            {openSections.A && (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-slate-500">Tipo de Título</label>
                    <OriginBadge origin={fieldOrigins.titleType} />
                  </div>
                  <select
                    value={state.titleType}
                    onChange={(e) => patchField('titleType', e.target.value as CivelTitleType)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  >
                    <option value="judicial">Título Judicial / Cumprimento de Sentença</option>
                    <option value="extrajudicial">Título Executivo Extrajudicial</option>
                    <option value="contrato_honorarios">Contrato de Honorários (Cláusula Penal / Cobrança)</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-slate-500">Cliente / Processo / Referência</label>
                    <OriginBadge origin={fieldOrigins.label} />
                  </div>
                  <input
                    type="text"
                    value={state.label}
                    onChange={(e) => patchField('label', e.target.value)}
                    placeholder="Ex: Costa & Fonseca x Gilson dos Santos Rocha"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-slate-500">
                      Valor Base / Valor da Causa (R$)
                    </label>
                    <OriginBadge origin={fieldOrigins.baseAmount} />
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={state.baseAmount || ''}
                    onChange={(e) => patchField('baseAmount', Number(e.target.value) || 0)}
                    placeholder="0,00"
                    className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>

                {/* Sub-rubricas / Parcelas adicionais */}
                <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <span className="block text-[10px] font-bold uppercase text-slate-400">
                    Sub-rubricas / Parcelas adicionais ({state.subItems.length})
                  </span>
                  {state.subItems.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <span className="truncate font-medium">{sub.label}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold tabular-nums">{formatCentsBRL(Math.round(sub.amount * 100))}</span>
                        <button
                          type="button"
                          onClick={() =>
                            patchField(
                              'subItems',
                              state.subItems.filter((s) => s.id !== sub.id)
                            )
                          }
                          className="text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newSubLabel}
                      onChange={(e) => setNewSubLabel(e.target.value)}
                      placeholder="Descrição (ex: Danos Morais)"
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={newSubAmount}
                      onChange={(e) => setNewSubAmount(e.target.value)}
                      placeholder="R$"
                      className="w-24 px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const val = Number(newSubAmount);
                        if (!newSubLabel.trim() || !val || val <= 0) return;
                        patchField('subItems', [
                          ...state.subItems,
                          { id: `sub-${Date.now()}`, label: newSubLabel.trim(), amount: val },
                        ]);
                        setNewSubLabel('');
                        setNewSubAmount('');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-[#e2c690] text-xs font-bold cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* SEÇÃO B — MULTAS E CLÁUSULA PENAL */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('B')}
              className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/40"
            >
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Percent className="h-4 w-4 text-[#b8975a]" />
                <span>B. Multas e Cláusula Penal</span>
              </span>
              {openSections.B ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
            </button>

            {openSections.B && (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-500">Multa Contratual (%)</label>
                      <OriginBadge origin={fieldOrigins.contractualPenaltyPct} />
                    </div>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={state.contractualPenaltyPct || ''}
                      onChange={(e) => patchField('contractualPenaltyPct', Number(e.target.value) || 0)}
                      placeholder="Ex: 15"
                      className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-500">Base de Incidência</label>
                      <OriginBadge origin={fieldOrigins.penaltyBaseMode} />
                    </div>
                    <select
                      value={state.penaltyBaseMode}
                      onChange={(e) =>
                        patchField('penaltyBaseMode', e.target.value as CivelPenaltyBaseMode)
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <option value="valor_base_causa">Valor Base / Valor da Causa</option>
                      <option value="principal_corrigido">Principal Corrigido</option>
                      <option value="subtotal_com_juros">Subtotal (Corrigido + Juros)</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-200 cursor-pointer p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={state.penaltySubstitutesPrincipal}
                    onChange={(e) => patchField('penaltySubstitutesPrincipal', e.target.checked)}
                    className="h-3.5 w-3.5 mt-0.5 accent-[#b8975a] cursor-pointer"
                  />
                  <span>
                    <strong>Execução exclusiva da cláusula penal:</strong> a multa (%) sobre o valor base É o principal exequendo (ex.: execução de 15% sobre o valor da causa de honorários).
                  </span>
                </label>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Teto Art. 412 CC (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={state.penaltyCapLegal ?? ''}
                      onChange={(e) =>
                        patchField('penaltyCapLegal', e.target.value ? Number(e.target.value) : null)
                      }
                      placeholder="Opcional"
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Multa Moratória (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={state.moratoryPenaltyPct || ''}
                      onChange={(e) => patchField('moratoryPenaltyPct', Number(e.target.value) || 0)}
                      placeholder="0"
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Astreintes (R$/dia × dias)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        min="0"
                        value={state.dailyFineAmount || ''}
                        onChange={(e) => patchField('dailyFineAmount', Number(e.target.value) || 0)}
                        placeholder="R$"
                        className="w-1/2 px-1.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                      />
                      <input
                        type="number"
                        min="0"
                        value={state.dailyFineDays || ''}
                        onChange={(e) => patchField('dailyFineDays', Number(e.target.value) || 0)}
                        placeholder="dias"
                        className="w-1/2 px-1.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* SEÇÃO C — ATUALIZAÇÃO E MARCOS TEMPORAIS */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('C')}
              className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/40"
            >
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#b8975a]" />
                <span>C. Atualização e Marcos Temporais</span>
              </span>
              {openSections.C ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
            </button>

            {openSections.C && (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-semibold text-slate-500">Marco Correção</label>
                      <OriginBadge origin={fieldOrigins.correctionStartDate} />
                    </div>
                    <input
                      type="date"
                      value={state.correctionStartDate}
                      onChange={(e) => patchField('correctionStartDate', e.target.value)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-semibold text-slate-500">Marco Juros</label>
                      <OriginBadge origin={fieldOrigins.interestStartDate} />
                    </div>
                    <input
                      type="date"
                      value={state.interestStartDate}
                      onChange={(e) => patchField('interestStartDate', e.target.value)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-semibold text-slate-500">Data Liquidação</label>
                      <OriginBadge origin={fieldOrigins.liquidationDate} />
                    </div>
                    <input
                      type="date"
                      value={state.liquidationDate}
                      onChange={(e) => patchField('liquidationDate', e.target.value)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-slate-500">Índice de Correção</label>
                    <OriginBadge origin={fieldOrigins.indexMode} />
                  </div>
                  <div className="flex gap-2">
                    <select
                      value={state.indexMode}
                      onChange={(e) => {
                        const mode = e.target.value as CivelIndexMode;
                        patchField('indexMode', mode);
                        void handleFetchBcb(mode);
                      }}
                      className="flex-1 px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <option value="manual">Manual (% fixa a.m.)</option>
                      <option value="IPCA">IPCA (IBGE / BCB 433 — Lei 14.905/24)</option>
                      <option value="IPCA-E">IPCA-E (Série Oficial BCB)</option>
                      <option value="INPC">INPC (Série Oficial BCB)</option>
                      <option value="IGP-M">IGP-M (Série Oficial BCB)</option>
                      <option value="SELIC">SELIC (BCB — engloba juros)</option>
                    </select>
                    {(state.indexMode !== 'manual' || isTaxaLegalRegime(state)) && (
                      <button
                        type="button"
                        disabled={loadingBcb}
                        onClick={() => void handleFetchBcb(state.indexMode)}
                        className="px-2.5 py-2 rounded-lg bg-slate-900 text-[#e2c690] text-xs font-bold cursor-pointer disabled:opacity-50"
                        title="Atualizar séries oficiais do Banco Central"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${loadingBcb ? 'animate-spin' : ''}`} />
                      </button>
                    )}
                  </div>
                  {bcbStatusMsg && <p className="text-[10px] text-slate-500 mt-1">{bcbStatusMsg}</p>}
                </div>

                {/* Tipo dos Juros Moratórios (Padrão Dr.Calc / Lei 14.905/24 / STJ Tema 1368) */}
                <div className="space-y-2 p-3 rounded-xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      Tipo dos Juros Moratórios
                    </label>
                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                      Lei 14.905/24 · Tema 1368
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {(
                      [
                        {
                          id: 'taxa_legal_tema_1368' as CivelInterestRegime,
                          label: 'Taxa Legal — Art. 406/Lei 14.905/24 + STJ Tema 1368 (SELIC − IPCA)',
                          hint: 'Aplica a Taxa Legal BCB (SELIC deduzida do IPCA, piso 0% a.m., regime simples) em todo o período.',
                        },
                        {
                          id: 'taxa_legal_transicao' as CivelInterestRegime,
                          label: 'Taxa Legal/Art. 406 CC: a partir de 30/08/24; antes 12% ou 6% a.a.',
                          hint: '6% a.a. antes de 12/01/2003 (CC/1916); 12% a.a. até 29/08/2024 (CC/2002); SELIC − IPCA desde 30/08/2024.',
                        },
                        {
                          id: 'simples' as CivelInterestRegime,
                          label: 'Capitalização simples (% fixa a.m.)',
                          hint: 'Taxa fixa mensal informada abaixo (ex.: 1,00% a.m.) em juros simples.',
                        },
                        {
                          id: 'composta' as CivelInterestRegime,
                          label: 'Capitalização composta (% fixa a.m.)',
                          hint: 'Taxa fixa mensal capitalizada mês a mês.',
                        },
                      ] as const
                    ).map((opt) => {
                      const activeRegime = resolveInterestRegime(state);
                      const checked = activeRegime === opt.id;
                      const isTl =
                        opt.id === 'taxa_legal_tema_1368' || opt.id === 'taxa_legal_transicao';
                      return (
                        <label
                          key={opt.id}
                          className={`flex items-start gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-all ${
                            checked
                              ? 'bg-[#0f172a] text-white border-[#b8975a] shadow-xs'
                              : 'bg-white dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#b8975a]/60'
                          }`}
                        >
                          <input
                            type="radio"
                            name="civel-interest-regime"
                            checked={checked}
                            onChange={() => {
                              const nextCap = opt.id === 'composta' ? 'composta' : 'simples';
                              const shouldSwitchToIpca =
                                isTl && (state.indexMode === 'SELIC' || state.indexMode === 'manual');
                              const nextIndexMode: CivelIndexMode = shouldSwitchToIpca
                                ? 'IPCA'
                                : state.indexMode;
                              setState((prev) => ({
                                ...prev,
                                interestRegime: opt.id,
                                capitalization: nextCap,
                                indexMode: nextIndexMode,
                              }));
                              setFieldOrigins((prev) => ({
                                ...prev,
                                interestRegime: 'manual',
                                ...(shouldSwitchToIpca ? { indexMode: 'manual' } : {}),
                              }));
                              if (isTl) {
                                const sDate =
                                  state.interestStartDate || state.correctionStartDate;
                                if (sDate && state.liquidationDate) {
                                  void handleFetchTaxaLegal(
                                    sDate,
                                    state.liquidationDate,
                                    nextIndexMode === 'IPCA'
                                  );
                                }
                              }
                            }}
                            className="mt-0.5 accent-[#b8975a]"
                          />
                          <div className="min-w-0">
                            <span className="block font-bold leading-snug">{opt.label}</span>
                            <span
                              className={`block text-[10px] mt-0.5 ${
                                checked ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {opt.hint}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Taxa Fallback Correção (% a.m.)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={state.monthlyFallbackRatePct || ''}
                      onChange={(e) => patchField('monthlyFallbackRatePct', Number(e.target.value) || 0)}
                      placeholder="0,00"
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-semibold text-slate-500">
                        {isTaxaLegalRegime(state)
                          ? 'Juros (Automático BCB)'
                          : 'Juros Fixos (% a.m.)'}
                      </label>
                      <OriginBadge origin={fieldOrigins.interestRatePct} />
                    </div>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      disabled={state.indexMode === 'SELIC' || isTaxaLegalRegime(state)}
                      value={
                        state.indexMode === 'SELIC' || isTaxaLegalRegime(state)
                          ? 0
                          : state.interestRatePct
                      }
                      onChange={(e) => patchField('interestRatePct', Number(e.target.value) || 0)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* SEÇÃO D — ABATIMENTOS E PAGAMENTOS PARCIAIS */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('D')}
              className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/40"
            >
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Wallet className="h-4 w-4 text-[#b8975a]" />
                <span>D. Abatimentos e Pagamentos ({state.payments.length})</span>
              </span>
              {openSections.D ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
            </button>

            {openSections.D && (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100 dark:border-slate-800">
                {state.payments.length > 0 && (
                  <div className="space-y-1.5">
                    {state.payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 text-xs px-2.5 py-2 rounded-lg bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/50"
                      >
                        <div className="min-w-0">
                          <span className="font-bold block truncate">{p.description}</span>
                          <span className="text-[10px] text-slate-500">
                            {formatIsoDateBr(p.date)} {p.origin === 'ia' ? '• IA' : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                            - {formatCentsBRL(Math.round(p.amount * 100))}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              patchField(
                                'payments',
                                state.payments.filter((item) => item.id !== p.id)
                              )
                            }
                            className="text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-12 gap-1.5">
                  <input
                    type="date"
                    value={newPayDate}
                    onChange={(e) => setNewPayDate(e.target.value)}
                    className="col-span-4 px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newPayAmount}
                    onChange={(e) => setNewPayAmount(e.target.value)}
                    placeholder="Valor R$"
                    className="col-span-3 px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                  <input
                    type="text"
                    value={newPayDesc}
                    onChange={(e) => setNewPayDesc(e.target.value)}
                    placeholder="Descrição (ex: Pix parcial)"
                    className="col-span-4 px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const amt = Number(newPayAmount);
                      if (!newPayDate || !amt || amt <= 0) return;
                      patchField('payments', [
                        ...state.payments,
                        {
                          id: `pay-${Date.now()}`,
                          date: newPayDate,
                          amount: amt,
                          description: newPayDesc.trim() || 'Pagamento parcial',
                          origin: 'manual',
                        },
                      ]);
                      setNewPayDate('');
                      setNewPayAmount('');
                      setNewPayDesc('');
                    }}
                    className="col-span-1 flex items-center justify-center rounded-lg bg-slate-900 text-[#e2c690] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* SEÇÃO E — EXECUÇÃO E REPASSE */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('E')}
              className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/40"
            >
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calculator className="h-4 w-4 text-[#b8975a]" />
                <span>E. Execução (Art. 523 CPC) e Repasse</span>
              </span>
              {openSections.E ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
            </button>

            {openSections.E && (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100 dark:border-slate-800">
                <div className="space-y-1.5">
                  <label className="flex items-center justify-between text-xs cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={state.applyArt523Fine}
                        onChange={(e) => patchField('applyArt523Fine', e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#b8975a]"
                      />
                      <span>Multa Art. 523, § 1º CPC (10%)</span>
                    </span>
                    <OriginBadge origin={fieldOrigins.applyArt523Fine} />
                  </label>

                  <label className="flex items-center justify-between text-xs cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={state.applyArt523Fees}
                        onChange={(e) => patchField('applyArt523Fees', e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#b8975a]"
                      />
                      <span>Honorários Art. 523, § 1º CPC (10%)</span>
                    </span>
                    <OriginBadge origin={fieldOrigins.applyArt523Fees} />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Custas (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={state.courtCosts || ''}
                      onChange={(e) => patchField('courtCosts', Number(e.target.value) || 0)}
                      placeholder="0,00"
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Hon. Contrat. (%)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="100"
                      value={state.contractFeePct}
                      onChange={(e) => patchField('contractFeePct', Number(e.target.value) || 0)}
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Sucumbência (%)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="100"
                      value={state.succumbenceFeePct || ''}
                      onChange={(e) => patchField('succumbenceFeePct', Number(e.target.value) || 0)}
                      placeholder="0"
                      className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Botão principal: Gerar Cálculo Final com SHA-256 */}
          <button
            type="button"
            onClick={() => void handleGenerateFinalCalculation()}
            className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/50 text-xs font-bold shadow-md flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="h-4 w-4" />
            <span>Gerar Cálculo Final &amp; Selo de Auditoria SHA-256</span>
          </button>
        </div>

        {/* COLUNA DIREITA: MEMÓRIA LINHA A LINHA + PREMISSAS + MÊS A MÊS */}
        <div className="xl:col-span-7 space-y-5">
          {/* Memória de Cálculo Auditável Linha a Linha */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-serif font-bold text-slate-900 dark:text-white">
                  Memória de Cálculo Discriminada
                </h2>
                <span className="text-[11px] text-slate-400">
                  {state.label || 'Cálculo Cível'} • {formatIsoDateBr(state.correctionStartDate)} a{' '}
                  {formatIsoDateBr(state.liquidationDate)}
                </span>
              </div>
              {auditHash && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  SHA-256: {auditHash.slice(0, 12)}...
                </span>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-900 text-[10px] uppercase tracking-wider text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Rubrica / Fórmula</th>
                    <th className="px-3 py-2.5">Marco</th>
                    <th className="px-3 py-2.5 text-right">Base</th>
                    <th className="px-3 py-2.5 text-right">Abatimento</th>
                    <th className="px-4 py-2.5 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {result.lines.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        Informe os parâmetros nas seções A–E ou use o Copiloto Chat acima para gerar a memória discriminada.
                      </td>
                    </tr>
                  ) : (
                    result.lines.map((line) => (
                      <tr key={line.id}>
                        <td className="px-4 py-2.5">
                          <span className="block font-bold text-slate-800 dark:text-slate-100">
                            {line.label}
                          </span>
                          <span className="block text-[10px] text-slate-400">{line.formula}</span>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                          {line.referenceDate}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatCentsBRL(line.baseCents)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400 whitespace-nowrap">
                          {line.deductionCents > 0 ? `- ${formatCentsBRL(line.deductionCents)}` : '—'}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-bold tabular-nums whitespace-nowrap ${
                            line.subtotalCents < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {line.subtotalCents < 0
                            ? `- ${formatCentsBRL(Math.abs(line.subtotalCents))}`
                            : formatCentsBRL(line.subtotalCents)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {result.lines.length > 0 && (
                  <tfoot className="bg-amber-50/70 dark:bg-amber-950/20 border-t-2 border-slate-900 dark:border-slate-700 font-bold">
                    <tr>
                      <td colSpan={4} className="px-4 py-3 text-slate-900 dark:text-white">
                        TOTAL DEVIDO ATUALIZADO
                      </td>
                      <td className="px-4 py-3 text-right text-sm tabular-nums text-slate-900 dark:text-white">
                        {formatCentsBRL(result.totalDueCents)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {/* Bloco de Prestação de Contas / Repasse */}
            {result.hasInput && (
              <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Crédito do cliente (subtotal + multa 523)</span>
                    <span className="font-bold tabular-nums">{formatCentsBRL(result.clientCreditCents)}</span>
                  </div>
                  <div className="flex justify-between text-rose-600 dark:text-rose-400">
                    <span>Honorários contratuais ({state.contractFeePct}%)</span>
                    <span className="font-bold tabular-nums">- {formatCentsBRL(result.contractFeesCents)}</span>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Total do escritório (contratuais + 523 + sucumb.)</span>
                    <span className="font-bold tabular-nums">{formatCentsBRL(result.officeTotalCents)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-extrabold text-sm">
                    <span>Repasse líquido ao cliente</span>
                    <span className="tabular-nums">{formatCentsBRL(result.clientNetCents)}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Quadro de Premissas, Ressalvas e Log de Auditoria do Chat */}
          {(assumptions.length > 0 || chatInstructionsLog.length > 0 || auditHash) && (
            <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                Premissas, Ressalvas e Auditoria do Copiloto
              </h3>

              {assumptions.length > 0 && (
                <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-300">
                  {assumptions.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                </ul>
              )}

              {chatInstructionsLog.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <span className="block text-[10px] font-bold uppercase text-slate-400">
                    Log de instruções do chat registradas neste cálculo:
                  </span>
                  {chatInstructionsLog.map((inst, idx) => (
                    <p key={idx} className="text-[11px] text-slate-500">
                      {idx + 1}. {inst}
                    </p>
                  ))}
                </div>
              )}

              {(auditHash || fileHashes.length > 0) && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] font-mono text-slate-400 space-y-0.5">
                  {auditHash && (
                    <p>
                      SHA-256 do Cálculo: {auditHash} {generatedAt ? `(${generatedAt})` : ''}
                    </p>
                  )}
                  {fileHashes.map((fh) => (
                    <p key={fh.sha256}>
                      Anexo: {fh.fileName} — SHA-256: {fh.sha256.slice(0, 24)}...
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Memória Mês a Mês (quando houver período válido) */}
          {result.monthlyRows.length > 0 && (
            <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                  Evolução Mês a Mês ({result.monthlyRows.length} competências)
                </h3>
                <span className="text-[10px] uppercase font-bold text-slate-400">
                  Índice: {state.indexMode}
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-[10px] uppercase text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2">Comp.</th>
                      <th className="px-3 py-2 text-right">Índice</th>
                      <th className="px-3 py-2 text-right">Fator</th>
                      <th className="px-3 py-2 text-right">Corrigido</th>
                      <th className="px-3 py-2 text-right">Juros</th>
                      <th className="px-4 py-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {result.monthlyRows.map((row) => (
                      <tr key={row.monthKey}>
                        <td className="px-4 py-1.5 font-medium">{row.competence}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">
                          {row.ratePct !== null ? formatPct(row.ratePct) : '—'}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-[11px] text-slate-500">
                          {row.factor.toFixed(6)}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">
                          {formatCentsBRL(row.correctedPrincipalCents)}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-amber-700 dark:text-amber-300">
                          {formatCentsBRL(row.interestValueCents)}
                        </td>
                        <td className="px-4 py-1.5 text-right font-bold tabular-nums">
                          {formatCentsBRL(row.subtotalCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal de Histórico */}
      {showHistory && (
        <div className="no-print fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full max-h-[80vh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white">
                Histórico de Cálculos Cíveis ({history.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {history.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                Nenhum cálculo salvo ainda.
              </p>
            ) : (
              <div className="space-y-2">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-slate-900 dark:text-white truncate">
                        {item.label}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Total: {formatCentsBRL(Math.round(item.total_due * 100))} • Líquido:{' '}
                        {formatCentsBRL(Math.round(item.client_net * 100))}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setState(hydrateFromLegacyOrV2Params(item.params));
                          setFieldOrigins({});
                          setShowHistory(false);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#b8975a] text-[#111111] text-[11px] font-bold cursor-pointer"
                      >
                        Carregar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteHistory(item.id)}
                        className="p-1.5 rounded-lg hover:bg-red-500/10 text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
