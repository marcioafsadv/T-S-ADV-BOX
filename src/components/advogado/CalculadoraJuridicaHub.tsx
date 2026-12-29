'use client';

import { Suspense, useRef, useState } from 'react';
import {
  Calculator,
  Upload,
  Sparkles,
  Loader2,
  X,
  RotateCcw,
  CheckCircle2,
  Clock,
  ArrowRight,
  FileSearch,
  ClipboardPaste,
  AlertCircle,
  Layers,
} from 'lucide-react';
import {
  CALCULATOR_REGISTRY,
  getCalculatorModule,
  isValidCalculatorModuleId,
  type CalculatorModuleId,
} from '@/modules/calculadoras/registry';

interface DetectionSuggestion {
  suggestedModuleId: CalculatorModuleId;
  confidence: number;
  reason: string;
  signals: string[];
  fileName: string | null;
  engine: 'gemini' | 'heuristic';
}

function readInitialRoutingState(): {
  initialModule: CalculatorModuleId | null;
  initialCalculoId: string | null;
} {
  if (typeof window === 'undefined') {
    return { initialModule: null, initialCalculoId: null };
  }
  try {
    // 1. Abertura explícita de cálculo salvo vindo de Clientes & Pastas
    if (sessionStorage.getItem('ts_advbox_clt_pending_open_calc_v1')) {
      return { initialModule: 'trabalhista', initialCalculoId: null };
    }
    // 2. Deep-link explícito via ?calculoId=...&area=...
    const params = new URLSearchParams(window.location.search);
    const calculoId = params.get('calculoId')?.trim() || null;
    const areaParam = params.get('area')?.trim() || null;
    if (calculoId && isValidCalculatorModuleId(areaParam)) {
      return { initialModule: areaParam, initialCalculoId: calculoId };
    }
    if (calculoId) {
      return { initialModule: 'civel', initialCalculoId: calculoId };
    }
  } catch {
    // ignora
  }
  // Estado padrão obrigatório: vazio / idle (zero módulo pré-carregado)
  return { initialModule: null, initialCalculoId: null };
}

