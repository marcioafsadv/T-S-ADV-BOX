'use client';

import { useState, useMemo, useRef, useEffect } from 'react';
import {
  Briefcase,
  Clock,
  Table2,
  ShieldAlert,
  Sliders,
  Sparkles,
  Upload,
  ClipboardPaste,
  Check,
  CheckCheck,
  RotateCcw,
  Copy,
  Printer,
  FileSearch,
  AlertTriangle,
  Plus,
  Trash2,
  Loader2,
  X,
  Scale,
  Info,
  FileCheck2,
  Save,
  History,
  FolderCheck,
  UserCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  MOTIVO_DESLIGAMENTO_LABELS,
  RESCISORIA_LINE_IDS,
  RESCISORIA_LINE_LABELS,
  TIPO_DOCUMENTO_LABELS,
  buildDefaultTrabalhistaForm,
  type AdicionalNoturnoModo,
  type AdicionalRisco,
  type CompetenciaDiferenca,
  type DivisorMensal,
  type ExtractionAuditLog,
  type IndiceCorrecaoClt,
  type MotivoDesligamento,
  type ObrigacoesFazerAlvara,
  type RegimeAtualizacaoClt,
  type TipoDocumentoClt,
  type TrabalhistaFormValues,
} from '@/lib/trabalhista/schema';
import {
  acceptAllAiFields,
  acceptSingleAiField,
  applyPdfAutofillToSections,
  clearAiAutofill,
  getPendingCriticalReviewFields,
  recordManualFieldOverride,
  type AiAppliedFieldState,
} from '@/lib/trabalhista/autofillAdapter';
import {
  LIQUIDATION_GROUP_LABELS,
  calculateMonthsBetweenIso,
  calculateNightHoursByCompetence,
  calculateTrabalhistaLiquidation,
  formatBaseAuditTooltip,
  formatCentsBRL,
  formatIsoBr,
  formatLiquidationForPetition,
  formatYmBr,
  type LiquidationGroup,
} from '@/lib/trabalhista/calculatorEngine';
import { buildPjeCalcPrintableHtml } from '@/lib/trabalhista/pjeCalcReport';
import {
  consumePendingCalculationToOpen,
  deleteSavedCalculation,
  findMatchingUnifiedClient,
  loadAllSavedCalculations,
  saveCalculationToClientFolder,
  type SavedTrabalhistaCalculation,
} from '@/lib/trabalhista/calculationHistory';
import {
  loadUnifiedClientDirectory,
  type UnifiedClientLawsuit,
  type UnifiedClientRecord,
} from '@/lib/unifiedClientDirectory';
import { readOfficeConfigLocal } from '@/lib/officeConfig';
import { parseMoneyInput } from '@/lib/retainerPlans';

type LequeId = 'A' | 'B' | 'C' | 'D' | 'E';

const LEQUES: Array<{
  id: LequeId;
  sectionKey: keyof TrabalhistaFormValues;
  short: string;
  title: string;
  icon: typeof Briefcase;
}> = [
  { id: 'A', sectionKey: 'contratoRescisao', short: 'A. Contrato', title: 'Contrato e Rescisão', icon: Briefcase },
  { id: 'B', sectionKey: 'jornadaAdicionais', short: 'B. Jornada', title: 'Jornada e Adicionais', icon: Clock },
  { id: 'C', sectionKey: 'diferencasAbatimentos', short: 'C. Diferenças', title: 'Diferenças e Abatimentos', icon: Table2 },
  { id: 'D', sectionKey: 'indenizacoesMultas', short: 'D. Multas', title: 'Indenizações e Multas', icon: ShieldAlert },
  { id: 'E', sectionKey: 'liquidacaoHonorarios', short: 'E. Liquidação', title: 'Liquidação e Honorários', icon: Sliders },
];

const GROUP_BADGE_STYLES: Record<LiquidationGroup, string> = {
  rescisoria: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  fgts_multas: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  merito: 'bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]',
  encargos: 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
  honorarios: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
};

