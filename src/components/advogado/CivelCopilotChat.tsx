'use client';

import { useRef, useState } from 'react';
import {
  Sparkles,
  Upload,
  Send,
  Paperclip,
  X,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  FileText,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  Trash2,
  Play,
} from 'lucide-react';
import type { CivelCopilotPlan, CivelFormState } from '@/lib/civel/schema';

export interface CopilotFileHash {
  fileName: string;
  sha256: string;
  sizeBytes: number;
}

export interface CopilotChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  attachedFileNames?: string[];
  plan?: CivelCopilotPlan;
  engine?: string;
  model?: string;
  applied?: boolean;
  blockedByConflict?: boolean;
}

const QUICK_INSTRUCTION_CHIPS = [
  'Multa contratual de 15% sobre o valor da causa (execução de honorários)',
  'Marco inicial de correção e juros na data da audiência',
  'Cumprimento art. 523 §1º CPC (multa 10% + honorários 10%)',
  'Abater pagamentos parciais comprovados nos anexos',
];

interface CivelCopilotChatProps {
  currentState: CivelFormState;
  messages: CopilotChatMessage[];
  onMessagesChange: (next: CopilotChatMessage[]) => void;
  onApplyPlan: (
    plan: CivelCopilotPlan,
    options: { forceApplyAfterReview?: boolean; messageId: string }
  ) => { applied: boolean; blockedByConflict: boolean; changedCount: number };
  onFileHashesAdded: (hashes: CopilotFileHash[]) => void;
}

function formatConfidenceBadge(conf?: number): string {
  if (typeof conf !== 'number') return '—';
  return `${Math.round(conf * 100)}%`;
}