export default function CalculadoraJuridicaHub() {
  const initial = readInitialRoutingState();

  const [activeCalculator, setActiveCalculator] = useState<CalculatorModuleId | null>(
    () => initial.initialModule
  );
  const [explicitCalculoId, setExplicitCalculoId] = useState<string | null>(
    () => initial.initialCalculoId
  );
  const [moduleSessionKey, setModuleSessionKey] = useState(0);
  const [registryFilter, setRegistryFilter] = useState<'all' | 'ativo' | 'em_breve'>('all');

  // Triagem de PDF / Texto no estado vazio (sugere módulo sem calcular automaticamente)
  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<DetectionSuggestion | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeModule = getCalculatorModule(activeCalculator);

  const visibleModules = CALCULATOR_REGISTRY.filter((m) =>
    registryFilter === 'all' ? true : m.status === registryFilter
  );

  const activeCount = CALCULATOR_REGISTRY.filter((m) => m.status === 'ativo').length;
  const comingSoonCount = CALCULATOR_REGISTRY.filter((m) => m.status === 'em_breve').length;

  const handleSelectModule = (moduleId: CalculatorModuleId) => {
    setExplicitCalculoId(null);
    setActiveCalculator(moduleId);
    setModuleSessionKey((k) => k + 1);
    setSuggestion(null);
    setDetectError(null);
  };

  const handleCloseModule = () => {
    setActiveCalculator(null);
    setExplicitCalculoId(null);
    setSuggestion(null);
    setDetectError(null);
    if (typeof window !== 'undefined' && window.location.search) {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // ignora
      }
    }
  };

  const handleStartNewCalculation = () => {
    setExplicitCalculoId(null);
    setModuleSessionKey((k) => k + 1);
  };

  const runModuleDetection = async (payload: { file?: File; text?: string }) => {
    setDetecting(true);
    setDetectError(null);
    setSuggestion(null);
    try {
      let res: Response;
      if (payload.file) {
        const fd = new FormData();
        fd.append('file', payload.file);
        res = await fetch('/api/ai/detect-calculator-area', {
          method: 'POST',
          body: fd,
        });
      } else {
        res = await fetch('/api/ai/detect-calculator-area', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: payload.text || '' }),
        });
      }
      const json = (await res.json()) as Partial<DetectionSuggestion> & {
        success?: boolean;
        error?: string;
      };
      if (!res.ok || !json.success || !json.suggestedModuleId) {
        setDetectError(
          json.error ||
            'Não foi possível identificar a área deste documento. Selecione manualmente um dos cards acima.'
        );
        return;
      }
      setSuggestion({
        suggestedModuleId: json.suggestedModuleId,
        confidence: typeof json.confidence === 'number' ? json.confidence : 0.85,
        reason: json.reason || 'Módulo sugerido com base no conteúdo do documento.',
        signals: Array.isArray(json.signals) ? json.signals : [],
        fileName: json.fileName || payload.file?.name || null,
        engine: json.engine === 'gemini' ? 'gemini' : 'heuristic',
      });
      setShowPasteBox(false);
    } catch (err: unknown) {
      setDetectError(
        err instanceof Error ? err.message : 'Erro ao analisar o documento para sugerir o módulo.'
      );
    } finally {
      setDetecting(false);
    }
  };

  const suggestedModuleMeta = suggestion ? getCalculatorModule(suggestion.suggestedModuleId) : null;
  const ActiveLazyComponent = activeModule?.status === 'ativo' ? activeModule.component : undefined;

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho e Grade de Módulos */}
      <div className="no-print space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30">
                <Calculator className="h-3 w-3" />
                Central de Cálculos Jurídicos
              </span>
              <span className="text-[10px] font-semibold text-slate-400">
                {activeCount} módulos ativos · {comingSoonCount} em expansão
              </span>
            </div>
            <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white mt-1">
              Calculadora Jurídica Multi-Áreas
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Escolha o módulo especializado por área do Direito — nenhum valor ou rascunho é pré-carregado até sua seleção explícita.
            </p>
          </div>

          {/* Filtro rápido da grade */}
          <div className="inline-flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold self-start lg:self-end">
            {(
              [
                { id: 'all', label: `Todas (${CALCULATOR_REGISTRY.length})` },
                { id: 'ativo', label: `Ativas (${activeCount})` },
                { id: 'em_breve', label: `Em breve (${comingSoonCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRegistryFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  registryFilter === opt.id
                    ? 'bg-[#b8975a] text-[#111111]'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Grade escalável de módulos (9 áreas do registry) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {visibleModules.map((mod) => {
            const Icon = mod.icon;
            const isSelected = activeCalculator === mod.id;
            const isComingSoon = mod.status === 'em_breve';
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => handleSelectModule(mod.id)}
                aria-pressed={isSelected}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer relative ${
                  isSelected
                    ? `${mod.accentActive} shadow-sm`
                    : isComingSoon
                      ? 'bg-slate-50/80 dark:bg-[#171717] border-slate-200/80 dark:border-slate-800/80 hover:border-[#b8975a]/50'
                      : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/60 shadow-xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-slate-900 dark:bg-white/15 text-[#e2c690]'
                        : isComingSoon
                          ? 'bg-slate-200/70 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {mod.badge}
                    </span>
                    {isSelected ? (
                      <span className="text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-slate-900 text-[#e2c690]">
                        Aberto
                      </span>
                    ) : isComingSoon ? (
                      <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                        Em breve
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Ativo
                      </span>
                    )}
                  </div>
                </div>

                <span className="block text-sm font-bold text-slate-900 dark:text-white mt-2.5">
                  {mod.title}
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5 line-clamp-2">
                  {mod.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================================================================== */}
      {/* ESTADO VAZIO / IDLE (activeCalculator === null)                      */}
      {/* Zero valores monetários, zero formulários e zero totais pré-cargados */}
      {/* ==================================================================== */}
      {activeCalculator === null && (
        <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="max-w-2xl mx-auto text-center space-y-2.5">
            <div className="h-12 w-12 rounded-2xl bg-[#b8975a]/15 border border-[#b8975a]/30 flex items-center justify-center mx-auto">
              <Layers className="h-6 w-6 text-[#8c6b39] dark:text-[#e2c690]" />
            </div>
            <h2 className="text-lg font-serif font-bold text-slate-900 dark:text-white">
              Nenhum módulo aberto no momento
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              <strong>
                Selecione uma área acima para iniciar ou importe um PDF/sentença para detectar o módulo.
              </strong>
            </p>
          </div>

          {/* Triagem opcional de PDF/Sentença sem área selecionada */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void runModuleDetection({ file: f });
            }}
            className={`max-w-2xl mx-auto rounded-2xl border-2 border-dashed p-5 transition-all space-y-4 ${
              isDragOver
                ? 'border-[#b8975a] bg-[#b8975a]/10'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40'
            }`}
          >
            {detecting ? (
              <div className="py-4 flex flex-col items-center gap-2 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-[#b8975a]" />
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Identificando a área jurídica do documento...
                </p>
                <p className="text-[11px] text-slate-500">
                  Nenhum cálculo será executado automaticamente antes da sua confirmação.
                </p>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-start gap-3 text-left">
                  <div className="h-10 w-10 rounded-xl bg-slate-900 text-[#e2c690] flex items-center justify-center shrink-0">
                    <FileSearch className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>Detectar módulo automaticamente por PDF / Sentença</span>
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                        Triagem IA
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Arraste um PDF, DOCX, foto de sentença/contrato ou cole um trecho. Sugerimos o módulo certo em 1 clique — sem iniciar contas sem o seu aceite.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer shadow-sm"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Importar PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPasteBox((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5 text-[#b8975a]" />
                    <span>Colar texto</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      e.target.value = '';
                      if (picked) void runModuleDetection({ file: picked });
                    }}
                  />
                </div>
              </div>
            )}

            {showPasteBox && !detecting && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <textarea
                  rows={3}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Cole o dispositivo da sentença, contrato bancário, ata ou trecho do documento para sugerirmos o módulo ideal..."
                  className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowPasteBox(false);
                      setPasteText('');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-500 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!pasteText.trim()}
                    onClick={() => void runModuleDetection({ text: pasteText })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Identificar módulo</span>
                  </button>
                </div>
              </div>
            )}

            {detectError && (
              <div className="rounded-xl px-3.5 py-2.5 text-xs font-semibold bg-rose-50 dark:bg-rose-950/35 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-800 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{detectError}</span>
              </div>
            )}

            {/* Card de Sugestão com Aceite Explícito do Usuário */}
            {suggestion && suggestedModuleMeta && (
              <div className="rounded-xl bg-white dark:bg-slate-950 border-2 border-[#b8975a] p-4 space-y-3 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        Módulo Sugerido ({Math.round(suggestion.confidence * 100)}% confiança)
                      </span>
                      {suggestion.fileName && (
                        <span className="text-[10px] font-medium text-slate-400 truncate max-w-[240px]">
                          Arquivo: {suggestion.fileName}
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {suggestedModuleMeta.title}{' '}
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 ml-1">
                        {suggestedModuleMeta.badge}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {suggestion.reason}
                    </p>
                  </div>
                </div>

                {suggestion.signals.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {suggestion.signals.map((sig) => (
                      <span
                        key={sig}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        • {sig}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] text-slate-400">
                    Confirme para abrir o módulo — nenhum cálculo foi iniciado automaticamente.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSuggestion(null)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Descartar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectModule(suggestedModuleMeta.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer shadow-sm"
                    >
                      <span>Abrir {suggestedModuleMeta.title}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ==================================================================== */}
      {/* MÓDULO ATIVO SELECIONADO EXPLICITAMENTE                              */}
      {/* ==================================================================== */}
      {activeModule && (
        <section className="space-y-4">
          {/* Barra de controle do módulo aberto */}
          <div className="no-print bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {(() => {
                const ActiveIcon = activeModule.icon;
                return (
                  <div className="h-9 w-9 rounded-xl bg-slate-900 text-[#e2c690] flex items-center justify-center shrink-0">
                    <ActiveIcon className="h-4 w-4" />
                  </div>
                );
              })()}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {activeModule.title}
                  </span>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${activeModule.accentBadge}`}
                  >
                    {activeModule.badge}
                  </span>
                  {explicitCalculoId && (
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">
                      ID: {explicitCalculoId.slice(0, 8)}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeModule.subtitle}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {activeModule.status === 'ativo' && (
                <button
                  type="button"
                  onClick={handleStartNewCalculation}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[#b8975a]" />
                  <span>Novo Cálculo</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCloseModule}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-rose-400 hover:text-rose-600 dark:hover:text-rose-400 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>Trocar área / Fechar módulo</span>
              </button>
            </div>
          </div>

          {/* Renderização Lazy do Módulo Ativo OU Prévia Estruturada de Módulo "Em breve" */}
          {activeModule.status === 'ativo' && ActiveLazyComponent ? (
            <Suspense
              fallback={
                <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
                  <Loader2 className="h-6 w-6 animate-spin text-[#b8975a]" />
                  <p className="text-xs font-semibold">
                    Carregando {activeModule.title}...
                  </p>
                </div>
              }
            >
              <ActiveLazyComponent
                key={`${activeModule.id}-${moduleSessionKey}`}
                embedded
                initialCalculoId={explicitCalculoId}
              />
            </Suspense>
          ) : (
            <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 sm:p-8 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                    <Clock className="h-3 w-3" />
                    Módulo em desenvolvimento — Arquitetura pronta no Registry
                  </span>
                  <h3 className="text-lg font-serif font-bold text-slate-900 dark:text-white">
                    {activeModule.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeModule.subtitle}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Escopo técnico planejado para este módulo
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {activeModule.capabilities.map((cap) => (
                    <div
                      key={cap}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 flex items-start gap-2.5"
                    >
                      <CheckCircle2 className="h-4 w-4 text-[#b8975a] shrink-0 mt-0.5" />
                      <span className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                        {cap}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <p className="text-[11px] text-slate-400">
                  Enquanto este módulo especializado é finalizado, você pode utilizar a{' '}
                  <strong>Calculadora Cível</strong> para atualizações monetárias gerais pelo BCB.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectModule('civel')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer"
                  >
                    <span>Abrir Calculadora Cível</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseModule}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Voltar às áreas
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