function AiFieldMetaBadge({
  state,
  onAccept,
}: {
  state?: AiAppliedFieldState;
  onAccept: (path: string) => void;
}) {
  if (!state) return null;

  const pct = Math.round((state.confidence || 0) * 100);
  const tone =
    state.status === 'needs_review'
      ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
      : state.status === 'manual_override'
        ? 'bg-sky-50 dark:bg-sky-950/30 border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-200'
        : 'bg-emerald-50 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200';

  return (
    <div className={`mt-1 px-2 py-1 rounded-lg border text-[10px] space-y-0.5 ${tone}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold">
          {state.badgeOverride && state.status === 'needs_review'
            ? state.badgeOverride
            : state.conflict
              ? `Conflito IA (${pct}%)`
              : state.status === 'needs_review'
                ? `Revisar IA (${pct}%)`
                : state.status === 'manual_override'
                  ? 'Ajustado manualmente'
                  : state.status === 'accepted'
                    ? `Confirmado IA (${pct}%)`
                    : `Preenchido IA (${pct}%)`}
        </span>
        {(state.status === 'needs_review' || state.status === 'ai_applied') && (
          <button
            type="button"
            onClick={() => onAccept(state.fieldPath)}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900 font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white cursor-pointer"
          >
            <Check className="h-2.5 w-2.5" />
            <span>Aceitar</span>
          </button>
        )}
      </div>
      {state.conflict_note && (
        <p className="font-semibold text-red-700 dark:text-red-300">{state.conflict_note}</p>
      )}
      {state.source_quote && (
        <p className="italic opacity-85 truncate" title={state.source_quote}>
          &ldquo;{state.source_quote}&rdquo;
        </p>
      )}
    </div>
  );
}

export default function CalculadoraTrabalhista() {
  const [form, setForm] = useState<TrabalhistaFormValues>(() => buildDefaultTrabalhistaForm());
  const [baselineBeforeAi, setBaselineBeforeAi] = useState<TrabalhistaFormValues | null>(null);
  const [activeLeque, setActiveLeque] = useState<LequeId>('A');
  const [groupFilter, setGroupFilter] = useState<'todos' | LiquidationGroup>('todos');

  // Estado da pipeline PDF -> Autofill + Auditoria
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [aiFieldStates, setAiFieldStates] = useState<Record<string, AiAppliedFieldState>>({});
  const [aiTipoDocumento, setAiTipoDocumento] = useState<TipoDocumentoClt | null>(null);
  const [aiVerbasDeferidas, setAiVerbasDeferidas] = useState<string[]>([]);
  const [aiVerbasIndeferidas, setAiVerbasIndeferidas] = useState<string[]>([]);
  const [aiAlertasLequeB, setAiAlertasLequeB] = useState<string[]>([]);
  const [aiResumo, setAiResumo] = useState<string | null>(null);
  const [aiConflicts, setAiConflicts] = useState<string[]>([]);
  const [auditLog, setAuditLog] = useState<ExtractionAuditLog | null>(null);
  const [showAuditModal, setShowAuditModal] = useState(false);

  // Bloqueio / aviso de exportação quando houver campos críticos pendentes, duplicidade ou sem atualização
  const [pendingExportAction, setPendingExportAction] = useState<'copy' | 'print' | null>(null);
  const [copied, setCopied] = useState(false);
  const [seguroDuplicidadeConfirmada, setSeguroDuplicidadeConfirmada] = useState(false);
  const [pjePreviewHtml, setPjePreviewHtml] = useState<string | null>(null);

  // Integração com Diretório Unificado de Clientes, Dados Processuais e Histórico na Pasta do Cliente
  const [clientDirectory, setClientDirectory] = useState<UnifiedClientRecord[]>([]);
  const [selectedClientKey, setSelectedClientKey] = useState('');
  const [selectedLawsuitId, setSelectedLawsuitId] = useState('');
  const [autoMatchedClientBanner, setAutoMatchedClientBanner] = useState<string | null>(null);
  const [showDadosProcessuais, setShowDadosProcessuais] = useState(true);
  const [currentSavedCalcId, setCurrentSavedCalcId] = useState<string | null>(null);
  const [savingToFolder, setSavingToFolder] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [savedHistory, setSavedHistory] = useState<SavedTrabalhistaCalculation[]>([]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [defaultOfficeLawyers, setDefaultOfficeLawyers] = useState('');

  useEffect(() => {
    let active = true;
    const init = async () => {
      const [dir, list] = await Promise.all([
        loadUnifiedClientDirectory().catch(() => [] as UnifiedClientRecord[]),
        loadAllSavedCalculations().catch(() => [] as SavedTrabalhistaCalculation[]),
      ]);
      if (!active) return;
      setClientDirectory(dir);
      setSavedHistory(list);

      const officeCfg = readOfficeConfigLocal();
      const lawyersStr = officeCfg.partners_representation || officeCfg.lawyer_name || '';
      setDefaultOfficeLawyers(lawyersStr);

      const pending = consumePendingCalculationToOpen();
      if (pending?.form) {
        setForm(pending.form);
        setAuditLog(pending.auditLog || null);
        setCurrentSavedCalcId(pending.id);
        setAutoMatchedClientBanner(`Cálculo reaberto da Pasta de ${pending.clientName}`);
      } else if (lawyersStr) {
        setForm((prev) =>
          prev.dadosProcessuais.advogados
            ? prev
            : {
                ...prev,
                dadosProcessuais: {
                  ...prev.dadosProcessuais,
                  advogados: lawyersStr,
                },
              }
        );
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  const selectedClientRecord = useMemo(
    () => clientDirectory.find((c) => c.key === selectedClientKey) || null,
    [clientDirectory, selectedClientKey]
  );

  const applyClientAndLawsuitToForm = (
    client: UnifiedClientRecord,
    lawsuit: UnifiedClientLawsuit | null
  ) => {
    setSelectedClientKey(client.key);
    setSelectedLawsuitId(lawsuit?.id || '');
    const reclamadaInferred =
      lawsuit?.passive_parties ||
      client.opposingParty ||
      '';
    const numeroProc = lawsuit?.process_number || '';
    const comarcaVal = lawsuit?.comarca || '';
    const varaVal = lawsuit?.court || '';
    const valorCausaVal =
      lawsuit?.value_of_cause !== null && lawsuit?.value_of_cause !== undefined
        ? Number(lawsuit.value_of_cause)
        : null;

    setForm((prev) => ({
      ...prev,
      dadosProcessuais: {
        ...prev.dadosProcessuais,
        reclamante: client.fullName || prev.dadosProcessuais.reclamante,
        reclamada: reclamadaInferred || prev.dadosProcessuais.reclamada,
        numeroProcesso: numeroProc || prev.dadosProcessuais.numeroProcesso,
        comarca: comarcaVal || prev.dadosProcessuais.comarca,
        vara: varaVal || prev.dadosProcessuais.vara,
        advogados: prev.dadosProcessuais.advogados || defaultOfficeLawyers,
        valorCausa: valorCausaVal ?? prev.dadosProcessuais.valorCausa,
        linkedClientId: client.clientId || null,
        linkedFolderId: client.folderId || null,
        linkedLawsuitId: lawsuit?.id || null,
      },
      contratoRescisao: {
        ...prev.contratoRescisao,
        identificacao:
          numeroProc
            ? `${client.fullName}${reclamadaInferred ? ` x ${reclamadaInferred}` : ''} — ${numeroProc}`
            : client.fullName,
      },
    }));
    setAutoMatchedClientBanner(
      client.folderId
        ? `Vinculado ao cliente ${client.fullName} (Pasta existente localizada)`
        : `Vinculado ao cliente ${client.fullName} (uma Pasta Trabalhista será criada ao salvar)`
    );
  };

  const handleLoadFromHistory = (calc: SavedTrabalhistaCalculation) => {
    setForm(calc.form);
    setAuditLog(calc.auditLog || null);
    setCurrentSavedCalcId(calc.id);
    setAiFieldStates({});
    setAiResumo(null);
    setAiConflicts([]);
    setAutoMatchedClientBanner(`Cálculo carregado do histórico (${calc.clientName})`);
    setShowHistoryModal(false);
  };

  // Assistente rápido de apuração de horas noturnas por competência (Leque B)
  const [showNightAssistant, setShowNightAssistant] = useState(false);
  const [newExcludedDate, setNewExcludedDate] = useState('');

  const nightCompetencePreview = useMemo(() => {
    const startYm =
      form.jornadaAdicionais.adicionalNoturnoPeriodoInicio ||
      form.contratoRescisao.dataAdmissao.slice(0, 7);
    const endYm =
      form.jornadaAdicionais.adicionalNoturnoPeriodoFim ||
      form.contratoRescisao.dataDemissao.slice(0, 7);
    return calculateNightHoursByCompetence({
      horaEntrada: form.jornadaAdicionais.adicionalNoturnoHoraEntrada || '22:00',
      horaSaida: form.jornadaAdicionais.adicionalNoturnoHoraSaida || '06:00',
      diasPorSemana: form.jornadaAdicionais.adicionalNoturnoDiasSemana ?? 5,
      aplicarProrrogacaoSumula60: form.jornadaAdicionais.adicionalNoturnoProrrogacaoSumula60 ?? true,
      startYm,
      endYm,
      admissionIso: form.contratoRescisao.dataAdmissao,
      dismissalIso: form.contratoRescisao.dataDemissao,
      datasExcluidas: form.jornadaAdicionais.adicionalNoturnoDatasExcluidas || [],
    });
  }, [
    form.jornadaAdicionais.adicionalNoturnoPeriodoInicio,
    form.jornadaAdicionais.adicionalNoturnoPeriodoFim,
    form.jornadaAdicionais.adicionalNoturnoHoraEntrada,
    form.jornadaAdicionais.adicionalNoturnoHoraSaida,
    form.jornadaAdicionais.adicionalNoturnoDiasSemana,
    form.jornadaAdicionais.adicionalNoturnoProrrogacaoSumula60,
    form.jornadaAdicionais.adicionalNoturnoDatasExcluidas,
    form.contratoRescisao.dataAdmissao,
    form.contratoRescisao.dataDemissao,
  ]);

  const mesesAteLiquidacao = useMemo(
    () =>
      calculateMonthsBetweenIso(
        form.contratoRescisao.dataDemissao,
        form.liquidacaoHonorarios.dataBaseLiquidacao
      ),
    [form.contratoRescisao.dataDemissao, form.liquidacaoHonorarios.dataBaseLiquidacao]
  );

  // Motor determinístico puro (centavos inteiros)
  const result = useMemo(() => calculateTrabalhistaLiquidation(form), [form]);

  const handleSaveToClientFolder = async () => {
    setSavingToFolder(true);
    setSaveFeedback(null);
    try {
      const savedRes = await saveCalculationToClientFolder({
        form,
        result,
        auditLog,
        existingCalcId: currentSavedCalcId,
      });
      setCurrentSavedCalcId(savedRes.saved.id);
      setForm((prev) => ({
        ...prev,
        dadosProcessuais: {
          ...prev.dadosProcessuais,
          linkedFolderId: savedRes.folderId,
        },
      }));
      const refreshed = await loadAllSavedCalculations();
      setSavedHistory(refreshed);
      const folderMsg = savedRes.folderCreated
        ? `Nova Pasta Trabalhista criada e cálculo salvo para ${savedRes.saved.clientName}!`
        : `Cálculo salvo no histórico da Pasta de ${savedRes.saved.clientName}!`;
      setSaveFeedback(folderMsg);
      setTimeout(() => setSaveFeedback(null), 5000);
    } catch (err: unknown) {
      setExtractError(err instanceof Error ? err.message : 'Erro ao salvar cálculo na Pasta do Cliente.');
    } finally {
      setSavingToFolder(false);
    }
  };

  const pendingCriticalFields = useMemo(
    () => getPendingCriticalReviewFields(aiFieldStates),
    [aiFieldStates]
  );

  const aiSummaryCounts = useMemo(() => {
    const vals = Object.values(aiFieldStates);
    return {
      total: vals.length,
      needsReview: vals.filter((v) => v.status === 'needs_review').length,
      accepted: vals.filter((v) => v.status === 'accepted').length,
      overrides: vals.filter((v) => v.status === 'manual_override').length,
    };
  }, [aiFieldStates]);

  const pendingBySection = useMemo(() => {
    const map: Record<string, number> = {};
    for (const st of Object.values(aiFieldStates)) {
      if (st.status === 'needs_review') {
        const sec = st.fieldPath.split('.')[0];
        map[sec] = (map[sec] || 0) + 1;
      }
    }
    return map;
  }, [aiFieldStates]);

  // Atualizador genérico com rastreio automático de override manual no log de auditoria
  const updateField = <
    S extends keyof TrabalhistaFormValues,
    K extends keyof TrabalhistaFormValues[S],
  >(
    section: S,
    key: K,
    nextValue: TrabalhistaFormValues[S][K]
  ) => {
    const prevValue = form[section][key];
    setForm((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        [key]: nextValue,
      },
    }));

    const fieldPath = `${String(section)}.${String(key)}`;
    if (auditLog || aiFieldStates[fieldPath]) {
      const tracked = recordManualFieldOverride({
        fieldStates: aiFieldStates,
        auditLog,
        fieldPath,
        previousValue: prevValue,
        newValue: nextValue,
      });
      setAiFieldStates(tracked.fieldStates);
      setAuditLog(tracked.auditLog);
    }
  };

  const getInputRingClass = (fieldPath: string) => {
    const st = aiFieldStates[fieldPath];
    if (!st) return 'border-slate-200 dark:border-slate-800 focus:border-[#b8975a]';
    if (st.status === 'needs_review') {
      return 'border-amber-400 dark:border-amber-600 ring-1 ring-amber-400/40';
    }
    if (st.status === 'manual_override') {
      return 'border-sky-400 dark:border-sky-600';
    }
    return 'border-emerald-400 dark:border-emerald-700';
  };

  // Pipeline de extração PDF -> Autofill
  const handleRunPdfExtraction = async (params: { file?: File; rawText?: string }) => {
    setExtracting(true);
    setExtractError('');
    try {
      const fd = new FormData();
      if (params.file) fd.append('file', params.file);
      if (params.rawText) fd.append('rawText', params.rawText);

      const res = await fetch('/api/trabalhista/extract-pdf', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.payload) {
        throw new Error(data.error || 'Não foi possível extrair os dados do PDF.');
      }

      if (!baselineBeforeAi) {
        setBaselineBeforeAi(form);
      }

      const applied = applyPdfAutofillToSections(form, data.payload);
      if (!applied.valid) {
        throw new Error(`Validação Zod falhou: ${applied.validationErrors.join('; ')}`);
      }

      // Reconhecimento automático: cruza Reclamante ou CNJ extraído do PDF com o Diretório Unificado
      let enrichedForm = applied.nextForm;
      const matched = findMatchingUnifiedClient(clientDirectory, {
        reclamante: enrichedForm.dadosProcessuais.reclamante,
        numeroProcesso: enrichedForm.dadosProcessuais.numeroProcesso,
      });
      if (matched) {
        setSelectedClientKey(matched.client.key);
        setSelectedLawsuitId(matched.lawsuit?.id || '');
        enrichedForm = {
          ...enrichedForm,
          dadosProcessuais: {
            ...enrichedForm.dadosProcessuais,
            reclamante: enrichedForm.dadosProcessuais.reclamante || matched.client.fullName,
            reclamada:
              enrichedForm.dadosProcessuais.reclamada ||
              matched.lawsuit?.passive_parties ||
              matched.client.opposingParty ||
              '',
            numeroProcesso:
              enrichedForm.dadosProcessuais.numeroProcesso ||
              matched.lawsuit?.process_number ||
              '',
            comarca:
              enrichedForm.dadosProcessuais.comarca || matched.lawsuit?.comarca || '',
            vara: enrichedForm.dadosProcessuais.vara || matched.lawsuit?.court || '',
            advogados: enrichedForm.dadosProcessuais.advogados || defaultOfficeLawyers,
            valorCausa:
              enrichedForm.dadosProcessuais.valorCausa ??
              (matched.lawsuit?.value_of_cause ? Number(matched.lawsuit.value_of_cause) : null),
            linkedClientId: matched.client.clientId || null,
            linkedFolderId: matched.client.folderId || null,
            linkedLawsuitId: matched.lawsuit?.id || null,
          },
        };
        setAutoMatchedClientBanner(
          matched.client.folderId
            ? `Cliente reconhecido automaticamente via PDF: ${matched.client.fullName} (Pasta vinculada!)`
            : `Cliente reconhecido automaticamente via PDF: ${matched.client.fullName}`
        );
      } else {
        enrichedForm = {
          ...enrichedForm,
          dadosProcessuais: {
            ...enrichedForm.dadosProcessuais,
            advogados: enrichedForm.dadosProcessuais.advogados || defaultOfficeLawyers,
          },
        };
        if (enrichedForm.dadosProcessuais.reclamante) {
          setAutoMatchedClientBanner(
            `Dados processuais extraídos do PDF para ${enrichedForm.dadosProcessuais.reclamante} — clique em "Salvar na Pasta" para criar o dossiê.`
          );
        }
      }

      setForm(enrichedForm);
      setAiFieldStates(applied.fieldStates);
      setAiTipoDocumento(applied.tipoDocumento);
      setAiVerbasDeferidas(applied.verbasDeferidas);
      setAiVerbasIndeferidas(applied.verbasIndeferidas);
      setAiAlertasLequeB(applied.alertasLequeB);
      if (applied.alertasLequeB.some((a) => /adicional noturno/i.test(a))) {
        setShowNightAssistant(true);
      }
      setSeguroDuplicidadeConfirmada(false);
      setAiResumo(applied.resumoDocumento);
      setAiConflicts(applied.conflitosDetectados);
      setAuditLog(data.auditLog as ExtractionAuditLog);
      setShowPasteBox(false);
      setPastedText('');
    } catch (err: unknown) {
      setExtractError(err instanceof Error ? err.message : 'Erro ao processar arquivo.');
    } finally {
      setExtracting(false);
    }
  };

  const handleClearAi = () => {
    if (baselineBeforeAi) {
      const restored = clearAiAutofill(baselineBeforeAi);
      setForm(restored.nextForm);
      setAiFieldStates(restored.fieldStates);
    } else {
      setAiFieldStates({});
    }
    setBaselineBeforeAi(null);
    setAiTipoDocumento(null);
    setAiVerbasDeferidas([]);
    setAiVerbasIndeferidas([]);
    setAiAlertasLequeB([]);
    setAiResumo(null);
    setAiConflicts([]);
    setAuditLog(null);
  };

  const updateObrigacaoFazer = <K extends keyof ObrigacoesFazerAlvara>(
    key: K,
    nextVal: ObrigacoesFazerAlvara[K]
  ) => {
    const prevVal = form.indenizacoesMultas.obrigacoesFazerAlvara[key];
    setForm((prev) => ({
      ...prev,
      indenizacoesMultas: {
        ...prev.indenizacoesMultas,
        obrigacoesFazerAlvara: {
          ...prev.indenizacoesMultas.obrigacoesFazerAlvara,
          [key]: nextVal,
        },
      },
    }));

    const fieldPath = `indenizacoesMultas.obrigacoesFazerAlvara.${String(key)}`;
    if (auditLog || aiFieldStates[fieldPath]) {
      const tracked = recordManualFieldOverride({
        fieldStates: aiFieldStates,
        auditLog,
        fieldPath,
        previousValue: prevVal,
        newValue: nextVal,
      });
      setAiFieldStates(tracked.fieldStates);
      setAuditLog(tracked.auditLog);
    }
  };

  const toggleLinhaIncontroversa467 = (lineId: string) => {
    const current = form.indenizacoesMultas.linhasIncontroversasArt467;
    const next = current.includes(lineId)
      ? current.filter((id) => id !== lineId)
      : [...current, lineId];
    updateField('indenizacoesMultas', 'linhasIncontroversasArt467', next);
  };

  // Leque C — Gestão de competências (Diferenças e Abatimentos)
  const handleAddCompetencia = () => {
    const defaultComp = form.contratoRescisao.dataDemissao.slice(0, 7) || '2026-01';
    const nextItem: CompetenciaDiferenca = {
      id: `comp-${Date.now()}`,
      competencia: defaultComp,
      descricao: 'Diferença salarial / verba mensal',
      valorDevido: 0,
      valorAbatido: 0,
      incideFgts: true,
    };
    updateField('diferencasAbatimentos', 'itens', [...form.diferencasAbatimentos.itens, nextItem]);
  };

  const handleUpdateCompetencia = (id: string, patch: Partial<CompetenciaDiferenca>) => {
    const nextList = form.diferencasAbatimentos.itens.map((it) =>
      it.id === id ? { ...it, ...patch } : it
    );
    updateField('diferencasAbatimentos', 'itens', nextList);
  };

  const handleRemoveCompetencia = (id: string) => {
    updateField(
      'diferencasAbatimentos',
      'itens',
      form.diferencasAbatimentos.itens.filter((it) => it.id !== id)
    );
  };

  const triggerPjeIframePrint = (html: string) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      window.print();
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 250);
  };

  // Exportação protegida por revisão de campos críticos
  const executeExport = (action: 'copy' | 'print') => {
    if (action === 'copy') {
      const text = formatLiquidationForPetition(form, result, auditLog);
      navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } else {
      const html = buildPjeCalcPrintableHtml(form, result, auditLog);
      setPjePreviewHtml(html);
    }
    setPendingExportAction(null);
  };

  const toggleLinhaBaseFgts = (lineId: string) => {
    const current = form.liquidacaoHonorarios.linhasBaseFgtsRescisorio;
    const next = current.includes(lineId)
      ? current.filter((id) => id !== lineId)
      : [...current, lineId];
    updateField('liquidacaoHonorarios', 'linhasBaseFgtsRescisorio', next);
  };

  const applyNoturnoEstimativa = (horasDia: number, diasMes: number) => {
    const totalHoras = Math.round(horasDia * diasMes * 10) / 10;
    const label = `${horasDia}h/dia × ${diasMes}d`;
    const prevHoras = form.jornadaAdicionais.adicionalNoturnoHorasMensais;

    setForm((prev) => ({
      ...prev,
      jornadaAdicionais: {
        ...prev.jornadaAdicionais,
        incluirVerbasMerito: true,
        adicionalNoturnoModo: 'override_manual',
        adicionalNoturnoHorasMensais: totalHoras,
        adicionalNoturnoEstimativaAtiva: true,
        adicionalNoturnoEstimativaLabel: label,
      },
    }));

    const fieldPath = 'jornadaAdicionais.adicionalNoturnoHorasMensais';
    if (auditLog || aiFieldStates[fieldPath]) {
      const tracked = recordManualFieldOverride({
        fieldStates: aiFieldStates,
        auditLog,
        fieldPath,
        previousValue: prevHoras,
        newValue: `${totalHoras}h (Estimativa: ${label})`,
      });
      setAiFieldStates(tracked.fieldStates);
      setAuditLog(tracked.auditLog);
    }
    setAiAlertasLequeB((prev) => prev.filter((msg) => !/adicional noturno/i.test(msg)));
  };

  const clearNoturnoEstimativa = () => {
    setForm((prev) => ({
      ...prev,
      jornadaAdicionais: {
        ...prev.jornadaAdicionais,
        adicionalNoturnoEstimativaAtiva: false,
        adicionalNoturnoEstimativaLabel: '',
      },
    }));
  };

  const handleSwitchNightMode = (mode: AdicionalNoturnoModo) => {
    const prevMode = form.jornadaAdicionais.adicionalNoturnoModo;
    setForm((prev) => ({
      ...prev,
      jornadaAdicionais: {
        ...prev.jornadaAdicionais,
        incluirVerbasMerito: true,
        adicionalNoturnoModo: mode,
        adicionalNoturnoHorasMensais:
          mode === 'media_competencia'
            ? nightCompetencePreview.mediaHorasRelogioPorCompetencia
            : prev.jornadaAdicionais.adicionalNoturnoHorasMensais ||
              nightCompetencePreview.mediaHorasRelogioPorCompetencia,
        aplicarHoraNoturnaReduzida:
          mode === 'media_competencia' ? true : prev.jornadaAdicionais.aplicarHoraNoturnaReduzida,
        adicionalNoturnoEstimativaAtiva: mode === 'media_competencia',
        adicionalNoturnoEstimativaLabel:
          mode === 'media_competencia' ? 'Estimativa assistida por competência' : '',
      },
    }));

    if (auditLog || aiFieldStates['jornadaAdicionais.adicionalNoturnoModo']) {
      const tracked = recordManualFieldOverride({
        fieldStates: aiFieldStates,
        auditLog,
        fieldPath: 'jornadaAdicionais.adicionalNoturnoModo',
        previousValue: prevMode,
        newValue: mode,
      });
      setAiFieldStates(tracked.fieldStates);
      setAuditLog(tracked.auditLog);
    }

    if (mode === 'media_competencia') {
      setShowNightAssistant(true);
      setAiAlertasLequeB((prev) => prev.filter((msg) => !/adicional noturno/i.test(msg)));
    }
  };

  const handleAddExcludedNightDate = () => {
    const clean = newExcludedDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return;
    const current = form.jornadaAdicionais.adicionalNoturnoDatasExcluidas || [];
    if (current.includes(clean)) {
      setNewExcludedDate('');
      return;
    }
    const next = [...current, clean].sort();
    updateField('jornadaAdicionais', 'adicionalNoturnoDatasExcluidas', next);
    setNewExcludedDate('');
  };

  const handleRemoveExcludedNightDate = (dateIso: string) => {
    const current = form.jornadaAdicionais.adicionalNoturnoDatasExcluidas || [];
    updateField(
      'jornadaAdicionais',
      'adicionalNoturnoDatasExcluidas',
      current.filter((d) => d !== dateIso)
    );
  };

  const applyAssistedNoturno = () => {
    handleSwitchNightMode('media_competencia');
  };

  const applyRegimeAtualizacao = (regime: RegimeAtualizacaoClt) => {
    setForm((prev) => {
      if (regime === 'adc58_stf') {
        return {
          ...prev,
          liquidacaoHonorarios: {
            ...prev.liquidacaoHonorarios,
            regimeAtualizacao: 'adc58_stf',
            indiceCorrecao: 'SELIC',
            jurosMoraMensalPct: 0,
            mesesJurosMora: 0,
          },
        };
      }
      if (regime === 'clt_classico') {
        return {
          ...prev,
          liquidacaoHonorarios: {
            ...prev.liquidacaoHonorarios,
            regimeAtualizacao: 'clt_classico',
            indiceCorrecao: 'IPCA-E',
            jurosMoraMensalPct: 1,
            mesesJurosMora: Math.max(1, mesesAteLiquidacao),
          },
        };
      }
      return {
        ...prev,
        liquidacaoHonorarios: {
          ...prev.liquidacaoHonorarios,
          regimeAtualizacao: 'manual',
          indiceCorrecao: 'MANUAL',
        },
      };
    });
  };

  const applyEstimatedRegimeCorrection = () => {
    const meses = Math.max(1, mesesAteLiquidacao);
    const taxaMensalRef =
      form.liquidacaoHonorarios.regimeAtualizacao === 'adc58_stf' ? 0.85 : 0.45;
    const estimadoPct = Math.round(meses * taxaMensalRef * 100) / 100;
    updateField('liquidacaoHonorarios', 'correcaoAcumuladaPct', estimadoPct);
  };

  const handleRequestExport = (action: 'copy' | 'print') => {
    const duplicidadeBloqueante =
      result.seguroDesempregoDuplicado && !seguroDuplicidadeConfirmada;
    if (pendingCriticalFields.length > 0 || result.semAtualizacaoMonetaria || duplicidadeBloqueante) {
      setPendingExportAction(action);
      return;
    }
    executeExport(action);
  };

  const fgtsRescisorioTooltipText = useMemo(
    () => formatBaseAuditTooltip('Base FGTS Rescisório (8%) — Linhas Somadas:', result.baseFgtsRescisorioAudit),
    [result.baseFgtsRescisorioAudit]
  );

  const multa467TooltipText = useMemo(
    () => formatBaseAuditTooltip('Base Multa Art. 467 (50%) — Linhas Somadas:', result.baseMulta467Audit),
    [result.baseMulta467Audit]
  );

  const honorariosTooltipText = useMemo(
    () =>
      formatBaseAuditTooltip(
        `Base Honorários Sucumbenciais (${form.liquidacaoHonorarios.honorariosSucumbenciaPct}%) — Linhas Somadas:`,
        result.baseHonorariosAudit
      ),
    [result.baseHonorariosAudit, form.liquidacaoHonorarios.honorariosSucumbenciaPct]
  );

  const visibleLines = useMemo(() => {
    if (groupFilter === 'todos') return result.linhas;
    return result.linhas.filter((l) => l.grupo === groupFilter);
  }, [result.linhas, groupFilter]);

  return (
    <div className="space-y-5">
      {/* ==================== 1. PIPELINE PDF -> AUTOFILL (GEMINI + AUDITORIA) ==================== */}
      <div className="no-print rounded-2xl p-4 border border-[#b8975a]/40 bg-gradient-to-r from-[#b8975a]/10 via-white to-white dark:from-[#b8975a]/15 dark:via-[#1a1a1a] dark:to-[#1a1a1a] space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-slate-900 dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] flex items-center justify-center shrink-0">
              {extracting ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Sparkles className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Autopreenchimento CLT via PDF (Sentença, Acórdão, TRCT ou Planilha)
                </span>
                <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-900 text-[#e2c690]">
                  Zod + Gemini + Auditoria SHA-256
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Preenche os 5 leques com nível de confiança e citação do trecho. Campos ausentes no PDF nunca são inventados — ficam marcados para revisão manual.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleRunPdfExtraction({ file: f });
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={extracting}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#b8975a] dark:hover:bg-[#e2c690] text-[#e2c690] dark:text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{extracting ? 'Extraindo com IA...' : 'Subir PDF / DOCX / Foto'}</span>
            </button>
            <button
              type="button"
              disabled={extracting}
              onClick={() => setShowPasteBox((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-xs font-semibold cursor-pointer"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>Colar Texto</span>
            </button>
          </div>
        </div>

        {showPasteBox && (
          <div className="pt-2 border-t border-[#b8975a]/25 space-y-2">
            <textarea
              rows={4}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Cole aqui o dispositivo da sentença/acórdão trabalhista ou dados do TRCT..."
              className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="px-3 py-1.5 text-xs text-slate-500 cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                disabled={extracting || !pastedText.trim()}
                onClick={() => handleRunPdfExtraction({ rawText: pastedText })}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#b8975a] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Extrair para os 5 Leques</span>
              </button>
            </div>
          </div>
        )}

        {extractError && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 flex items-start justify-between gap-2 text-xs text-red-700 dark:text-red-300">
            <span className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{extractError}</span>
            </span>
            <button type="button" onClick={() => setExtractError('')} className="cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Barra de Revisão e Governança da Extração IA */}
        {auditLog && (
          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-slate-900 dark:text-white">
                  Extração IA ({auditLog.modelUsed})
                </span>
                {aiTipoDocumento && (
                  <span className="px-2 py-0.5 rounded-full bg-slate-900 text-[#e2c690] text-[10px] font-bold">
                    {TIPO_DOCUMENTO_LABELS[aiTipoDocumento]}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                  {aiSummaryCounts.total} campo(s) mapeado(s)
                </span>
                {pendingCriticalFields.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                    ⚠ {pendingCriticalFields.length} crítico(s) pendente(s) de revisão
                  </span>
                )}
                {auditLog.manualOverrides.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                    {auditLog.manualOverrides.length} ajuste(s) manual(is)
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAiFieldStates((prev) => acceptAllAiFields(prev))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>Aceitar tudo</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearAi}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-red-500/15 hover:text-red-600 text-slate-700 dark:text-slate-300 text-[11px] font-semibold cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Limpar IA</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAuditModal(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-[#e2c690] text-[11px] font-semibold cursor-pointer"
                >
                  <FileSearch className="h-3.5 w-3.5" />
                  <span>Auditoria</span>
                </button>
              </div>
            </div>

            {aiResumo && (
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <strong>Resumo técnico:</strong> {aiResumo}
              </p>
            )}
            {(aiVerbasDeferidas.length > 0 || aiVerbasIndeferidas.length > 0) && (
              <div className="flex flex-wrap gap-2 text-[10px]">
                {aiVerbasDeferidas.length > 0 && (
                  <span className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300">
                    <strong>Deferidas:</strong> {aiVerbasDeferidas.join(', ')}
                  </span>
                )}
                {aiVerbasIndeferidas.length > 0 && (
                  <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                    <strong>Indeferidas (excluídas):</strong> {aiVerbasIndeferidas.join(', ')}
                  </span>
                )}
              </div>
            )}
            {aiConflicts.length > 0 && (
              <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-[11px] text-red-700 dark:text-red-300">
                <strong>Conflitos detectados no PDF:</strong> {aiConflicts.join(' • ')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ==================== 1B. DADOS PROCESSUAIS DO CÁLCULO (PADRÃO PJe-CALC + DIRETÓRIO DE CLIENTES) ==================== */}
      <div className="no-print bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <Scale className="h-4 w-4 text-[#b8975a]" />
            <h2 className="text-xs sm:text-sm font-serif font-bold text-slate-900 dark:text-white">
              Dados Processuais do Cálculo (Cabeçalho PJe-Calc &amp; Vínculo com Pasta do Cliente)
            </h2>
            {form.dadosProcessuais.linkedFolderId && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                <FolderCheck className="h-3 w-3" />
                <span>Pasta vinculada</span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowDadosProcessuais((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <span>{showDadosProcessuais ? 'Recolher' : 'Expandir'}</span>
            {showDadosProcessuais ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {showDadosProcessuais && (
          <div className="p-4 space-y-3.5">
            {/* Seletor unificado: reconhece clientes já cadastrados em qualquer aba */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800">
              <div className="lg:col-span-7">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Vincular Cliente já cadastrado no T&amp;S ADV BOX ({clientDirectory.length} disponível(is))
                </label>
                <select
                  value={selectedClientKey}
                  onChange={(e) => {
                    const key = e.target.value;
                    if (!key) {
                      setSelectedClientKey('');
                      setSelectedLawsuitId('');
                      return;
                    }
                    const found = clientDirectory.find((c) => c.key === key);
                    if (found) applyClientAndLawsuitToForm(found, found.lawsuits[0] || null);
                  }}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                >
                  <option value="">— Selecionar cliente cadastrado (ou preencher via PDF / manual) —</option>
                  {clientDirectory.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.fullName}
                      {c.lawsuits.length > 0 ? ` • ${c.lawsuits.length} processo(s)` : ''}
                      {c.folderId ? ' • Pasta ativa' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-5">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Processo Ativo Vinculado
                </label>
                <select
                  disabled={!selectedClientRecord || selectedClientRecord.lawsuits.length === 0}
                  value={selectedLawsuitId}
                  onChange={(e) => {
                    if (!selectedClientRecord) return;
                    const ls =
                      selectedClientRecord.lawsuits.find((l) => l.id === e.target.value) || null;
                    applyClientAndLawsuitToForm(selectedClientRecord, ls);
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 disabled:opacity-50"
                >
                  {!selectedClientRecord || selectedClientRecord.lawsuits.length === 0 ? (
                    <option value="">Nenhum processo ativo vinculado</option>
                  ) : (
                    selectedClientRecord.lawsuits.map((ls) => (
                      <option key={ls.id} value={ls.id}>
                        {ls.process_number} {ls.court ? `(${ls.court})` : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {autoMatchedClientBanner && (
                <div className="lg:col-span-12 flex items-center gap-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 px-3 py-1.5 rounded-lg">
                  <UserCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>{autoMatchedClientBanner}</span>
                </div>
              )}
            </div>

            {/* 7 Campos Processuais Obrigatórios */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Reclamante
                </label>
                <input
                  type="text"
                  value={form.dadosProcessuais.reclamante}
                  onChange={(e) => updateField('dadosProcessuais', 'reclamante', e.target.value)}
                  placeholder="Nome completo do Reclamante"
                  className={`w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('dadosProcessuais.reclamante')}`}
                />
                <AiFieldMetaBadge
                  state={aiFieldStates['dadosProcessuais.reclamante']}
                  onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Reclamada
                </label>
                <input
                  type="text"
                  value={form.dadosProcessuais.reclamada}
                  onChange={(e) => updateField('dadosProcessuais', 'reclamada', e.target.value)}
                  placeholder="Razão Social / Nome da Reclamada"
                  className={`w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('dadosProcessuais.reclamada')}`}
                />
                <AiFieldMetaBadge
                  state={aiFieldStates['dadosProcessuais.reclamada']}
                  onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Número do Processo (CNJ)
                </label>
                <input
                  type="text"
                  value={form.dadosProcessuais.numeroProcesso}
                  onChange={(e) => updateField('dadosProcessuais', 'numeroProcesso', e.target.value)}
                  placeholder="0000000-00.2025.5.15.0001"
                  className={`w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('dadosProcessuais.numeroProcesso')}`}
                />
                <AiFieldMetaBadge
                  state={aiFieldStates['dadosProcessuais.numeroProcesso']}
                  onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <label className="block text-[10px] font-bold uppercase text-slate-500">
                    Valor da Causa (R$)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      updateField(
                        'dadosProcessuais',
                        'valorCausa',
                        Math.round(result.totalGeralLiquidadoCents) / 100
                      )
                    }
                    className="text-[9px] font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                  >
                    = Total Liquidado
                  </button>
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.dadosProcessuais.valorCausa ?? ''}
                  onChange={(e) =>
                    updateField(
                      'dadosProcessuais',
                      'valorCausa',
                      e.target.value.trim() === '' ? null : parseMoneyInput(e.target.value)
                    )
                  }
                  placeholder={formatCentsBRL(result.totalGeralLiquidadoCents)}
                  className={`w-full px-3 py-2 text-xs font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('dadosProcessuais.valorCausa')}`}
                />
                <AiFieldMetaBadge
                  state={aiFieldStates['dadosProcessuais.valorCausa']}
                  onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Comarca
                </label>
                <input
                  type="text"
                  value={form.dadosProcessuais.comarca}
                  onChange={(e) => updateField('dadosProcessuais', 'comarca', e.target.value)}
                  placeholder="Ex: Sorocaba/SP — TRT 15ª Região"
                  className={`w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('dadosProcessuais.comarca')}`}
                />
                <AiFieldMetaBadge
                  state={aiFieldStates['dadosProcessuais.comarca']}
                  onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Vara do Trabalho
                </label>
                <input
                  type="text"
                  value={form.dadosProcessuais.vara}
                  onChange={(e) => updateField('dadosProcessuais', 'vara', e.target.value)}
                  placeholder="Ex: 3ª Vara do Trabalho de Sorocaba"
                  className={`w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('dadosProcessuais.vara')}`}
                />
                <AiFieldMetaBadge
                  state={aiFieldStates['dadosProcessuais.vara']}
                  onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Nome dos Advogados
                </label>
                <input
                  type="text"
                  value={form.dadosProcessuais.advogados}
                  onChange={(e) => updateField('dadosProcessuais', 'advogados', e.target.value)}
                  placeholder="Ex: ANTONIO WASHINGTON DE SOUZA TORRES (OAB/SP 432.030) e MARCIO AUGUSTO FERREIRA DA SILVA (OAB/SP 385.787)"
                  className={`w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('dadosProcessuais.advogados')}`}
                />
                <AiFieldMetaBadge
                  state={aiFieldStates['dadosProcessuais.advogados']}
                  onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {saveFeedback && (
        <div className="no-print p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <FolderCheck className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{saveFeedback}</span>
          </span>
          <button type="button" onClick={() => setSaveFeedback(null)} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ==================== 2. BARRA DE AÇÕES + 5 BLOCOS TOTAIS ==================== */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">
          Motor determinístico em <strong>centavos inteiros</strong> • Base rescisória:{' '}
          <strong className="text-slate-700 dark:text-slate-200">
            {formatCentsBRL(result.remuneracaoBaseRescisoriaCents)}
          </strong>{' '}
          • Vínculo: {result.anosCompletos}a ({result.mesesContratoEstimados} comp.) • Aviso:{' '}
          {result.diasAvisoPrevio}d (projeção até {formatIsoBr(result.dataFinalProjetada)})
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const fresh = buildDefaultTrabalhistaForm();
              fresh.dadosProcessuais.advogados = defaultOfficeLawyers;
              setForm(fresh);
              setSelectedClientKey('');
              setSelectedLawsuitId('');
              setCurrentSavedCalcId(null);
              setAutoMatchedClientBanner(null);
              setAiFieldStates({});
              setBaselineBeforeAi(null);
              setAiTipoDocumento(null);
              setAiVerbasDeferidas([]);
              setAiVerbasIndeferidas([]);
              setAiAlertasLequeB([]);
              setAuditLog(null);
              setAiResumo(null);
              setAiConflicts([]);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Novo Cálculo</span>
          </button>
          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Histórico ({savedHistory.length})</span>
          </button>
          <button
            type="button"
            disabled={savingToFolder}
            onClick={handleSaveToClientFolder}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer disabled:opacity-60"
          >
            {savingToFolder ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>{savingToFolder ? 'Salvando...' : 'Salvar na Pasta'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleRequestExport('copy')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Memória Copiada!' : 'Copiar p/ Peça'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleRequestExport('print')}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-sm cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir / PDF (PJe-Calc)</span>
          </button>
        </div>
      </div>

      {/* 5 Blocos Totais Obrigatórios */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-3.5 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            1. Verbas Rescisórias (Bruto)
          </span>
          <span className="block text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {formatCentsBRL(result.verbasRescisoriasBrutoCents)}
          </span>
          <span className="text-[10px] text-slate-400 block truncate" title={`${result.baseCompostaDescricao} | 13º: ${result.avos13Detalhe}`}>
            Base: {formatCentsBRL(result.remuneracaoBaseRescisoriaCents)} • 13º: {result.avos13}/12 • Férias: {result.avosFeriasProporcionais}/12
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-3.5 border-t-4 border-t-amber-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            2. FGTS &amp; Multas CLT
          </span>
          <span className="block text-xl font-bold text-amber-600 dark:text-amber-400 mt-1">
            {formatCentsBRL(result.fgtsEMultasCents)}
          </span>
          <span className="text-[10px] text-slate-400">FGTS 8%, Multa 40%/20%, 477/467</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-3.5 border-t-4 border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            3. Mérito / Reclamação
          </span>
          <span className="block text-xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {formatCentsBRL(result.verbasMeritoReclamacaoCents)}
          </span>
          <span className="text-[10px] text-slate-400">HE, adicionais, diferenças e danos</span>
        </div>

        <div
          className="bg-white dark:bg-[#1a1a1a] rounded-xl p-3.5 border-t-4 border-t-sky-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm"
          title={honorariosTooltipText}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              4. Encargos &amp; Honorários
            </span>
            <span
              className="inline-flex items-center text-sky-600 dark:text-sky-400 cursor-help"
              title={honorariosTooltipText}
            >
              <Info className="h-3.5 w-3.5" />
            </span>
          </div>
          <span className="block text-xl font-bold text-sky-600 dark:text-sky-400 mt-1">
            {formatCentsBRL(result.honorariosSucumbenciaCents)}
          </span>
          <span className="text-[10px] text-slate-400 block truncate" title={honorariosTooltipText}>
            {form.liquidacaoHonorarios.honorariosSucumbenciaPct}% s/ {formatCentsBRL(result.honorariosBaseComputavelCents)} • Enc.: {formatCentsBRL(result.encargosTotaisCents)}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-3.5 border-t-4 border-t-slate-900 dark:border-t-white border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            5. Total Geral Liquidado
          </span>
          <span className="block text-xl font-bold text-slate-900 dark:text-white mt-1">
            {formatCentsBRL(result.totalGeralLiquidadoCents)}
          </span>
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
            Líquido reclamante: {formatCentsBRL(result.creditoLiquidoReclamanteCents)}
          </span>
        </div>
      </div>

      {/* ==================== 3. FORMULÁRIO EM 5 LEQUES + MEMÓRIA AUDITÁVEL ==================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Esquerda: 5 Leques */}
        <div className="xl:col-span-5 bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          {/* Navegação dos 5 Leques */}
          <div className="no-print grid grid-cols-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
            {LEQUES.map((lq) => {
              const Icon = lq.icon;
              const active = activeLeque === lq.id;
              const pendingCount = pendingBySection[lq.sectionKey] || 0;
              return (
                <button
                  key={lq.id}
                  type="button"
                  onClick={() => setActiveLeque(lq.id)}
                  className={`relative px-2 py-2.5 text-center transition-colors cursor-pointer border-b-2 ${
                    active
                      ? 'border-[#b8975a] bg-white dark:bg-[#1a1a1a] text-slate-900 dark:text-white font-bold'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 mx-auto mb-1 text-[#b8975a]" />
                  <span className="block text-[10px] truncate">{lq.short}</span>
                  {pendingCount > 0 && (
                    <span className="absolute top-1 right-1 h-4 min-w-[16px] px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center">
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="p-5 space-y-4">
            {/* ---------- LEQUE A: CONTRATO E RESCISÃO ---------- */}
            {activeLeque === 'A' && (
              <div className="space-y-3.5">
                <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                  Leque A — Contrato e Rescisão
                </h2>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Referência / Identificação (opcional)
                  </label>
                  <input
                    type="text"
                    value={form.contratoRescisao.identificacao}
                    onChange={(e) => updateField('contratoRescisao', 'identificacao', e.target.value)}
                    placeholder="Ex: Reclamante x Reclamada (livre, sem vínculo obrigatório)"
                    className={`w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('contratoRescisao.identificacao')}`}
                  />
                  <AiFieldMetaBadge
                    state={aiFieldStates['contratoRescisao.identificacao']}
                    onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Motivo do Desligamento
                  </label>
                  <select
                    value={form.contratoRescisao.motivoDesligamento}
                    onChange={(e) =>
                      updateField(
                        'contratoRescisao',
                        'motivoDesligamento',
                        e.target.value as MotivoDesligamento
                      )
                    }
                    className={`w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('contratoRescisao.motivoDesligamento')}`}
                  >
                    {Object.entries(MOTIVO_DESLIGAMENTO_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                  <AiFieldMetaBadge
                    state={aiFieldStates['contratoRescisao.motivoDesligamento']}
                    onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Data de Admissão
                    </label>
                    <input
                      type="date"
                      value={form.contratoRescisao.dataAdmissao}
                      onChange={(e) => updateField('contratoRescisao', 'dataAdmissao', e.target.value)}
                      className={`w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('contratoRescisao.dataAdmissao')}`}
                    />
                    <AiFieldMetaBadge
                      state={aiFieldStates['contratoRescisao.dataAdmissao']}
                      onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Data de Demissão
                    </label>
                    <input
                      type="date"
                      value={form.contratoRescisao.dataDemissao}
                      onChange={(e) => updateField('contratoRescisao', 'dataDemissao', e.target.value)}
                      className={`w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('contratoRescisao.dataDemissao')}`}
                    />
                    <AiFieldMetaBadge
                      state={aiFieldStates['contratoRescisao.dataDemissao']}
                      onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="block text-[10px] font-bold uppercase text-slate-500">
                        {form.contratoRescisao.salarioUnidade === 'diario'
                          ? 'Salário Diário (R$/dia)'
                          : 'Salário-Base (R$/mês)'}
                      </label>
                      <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-[9px] font-bold">
                        <button
                          type="button"
                          onClick={() => {
                            updateField('contratoRescisao', 'salarioUnidade', 'mensal');
                            updateField('contratoRescisao', 'salarioDiarioInformado', null);
                          }}
                          className={`px-1.5 py-0.5 cursor-pointer ${
                            form.contratoRescisao.salarioUnidade === 'mensal'
                              ? 'bg-slate-900 text-[#e2c690]'
                              : 'bg-white dark:bg-slate-900 text-slate-500'
                          }`}
                        >
                          Mês
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const daily =
                              form.contratoRescisao.salarioDiarioInformado ??
                              Math.round((form.contratoRescisao.salarioBase / 30) * 100) / 100;
                            setForm((prev) => ({
                              ...prev,
                              contratoRescisao: {
                                ...prev.contratoRescisao,
                                salarioUnidade: 'diario',
                                salarioDiarioInformado: daily,
                                salarioBase: Math.round(daily * 30 * 100) / 100,
                              },
                            }));
                          }}
                          className={`px-1.5 py-0.5 cursor-pointer ${
                            form.contratoRescisao.salarioUnidade === 'diario'
                              ? 'bg-slate-900 text-[#e2c690]'
                              : 'bg-white dark:bg-slate-900 text-slate-500'
                          }`}
                        >
                          Dia ×30
                        </button>
                      </div>
                    </div>
                    {form.contratoRescisao.salarioUnidade === 'diario' ? (
                      <>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={form.contratoRescisao.salarioDiarioInformado ?? 0}
                          onChange={(e) => {
                            const daily = parseMoneyInput(e.target.value);
                            const monthly = Math.round(daily * 30 * 100) / 100;
                            setForm((prev) => ({
                              ...prev,
                              contratoRescisao: {
                                ...prev.contratoRescisao,
                                salarioUnidade: 'diario',
                                salarioDiarioInformado: daily,
                                salarioBase: monthly,
                              },
                            }));
                            const fieldPath = 'contratoRescisao.salarioBase';
                            if (auditLog || aiFieldStates[fieldPath]) {
                              const tracked = recordManualFieldOverride({
                                fieldStates: aiFieldStates,
                                auditLog,
                                fieldPath,
                                previousValue: form.contratoRescisao.salarioBase,
                                newValue: monthly,
                              });
                              setAiFieldStates(tracked.fieldStates);
                              setAuditLog(tracked.auditLog);
                            }
                          }}
                          className={`w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('contratoRescisao.salarioBase')}`}
                        />
                        <span className="block text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold mt-1">
                          Base mensal (×30): {formatCentsBRL(result.salarioMensalReferenciaCents)}
                        </span>
                      </>
                    ) : (
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.contratoRescisao.salarioBase}
                        onChange={(e) =>
                          updateField('contratoRescisao', 'salarioBase', parseMoneyInput(e.target.value))
                        }
                        className={`w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('contratoRescisao.salarioBase')}`}
                      />
                    )}
                    <AiFieldMetaBadge
                      state={aiFieldStates['contratoRescisao.salarioBase']}
                      onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Saldo FGTS (opcional R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.contratoRescisao.saldoFgtsInformado ?? ''}
                      onChange={(e) =>
                        updateField(
                          'contratoRescisao',
                          'saldoFgtsInformado',
                          e.target.value.trim() === '' ? null : parseMoneyInput(e.target.value)
                        )
                      }
                      placeholder="Automático (8%/mês)"
                      className={`w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border outline-none ${getInputRingClass('contratoRescisao.saldoFgtsInformado')}`}
                    />
                    <AiFieldMetaBadge
                      state={aiFieldStates['contratoRescisao.saldoFgtsInformado']}
                      onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Férias Vencidas (períodos + 1/3)
                  </label>
                  <select
                    value={form.contratoRescisao.feriasVencidasPeriodos}
                    onChange={(e) =>
                      updateField('contratoRescisao', 'feriasVencidasPeriodos', Number(e.target.value))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value={0}>Nenhuma vencida</option>
                    <option value={1}>1 período vencido (+1/3)</option>
                    <option value={2}>2 períodos vencidos (+1/3)</option>
                    <option value={3}>3 períodos vencidos (+1/3)</option>
                  </select>
                </div>

                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.contratoRescisao.avisoPrevioIndenizado}
                      onChange={(e) =>
                        updateField('contratoRescisao', 'avisoPrevioIndenizado', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>
                      Aviso prévio <strong>indenizado</strong> ({result.diasAvisoPrevio} dias — Lei 12.506/11)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-xs cursor-pointer pl-6 text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.contratoRescisao.projetarAvisoPrevio}
                      onChange={(e) =>
                        updateField('contratoRescisao', 'projetarAvisoPrevio', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Projetar aviso prévio no 13º e férias proporcionais (OJ 82 SDI-1)</span>
                  </label>

                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1">
                    <label className="flex items-start gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.contratoRescisao.decimoTerceiroAnosAnterioresQuitado}
                        onChange={(e) =>
                          updateField(
                            'contratoRescisao',
                            'decimoTerceiroAnosAnterioresQuitado',
                            e.target.checked
                          )
                        }
                        className="accent-[#b8975a] h-4 w-4 mt-0.5"
                      />
                      <span>
                        <strong>13º ano(s) anterior(es) já quitado(s)?</strong>
                        <span className="block text-[10px] text-slate-500">
                          Desmarque em vínculo sem CTPS ou quando o 13º anterior não foi pago. Apurado:{' '}
                          <strong>{result.avos13Detalhe}</strong>.
                        </span>
                      </span>
                    </label>
                    <AiFieldMetaBadge
                      state={aiFieldStates['contratoRescisao.decimoTerceiroAnosAnterioresQuitado']}
                      onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ---------- LEQUE B: JORNADA E ADICIONAIS ---------- */}
            {activeLeque === 'B' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                    Leque B — Jornada e Adicionais
                  </h2>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.jornadaAdicionais.incluirVerbasMerito}
                      onChange={(e) =>
                        updateField('jornadaAdicionais', 'incluirVerbasMerito', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Ativar</span>
                  </label>
                </div>

                {aiAlertasLequeB.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-1 text-[11px] text-amber-900 dark:text-amber-200">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>Verbas deferidas com quantidade zerada (revisão obrigatória)</span>
                    </div>
                    {aiAlertasLequeB.map((alerta, idx) => (
                      <p key={idx} className="leading-snug">
                        • {alerta}
                      </p>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Meses de Apuração (máx. 60)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      value={form.jornadaAdicionais.mesesApuracao}
                      onChange={(e) =>
                        updateField(
                          'jornadaAdicionais',
                          'mesesApuracao',
                          Math.max(1, Math.min(60, parseInt(e.target.value, 10) || 1))
                        )
                      }
                      className={`w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border ${getInputRingClass('jornadaAdicionais.mesesApuracao')}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Divisor Mensal
                    </label>
                    <select
                      value={form.jornadaAdicionais.divisorMensal}
                      onChange={(e) =>
                        updateField(
                          'jornadaAdicionais',
                          'divisorMensal',
                          Number(e.target.value) as DivisorMensal
                        )
                      }
                      className={`w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border ${getInputRingClass('jornadaAdicionais.divisorMensal')}`}
                    >
                      <option value={220}>220h (44h/sem)</option>
                      <option value={200}>200h (40h/sem)</option>
                      <option value={180}>180h (36h/sem)</option>
                      <option value={150}>150h (30h/sem)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Horas Extras 50% (h/mês)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.jornadaAdicionais.horasExtras50Mensais}
                      onChange={(e) =>
                        updateField(
                          'jornadaAdicionais',
                          'horasExtras50Mensais',
                          parseMoneyInput(e.target.value)
                        )
                      }
                      className={`w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border ${getInputRingClass('jornadaAdicionais.horasExtras50Mensais')}`}
                    />
                    <AiFieldMetaBadge
                      state={aiFieldStates['jornadaAdicionais.horasExtras50Mensais']}
                      onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Horas Extras 100% (h/mês)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.jornadaAdicionais.horasExtras100Mensais}
                      onChange={(e) =>
                        updateField(
                          'jornadaAdicionais',
                          'horasExtras100Mensais',
                          parseMoneyInput(e.target.value)
                        )
                      }
                      className={`w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border ${getInputRingClass('jornadaAdicionais.horasExtras100Mensais')}`}
                    />
                    <AiFieldMetaBadge
                      state={aiFieldStates['jornadaAdicionais.horasExtras100Mensais']}
                      onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                    />
                  </div>
                </div>

                {/* Alternador de Modo de Apuração Noturna (Média automática por competência vs. Override manual) */}
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase text-slate-500">
                      Modo de Apuração Noturna
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                        form.jornadaAdicionais.adicionalNoturnoModo === 'media_competencia'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      }`}
                    >
                      Auditoria:{' '}
                      {form.jornadaAdicionais.adicionalNoturnoModo === 'media_competencia'
                        ? `Média p/ competência (${nightCompetencePreview.totalDatasExcluidasAplicadas} excl.)`
                        : 'Override manual (h/mês)'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => handleSwitchNightMode('media_competencia')}
                      className={`px-2 py-1.5 rounded-lg border cursor-pointer ${
                        form.jornadaAdicionais.adicionalNoturnoModo === 'media_competencia'
                          ? 'bg-slate-900 text-[#e2c690] border-slate-900'
                          : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-700 text-slate-600'
                      }`}
                    >
                      Média automática p/ competência
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchNightMode('override_manual')}
                      className={`px-2 py-1.5 rounded-lg border cursor-pointer ${
                        form.jornadaAdicionais.adicionalNoturnoModo === 'override_manual'
                          ? 'bg-sky-700 text-white border-sky-700'
                          : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-700 text-slate-600'
                      }`}
                    >
                      Override manual (h/mês)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="block text-[10px] font-bold uppercase text-slate-500">
                        {form.jornadaAdicionais.adicionalNoturnoModo === 'media_competencia'
                          ? 'Média Noturna (auto h/mês)'
                          : 'Horas Noturnas (override h/mês)'}
                      </label>
                      {form.jornadaAdicionais.adicionalNoturnoEstimativaAtiva && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 text-[9px] font-bold">
                          <span>Estimativa</span>
                          {form.jornadaAdicionais.adicionalNoturnoModo === 'override_manual' && (
                            <button
                              type="button"
                              onClick={clearNoturnoEstimativa}
                              title="Remover tag de estimativa"
                              className="hover:text-red-600 cursor-pointer"
                            >
                              ×
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      disabled={form.jornadaAdicionais.adicionalNoturnoModo === 'media_competencia'}
                      value={
                        form.jornadaAdicionais.adicionalNoturnoModo === 'media_competencia'
                          ? nightCompetencePreview.mediaHorasRelogioPorCompetencia
                          : form.jornadaAdicionais.adicionalNoturnoHorasMensais
                      }
                      onChange={(e) => {
                        const val = parseMoneyInput(e.target.value);
                        updateField('jornadaAdicionais', 'adicionalNoturnoHorasMensais', val);
                        if (form.jornadaAdicionais.adicionalNoturnoEstimativaAtiva) {
                          clearNoturnoEstimativa();
                        }
                        if (val > 0) {
                          setAiAlertasLequeB((prev) =>
                            prev.filter((msg) => !/adicional noturno/i.test(msg))
                          );
                        }
                      }}
                      className={`w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border disabled:opacity-75 ${getInputRingClass('jornadaAdicionais.adicionalNoturnoHorasMensais')}`}
                    />
                    <div className="flex flex-wrap items-center gap-1 mt-1.5">
                      <span className="text-[9px] text-slate-400 font-semibold">Estimativa rápida:</span>
                      {[
                        { h: 1, d: 22 },
                        { h: 2, d: 22 },
                        { h: 3, d: 22 },
                      ].map((preset) => (
                        <button
                          key={preset.h}
                          type="button"
                          onClick={() => applyNoturnoEstimativa(preset.h, preset.d)}
                          className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[9px] font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
                        >
                          {preset.h}h/d × {preset.d}d
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setShowNightAssistant((v) => !v)}
                        className="px-1.5 py-0.5 rounded bg-slate-900 text-[#e2c690] text-[9px] font-bold cursor-pointer"
                      >
                        {showNightAssistant ? 'Ocultar Assistente' : 'Assistente p/ Competência'}
                      </button>
                    </div>
                    <AiFieldMetaBadge
                      state={aiFieldStates['jornadaAdicionais.adicionalNoturnoHorasMensais']}
                      onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Adicional Noturno (%)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="100"
                      value={form.jornadaAdicionais.adicionalNoturnoPercentual}
                      onChange={(e) =>
                        updateField(
                          'jornadaAdicionais',
                          'adicionalNoturnoPercentual',
                          parseMoneyInput(e.target.value)
                        )
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>

                {/* Assistente de Apuração Noturna por Competência com Datas Excluídas Específicas (YYYY-MM-DD) */}
                {(showNightAssistant ||
                  form.jornadaAdicionais.adicionalNoturnoModo === 'media_competencia') && (
                  <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-amber-900 dark:text-amber-200">
                        Assistente Noturno por Competência (52m30s + Súmula 60 TST)
                      </span>
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900 text-amber-900 dark:text-amber-100">
                        Estimativa assistida
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500">Entrada</label>
                        <input
                          type="time"
                          value={form.jornadaAdicionais.adicionalNoturnoHoraEntrada}
                          onChange={(e) =>
                            updateField('jornadaAdicionais', 'adicionalNoturnoHoraEntrada', e.target.value)
                          }
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500">Saída</label>
                        <input
                          type="time"
                          value={form.jornadaAdicionais.adicionalNoturnoHoraSaida}
                          onChange={(e) =>
                            updateField('jornadaAdicionais', 'adicionalNoturnoHoraSaida', e.target.value)
                          }
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500">Dias/sem</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          max="7"
                          value={form.jornadaAdicionais.adicionalNoturnoDiasSemana}
                          onChange={(e) =>
                            updateField(
                              'jornadaAdicionais',
                              'adicionalNoturnoDiasSemana',
                              Math.max(0.5, Math.min(7, Number(e.target.value) || 5))
                            )
                          }
                          className="w-full px-2 py-1 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500">
                          Período Início (padrão admissão)
                        </label>
                        <input
                          type="month"
                          value={
                            form.jornadaAdicionais.adicionalNoturnoPeriodoInicio ??
                            form.contratoRescisao.dataAdmissao.slice(0, 7)
                          }
                          onChange={(e) =>
                            updateField(
                              'jornadaAdicionais',
                              'adicionalNoturnoPeriodoInicio',
                              e.target.value.trim() ? e.target.value : null
                            )
                          }
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500">
                          Período Fim (padrão demissão)
                        </label>
                        <input
                          type="month"
                          value={
                            form.jornadaAdicionais.adicionalNoturnoPeriodoFim ??
                            form.contratoRescisao.dataDemissao.slice(0, 7)
                          }
                          onChange={(e) =>
                            updateField(
                              'jornadaAdicionais',
                              'adicionalNoturnoPeriodoFim',
                              e.target.value.trim() ? e.target.value : null
                            )
                          }
                          className="w-full px-2 py-1 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.jornadaAdicionais.adicionalNoturnoProrrogacaoSumula60}
                        onChange={(e) =>
                          updateField(
                            'jornadaAdicionais',
                            'adicionalNoturnoProrrogacaoSumula60',
                            e.target.checked
                          )
                        }
                        className="accent-[#b8975a] h-3.5 w-3.5"
                      />
                      <span>Aplicar prorrogação após 05h00 (Súmula 60, II, TST)</span>
                    </label>

                    {/* Datas excluídas específicas (YYYY-MM-DD) vinculadas ao período */}
                    <div className="pt-2 border-t border-amber-200 dark:border-amber-800/60 space-y-1.5">
                      <label className="block text-[10px] font-bold uppercase text-amber-900 dark:text-amber-200">
                        Datas excluídas específicas (YYYY-MM-DD) — desconta apenas na competência da data
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="date"
                          value={newExcludedDate}
                          onChange={(e) => setNewExcludedDate(e.target.value)}
                          className="flex-1 px-2 py-1 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                        />
                        <button
                          type="button"
                          onClick={handleAddExcludedNightDate}
                          disabled={!/^\d{4}-\d{2}-\d{2}$/.test(newExcludedDate)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-[#e2c690] text-[10px] font-bold cursor-pointer disabled:opacity-40"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Excluir data</span>
                        </button>
                      </div>

                      {form.jornadaAdicionais.adicionalNoturnoDatasExcluidas.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {form.jornadaAdicionais.adicionalNoturnoDatasExcluidas.map((d) => {
                            const outOfRange =
                              nightCompetencePreview.datasExcluidasForaPeriodo.includes(d);
                            return (
                              <span
                                key={d}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                                  outOfRange
                                    ? 'bg-red-50 dark:bg-red-950/30 border-red-300 text-red-700 dark:text-red-300'
                                    : 'bg-white dark:bg-[#1a1a1a] border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                                }`}
                                title={
                                  outOfRange
                                    ? 'Data fora do período de apuração selecionado'
                                    : `Desconta 1 dia apenas em ${formatYmBr(d.slice(0, 7))}`
                                }
                              >
                                <span>
                                  {d} ({formatYmBr(d.slice(0, 7))})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveExcludedNightDate(d)}
                                  className="hover:text-red-600 cursor-pointer"
                                >
                                  ×
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {nightCompetencePreview.datasExcluidasForaPeriodo.length > 0 && (
                        <p className="text-[10px] text-red-700 dark:text-red-300 font-semibold">
                          ⚠ Data(s) fora do período de apuração (não descontadas):{' '}
                          {nightCompetencePreview.datasExcluidasForaPeriodo.join(', ')}
                        </p>
                      )}
                    </div>

                    {/* Mini-tabela auditável por competência */}
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-amber-200 dark:border-amber-800/60 bg-white/80 dark:bg-[#1a1a1a]/80">
                      <table className="w-full text-[10px] text-left">
                        <thead className="bg-amber-100/70 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 font-bold">
                          <tr>
                            <th className="px-2 py-1">Comp.</th>
                            <th className="px-2 py-1 text-right">Base</th>
                            <th className="px-2 py-1 text-right">Excl.</th>
                            <th className="px-2 py-1 text-right">Efet.</th>
                            <th className="px-2 py-1 text-right">Horas</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-amber-100 dark:divide-amber-900/40 font-mono">
                          {nightCompetencePreview.competencias.map((row) => (
                            <tr
                              key={row.competencia}
                              className={
                                row.datasExcluidas.length > 0
                                  ? 'bg-amber-100/60 dark:bg-amber-900/30 font-bold'
                                  : ''
                              }
                            >
                              <td className="px-2 py-0.5">{formatYmBr(row.competencia)}</td>
                              <td className="px-2 py-0.5 text-right">{row.turnosBase}t</td>
                              <td className="px-2 py-0.5 text-right text-red-600 dark:text-red-400">
                                {row.datasExcluidas.length > 0 ? `-${row.datasExcluidas.length}d` : '—'}
                              </td>
                              <td className="px-2 py-0.5 text-right">{row.turnosEfetivos}t</td>
                              <td className="px-2 py-0.5 text-right">{row.horasRelogio}h</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200 dark:border-amber-800/60">
                      <span className="text-[11px] text-amber-900 dark:text-amber-200">
                        {nightCompetencePreview.totalCompetencias} comp. • Média:{' '}
                        <strong>{nightCompetencePreview.mediaHorasRelogioPorCompetencia}h relógio/mês</strong>{' '}
                        (Total: {nightCompetencePreview.totalHorasReduzidas}h reduzidas 52m30s)
                      </span>
                      {form.jornadaAdicionais.adicionalNoturnoModo !== 'media_competencia' && (
                        <button
                          type="button"
                          onClick={applyAssistedNoturno}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-[#e2c690] text-[10px] font-bold hover:bg-slate-800 cursor-pointer"
                        >
                          Aplicar Média p/ Competência
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.jornadaAdicionais.aplicarHoraNoturnaReduzida}
                      onChange={(e) =>
                        updateField('jornadaAdicionais', 'aplicarHoraNoturnaReduzida', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Hora noturna reduzida (52m30s urbana)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.jornadaAdicionais.incluirReflexosDsr}
                      onChange={(e) =>
                        updateField('jornadaAdicionais', 'incluirReflexosDsr', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Reflexos em DSR ({form.jornadaAdicionais.dsrPercentual}%)</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Insalubridade / Periculosidade
                    </label>
                    <select
                      value={form.jornadaAdicionais.adicionalRisco}
                      onChange={(e) =>
                        updateField(
                          'jornadaAdicionais',
                          'adicionalRisco',
                          e.target.value as AdicionalRisco
                        )
                      }
                      className={`w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border ${getInputRingClass('jornadaAdicionais.adicionalRisco')}`}
                    >
                      <option value="nenhum">Nenhum</option>
                      <option value="insalubridade_10">Insalubridade 10% (Mín.)</option>
                      <option value="insalubridade_20">Insalubridade 20% (Méd.)</option>
                      <option value="insalubridade_40">Insalubridade 40% (Máx.)</option>
                      <option value="periculosidade_30">Periculosidade 30% (s/ Sal.)</option>
                    </select>
                    <AiFieldMetaBadge
                      state={aiFieldStates['jornadaAdicionais.adicionalRisco']}
                      onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Salário Mínimo Ref. (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={form.jornadaAdicionais.salarioMinimoReferencia}
                      onChange={(e) =>
                        updateField(
                          'jornadaAdicionais',
                          'salarioMinimoReferencia',
                          parseMoneyInput(e.target.value)
                        )
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>

                {form.jornadaAdicionais.adicionalRisco !== 'nenhum' && (
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.jornadaAdicionais.adicionalRiscoCompoeBaseRescisoria}
                      onChange={(e) =>
                        updateField(
                          'jornadaAdicionais',
                          'adicionalRiscoCompoeBaseRescisoria',
                          e.target.checked
                        )
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>
                      Integrar adicional de risco na <strong>base composta das rescisórias</strong> (reflexos)
                    </span>
                  </label>
                )}

                {/* Acúmulo / Desvio de Função */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.jornadaAdicionais.acumuloDesvioAtivo}
                      onChange={(e) =>
                        updateField('jornadaAdicionais', 'acumuloDesvioAtivo', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Acúmulo / Desvio de Função (Plus Salarial)</span>
                  </label>
                  <AiFieldMetaBadge
                    state={aiFieldStates['jornadaAdicionais.acumuloDesvioAtivo']}
                    onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                  />
                  {form.jornadaAdicionais.acumuloDesvioAtivo && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">Percentual (%)</label>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={form.jornadaAdicionais.acumuloDesvioPercentual}
                            onChange={(e) =>
                              updateField(
                                'jornadaAdicionais',
                                'acumuloDesvioPercentual',
                                parseMoneyInput(e.target.value)
                              )
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">Meses (se sem período)</label>
                          <input
                            type="number"
                            min="0"
                            max="60"
                            value={form.jornadaAdicionais.acumuloDesvioMeses}
                            onChange={(e) =>
                              updateField(
                                'jornadaAdicionais',
                                'acumuloDesvioMeses',
                                Math.max(0, Math.min(60, parseInt(e.target.value, 10) || 0))
                              )
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">
                            Início Período (opcional)
                          </label>
                          <input
                            type="month"
                            value={form.jornadaAdicionais.acumuloPeriodoInicio ?? ''}
                            onChange={(e) =>
                              updateField(
                                'jornadaAdicionais',
                                'acumuloPeriodoInicio',
                                e.target.value.trim() ? e.target.value : null
                              )
                            }
                            className="w-full px-2 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">
                            Fim Período (proporcional dias/30)
                          </label>
                          <input
                            type="month"
                            value={form.jornadaAdicionais.acumuloPeriodoFim ?? ''}
                            onChange={(e) =>
                              updateField(
                                'jornadaAdicionais',
                                'acumuloPeriodoFim',
                                e.target.value.trim() ? e.target.value : null
                              )
                            }
                            className="w-full px-2 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer pt-0.5">
                        <input
                          type="checkbox"
                          checked={form.jornadaAdicionais.acumuloCompoeBaseRescisoria}
                          onChange={(e) =>
                            updateField(
                              'jornadaAdicionais',
                              'acumuloCompoeBaseRescisoria',
                              e.target.checked
                            )
                          }
                          className="accent-[#b8975a] h-4 w-4"
                        />
                        <span>
                          Compor <strong>base das verbas rescisórias</strong> (saldo, aviso, 13º e férias+1/3)
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ---------- LEQUE C: DIFERENÇAS E ABATIMENTOS ---------- */}
            {activeLeque === 'C' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                      Leque C — Diferenças e Abatimentos
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Lance por competência (mês/ano) o valor devido e eventuais pagamentos comprovados a abater (OJ 415 SDI-1).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddCompetencia}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#b8975a] text-[#111111] text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Competência</span>
                  </button>
                </div>

                <AiFieldMetaBadge
                  state={aiFieldStates['diferencasAbatimentos.itens']}
                  onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                />

                {form.diferencasAbatimentos.itens.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-400">
                    Nenhuma competência adicionada. Clique em <strong>+ Competência</strong> ou suba um PDF com planilhas/holerites.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                    {form.diferencasAbatimentos.itens.map((it) => {
                      const diffNet = Math.max(0, it.valorDevido - it.valorAbatido);
                      return (
                        <div
                          key={it.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="month"
                              value={it.competencia}
                              onChange={(e) =>
                                handleUpdateCompetencia(it.id, { competencia: e.target.value })
                              }
                              className="px-2 py-1 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                            />
                            <input
                              type="text"
                              value={it.descricao}
                              onChange={(e) =>
                                handleUpdateCompetencia(it.id, { descricao: e.target.value })
                              }
                              placeholder="Descrição da verba"
                              className="flex-1 px-2 py-1 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveCompetencia(it.id)}
                              className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-2 items-end">
                            <div>
                              <label className="block text-[9px] font-bold uppercase text-slate-500">
                                Devido (R$)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={it.valorDevido}
                                onChange={(e) =>
                                  handleUpdateCompetencia(it.id, {
                                    valorDevido: parseMoneyInput(e.target.value),
                                  })
                                }
                                className="w-full px-2 py-1 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                              />
                            </div>
                            <div>
                              <label className="block text-[9px] font-bold uppercase text-slate-500">
                                Abatido (R$)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={it.valorAbatido}
                                onChange={(e) =>
                                  handleUpdateCompetencia(it.id, {
                                    valorAbatido: parseMoneyInput(e.target.value),
                                  })
                                }
                                className="w-full px-2 py-1 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                              />
                            </div>
                            <div className="text-right">
                              <span className="block text-[9px] text-slate-400">Líquido</span>
                              <strong className="text-emerald-600 dark:text-emerald-400">
                                {formatCentsBRL(Math.round(diffNet * 100))}
                              </strong>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ---------- LEQUE D: INDENIZAÇÕES E MULTAS ---------- */}
            {activeLeque === 'D' && (
              <div className="space-y-3.5">
                <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                  Leque D — Indenizações e Multas
                </h2>

                {/* Seguro-Desemprego — Modos A (Alvará) vs B (Indenização Substitutiva) mutuamente exclusivos por padrão */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-900 dark:text-white">
                      Seguro-Desemprego (Exclusividade Modo A vs. Modo B)
                    </span>
                    <span className="text-[9px] font-semibold text-slate-500">
                      {result.seguroDesempregoDuplicado
                        ? '⚠ Ambos ativos'
                        : form.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias
                          ? 'Modo A: Alvará'
                          : form.indenizacoesMultas.seguroDesempregoIndenizado
                            ? 'Modo B: Indenização'
                            : 'Desativado'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => {
                        updateObrigacaoFazer('seguroDesempregoGuias', false);
                        updateField('indenizacoesMultas', 'seguroDesempregoIndenizado', false);
                        setSeguroDuplicidadeConfirmada(false);
                      }}
                      className={`px-2 py-1.5 rounded-lg border cursor-pointer ${
                        !form.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias &&
                        !form.indenizacoesMultas.seguroDesempregoIndenizado
                          ? 'bg-slate-900 text-[#e2c690] border-slate-900'
                          : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-700 text-slate-600'
                      }`}
                    >
                      Nenhum
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateObrigacaoFazer('seguroDesempregoGuias', true);
                        updateField('indenizacoesMultas', 'seguroDesempregoIndenizado', false);
                        setSeguroDuplicidadeConfirmada(false);
                      }}
                      className={`px-2 py-1.5 rounded-lg border cursor-pointer ${
                        form.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias &&
                        !form.indenizacoesMultas.seguroDesempregoIndenizado
                          ? 'bg-sky-700 text-white border-sky-700'
                          : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-700 text-slate-600'
                      }`}
                    >
                      Modo A: Alvará
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateObrigacaoFazer('seguroDesempregoGuias', false);
                        updateField('indenizacoesMultas', 'seguroDesempregoIndenizado', true);
                        setSeguroDuplicidadeConfirmada(false);
                      }}
                      className={`px-2 py-1.5 rounded-lg border cursor-pointer ${
                        form.indenizacoesMultas.seguroDesempregoIndenizado &&
                        !form.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias
                          ? 'bg-[#b8975a] text-[#111111] border-[#b8975a]'
                          : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-700 text-slate-600'
                      }`}
                    >
                      Modo B: Indeniz.
                    </button>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.indenizacoesMultas.seguroDesempregoIndenizado}
                      onChange={(e) => {
                        updateField(
                          'indenizacoesMultas',
                          'seguroDesempregoIndenizado',
                          e.target.checked
                        );
                        setSeguroDuplicidadeConfirmada(false);
                      }}
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Modo B — Indenização Substitutiva (Súmula 389 TST — entra no Mérito)</span>
                  </label>

                  {result.seguroDesempregoDuplicado && (
                    <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 space-y-1.5 text-[11px] text-red-800 dark:text-red-200">
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>Alerta de possível duplicidade (Alvará + Indenização simultâneos)</span>
                      </div>
                      <p className="text-[10px]">
                        Normalmente a sentença defere o Alvará/Guias (Modo A) OU a Indenização Substitutiva (Modo B).
                      </p>
                      <label className="flex items-center gap-2 text-[10px] font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={seguroDuplicidadeConfirmada}
                          onChange={(e) => setSeguroDuplicidadeConfirmada(e.target.checked)}
                          className="accent-red-600 h-3.5 w-3.5"
                        />
                        <span>Confirmo explicitamente manter ambos os modos ativos</span>
                      </label>
                    </div>
                  )}

                  {form.indenizacoesMultas.seguroDesempregoIndenizado && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Qtd. Parcelas (3 a 5)
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="5"
                          value={form.indenizacoesMultas.seguroDesempregoParcelas}
                          onChange={(e) =>
                            updateField(
                              'indenizacoesMultas',
                              'seguroDesempregoParcelas',
                              Math.max(0, Math.min(5, parseInt(e.target.value, 10) || 0))
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Valor Parcela (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={form.indenizacoesMultas.seguroDesempregoValorParcela}
                          onChange={(e) =>
                            updateField(
                              'indenizacoesMultas',
                              'seguroDesempregoValorParcela',
                              parseMoneyInput(e.target.value)
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Multas Arts. 477 e 467 */}
                <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.indenizacoesMultas.multaArt477}
                      onChange={(e) =>
                        updateField('indenizacoesMultas', 'multaArt477', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Multa Art. 477, §8º, CLT (1 salário-base)</span>
                  </label>
                  <AiFieldMetaBadge
                    state={aiFieldStates['indenizacoesMultas.multaArt477']}
                    onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                  />

                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.indenizacoesMultas.multaArt467}
                      onChange={(e) =>
                        updateField('indenizacoesMultas', 'multaArt467', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Multa Art. 467 CLT (50% verbas incontroversas)</span>
                  </label>
                  <AiFieldMetaBadge
                    state={aiFieldStates['indenizacoesMultas.multaArt467']}
                    onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                  />

                  {form.indenizacoesMultas.multaArt467 && (
                    <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Verbas Rescisórias Incontroversas (Base dinâmica: {formatCentsBRL(result.baseIncontroversaArt467ComputadaCents)})
                        </span>
                        <div className="grid grid-cols-1 gap-1 pl-1">
                          {RESCISORIA_LINE_IDS.map((lineId) => {
                            const checked =
                              form.indenizacoesMultas.linhasIncontroversasArt467.includes(lineId);
                            const lineVal =
                              result.linhas.find((l) => l.id === lineId)?.subtotalCents ?? 0;
                            return (
                              <label
                                key={lineId}
                                className="flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    disabled={form.indenizacoesMultas.baseIncontroversaArt467 !== null}
                                    checked={checked}
                                    onChange={() => toggleLinhaIncontroversa467(lineId)}
                                    className="accent-[#b8975a] h-3.5 w-3.5"
                                  />
                                  <span className={lineVal === 0 ? 'text-slate-400' : ''}>
                                    {RESCISORIA_LINE_LABELS[lineId]}
                                  </span>
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {formatCentsBRL(lineVal)}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Sobrescrever base manual (opcional — deixe vazio p/ usar as linhas marcadas)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={form.indenizacoesMultas.baseIncontroversaArt467 ?? ''}
                          onChange={(e) =>
                            updateField(
                              'indenizacoesMultas',
                              'baseIncontroversaArt467',
                              e.target.value.trim() === '' ? null : parseMoneyInput(e.target.value)
                            )
                          }
                          placeholder={formatCentsBRL(result.baseIncontroversaArt467ComputadaCents)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Obrigações de Fazer / Alvará — separadas da indenização direta e fora do líquido */}
                <div className="p-3 rounded-xl bg-sky-50/60 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900/60 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                      <FileCheck2 className="h-3.5 w-3.5 text-sky-600" />
                      <span>Obrigações de Fazer / Alvará</span>
                    </span>
                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900 text-sky-700 dark:text-sky-300">
                      Fora do líquido direto
                    </span>
                  </div>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.indenizacoesMultas.obrigacoesFazerAlvara.anotacaoCtps}
                      onChange={(e) => updateObrigacaoFazer('anotacaoCtps', e.target.checked)}
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Retificação / Anotação e Baixa em CTPS</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.indenizacoesMultas.obrigacoesFazerAlvara.fgtsDepositoAlvara}
                      onChange={(e) => updateObrigacaoFazer('fgtsDepositoAlvara', e.target.checked)}
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Depósito / Liberação de FGTS em conta vinculada (Alvará)</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias}
                      onChange={(e) => {
                        updateObrigacaoFazer('seguroDesempregoGuias', e.target.checked);
                        setSeguroDuplicidadeConfirmada(false);
                      }}
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>Modo A — Alvará / Guias para Habilitação no Seguro-Desemprego (fora do líquido)</span>
                  </label>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Danos Morais / Extrapatrimoniais (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.indenizacoesMultas.danosMorais}
                    onChange={(e) =>
                      updateField(
                        'indenizacoesMultas',
                        'danosMorais',
                        parseMoneyInput(e.target.value)
                      )
                    }
                    className={`w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border ${getInputRingClass('indenizacoesMultas.danosMorais')}`}
                  />
                  <AiFieldMetaBadge
                    state={aiFieldStates['indenizacoesMultas.danosMorais']}
                    onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Outras Indenizações (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.indenizacoesMultas.outrasIndenizacoes}
                      onChange={(e) =>
                        updateField(
                          'indenizacoesMultas',
                          'outrasIndenizacoes',
                          parseMoneyInput(e.target.value)
                        )
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Descrição
                    </label>
                    <input
                      type="text"
                      value={form.indenizacoesMultas.outrasIndenizacoesDescricao}
                      onChange={(e) =>
                        updateField(
                          'indenizacoesMultas',
                          'outrasIndenizacoesDescricao',
                          e.target.value
                        )
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ---------- LEQUE E: LIQUIDAÇÃO E HONORÁRIOS ---------- */}
            {activeLeque === 'E' && (
              <div className="space-y-3.5">
                <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                  Leque E — Parâmetros de Liquidação e Honorários
                </h2>

                {/* Seletor de Regime de Atualização Pré-Configurado (ADC 58/59 STF / Clássico / Manual) */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                  <label className="block text-[10px] font-bold uppercase text-slate-500">
                    Regime de Atualização Monetária e Juros
                  </label>
                  <select
                    value={form.liquidacaoHonorarios.regimeAtualizacao}
                    onChange={(e) =>
                      applyRegimeAtualizacao(e.target.value as RegimeAtualizacaoClt)
                    }
                    className="w-full px-2.5 py-2 text-xs font-bold rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                  >
                    <option value="adc58_stf">ADC 58/59 STF — IPCA-E pré-judicial + SELIC (sem juros autônomos)</option>
                    <option value="clt_classico">Regime Clássico CLT — IPCA-E + Juros de Mora 1% a.m.</option>
                    <option value="manual">Manual — Índices e Juros Personalizados</option>
                  </select>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span>
                      Intervalo até liquidação: <strong>{mesesAteLiquidacao} mês(es)</strong> (série oficial BACEN não conectada nesta aba — informe o % do PJe-Calc ou aplique estimativa referencial).
                    </span>
                    {mesesAteLiquidacao > 0 && (
                      <button
                        type="button"
                        onClick={applyEstimatedRegimeCorrection}
                        className="px-2 py-1 rounded-lg bg-slate-900 text-[#e2c690] font-bold cursor-pointer shrink-0"
                      >
                        Aplicar % Referencial ({form.liquidacaoHonorarios.regimeAtualizacao === 'adc58_stf' ? 'SELIC ~0,85%/m' : 'IPCA-E ~0,45%/m'})
                      </button>
                    )}
                  </div>
                </div>

                {result.semAtualizacaoMonetaria && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                    <div>
                      <strong className="block">Sem atualização monetária</strong>
                      <span>{result.avisoAtualizacaoMonetaria}</span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Data-Base Liquidação
                    </label>
                    <input
                      type="date"
                      value={form.liquidacaoHonorarios.dataBaseLiquidacao}
                      onChange={(e) =>
                        updateField('liquidacaoHonorarios', 'dataBaseLiquidacao', e.target.value)
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Índice de Correção
                    </label>
                    <select
                      value={form.liquidacaoHonorarios.indiceCorrecao}
                      onChange={(e) =>
                        updateField(
                          'liquidacaoHonorarios',
                          'indiceCorrecao',
                          e.target.value as IndiceCorrecaoClt
                        )
                      }
                      className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <option value="IPCA-E">IPCA-E (ADC 58 STF — pré-judicial)</option>
                      <option value="SELIC">Taxa SELIC (ADC 58 STF — judicial)</option>
                      <option value="INPC">INPC</option>
                      <option value="TR">TR</option>
                      <option value="MANUAL">Manual</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Correção Acum. (%)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.liquidacaoHonorarios.correcaoAcumuladaPct}
                      onChange={(e) =>
                        updateField(
                          'liquidacaoHonorarios',
                          'correcaoAcumuladaPct',
                          parseMoneyInput(e.target.value)
                        )
                      }
                      className="w-full px-2.5 py-2 text-xs font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Juros (% a.m.)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.liquidacaoHonorarios.jurosMoraMensalPct}
                      onChange={(e) =>
                        updateField(
                          'liquidacaoHonorarios',
                          'jurosMoraMensalPct',
                          parseMoneyInput(e.target.value)
                        )
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Meses Juros
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="240"
                      value={form.liquidacaoHonorarios.mesesJurosMora}
                      onChange={(e) =>
                        updateField(
                          'liquidacaoHonorarios',
                          'mesesJurosMora',
                          Math.max(0, parseInt(e.target.value, 10) || 0)
                        )
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>

                {/* Honorários Art. 791-A CLT (5% a 15%) */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.liquidacaoHonorarios.incluirHonorariosSucumbencia}
                        onChange={(e) =>
                          updateField(
                            'liquidacaoHonorarios',
                            'incluirHonorariosSucumbencia',
                            e.target.checked
                          )
                        }
                        className="accent-[#b8975a] h-4 w-4"
                      />
                      <span>Honorários Sucumbenciais (Art. 791-A CLT)</span>
                    </label>
                    <span className="text-xs font-extrabold text-sky-600 dark:text-sky-400">
                      {form.liquidacaoHonorarios.honorariosSucumbenciaPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={15}
                    step={1}
                    disabled={!form.liquidacaoHonorarios.incluirHonorariosSucumbencia}
                    value={form.liquidacaoHonorarios.honorariosSucumbenciaPct}
                    onChange={(e) =>
                      updateField(
                        'liquidacaoHonorarios',
                        'honorariosSucumbenciaPct',
                        Number(e.target.value)
                      )
                    }
                    className="w-full accent-[#b8975a]"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>5% (mínimo legal)</span>
                    <span>10%</span>
                    <span>15% (máximo legal)</span>
                  </div>
                  <AiFieldMetaBadge
                    state={aiFieldStates['liquidacaoHonorarios.honorariosSucumbenciaPct']}
                    onAccept={(p) => setAiFieldStates((prev) => acceptSingleAiField(prev, p))}
                  />
                </div>

                {/* Flags para isolar encargos */}
                <div className="space-y-2 pt-1 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.liquidacaoHonorarios.isolarInssPatronal}
                      onChange={(e) =>
                        updateField('liquidacaoHonorarios', 'isolarInssPatronal', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>
                      Isolar <strong>INSS Patronal (20%)</strong> no bloco de encargos (não soma no crédito do autor)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.liquidacaoHonorarios.isolarFgtsDepositado}
                      onChange={(e) =>
                        updateField('liquidacaoHonorarios', 'isolarFgtsDepositado', e.target.checked)
                      }
                      className="accent-[#b8975a] h-4 w-4"
                    />
                    <span>
                      Isolar <strong>FGTS depositado/vinculado</strong> do líquido direto do reclamante
                    </span>
                  </label>
                </div>

                {/* Auditoria de linhas da base do FGTS rescisório */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500">
                    <span>Base FGTS Rescisório (8%)</span>
                    <span className="font-mono text-amber-700 dark:text-amber-300">
                      {formatCentsBRL(result.baseFgtsRescisorioAudit.totalBaseCents)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1">
                    {RESCISORIA_LINE_IDS.map((lineId) => {
                      const checked =
                        form.liquidacaoHonorarios.linhasBaseFgtsRescisorio.includes(lineId);
                      const val =
                        result.linhas.find((l) => l.id === lineId)?.subtotalCents ?? 0;
                      return (
                        <label
                          key={lineId}
                          className="flex items-center justify-between gap-2 text-[11px] cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleLinhaBaseFgts(lineId)}
                              className="accent-[#b8975a] h-3.5 w-3.5"
                            />
                            <span className={val === 0 ? 'text-slate-400' : ''}>
                              {RESCISORIA_LINE_LABELS[lineId]}
                            </span>
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {formatCentsBRL(val)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Direita: Memória de Cálculo Auditável por Linha */}
        <div className="xl:col-span-7 bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#b8975a]" />
              <span>Memória de Cálculo Auditável ({visibleLines.length} linha(s))</span>
            </h3>

            <div className="no-print flex flex-wrap gap-1">
              {(
                [
                  ['todos', 'Todos'],
                  ['rescisoria', 'Rescisórias'],
                  ['fgts_multas', 'FGTS/Multas'],
                  ['merito', 'Mérito'],
                  ['encargos', 'Encargos'],
                  ['honorarios', 'Honorários'],
                ] as const
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setGroupFilter(id)}
                  className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                    groupFilter === id
                      ? 'bg-slate-900 text-[#e2c690] dark:bg-[#b8975a] dark:text-[#111111]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-2">Verba / Fórmula</th>
                  <th className="py-2 pr-2">Comp. / Avos</th>
                  <th className="py-2 pr-2 text-right">Base</th>
                  <th className="py-2 pr-2 text-right">Abat.</th>
                  <th className="py-2 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {visibleLines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pr-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900 dark:text-white">{l.verba}</span>
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${GROUP_BADGE_STYLES[l.grupo]}`}>
                          {LIQUIDATION_GROUP_LABELS[l.grupo]}
                        </span>
                        {l.isEstimativa && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
                            {l.verba.includes('Estimativa assistida') ? 'Estimativa assistida' : 'Estimativa'}
                          </span>
                        )}
                        {l.auditBadge && (
                          <span
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200 cursor-help"
                            title={
                              l.id === 'mer-adicional-noturno' && result.adicionalNoturnoCompetenciasAudit
                                ? result.adicionalNoturnoCompetenciasAudit.resumoAuditoria
                                : l.auditBadge
                            }
                          >
                            {l.auditBadge}
                          </span>
                        )}
                        {l.id === 'fgts-rescisorias' && (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 text-[9px] font-bold cursor-help"
                            title={fgtsRescisorioTooltipText}
                          >
                            <Info className="h-2.5 w-2.5" />
                            <span>Ver base FGTS ({result.baseFgtsRescisorioAudit.linhas.length})</span>
                          </span>
                        )}
                        {l.id === 'multa-art-467' && (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 text-[9px] font-bold cursor-help"
                            title={multa467TooltipText}
                          >
                            <Info className="h-2.5 w-2.5" />
                            <span>Ver base 467 ({result.baseMulta467Audit.linhas.length || 1})</span>
                          </span>
                        )}
                        {l.id === 'hon-sucumbencia' && (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 text-[9px] font-bold cursor-help"
                            title={honorariosTooltipText}
                          >
                            <Info className="h-2.5 w-2.5" />
                            <span>Ver base ({result.baseHonorariosAudit.linhas.length})</span>
                          </span>
                        )}
                      </div>
                      <span className="block text-[10px] text-slate-500 mt-0.5">
                        {l.formula} • <em>{l.fundamentoLegal}</em>
                      </span>
                    </td>
                    <td className="py-2.5 pr-2 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {l.competenciaOuAvos}
                    </td>
                    <td className="py-2.5 pr-2 text-right whitespace-nowrap text-slate-500">
                      {formatCentsBRL(l.baseCents)}
                    </td>
                    <td className="py-2.5 pr-2 text-right whitespace-nowrap text-red-500">
                      {l.abatimentoCents > 0 ? `−${formatCentsBRL(l.abatimentoCents)}` : '—'}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap font-bold text-slate-900 dark:text-white">
                      {formatCentsBRL(l.subtotalCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-slate-200 dark:border-slate-700 text-xs">
                <tr className="text-slate-600 dark:text-slate-300">
                  <td colSpan={4} className="pt-2.5">
                    Subtotal Principal Bruto (Rescisórias + FGTS/Multas + Mérito)
                  </td>
                  <td className="pt-2.5 text-right font-semibold whitespace-nowrap">
                    {formatCentsBRL(result.reconciliacao.principalBrutoCents)}
                  </td>
                </tr>
                {result.reconciliacao.correcaoMonetariaCents > 0 && (
                  <tr className="text-slate-600 dark:text-slate-300">
                    <td colSpan={4} className="pt-1">
                      (+) Correção Monetária ({form.liquidacaoHonorarios.indiceCorrecao} • {form.liquidacaoHonorarios.correcaoAcumuladaPct}%)
                    </td>
                    <td className="pt-1 text-right font-semibold whitespace-nowrap">
                      +{formatCentsBRL(result.reconciliacao.correcaoMonetariaCents)}
                    </td>
                  </tr>
                )}
                {result.reconciliacao.jurosMoraCents > 0 && (
                  <tr className="text-slate-600 dark:text-slate-300">
                    <td colSpan={4} className="pt-1">
                      (+) Juros de Mora ({form.liquidacaoHonorarios.jurosMoraMensalPct}% a.m. × {form.liquidacaoHonorarios.mesesJurosMora}m)
                    </td>
                    <td className="pt-1 text-right font-semibold whitespace-nowrap">
                      +{formatCentsBRL(result.reconciliacao.jurosMoraCents)}
                    </td>
                  </tr>
                )}
                {result.reconciliacao.honorariosSucumbenciaCents > 0 && (
                  <tr className="text-sky-700 dark:text-sky-300">
                    <td colSpan={4} className="pt-1">
                      (+) Honorários Sucumbenciais ({form.liquidacaoHonorarios.honorariosSucumbenciaPct}% s/ {formatCentsBRL(result.reconciliacao.totalAtualizadoCents)})
                    </td>
                    <td className="pt-1 text-right font-semibold whitespace-nowrap">
                      +{formatCentsBRL(result.reconciliacao.honorariosSucumbenciaCents)}
                    </td>
                  </tr>
                )}
                {result.reconciliacao.inssPatronalIntegradoCents > 0 && (
                  <tr className="text-slate-600 dark:text-slate-300">
                    <td colSpan={4} className="pt-1">
                      (+) INSS Patronal Integrado (20%)
                    </td>
                    <td className="pt-1 text-right font-semibold whitespace-nowrap">
                      +{formatCentsBRL(result.reconciliacao.inssPatronalIntegradoCents)}
                    </td>
                  </tr>
                )}
                <tr>
                  <td colSpan={4} className="py-2.5 font-extrabold text-slate-900 dark:text-white">
                    (=) TOTAL GERAL LIQUIDADO / VALOR DA CAUSA
                  </td>
                  <td className="py-2.5 text-right text-base font-extrabold text-slate-900 dark:text-white whitespace-nowrap">
                    {formatCentsBRL(result.reconciliacao.totalGeralLiquidadoCents)}
                  </td>
                </tr>
                <tr className="text-[11px] text-slate-500 border-t border-slate-100 dark:border-slate-800">
                  <td colSpan={4} className="pt-2">
                    Reconciliação do Líquido: Total Atualizado ({formatCentsBRL(result.reconciliacao.totalAtualizadoCents)}) − INSS Empregado ({formatCentsBRL(result.reconciliacao.deducaoInssEmpregadoCents)})
                    {result.reconciliacao.deducaoFgtsVinculadoCents > 0
                      ? ` − FGTS Conta Vinculada (${formatCentsBRL(result.reconciliacao.deducaoFgtsVinculadoCents)})`
                      : ''}
                  </td>
                  <td className="pt-2 text-right font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                    Δ = {formatCentsBRL(result.reconciliacao.diferencaResidualLiquidoCents)}
                  </td>
                </tr>
                <tr>
                  <td colSpan={4} className="pb-2 font-bold text-emerald-700 dark:text-emerald-400">
                    (=) CRÉDITO LÍQUIDO DIRETO ESTIMADO DO RECLAMANTE
                  </td>
                  <td className="pb-2 text-right font-extrabold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                    {formatCentsBRL(result.reconciliacao.creditoLiquidoReclamanteCents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {result.obrigacoesFazerAtivas.length > 0 && (
            <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900/60 space-y-1 text-xs">
              <div className="font-bold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                <FileCheck2 className="h-3.5 w-3.5 text-sky-600" />
                <span>Obrigações de Fazer / Alvará (separadas do crédito líquido direto)</span>
              </div>
              {result.obrigacoesFazerAtivas.map((ob, idx) => (
                <p key={idx} className="text-[11px] text-sky-800 dark:text-sky-300">
                  • {ob}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ==================== MODAL: TRAVA DE REVISÃO ANTES DE EXPORTAR ==================== */}
      {pendingExportAction && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full border border-amber-300 dark:border-amber-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-5 w-5" />
                <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white">
                  Pendências Bloqueantes Antes da Exportação
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingExportAction(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {result.seguroDesempregoDuplicado && !seguroDuplicidadeConfirmada && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 space-y-2 text-xs text-red-800 dark:text-red-200">
                <div className="font-bold">⚠ Duplicidade no Seguro-Desemprego (Modo A + Modo B ativos)</div>
                <p className="text-[11px]">
                  O cálculo está com Alvará/Guias E Indenização Substitutiva simultâneos. Volte ao Leque D para escolher apenas um modo ou confirme explicitamente a cumulação.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLeque('D');
                      setPendingExportAction(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                  >
                    Corrigir no Leque D
                  </button>
                  <button
                    type="button"
                    onClick={() => setSeguroDuplicidadeConfirmada(true)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-red-300 text-red-700 dark:text-red-300 text-[10px] font-bold cursor-pointer"
                  >
                    Confirmar Cumulação Manual
                  </button>
                </div>
              </div>
            )}

            {result.semAtualizacaoMonetaria && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 space-y-2 text-xs text-red-800 dark:text-red-200">
                <div className="font-bold">⚠ Sem atualização monetária</div>
                <p className="text-[11px]">{result.avisoAtualizacaoMonetaria}</p>
                <button
                  type="button"
                  onClick={() => {
                    setActiveLeque('E');
                    setPendingExportAction(null);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                >
                  Ir ao Leque E e Preencher Correção
                </button>
              </div>
            )}

            {pendingCriticalFields.length > 0 && (
              <>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Confira os campos críticos preenchidos ou sinalizados pela IA antes de exportar:
                </p>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {pendingCriticalFields.map((f) => (
                    <div
                      key={f.fieldPath}
                      className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900 dark:text-white block">{f.label}</span>
                        <span className="text-[10px] text-amber-800 dark:text-amber-300">
                          {f.conflict_note || `Confiança ${Math.round(f.confidence * 100)}% — revisão recomendada`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAiFieldStates((prev) => acceptSingleAiField(prev, f.fieldPath))}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer shrink-0"
                      >
                        ✓ Confirmar
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPendingExportAction(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer"
              >
                Voltar e Revisar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pendingCriticalFields.length > 0) {
                    setAiFieldStates((prev) => acceptAllAiFields(prev));
                  }
                  executeExport(pendingExportAction);
                }}
                className="px-4 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer"
              >
                {result.semAtualizacaoMonetaria && pendingCriticalFields.length === 0
                  ? 'Exportar Mesmo Sem Atualização'
                  : 'Confirmar e Exportar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: LOG DE AUDITORIA DA EXTRAÇÃO ==================== */}
      {showAuditModal && auditLog && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FileSearch className="h-4 w-4 text-[#b8975a]" />
                <span>Log de Auditoria da Extração IA</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs bg-slate-50 dark:bg-slate-900/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 font-mono">
              <div><strong>Arquivo:</strong> {auditLog.fileName} ({Math.round(auditLog.fileSizeBytes / 1024)} KB)</div>
              <div className="break-all"><strong>SHA-256:</strong> {auditLog.fileHashSha256}</div>
              <div><strong>Prompt:</strong> {auditLog.promptVersion}</div>
              <div><strong>Motor / Modelo:</strong> {auditLog.engine} ({auditLog.modelUsed})</div>
              <div><strong>Data/Hora:</strong> {new Date(auditLog.extractedAt).toLocaleString('pt-BR')}</div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase text-slate-500">
                Campos Alterados Manualmente pelo Advogado ({auditLog.manualOverrides.length})
              </h4>
              {auditLog.manualOverrides.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma alteração manual registrada após a extração.</p>
              ) : (
                <div className="space-y-1.5">
                  {auditLog.manualOverrides.map((ov, i) => (
                    <div
                      key={i}
                      className="p-2.5 rounded-lg bg-sky-50/70 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900/60 text-[11px]"
                    >
                      <span className="font-bold text-slate-900 dark:text-white">{ov.fieldLabel}</span>{' '}
                      <span className="text-slate-500">
                        ({new Date(ov.changedAt).toLocaleTimeString('pt-BR')})
                      </span>
                      <div className="font-mono text-[10px] mt-0.5 text-slate-600 dark:text-slate-300">
                        {String(ov.previousValue)} → <strong>{String(ov.newValue)}</strong>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: HISTÓRICO DE CÁLCULOS SALVOS ==================== */}
      {showHistoryModal && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <History className="h-4 w-4 text-[#b8975a]" />
                <span>Histórico de Cálculos Trabalhistas Salvos ({savedHistory.length})</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {savedHistory.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-400">
                Nenhum cálculo salvo ainda. Clique em <strong>Salvar na Pasta</strong> para registrar o histórico dentro da Pasta do Cliente.
              </div>
            ) : (
              <div className="space-y-2.5">
                {savedHistory.map((calc) => (
                  <div
                    key={calc.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <span className="block text-xs font-bold text-slate-900 dark:text-white truncate">
                        {calc.title}
                      </span>
                      <span className="block text-[10px] text-slate-500">
                        Salvo em {new Date(calc.savedAt).toLocaleString('pt-BR')}
                        {calc.dadosProcessuais?.reclamada ? ` • Reclamada: ${calc.dadosProcessuais.reclamada}` : ''}
                      </span>
                      <div className="flex flex-wrap gap-3 text-[11px]">
                        <span>
                          Bruto: <strong>{formatCentsBRL(calc.summary.brutoReclamanteCents)}</strong>
                        </span>
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Líquido: <strong>{formatCentsBRL(calc.summary.liquidoReclamanteCents)}</strong>
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLoadFromHistory(calc)}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 text-[#e2c690] text-[11px] font-bold cursor-pointer"
                      >
                        Carregar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const calcRes = calculateTrabalhistaLiquidation(calc.form);
                          setPjePreviewHtml(buildPjeCalcPrintableHtml(calc.form, calcRes, calc.auditLog));
                          setShowHistoryModal(false);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#b8975a] text-[#111111] text-[11px] font-bold cursor-pointer"
                      >
                        PJe-Calc
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteSavedCalculation(calc.id, calc.folderId);
                          setSavedHistory((prev) => prev.filter((c) => c.id !== calc.id));
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer"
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

      {/* ==================== MODAL: PRÉ-VISUALIZAÇÃO & IMPRESSÃO PLANILHA PJe-CALC ==================== */}
      {pjePreviewHtml && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl w-full max-w-6xl h-[90vh] border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
              <div>
                <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Printer className="h-4 w-4 text-[#b8975a]" />
                  <span>Planilha de Cálculo — Padrão PJe-Calc (A4 Paisagem)</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Página 1: Resumo Oficial + Créditos/Descontos + Débitos por Credor + Critérios Legais • Página 2: Memória Analítica + SHA-256
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerPjeIframePrint(pjePreviewHtml)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold shadow-sm cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir / Salvar PDF (A4 Paisagem)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPjePreviewHtml(null)}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-200 dark:bg-slate-950 p-3 overflow-hidden">
              <iframe
                title="Pré-visualização Planilha de Cálculo PJe-Calc"
                srcDoc={pjePreviewHtml}
                className="w-full h-full rounded-xl bg-white shadow-lg border border-slate-300"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