export default function CivelCopilotChat({
  currentState,
  messages,
  onMessagesChange,
  onApplyPlan,
  onFileHashesAdded,
}: CivelCopilotChatProps) {
  const [open, setOpen] = useState(true);
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [instruction, setInstruction] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [conflictConfirmedIds, setConflictConfirmedIds] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAddFiles = (incomingList: FileList | File[] | null) => {
    const incoming = incomingList ? Array.from(incomingList) : [];
    if (incoming.length === 0) return;
    setAttachedFiles((prev) => {
      const existingKeys = new Set(prev.map((f) => `${f.name}|${f.size}`));
      const merged = [...prev];
      for (const f of incoming) {
        const k = `${f.name}|${f.size}`;
        if (!existingKeys.has(k) && merged.length < 8) {
          existingKeys.add(k);
          merged.push(f);
        }
      }
      return merged;
    });
  };

  const handleSend = async (overrideInstruction?: string) => {
    const textToSend = (overrideInstruction ?? instruction).trim();
    if (!textToSend && attachedFiles.length === 0) return;

    setSending(true);
    setErrorMsg(null);

    const userMsg: CopilotChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: textToSend || 'Analise os documentos anexados e proponha o plano de cálculo cível.',
      timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      attachedFileNames: attachedFiles.map((f) => f.name),
    };

    const nextHistory = [...messages, userMsg];
    onMessagesChange(nextHistory);
    if (!overrideInstruction) setInstruction('');

    try {
      const fd = new FormData();
      fd.append('instruction', userMsg.text);
      fd.append('currentCalcState', JSON.stringify(currentState));
      fd.append(
        'conversationHistory',
        JSON.stringify(
          messages.slice(-6).map((m) => ({
            role: m.role,
            text: m.text,
          }))
        )
      );
      for (const file of attachedFiles) {
        fd.append('files', file);
      }

      const res = await fetch('/api/ai/civel-copilot', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        engine?: string;
        model?: string;
        fileHashes?: CopilotFileHash[];
        plan?: CivelCopilotPlan;
      };

      if (!res.ok || !json.success || !json.plan) {
        setErrorMsg(json.error || 'Falha ao consultar o Copiloto Cível.');
        return;
      }

      if (Array.isArray(json.fileHashes) && json.fileHashes.length > 0) {
        onFileHashesAdded(json.fileHashes);
      }

      const hasConflict = (json.plan.ambiguousFields || []).some((a) => a.severity === 'conflict');
      const assistantMsg: CopilotChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: json.plan.assistantReply,
        timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        plan: json.plan,
        engine: json.engine,
        model: json.model,
        applied: false,
        blockedByConflict: hasConflict,
      };

      onMessagesChange([...nextHistory, assistantMsg]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro de comunicação com o Copiloto.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="no-print bg-white dark:bg-[#1a1a1a] rounded-2xl border border-[#b8975a]/40 shadow-sm overflow-hidden">
      {/* Cabeçalho do Copiloto */}
      <div className="px-4 py-3 bg-gradient-to-r from-[#0f172a] via-[#172136] to-[#1e293b] text-white flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <div className="h-8 w-8 rounded-xl bg-[#b8975a]/20 border border-[#b8975a]/40 flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4 text-[#e2c690]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs sm:text-sm font-bold text-white">
                Assistente de Execução &amp; Cálculo (Chat + PDFs)
              </span>
              <span className="text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                Multi-Anexos · Motor Determinístico
              </span>
            </div>
            <p className="text-[11px] text-slate-300">
              Anexe contrato de honorários, ata de audiência, inicial, sentença ou comprovantes e dê instruções livres — a IA propõe o plano auditável e o motor faz a conta exata.
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onMessagesChange([]);
                setAttachedFiles([]);
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-slate-200 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span>Limpar chat</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[#e2c690] cursor-pointer"
          >
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="p-4 space-y-3.5">
          {/* Chips rápidos de instrução jurídica */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Instruções rápidas:
            </span>
            {QUICK_INSTRUCTION_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={sending}
                onClick={() =>
                  setInstruction((prev) => (prev.trim() ? `${prev.trim()}. ${chip}` : chip))
                }
                className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 hover:bg-[#b8975a]/15 dark:bg-slate-800/80 dark:hover:bg-[#b8975a]/20 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a]/50 transition-all cursor-pointer disabled:opacity-50"
              >
                + {chip}
              </button>
            ))}
          </div>

          {/* Zona de múltiplos anexos */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              handleAddFiles(e.dataTransfer.files);
            }}
            className={`rounded-xl border border-dashed p-3 transition-all space-y-2 ${
              isDragOver
                ? 'border-[#b8975a] bg-[#b8975a]/10'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Paperclip className="h-3.5 w-3.5 text-[#b8975a]" />
                <span>
                  <strong>Anexos da sessão ({attachedFiles.length}/8):</strong> contrato, ata de audiência, inicial, sentença ou comprovantes
                </span>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Upload className="h-3 w-3 text-[#b8975a]" />
                <span>Adicionar PDFs / Imagens</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.txt,image/*"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  handleAddFiles(picked);
                }}
              />
            </div>

            {attachedFiles.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {attachedFiles.map((f, idx) => (
                  <span
                    key={`${f.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  >
                    <FileText className="h-3 w-3 text-[#b8975a]" />
                    <span className="max-w-[200px] truncate">{f.name}</span>
                    <span className="text-[10px] text-slate-400">
                      ({Math.max(1, Math.round(f.size / 1024))} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachedFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Histórico da Conversa */}
          {messages.length > 0 && (
            <div className="max-h-96 overflow-y-auto space-y-3 pr-1">
              {messages.map((msg) => {
                const plan = msg.plan;
                const conflicts = (plan?.ambiguousFields || []).filter(
                  (a) => a.severity === 'conflict'
                );
                const warnings = (plan?.ambiguousFields || []).filter(
                  (a) => a.severity !== 'conflict'
                );
                const isConflictConfirmed = Boolean(conflictConfirmedIds[msg.id]);

                const citations: Array<{
                  block: string;
                  fileName?: string | null;
                  page?: string | null;
                  quote?: string | null;
                  confidence?: number;
                }> = [];

                if (plan?.detectedBasis?.baseAmount || plan?.detectedBasis?.titleType) {
                  citations.push({
                    block: 'Base / Título',
                    fileName: plan.detectedBasis.fileName,
                    page: plan.detectedBasis.page,
                    quote: plan.detectedBasis.sourceQuote,
                    confidence: plan.detectedBasis.confidence,
                  });
                }
                if (
                  plan?.contractualPenalties?.contractualPenaltyPct ||
                  plan?.contractualPenalties?.moratoryPenaltyPct ||
                  plan?.contractualPenalties?.dailyFineAmount
                ) {
                  citations.push({
                    block: 'Multas / Cláusula Penal',
                    fileName: plan.contractualPenalties.fileName,
                    page: plan.contractualPenalties.page,
                    quote: plan.contractualPenalties.sourceQuote,
                    confidence: plan.contractualPenalties.confidence,
                  });
                }
                if (plan?.dates?.correctionStartDate || plan?.dates?.interestStartDate) {
                  citations.push({
                    block: 'Marcos Temporais',
                    fileName: plan.dates.fileName,
                    page: plan.dates.page,
                    quote: plan.dates.sourceQuote,
                    confidence: plan.dates.confidence,
                  });
                }
                if (plan?.indexAndInterest?.indexMode || plan?.indexAndInterest?.interestRatePct) {
                  citations.push({
                    block: 'Índice e Juros',
                    fileName: plan.indexAndInterest.fileName,
                    page: plan.indexAndInterest.page,
                    quote: plan.indexAndInterest.sourceQuote,
                    confidence: plan.indexAndInterest.confidence,
                  });
                }
                if (
                  plan?.executionRules?.applyArt523Fine ||
                  plan?.executionRules?.partialPayments?.length
                ) {
                  citations.push({
                    block: 'Execução / Abatimentos',
                    fileName: plan.executionRules.fileName,
                    page: plan.executionRules.page,
                    quote: plan.executionRules.sourceQuote,
                    confidence: plan.executionRules.confidence,
                  });
                }

                return (
                  <div
                    key={msg.id}
                    className={`rounded-xl p-3.5 text-xs space-y-2.5 ${
                      msg.role === 'user'
                        ? 'bg-slate-900 text-slate-100 ml-8'
                        : 'bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 mr-4'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-bold uppercase tracking-wider opacity-75">
                        {msg.role === 'user' ? 'Você (Advogado)' : `Copiloto Cível (${msg.model || 'IA'})`}
                      </span>
                      <span className="opacity-60">{msg.timestamp}</span>
                    </div>

                    <p className="leading-relaxed whitespace-pre-wrap">{msg.text}</p>

                    {msg.attachedFileNames && msg.attachedFileNames.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {msg.attachedFileNames.map((fn) => (
                          <span
                            key={fn}
                            className="text-[10px] px-2 py-0.5 rounded bg-white/10 text-[#e2c690]"
                          >
                            📎 {fn}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Citações e Confiança por Parâmetro Extraído */}
                    {citations.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {citations.map((cit, idx) => (
                          <div
                            key={`${cit.block}-${idx}`}
                            className="p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-[11px] text-slate-800 dark:text-slate-100">
                                {cit.block}
                              </span>
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                  (cit.confidence ?? 0) >= 0.8
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                Conf. {formatConfidenceBadge(cit.confidence)}
                              </span>
                            </div>
                            {(cit.fileName || cit.page) && (
                              <span className="block text-[10px] text-slate-500 truncate">
                                Fonte: {[cit.fileName, cit.page].filter(Boolean).join(' • ')}
                              </span>
                            )}
                            {cit.quote && (
                              <span className="block text-[10px] italic text-slate-500 line-clamp-2">
                                &ldquo;{cit.quote}&rdquo;
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Alerta de Conflito entre Anexos (BLOQUEIA aplicação sem confirmação) */}
                    {conflicts.length > 0 && (
                      <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 p-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300 font-bold text-[11px]">
                          <ShieldAlert className="h-4 w-4 shrink-0" />
                          <span>
                            Conflito detectado entre anexos — aplicação automática bloqueada
                          </span>
                        </div>
                        {conflicts.map((c, idx) => (
                          <div key={idx} className="text-[11px] text-rose-700 dark:text-rose-200">
                            <strong>{c.label}:</strong> {c.reason}
                            {c.candidates && c.candidates.length > 0 && (
                              <span className="block mt-0.5 font-mono text-[10px]">
                                Valores conflitantes: {c.candidates.join(' vs. ')}
                              </span>
                            )}
                          </div>
                        ))}
                        <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-rose-800 dark:text-rose-200 cursor-pointer pt-1">
                          <input
                            type="checkbox"
                            checked={isConflictConfirmed}
                            onChange={(e) =>
                              setConflictConfirmedIds((prev) => ({
                                ...prev,
                                [msg.id]: e.target.checked,
                              }))
                            }
                            className="h-3.5 w-3.5 accent-rose-600 cursor-pointer"
                          />
                          <span>
                            Revisei o conflito acima e autorizo preencher os campos para conferência manual
                          </span>
                        </label>
                      </div>
                    )}

                    {/* Campos ausentes / avisos */}
                    {warnings.length > 0 && (
                      <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-2.5 space-y-1">
                        <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-bold text-[10px] uppercase">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>Pontos para revisão manual</span>
                        </div>
                        {warnings.map((w, idx) => (
                          <p key={idx} className="text-[11px] text-amber-900 dark:text-amber-200">
                            • <strong>{w.label}:</strong> {w.reason}
                          </p>
                        ))}
                      </div>
                    )}

                    {/* Botão de Aplicar Plano no Motor Determinístico */}
                    {plan && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                        {msg.applied ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Parâmetros aplicados nos campos estruturados A–E!
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-500">
                            Revise as citações e clique para aplicar no motor determinístico:
                          </span>
                        )}

                        <button
                          type="button"
                          disabled={conflicts.length > 0 && !isConflictConfirmed}
                          onClick={() => {
                            const res = onApplyPlan(plan, {
                              forceApplyAfterReview: isConflictConfirmed,
                              messageId: msg.id,
                            });
                            if (res.applied) {
                              onMessagesChange(
                                messages.map((m) =>
                                  m.id === msg.id ? { ...m, applied: true } : m
                                )
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-[11px] font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                        >
                          <Play className="h-3 w-3" />
                          <span>
                            {msg.applied ? 'Reaplicar no Motor' : 'Aplicar no Motor'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg px-3 py-2 text-xs font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-800">
              {errorMsg}
            </div>
          )}

          {/* Barra de envio de instrução livre */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-end gap-2"
          >
            <textarea
              rows={2}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ex: Calcule multa contratual de 15% sobre o valor da causa da inicial anexa, com marco inicial na data da audiência da ata e atualização pelo IPCA-E + juros 1% a.m...."
              className="flex-1 px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
            />
            <button
              type="submit"
              disabled={sending || (!instruction.trim() && attachedFiles.length === 0)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{sending ? 'Analisando...' : 'Enviar'}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
