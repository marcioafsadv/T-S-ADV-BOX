'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  X,
  Video,
  Copy,
  Check,
  MessageCircle,
  CalendarPlus,
  ExternalLink,
  Save,
  Plus,
  Trash2,
  Gavel,
  Clock,
  FileText,
  Users,
  CheckSquare,
  Lightbulb,
  MapPin,
  CheckCircle2,
  Download,
  RotateCcw,
  Sparkles,
  Scale,
  Send,
  Calendar,
  UserCheck,
  Banknote,
  Edit3,
  ShieldCheck,
  Upload,
  Loader2,
  ArrowRightLeft,
} from 'lucide-react';
import {
  buildClientHearingWhatsAppMessage,
  buildClientTransferWhatsAppMessage,
  buildGoogleCalendarUrl,
  computeSettlementSplit,
  downloadReceiptDocument,
  fileToDataUrl,
  formatAuditDateTime,
  isClaimantSettlement,
  openReceiptDocument,
  parseDossier,
  resolveFulfillment,
  serializeDossier,
  type DeadlineDossier,
  type WitnessItem,
} from '@/lib/deadlineDetails';
import {
  diffFromToday,
  formatWhatsAppUrl,
  parseLocalDate,
  toDateKey,
} from '@/lib/businessDays';
import {
  buildStandardDeadlineTitle,
  inferDeadlineTypeLabel,
} from '@/lib/legalDeadlines';
import type { LawyerOption, PrazoFatal, ProcessoAtivo } from '@/lib/types';

interface PrazoDetailDrawerProps {
  deadline: PrazoFatal;
  lawsuit?: ProcessoAtivo | null;
  lawyers: LawyerOption[];
  currentLawyerName?: string;
  clientWhatsappHint?: string;
  onClose: () => void;
  onSave: (updated: {
    id: string;
    titulo: string;
    data_fatal: string;
    prioridade: 'ALTA' | 'MEDIA' | 'BAIXA';
    responsavel_id: string | null;
    tipo: 'PRAZO' | 'AUDIENCIA';
    horario: string | null;
    observacoes: string;
  }) => Promise<void>;
  onReopenDeadline?: (deadline: PrazoFatal) => Promise<void>;
  onOpenCompleteModal: (deadline: PrazoFatal) => void;
  onNotifyClient?: (deadline: PrazoFatal) => void;
  onOpenLawsuit?: (lawsuit: ProcessoAtivo) => void;
  onUploadReceiptFile?: (
    deadlineId: string,
    file: File
  ) => Promise<{ receiptUrl: string; fileName: string }>;
}

type DossierTabId = 'resumo' | 'estrategia' | 'checklist' | 'acesso' | 'intimacao';

function inferTipo(d: PrazoFatal): 'PRAZO' | 'AUDIENCIA' {
  if (d.tipo === 'AUDIENCIA' || d.tipo === 'PRAZO') return d.tipo;
  return /audi[êe]ncia|concilia[çc][ãa]o|instru[çc][ãa]o|per[íi]cia/i.test(d.titulo)
    ? 'AUDIENCIA'
    : 'PRAZO';
}

function extractHorario(d: PrazoFatal): string {
  if (d.horario) return d.horario;
  const dt = new Date(d.data_fatal);
  if (!Number.isNaN(dt.getTime())) {
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    if (`${hh}:${mm}` !== '00:00' && `${hh}:${mm}` !== '18:00') return `${hh}:${mm}`;
  }
  return '';
}

export default function PrazoDetailDrawer({
  deadline,
  lawsuit,
  lawyers,
  clientWhatsappHint,
  onClose,
  onSave,
  onReopenDeadline,
  onOpenCompleteModal,
  onNotifyClient,
  onOpenLawsuit,
  onUploadReceiptFile,
}: PrazoDetailDrawerProps) {
  const initialTipo = inferTipo(deadline);

  const [activeTab, setActiveTab] = useState<DossierTabId>('resumo');
  const [tipo, setTipo] = useState<'PRAZO' | 'AUDIENCIA'>(initialTipo);
  const [titulo, setTitulo] = useState(deadline.titulo);
  const [dateStr, setDateStr] = useState(() => toDateKey(parseLocalDate(deadline.data_fatal)));
  const [horario, setHorario] = useState(() => extractHorario(deadline));
  const [prioridade, setPrioridade] = useState<'ALTA' | 'MEDIA' | 'BAIXA'>(deadline.prioridade);
  const [responsavelId, setResponsavelId] = useState<string>(deadline.responsavel_id || '');

  const [dossier, setDossier] = useState<DeadlineDossier>(() => {
    const parsed = parseDossier(deadline.observacoes, initialTipo);
    if (!parsed.clientWhatsapp && clientWhatsappHint) {
      return { ...parsed, clientWhatsapp: clientWhatsappHint };
    }
    return parsed;
  });

  // Estados auxiliares
  const [newWitnessName, setNewWitnessName] = useState('');
  const [newWitnessPhone, setNewWitnessPhone] = useState('');
  const [newCheckLabel, setNewCheckLabel] = useState('');
  const [editingIntimation, setEditingIntimation] = useState(false);

  const fulfillment = resolveFulfillment(deadline);
  const [reopening, setReopening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'deposit' | 'transfer' | null>(null);

  // Fechar com ESC
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const copyText = (key: string, val: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleAddWitness = () => {
    if (!newWitnessName.trim()) return;
    const next: WitnessItem = {
      id: `w-${Date.now()}`,
      name: newWitnessName.trim(),
      phone: newWitnessPhone.trim(),
      status: 'pendente',
    };
    setDossier((prev) => ({ ...prev, witnesses: [...prev.witnesses, next] }));
    setNewWitnessName('');
    setNewWitnessPhone('');
  };

  const handleAddChecklist = () => {
    if (!newCheckLabel.trim()) return;
    setDossier((prev) => ({
      ...prev,
      checklist: [
        ...prev.checklist,
        { id: `chk-${Date.now()}`, label: newCheckLabel.trim(), done: false },
      ],
    }));
    setNewCheckLabel('');
  };

  const buildUpdatedPayload = () => {
    const isoDate = horario
      ? new Date(`${dateStr}T${horario}:00`).toISOString()
      : new Date(`${dateStr}T18:00:00`).toISOString();

    const latestFulfillment =
      parseDossier(deadline.observacoes, tipo).fulfillment ?? dossier.fulfillment ?? null;

    return {
      id: deadline.id,
      titulo: titulo.trim() || deadline.titulo,
      data_fatal: isoDate,
      prioridade,
      responsavel_id: responsavelId || null,
      tipo,
      horario: horario || null,
      observacoes: serializeDossier({
        ...dossier,
        fulfillment: latestFulfillment,
      }),
    };
  };

  const handleSaveAll = async (overrideDossier?: DeadlineDossier) => {
    setSaving(true);
    try {
      const basePayload = buildUpdatedPayload();
      const targetDossier = overrideDossier || dossier;
      const latestFulfillment =
        parseDossier(deadline.observacoes, tipo).fulfillment ?? targetDossier.fulfillment ?? null;
      await onSave({
        ...basePayload,
        observacoes: serializeDossier({
          ...targetDossier,
          fulfillment: latestFulfillment,
        }),
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2400);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadSettlementReceipt = async (
    slot: 'deposit' | 'transfer',
    file: File | null
  ) => {
    if (!file) return;
    setUploadingSlot(slot);
    try {
      let receiptUrl = '';
      let fileName = file.name;
      if (onUploadReceiptFile) {
        const res = await onUploadReceiptFile(deadline.id, file);
        receiptUrl = res.receiptUrl;
        fileName = res.fileName || file.name;
      } else {
        receiptUrl = await fileToDataUrl(file);
      }

      const nowIso = new Date().toISOString();
      const nextDossier: DeadlineDossier =
        slot === 'deposit'
          ? {
              ...dossier,
              isSettlementPayment: true,
              settlementSide: 'reclamante',
              settlementDepositReceived: true,
              settlementDepositReceivedAt: nowIso,
              settlementDepositReceiptUrl: receiptUrl,
              settlementDepositReceiptName: fileName,
            }
          : {
              ...dossier,
              isSettlementPayment: true,
              settlementSide: 'reclamante',
              settlementClientTransferred: true,
              settlementClientTransferredAt: nowIso,
              settlementClientTransferReceiptUrl: receiptUrl,
              settlementClientTransferReceiptName: fileName,
            };

      setDossier(nextDossier);
      await handleSaveAll(nextDossier);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao anexar comprovante: ' + msg);
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleCompleteWithSync = async () => {
    const payload = buildUpdatedPayload();
    setSaving(true);
    try {
      await onSave(payload);
    } catch {
      // Mesmo em caso de falha de rede ao salvar rascunho, permite seguir para conclusão
    } finally {
      setSaving(false);
    }
    onOpenCompleteModal({
      ...deadline,
      ...payload,
    });
  };

  const handleReopen = async () => {
    if (!onReopenDeadline) return;
    setReopening(true);
    try {
      await onReopenDeadline(deadline);
    } finally {
      setReopening(false);
    }
  };

  const clientDisplayName =
    deadline.cliente_nome ||
    lawsuit?.client_name ||
    lawsuit?.active_parties?.split(',')[0] ||
    'Cliente';

  const responsavelNome = useMemo(() => {
    if (!responsavelId) return 'Não atribuído';
    return lawyers.find((l) => l.id === responsavelId)?.full_name || 'Não atribuído';
  }, [lawyers, responsavelId]);

  const dateDiff = useMemo(() => diffFromToday(dateStr), [dateStr]);
  const formattedDateBr = useMemo(() => {
    const dt = parseLocalDate(dateStr);
    return dt.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }, [dateStr]);

  const waMessage = buildClientHearingWhatsAppMessage({
    clientName: clientDisplayName,
    processNumber: deadline.processo_numero,
    title: titulo,
    dateIso: dateStr,
    time: horario,
    dossier,
  });

  const waDirectUrl = formatWhatsAppUrl(dossier.clientWhatsapp, waMessage);
  const gcalUrl = buildGoogleCalendarUrl({
    title: titulo,
    processNumber: deadline.processo_numero,
    dateIso: dateStr,
    time: horario,
    dossier,
  });

  const doneCount = dossier.checklist.filter((c) => c.done).length;
  const totalCheck = dossier.checklist.length;
  const checkPct = totalCheck > 0 ? Math.round((doneCount / totalCheck) * 100) : 0;

  const hasStrategyContent = Boolean(
    dossier.strategy.trim() ||
      dossier.settlementMin.trim() ||
      dossier.settlementMax.trim() ||
      dossier.isSettlementPayment
  );
  const hasAccessOrWitness = Boolean(
    dossier.meetingLink.trim() ||
      dossier.locationAddress.trim() ||
      dossier.witnesses.length > 0
  );
  const hasIntimation = Boolean(dossier.intimationText.trim() || dossier.originNote.trim());

  const statusBadge = (() => {
    if (deadline.status === 'CONCLUIDO') {
      return {
        label: 'Cumprido',
        pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
        dot: 'bg-emerald-400',
      };
    }
    if (dateDiff.statusBucket === 'vencido') {
      return {
        label: `Vencido há ${Math.abs(dateDiff.businessDays)} d.ú.`,
        pill: 'bg-red-500/20 text-red-200 border-red-400/35',
        dot: 'bg-red-400',
      };
    }
    if (dateDiff.statusBucket === 'hoje') {
      return {
        label: 'Vence Hoje',
        pill: 'bg-amber-500/20 text-amber-200 border-amber-400/35',
        dot: 'bg-amber-400',
      };
    }
    return {
      label: `Em ${dateDiff.businessDays} ${dateDiff.businessDays === 1 ? 'dia útil' : 'dias úteis'}`,
      pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
      dot: 'bg-emerald-400',
    };
  })();

  const priorityBadge = (() => {
    if (prioridade === 'ALTA') {
      return {
        label: 'Prioridade Alta',
        headerClass: 'bg-red-500/15 text-red-200 border-red-400/30',
        cardClass: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25',
      };
    }
    if (prioridade === 'MEDIA') {
      return {
        label: 'Prioridade Média',
        headerClass: 'bg-amber-500/15 text-amber-200 border-amber-400/30',
        cardClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
      };
    }
    return {
      label: 'Prioridade Baixa',
      headerClass: 'bg-white/10 text-slate-300 border-white/15',
      cardClass: 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300/60 dark:border-slate-700',
    };
  })();

  const tabs: Array<{
    id: DossierTabId;
    label: string;
    icon: typeof Scale;
    badge: string | null;
  }> = [
    { id: 'resumo', label: 'Resumo', icon: Scale, badge: null },
    {
      id: 'estrategia',
      label: 'Estratégia & Acordo',
      icon: Lightbulb,
      badge: hasStrategyContent ? '✓' : null,
    },
    {
      id: 'checklist',
      label: 'Checklist',
      icon: CheckSquare,
      badge: totalCheck > 0 ? `${doneCount}/${totalCheck}` : null,
    },
    {
      id: 'acesso',
      label: tipo === 'AUDIENCIA' ? 'Sala & Testemunhas' : 'Local & Testemunhas',
      icon: Video,
      badge:
        dossier.witnesses.length > 0
          ? String(dossier.witnesses.length)
          : hasAccessOrWitness
            ? '●'
            : null,
    },
    {
      id: 'intimacao',
      label: 'Intimação',
      icon: FileText,
      badge: hasIntimation ? 'Teor' : null,
    },
  ];

  const inputClass =
    'w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white transition-colors';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-md transition-all duration-300">
      {/* Overlay para fechar ao clicar fora */}
      <div className="absolute inset-0 cursor-default" onClick={onClose} />

      <div className="relative w-full max-w-4xl max-h-[92vh] bg-white dark:bg-[#13161e] rounded-3xl shadow-[0_30px_90px_-15px_rgba(15,23,42,0.6)] border border-slate-200/80 dark:border-[#b8975a]/25 flex flex-col overflow-hidden z-10">
        {/* Header Executivo Escuro + Dourado (mesmo padrão de Detalhamento da Causa) */}
        <div className="relative px-6 py-5 bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white border-b border-[#b8975a]/30 shrink-0">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="min-w-0 space-y-1.5 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] uppercase font-extrabold text-[#e2c690] tracking-[0.14em]">
                  {tipo === 'AUDIENCIA' ? (
                    <>
                      <Gavel className="h-3.5 w-3.5 text-[#b8975a]" />
                      Dossiê da Audiência
                    </>
                  ) : (
                    <>
                      <Clock className="h-3.5 w-3.5 text-[#b8975a]" />
                      Dossiê do Prazo Fatal
                    </>
                  )}
                </span>

                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge.pill}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${statusBadge.dot}`} />
                  {statusBadge.label}
                </span>

                <span
                  className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${priorityBadge.headerClass}`}
                >
                  {priorityBadge.label}
                </span>

                {lawsuit?.court && (
                  <span className="hidden lg:inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-white/10 text-slate-200 border border-white/10 truncate max-w-[260px]">
                    {lawsuit.court}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-lg sm:text-xl font-mono font-bold tracking-tight text-white">
                  {deadline.processo_numero}
                </h4>

                <button
                  type="button"
                  onClick={() => copyText('cnj', deadline.processo_numero)}
                  title="Copiar número CNJ"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer border ${
                    copiedKey === 'cnj'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : 'bg-white/10 hover:bg-white/15 text-slate-200 hover:text-[#e2c690] border-white/15'
                  }`}
                >
                  {copiedKey === 'cnj' ? (
                    <>
                      <Check className="h-3 w-3" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span className="hidden sm:inline">Copiar</span>
                    </>
                  )}
                </button>

                {lawsuit && onOpenLawsuit && (
                  <button
                    type="button"
                    onClick={() => onOpenLawsuit(lawsuit)}
                    title="Abrir Detalhamento Completo do Processo"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-white/10 hover:bg-[#b8975a]/25 text-slate-200 hover:text-[#e2c690] border border-white/15 hover:border-[#b8975a]/45 transition-all cursor-pointer"
                  >
                    <Scale className="h-3 w-3" />
                    <span className="hidden sm:inline">Ver Processo</span>
                  </button>
                )}
              </div>

              <p className="text-xs sm:text-[13px] font-semibold text-[#e2c690] leading-snug line-clamp-2 max-w-2xl">
                {titulo}
              </p>

              <p className="text-xs text-slate-300 truncate max-w-2xl">
                <span className="font-semibold text-white">
                  {lawsuit?.active_parties || clientDisplayName}
                </span>
                {lawsuit?.passive_parties ? (
                  <>
                    <span className="text-[#b8975a] mx-1.5 font-bold">×</span>
                    <span className="text-slate-300">{lawsuit.passive_parties}</span>
                  </>
                ) : lawsuit?.comarca ? (
                  <>
                    <span className="text-[#b8975a] mx-1.5">•</span>
                    <span className="text-slate-300">{lawsuit.comarca}</span>
                  </>
                ) : null}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 self-end md:self-start">
              <Link
                href={`/dashboard/advogado/ged?prazoId=${encodeURIComponent(deadline.id)}`}
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl bg-[#b8975a]/20 hover:bg-[#b8975a]/30 text-[#e2c690] border border-[#b8975a]/45 text-xs font-bold transition-all flex items-center gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#e2c690]" />
                <span>Elaborar (IA)</span>
              </Link>

              {deadline.status === 'PENDENTE' ? (
                <button
                  type="button"
                  onClick={handleCompleteWithSync}
                  disabled={saving}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#07140d] text-xs font-extrabold shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Cumprir Prazo</span>
                </button>
              ) : (
                onReopenDeadline && (
                  <button
                    type="button"
                    disabled={reopening}
                    onClick={handleReopen}
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-amber-500/20 text-slate-100 hover:text-amber-200 border border-white/15 hover:border-amber-400/40 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{reopening ? 'Retornando...' : 'Retornar p/ fila'}</span>
                  </button>
                )
              )}

              <button
                type="button"
                onClick={onClose}
                title="Fechar dossiê"
                aria-label="Fechar dossiê"
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white border border-white/10 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Menu de Abas Moderno (Segmented Pills - idêntico ao Detalhamento da Causa) */}
        <div className="px-5 py-3 bg-white dark:bg-[#13161e] border-b border-slate-200/80 dark:border-slate-800 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800 min-w-max">
            {tabs.map((tab) => {
              const IconComp = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <IconComp
                    className={`h-3.5 w-3.5 ${
                      active ? 'text-[#e2c690] dark:text-[#111111]' : 'text-slate-400'
                    }`}
                  />
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
                        active
                          ? 'bg-white/15 dark:bg-black/15 text-[#e2c690] dark:text-[#111111]'
                          : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Conteúdo Principal com Rolagem Suave */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-slate-50/70 dark:bg-[#0f1218] text-slate-800 dark:text-slate-300">
          {/* ============================================================== */}
          {/* TAB 1: RESUMO EXECUTIVO                                        */}
          {/* ============================================================== */}
          {activeTab === 'resumo' && (
            <div className="space-y-4">
              {/* 3 Cards de Destaque Rápido (espelhando o layout de Detalhamento da Causa) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* KPI 1: Data Fatal & Contagem */}
                <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                  <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    {tipo === 'AUDIENCIA' ? 'Data da Audiência' : 'Data Fatal'}
                  </span>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white font-mono">
                      {formattedDateBr}
                    </span>
                    {horario && (
                      <span className="text-xs font-semibold text-[#8c6b39] dark:text-[#e2c690] font-mono">
                        às {horario}
                      </span>
                    )}
                  </div>
                  <span
                    className={`mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                      deadline.status === 'CONCLUIDO'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : dateDiff.statusBucket === 'vencido'
                          ? 'text-red-600 dark:text-red-400'
                          : dateDiff.statusBucket === 'hoje'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        deadline.status === 'CONCLUIDO'
                          ? 'bg-emerald-500'
                          : dateDiff.statusBucket === 'vencido'
                            ? 'bg-red-500'
                            : dateDiff.statusBucket === 'hoje'
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                      }`}
                    />
                    {deadline.status === 'CONCLUIDO'
                      ? 'Prazo cumprido'
                      : dateDiff.statusBucket === 'vencido'
                        ? `Venceu há ${Math.abs(dateDiff.businessDays)} d.ú. (${Math.abs(dateDiff.calendarDays)} d.c.)`
                        : dateDiff.statusBucket === 'hoje'
                          ? 'Último dia para cumprimento'
                          : `Faltam ${dateDiff.businessDays} d.ú. (${dateDiff.calendarDays} corridos)`}
                  </span>
                </div>

                {/* KPI 2: Responsável & Prioridade */}
                <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                  <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    Advogado Responsável
                  </span>
                  <span className="mt-1 block text-sm font-bold text-slate-900 dark:text-white truncate">
                    {responsavelNome}
                  </span>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${priorityBadge.cardClass}`}
                    >
                      {priorityBadge.label}
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {tipo === 'AUDIENCIA' ? 'Audiência' : 'Prazo'}
                    </span>
                  </div>
                </div>

                {/* KPI 3: Checklist / Cumprimento */}
                <button
                  type="button"
                  onClick={() => setActiveTab('checklist')}
                  className="text-left p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 hover:border-[#b8975a]/60 shadow-xs transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Preparação
                    </span>
                    <span className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690]">
                      {checkPct}%
                    </span>
                  </div>
                  <span className="mt-1 block text-sm font-bold text-slate-900 dark:text-white">
                    {doneCount} de {totalCheck} {totalCheck === 1 ? 'item' : 'itens'}
                  </span>
                  <div className="mt-2 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${checkPct}%` }}
                      className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                    />
                  </div>
                </button>
              </div>

              {/* BANNER: STATUS CUMPRIDO + PROTOCOLO & COMPROVANTE */}
              {deadline.status === 'CONCLUIDO' && (
                <section className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-emerald-300/80 dark:border-emerald-800/70 shadow-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0">
                        <ShieldCheck className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h5 className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                          Prazo Cumprido e Registrado
                        </h5>
                        {fulfillment?.completedAt ? (
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                            Concluído por <strong className="text-slate-900 dark:text-white">{fulfillment.completedBy}</strong> em{' '}
                            {formatAuditDateTime(fulfillment.completedAt)}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-500 mt-0.5">
                            Este compromisso já consta como cumprido na agenda do escritório.
                          </p>
                        )}
                      </div>
                    </div>

                    {fulfillment && (fulfillment.protocolNumber || fulfillment.receiptUrl) && (
                      <div className="flex flex-wrap items-center gap-2">
                        {fulfillment.protocolNumber && (
                          <button
                            type="button"
                            onClick={() => copyText('proto', fulfillment.protocolNumber)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 hover:border-[#b8975a] cursor-pointer"
                          >
                            <span>Protocolo: {fulfillment.protocolNumber}</span>
                            {copiedKey === 'proto' ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 text-slate-400" />
                            )}
                          </button>
                        )}

                        {fulfillment.receiptUrl && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                openReceiptDocument(
                                  fulfillment.receiptUrl,
                                  fulfillment.receiptFileName || 'comprovante-protocolo.pdf'
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>Abrir Comprovante</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                downloadReceiptDocument(
                                  fulfillment.receiptUrl,
                                  fulfillment.receiptFileName || 'comprovante-protocolo.pdf'
                                )
                              }
                              className="inline-flex items-center gap-1 p-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#b8975a] cursor-pointer"
                              title="Baixar comprovante"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {fulfillment?.completionNotes && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="font-bold text-slate-700 dark:text-slate-200">Obs. do cumprimento:</span>{' '}
                      {fulfillment.completionNotes}
                    </p>
                  )}
                </section>
              )}

              {/* BANNER: SALA TELEPRESENCIAL PRONTA (quando há link cadastrado) */}
              {dossier.meetingLink.trim() && (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white border border-[#b8975a]/40 shadow-sm space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-400/30 shrink-0">
                        <Video className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#e2c690]">
                          Sala Telepresencial Pronta
                        </span>
                        <span className="block text-xs text-slate-300 truncate max-w-md font-mono">
                          {dossier.meetingLink}
                        </span>
                      </div>
                    </div>

                    <a
                      href={dossier.meetingLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#07140d] font-extrabold text-xs shadow-md transition-all shrink-0"
                    >
                      <Video className="h-4 w-4" />
                      <span>Entrar na Audiência Agora</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  {(dossier.meetingId || dossier.meetingPassword) && (
                    <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-white/10 text-xs">
                      {dossier.meetingId && (
                        <button
                          type="button"
                          onClick={() => copyText('mid', dossier.meetingId)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer"
                        >
                          <span className="text-slate-400">ID:</span>
                          <strong className="font-mono">{dossier.meetingId}</strong>
                          {copiedKey === 'mid' ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3 text-slate-400" />
                          )}
                        </button>
                      )}
                      {dossier.meetingPassword && (
                        <button
                          type="button"
                          onClick={() => copyText('mpwd', dossier.meetingPassword)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer"
                        >
                          <span className="text-slate-400">Senha:</span>
                          <strong className="font-mono">{dossier.meetingPassword}</strong>
                          {copiedKey === 'mpwd' ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3 text-slate-400" />
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* BANNER: PAGAMENTO DE ACORDO (com controle de Repasse Reclamante 70/30 e Duplo Comprovante) */}
              {dossier.isSettlementPayment && (() => {
                const claimantMode = isClaimantSettlement(dossier);
                const feePct = dossier.settlementFeePercent ?? 30;
                const split = computeSettlementSplit(dossier.settlementAmount, feePct, {
                  feeMode: dossier.settlementFeeMode,
                  fixedFeeRaw: dossier.settlementFixedFeeAmount,
                  feeLabel: dossier.settlementFeeLabel,
                });
                const depositUrl = dossier.settlementDepositReceiptUrl || '';
                const depositName =
                  dossier.settlementDepositReceiptName || 'comprovante-reclamada.pdf';
                const transferUrl =
                  dossier.settlementClientTransferReceiptUrl ||
                  (claimantMode && deadline.status === 'CONCLUIDO' ? fulfillment?.receiptUrl || '' : '');
                const transferName =
                  dossier.settlementClientTransferReceiptName ||
                  (claimantMode && deadline.status === 'CONCLUIDO'
                    ? fulfillment?.receiptFileName || 'comprovante-repasse-cliente.pdf'
                    : 'comprovante-repasse-cliente.pdf');

                const depositConfirmed = Boolean(dossier.settlementDepositReceived || depositUrl);
                const transferConfirmed = Boolean(
                  dossier.settlementClientTransferred || transferUrl
                );

                const transferWaMsg = buildClientTransferWhatsAppMessage({
                  clientName: clientDisplayName,
                  processNumber: deadline.processo_numero,
                  installmentLabel: dossier.settlementInstallment,
                  amountRaw: dossier.settlementAmount,
                  feePercent: feePct,
                  feeMode: dossier.settlementFeeMode,
                  fixedFeeRaw: dossier.settlementFixedFeeAmount,
                  feeLabel: dossier.settlementFeeLabel,
                });
                const transferWaUrl = formatWhatsAppUrl(dossier.clientWhatsapp, transferWaMsg);

                return (
                  <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#161a24] border border-[#b8975a]/45 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                          <Banknote className="h-3.5 w-3.5" />
                          {claimantMode
                            ? 'Acordo Reclamante • Depósito & Repasse'
                            : 'Dados do Pagamento de Acordo'}
                        </h5>
                        {dossier.settlementInstallment && (
                          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30">
                            Parcela {dossier.settlementInstallment}
                          </span>
                        )}
                      </div>

                      {/* Alternância Reclamante (Receber & Repassar) vs Reclamada (Cliente Paga) */}
                      <div className="flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() =>
                            setDossier((prev) => ({
                              ...prev,
                              settlementSide: 'reclamante',
                              settlementFeePercent: prev.settlementFeePercent ?? 30,
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                            claimantMode
                              ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-xs'
                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                          }`}
                        >
                          Receber p/ Repasse
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDossier((prev) => ({ ...prev, settlementSide: 'reclamada' }))
                          }
                          className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                            !claimantMode
                              ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-xs'
                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                          }`}
                        >
                          Cliente Paga
                        </button>
                      </div>
                    </div>

                    {claimantMode ? (
                      <>
                        {/* Quadro de Divisão 100% / 70% Cliente / 30% Escritório */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                              Depósito Reclamada (100%)
                            </span>
                            <span className="mt-1 block text-base font-extrabold text-slate-900 dark:text-white">
                              {split.gross > 0 ? split.grossFormatted : dossier.settlementAmount || '—'}
                            </span>
                            <span className="block text-[10px] text-slate-400 mt-0.5 truncate">
                              {dossier.settlementPaymentInfo || 'Conta do escritório'}
                            </span>
                          </div>

                          <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-800/60">
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                              Repasse ao Cliente ({split.clientPercent}%)
                            </span>
                            <span className="mt-1 block text-base font-extrabold text-emerald-700 dark:text-emerald-300">
                              {split.gross > 0 ? split.clientNetFormatted : '—'}
                            </span>
                            <span className="block text-[10px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5 truncate">
                              {dossier.settlementBeneficiary || clientDisplayName}
                            </span>
                          </div>

                          <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-[#b8975a]/40">
                            <div className="flex items-center justify-between gap-1">
                              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                                Honorários Escritório
                              </span>
                              <div className="inline-flex items-center gap-0.5">
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="1"
                                  value={feePct}
                                  onChange={(e) =>
                                    setDossier((prev) => ({
                                      ...prev,
                                      settlementFeePercent: Math.max(
                                        0,
                                        Math.min(100, Number(e.target.value) || 0)
                                      ),
                                    }))
                                  }
                                  className="w-11 px-1.5 py-0.5 text-[10px] font-extrabold text-center rounded bg-white dark:bg-[#161a24] border border-[#b8975a]/40 text-slate-900 dark:text-white"
                                />
                                <span className="text-[10px] font-bold text-[#8c6b39] dark:text-[#e2c690]">
                                  %
                                </span>
                              </div>
                            </div>
                            <span className="mt-1 block text-base font-extrabold text-[#8c6b39] dark:text-[#e2c690]">
                              {split.gross > 0 ? split.officeFeeFormatted : '—'}
                            </span>
                            <span className="block text-[10px] text-slate-500 mt-0.5">
                              {dossier.settlementFeeLaunched
                                ? '✓ Lançado em Honorários'
                                : 'Retido na conta Torres & Silva'}
                            </span>
                          </div>
                        </div>

                        {/* Duplo Comprovante: Etapa 1 (Reclamada) + Etapa 2 (Repasse Cliente) */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {/* Etapa 1: Depósito pela Reclamada */}
                          <div
                            className={`p-3.5 rounded-xl border space-y-2.5 ${
                              depositConfirmed
                                ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200/80 dark:border-emerald-800/60'
                                : 'bg-slate-50/80 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                1. Depósito pela Reclamada
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  depositConfirmed
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {depositConfirmed ? 'Confirmado ✓' : 'Aguardando'}
                              </span>
                            </div>

                            {depositUrl ? (
                              <div className="space-y-2">
                                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                                  {depositName}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openReceiptDocument(depositUrl, depositName)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-[11px] font-bold cursor-pointer"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    <span>Abrir</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => downloadReceiptDocument(depositUrl, depositName)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                                  >
                                    <Download className="h-3 w-3" />
                                  </button>
                                  <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#8c6b39] dark:text-[#e2c690] cursor-pointer">
                                    <span>Trocar</span>
                                    <input
                                      type="file"
                                      accept="application/pdf,image/png,image/jpeg,image/webp"
                                      className="hidden"
                                      disabled={uploadingSlot !== null}
                                      onChange={(e) => {
                                        const f = e.target.files?.[0] || null;
                                        e.target.value = '';
                                        void handleUploadSettlementReceipt('deposit', f);
                                      }}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDossier((prev) => ({
                                        ...prev,
                                        settlementDepositReceived: false,
                                        settlementDepositReceiptUrl: '',
                                        settlementDepositReceiptName: '',
                                      }))
                                    }
                                    className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                                    title="Remover comprovante"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#b8975a] bg-white dark:bg-[#161a24] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors">
                                  {uploadingSlot === 'deposit' ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b8975a]" />
                                  ) : (
                                    <Upload className="h-3.5 w-3.5 text-[#b8975a]" />
                                  )}
                                  <span>
                                    {uploadingSlot === 'deposit'
                                      ? 'Enviando...'
                                      : 'Anexar Comprovante da Reclamada'}
                                  </span>
                                  <input
                                    type="file"
                                    accept="application/pdf,image/png,image/jpeg,image/webp"
                                    className="hidden"
                                    disabled={uploadingSlot !== null}
                                    onChange={(e) => {
                                      const f = e.target.files?.[0] || null;
                                      e.target.value = '';
                                      void handleUploadSettlementReceipt('deposit', f);
                                    }}
                                  />
                                </label>
                                <label className="flex items-center gap-2 text-[11px] text-slate-500 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(dossier.settlementDepositReceived)}
                                    onChange={(e) =>
                                      setDossier((prev) => ({
                                        ...prev,
                                        settlementDepositReceived: e.target.checked,
                                        settlementDepositReceivedAt: e.target.checked
                                          ? new Date().toISOString()
                                          : '',
                                      }))
                                    }
                                    className="accent-emerald-600 cursor-pointer"
                                  />
                                  <span>Depósito conferido na conta do escritório</span>
                                </label>
                              </div>
                            )}
                          </div>

                          {/* Etapa 2: Repasse ao Cliente (70%) */}
                          <div
                            className={`p-3.5 rounded-xl border space-y-2.5 ${
                              transferConfirmed
                                ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200/80 dark:border-emerald-800/60'
                                : 'bg-slate-50/80 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                2. Repasse ao Cliente ({split.clientPercent}%)
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  transferConfirmed
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                }`}
                              >
                                {transferConfirmed ? 'Repassado ✓' : 'Aguardando'}
                              </span>
                            </div>

                            {transferUrl ? (
                              <div className="space-y-2">
                                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                                  {transferName}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openReceiptDocument(transferUrl, transferName)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    <span>Abrir Repasse</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => downloadReceiptDocument(transferUrl, transferName)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                                  >
                                    <Download className="h-3 w-3" />
                                  </button>
                                  <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#8c6b39] dark:text-[#e2c690] cursor-pointer">
                                    <span>Trocar</span>
                                    <input
                                      type="file"
                                      accept="application/pdf,image/png,image/jpeg,image/webp"
                                      className="hidden"
                                      disabled={uploadingSlot !== null}
                                      onChange={(e) => {
                                        const f = e.target.files?.[0] || null;
                                        e.target.value = '';
                                        void handleUploadSettlementReceipt('transfer', f);
                                      }}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDossier((prev) => ({
                                        ...prev,
                                        settlementClientTransferred: false,
                                        settlementClientTransferReceiptUrl: '',
                                        settlementClientTransferReceiptName: '',
                                      }))
                                    }
                                    className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                                    title="Remover comprovante"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-emerald-300 dark:border-emerald-800 hover:border-emerald-500 bg-white dark:bg-[#161a24] text-xs font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer transition-colors">
                                  {uploadingSlot === 'transfer' ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                                  ) : (
                                    <Upload className="h-3.5 w-3.5 text-emerald-600" />
                                  )}
                                  <span>
                                    {uploadingSlot === 'transfer'
                                      ? 'Enviando...'
                                      : 'Anexar Comprovante de Repasse'}
                                  </span>
                                  <input
                                    type="file"
                                    accept="application/pdf,image/png,image/jpeg,image/webp"
                                    className="hidden"
                                    disabled={uploadingSlot !== null}
                                    onChange={(e) => {
                                      const f = e.target.files?.[0] || null;
                                      e.target.value = '';
                                      void handleUploadSettlementReceipt('transfer', f);
                                    }}
                                  />
                                </label>
                                <label className="flex items-center gap-2 text-[11px] text-slate-500 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(dossier.settlementClientTransferred)}
                                    onChange={(e) =>
                                      setDossier((prev) => ({
                                        ...prev,
                                        settlementClientTransferred: e.target.checked,
                                        settlementClientTransferredAt: e.target.checked
                                          ? new Date().toISOString()
                                          : '',
                                      }))
                                    }
                                    className="accent-emerald-600 cursor-pointer"
                                  />
                                  <span>Repasse realizado ao cliente</span>
                                </label>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* PIX do Cliente + Ações Rápidas de Prestação do Repasse */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <div className="flex-1 flex items-center gap-1.5 min-w-0">
                            <input
                              type="text"
                              value={dossier.settlementClientPix || ''}
                              onChange={(e) =>
                                setDossier((prev) => ({
                                  ...prev,
                                  settlementClientPix: e.target.value,
                                }))
                              }
                              placeholder="Chave PIX / Conta do Cliente p/ repasse..."
                              className="flex-1 px-2.5 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                            {dossier.settlementClientPix && (
                              <button
                                type="button"
                                onClick={() =>
                                  copyText('clipix', dossier.settlementClientPix || '')
                                }
                                className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                              >
                                {copiedKey === 'clipix' ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => copyText('transfermsg', transferWaMsg)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              {copiedKey === 'transfermsg' ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-500" />
                                  <span>Resumo copiado!</span>
                                </>
                              ) : (
                                <>
                                  <ArrowRightLeft className="h-3 w-3 text-[#b8975a]" />
                                  <span>Copiar Prestação ({split.clientPercent}/{split.feePercent})</span>
                                </>
                              )}
                            </button>
                            {transferWaUrl && (
                              <a
                                href={transferWaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                              >
                                <MessageCircle className="h-3 w-3" />
                                <span>Avisar Repasse</span>
                              </a>
                            )}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-bold">Valor</span>
                          <span className="font-bold text-slate-900 dark:text-white mt-0.5 block">
                            {dossier.settlementAmount || 'Não informado'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-bold">Beneficiário(a)</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                            {dossier.settlementBeneficiary || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-bold">Pix / Dados Bancários</span>
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block break-all">
                            {dossier.settlementPaymentInfo || '—'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* GRID EXECUTIVO 2 COLUNAS (Espelhando "Capa do Processo" + "Partes e Envolvidos") */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Coluna Esquerda: Dados do Compromisso */}
                <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5" />
                      Dados do Compromisso
                    </h5>
                    <button
                      type="button"
                      onClick={() => {
                        const autor =
                          lawsuit?.active_parties ||
                          deadline.cliente_nome ||
                          lawsuit?.client_name ||
                          '';
                        const reu = lawsuit?.passive_parties || '';
                        const tipoLabel = inferDeadlineTypeLabel(titulo, tipo);
                        setTitulo(
                          buildStandardDeadlineTitle({
                            autor,
                            reu,
                            processo: deadline.processo_numero,
                            tipoPrazo: tipoLabel,
                            fallbackTipo: tipo,
                          })
                        );
                      }}
                      className="text-[10px] font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                    >
                      Padronizar título
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                        Título / Ato
                      </label>
                      <input
                        type="text"
                        value={titulo}
                        onChange={(e) => setTitulo(e.target.value)}
                        className={`${inputClass} font-semibold`}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                          Tipo
                        </label>
                        <select
                          value={tipo}
                          onChange={(e) => setTipo(e.target.value as 'PRAZO' | 'AUDIENCIA')}
                          className={inputClass}
                        >
                          <option value="PRAZO">Prazo</option>
                          <option value="AUDIENCIA">Audiência</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                          Prioridade
                        </label>
                        <select
                          value={prioridade}
                          onChange={(e) =>
                            setPrioridade(e.target.value as 'ALTA' | 'MEDIA' | 'BAIXA')
                          }
                          className={inputClass}
                        >
                          <option value="ALTA">Alta</option>
                          <option value="MEDIA">Média</option>
                          <option value="BAIXA">Baixa</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                          Data Fatal
                        </label>
                        <input
                          type="date"
                          value={dateStr}
                          onChange={(e) => setDateStr(e.target.value)}
                          className={`${inputClass} font-mono`}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                          Horário
                        </label>
                        <input
                          type="time"
                          value={horario}
                          onChange={(e) => setHorario(e.target.value)}
                          className={`${inputClass} font-mono`}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1 flex items-center gap-1">
                        <UserCheck className="h-3 w-3 text-slate-400" />
                        Advogado Responsável
                      </label>
                      <select
                        value={responsavelId}
                        onChange={(e) => setResponsavelId(e.target.value)}
                        className={inputClass}
                      >
                        <option value="">Sem responsável</option>
                        {lawyers.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.full_name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Coluna Direita: Capa do Processo & Comunicação */}
                <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5 flex flex-col justify-between">
                  <div className="space-y-3.5">
                    <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                      <Scale className="h-3.5 w-3.5" />
                      Capa do Processo &amp; Partes
                    </h5>

                    {lawsuit ? (
                      <div className="space-y-3 text-xs">
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-bold">
                            Tribunal / Vara
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                            {lawsuit.court || '—'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <div>
                            <span className="block text-[10px] text-slate-400 uppercase font-bold">
                              Comarca / Região
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                              {lawsuit.comarca || '—'}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-slate-400 uppercase font-bold">
                              Classe Processual
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                              {lawsuit.lawsuit_class || '—'}
                            </span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="block text-[10px] text-slate-400 uppercase font-bold">
                                Polo Ativo (Autor)
                              </span>
                              <span className="font-bold text-slate-900 dark:text-white mt-0.5 block">
                                {lawsuit.active_parties || lawsuit.client_name}
                              </span>
                            </div>
                            <span className="shrink-0 text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 font-bold">
                              Cliente
                            </span>
                          </div>

                          <div>
                            <span className="block text-[10px] text-slate-400 uppercase font-bold">
                              Polo Passivo (Réu)
                            </span>
                            <span className="font-semibold text-slate-700 dark:text-slate-200 mt-0.5 block">
                              {lawsuit.passive_parties || 'Não informado'}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 text-xs">
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-bold">
                            Cliente
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white mt-0.5 block">
                            {clientDisplayName}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Processo ainda não vinculado na aba Processos Ativos.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Comunicação Rápida com Cliente & Agenda */}
                  <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div>
                      <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                        WhatsApp do Cliente (p/ envio do convite)
                      </label>
                      <input
                        type="text"
                        value={dossier.clientWhatsapp}
                        onChange={(e) =>
                          setDossier({ ...dossier, clientWhatsapp: e.target.value })
                        }
                        placeholder="(11) 99999-9999"
                        className={inputClass}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {onNotifyClient && (
                        <button
                          type="button"
                          onClick={() => onNotifyClient(deadline)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 transition-colors cursor-pointer"
                        >
                          <Send className="h-3 w-3" />
                          <span>Avisar Cliente</span>
                        </button>
                      )}

                      {waDirectUrl && (
                        <a
                          href={waDirectUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                        >
                          <MessageCircle className="h-3 w-3" />
                          <span>WhatsApp</span>
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => copyText('wamsg', waMessage)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        {copiedKey === 'wamsg' ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3 text-[#b8975a]" />
                        )}
                        <span>{copiedKey === 'wamsg' ? 'Copiado!' : 'Copiar Convite'}</span>
                      </button>

                      <a
                        href={gcalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
                      >
                        <CalendarPlus className="h-3 w-3 text-indigo-500" />
                        <span>Agenda</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: ESTRATÉGIA JURÍDICA & ACORDO                            */}
          {/* ============================================================== */}
          {activeTab === 'estrategia' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                    <Lightbulb className="h-3.5 w-3.5" />
                    Estratégia da Audiência / Tese Jurídica
                  </h5>
                  <span className="text-[10px] text-slate-400 font-medium">
                    Visível apenas para a equipe do escritório
                  </span>
                </div>

                <textarea
                  rows={7}
                  value={dossier.strategy}
                  onChange={(e) => setDossier({ ...dossier, strategy: e.target.value })}
                  placeholder="Anote aqui os pontos-chave da sustentação, teses principais da peça, perguntas estratégicas para o depoimento pessoal, pontos fracos da defesa adversária e provas essenciais..."
                  className={`${inputClass} leading-relaxed py-2.5`}
                />
              </div>

              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5">
                <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                  <Banknote className="h-3.5 w-3.5" />
                  Parâmetros de Acordo
                </h5>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                      Piso mínimo p/ acordo (R$)
                    </label>
                    <input
                      type="text"
                      value={dossier.settlementMin}
                      onChange={(e) =>
                        setDossier({ ...dossier, settlementMin: e.target.value })
                      }
                      placeholder="Ex: R$ 15.000,00"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                      Proposta ideal / alvo (R$)
                    </label>
                    <input
                      type="text"
                      value={dossier.settlementMax}
                      onChange={(e) =>
                        setDossier({ ...dossier, settlementMax: e.target.value })
                      }
                      placeholder="Ex: R$ 25.000,00"
                      className={inputClass}
                    />
                  </div>
                </div>

                {dossier.isSettlementPayment && (
                  <div className="pt-3.5 mt-1 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                        Valor da Parcela
                      </label>
                      <input
                        type="text"
                        value={dossier.settlementAmount || ''}
                        onChange={(e) =>
                          setDossier({ ...dossier, settlementAmount: e.target.value })
                        }
                        placeholder="Ex: R$ 2.500,00"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                        Parcela
                      </label>
                      <input
                        type="text"
                        value={dossier.settlementInstallment || ''}
                        onChange={(e) =>
                          setDossier({ ...dossier, settlementInstallment: e.target.value })
                        }
                        placeholder="Ex: 1/6"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                        Beneficiário(a) / Favorecido(a)
                      </label>
                      <input
                        type="text"
                        value={dossier.settlementBeneficiary || ''}
                        onChange={(e) =>
                          setDossier({ ...dossier, settlementBeneficiary: e.target.value })
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                        Pix / Dados Bancários
                      </label>
                      <input
                        type="text"
                        value={dossier.settlementPaymentInfo || ''}
                        onChange={(e) =>
                          setDossier({ ...dossier, settlementPaymentInfo: e.target.value })
                        }
                        className={inputClass}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3: CHECKLIST DE PREPARAÇÃO                                 */}
          {/* ============================================================== */}
          {activeTab === 'checklist' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                      <CheckSquare className="h-3.5 w-3.5" />
                      Checklist de Preparação
                    </h5>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Marque cada etapa antes do protocolo ou audiência para garantir zero falhas.
                    </p>
                  </div>

                  <div className="text-right">
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {doneCount}/{totalCheck}
                    </span>
                    <span className="ml-1.5 text-xs font-bold text-[#8c6b39] dark:text-[#e2c690]">
                      ({checkPct}%)
                    </span>
                  </div>
                </div>

                <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    style={{ width: `${checkPct}%` }}
                    className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                  />
                </div>

                <div className="space-y-2">
                  {dossier.checklist.map((item) => (
                    <label
                      key={item.id}
                      className={`flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer text-xs transition-all ${
                        item.done
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/50 text-slate-400 line-through'
                          : 'bg-slate-50/70 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-800 hover:border-[#b8975a]/60 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={item.done}
                          onChange={() =>
                            setDossier((prev) => ({
                              ...prev,
                              checklist: prev.checklist.map((c) =>
                                c.id === item.id ? { ...c, done: !c.done } : c
                              ),
                            }))
                          }
                          className="accent-emerald-600 h-4 w-4 rounded shrink-0 cursor-pointer"
                        />
                        <span className="font-medium leading-snug">{item.label}</span>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setDossier((prev) => ({
                            ...prev,
                            checklist: prev.checklist.filter((c) => c.id !== item.id),
                          }));
                        }}
                        title="Remover item"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </label>
                  ))}
                </div>

                <div className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <input
                    type="text"
                    value={newCheckLabel}
                    onChange={(e) => setNewCheckLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddChecklist();
                      }
                    }}
                    placeholder="Adicionar nova etapa ao checklist..."
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={handleAddChecklist}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Adicionar</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 4: ACESSO TELEPRESENCIAL / LOCAL & TESTEMUNHAS             */}
          {/* ============================================================== */}
          {activeTab === 'acesso' && (
            <div className="space-y-4">
              {/* Card: Acesso Telepresencial / Local */}
              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                    <Video className="h-3.5 w-3.5" />
                    Acesso Telepresencial / Local
                  </h5>

                  <div className="flex p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setDossier({ ...dossier, modality: 'telepresencial' })}
                      className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                        dossier.modality === 'telepresencial'
                          ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Telepresencial
                    </button>
                    <button
                      type="button"
                      onClick={() => setDossier({ ...dossier, modality: 'presencial' })}
                      className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                        dossier.modality === 'presencial'
                          ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Presencial
                    </button>
                  </div>
                </div>

                {dossier.modality === 'telepresencial' ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                        Link da Sala (Zoom, Teams, Meet, PJe, Webex)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="url"
                          value={dossier.meetingLink}
                          onChange={(e) =>
                            setDossier({ ...dossier, meetingLink: e.target.value })
                          }
                          placeholder="https://trt2-jus-br.zoom.us/j/..."
                          className={`${inputClass} font-mono`}
                        />
                        {dossier.meetingLink.trim() && (
                          <a
                            href={dossier.meetingLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shrink-0"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Abrir</span>
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                          ID da Reunião
                        </label>
                        <input
                          type="text"
                          value={dossier.meetingId}
                          onChange={(e) =>
                            setDossier({ ...dossier, meetingId: e.target.value })
                          }
                          placeholder="Ex: 848 0191 2122"
                          className={`${inputClass} font-mono`}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
                          Senha de Acesso
                        </label>
                        <input
                          type="text"
                          value={dossier.meetingPassword}
                          onChange={(e) =>
                            setDossier({ ...dossier, meetingPassword: e.target.value })
                          }
                          placeholder="Ex: 929349"
                          className={`${inputClass} font-mono`}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1 flex items-center gap-1">
                      <MapPin className="h-3 w-3" /> Endereço do Fórum / Sala
                    </label>
                    <input
                      type="text"
                      value={dossier.locationAddress}
                      onChange={(e) =>
                        setDossier({ ...dossier, locationAddress: e.target.value })
                      }
                      placeholder="Ex: Fórum Trabalhista Ruy Barbosa — Av. Marquês de São Vicente, 235, Sala 45"
                      className={inputClass}
                    />
                  </div>
                )}
              </div>

              {/* Card: Testemunhas */}
              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5" />
                    Testemunhas — Art. 455 CPC / Art. 825 CLT ({dossier.witnesses.length})
                  </h5>
                </div>

                {dossier.witnesses.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 p-5 text-center text-xs text-slate-400">
                    Nenhuma testemunha cadastrada para este compromisso.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {dossier.witnesses.map((w) => {
                      const witnessWa = formatWhatsAppUrl(w.phone);
                      return (
                        <div
                          key={w.id}
                          className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {w.name}
                            </span>
                            {w.phone && (
                              <span className="text-slate-500 ml-2 font-mono text-[11px]">
                                {w.phone}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {witnessWa && (
                              <a
                                href={witnessWa}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Abrir conversa no WhatsApp"
                                className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white transition-colors"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </a>
                            )}
                            <select
                              value={w.status}
                              onChange={(e) =>
                                setDossier((prev) => ({
                                  ...prev,
                                  witnesses: prev.witnesses.map((item) =>
                                    item.id === w.id
                                      ? {
                                          ...item,
                                          status: e.target.value as WitnessItem['status'],
                                        }
                                      : item
                                  ),
                                }))
                              }
                              className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-white dark:bg-[#161a24] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                            >
                              <option value="pendente">Pendente</option>
                              <option value="confirmada">Confirmada</option>
                              <option value="intimada_455">Intimada (Art. 455)</option>
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                setDossier((prev) => ({
                                  ...prev,
                                  witnesses: prev.witnesses.filter((item) => item.id !== w.id),
                                }))
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <input
                    type="text"
                    value={newWitnessName}
                    onChange={(e) => setNewWitnessName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddWitness();
                      }
                    }}
                    placeholder="Nome completo da testemunha..."
                    className={`sm:col-span-6 ${inputClass}`}
                  />
                  <input
                    type="text"
                    value={newWitnessPhone}
                    onChange={(e) => setNewWitnessPhone(e.target.value)}
                    placeholder="WhatsApp (opcional)"
                    className={`sm:col-span-4 ${inputClass}`}
                  />
                  <button
                    type="button"
                    onClick={handleAddWitness}
                    className="sm:col-span-2 inline-flex items-center justify-center gap-1 py-2 text-xs font-extrabold rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] transition-colors cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 5: INTEIRO TEOR DA INTIMAÇÃO                               */}
          {/* ============================================================== */}
          {activeTab === 'intimacao' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5" />
                    Inteiro Teor da Intimação / Publicação
                  </h5>

                  <div className="flex items-center gap-2">
                    {dossier.intimationText.trim() && (
                      <button
                        type="button"
                        onClick={() => copyText('intimation', dossier.intimationText)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-[#b8975a] cursor-pointer"
                      >
                        {copiedKey === 'intimation' ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-500" />
                            <span>Copiado!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3 text-[#b8975a]" />
                            <span>Copiar Teor</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setEditingIntimation((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-[#b8975a] cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3 text-[#b8975a]" />
                      <span>{editingIntimation ? 'Visualizar' : 'Editar / Colar Teor'}</span>
                    </button>
                  </div>
                </div>

                {editingIntimation ? (
                  <textarea
                    rows={12}
                    value={dossier.intimationText}
                    onChange={(e) =>
                      setDossier({ ...dossier, intimationText: e.target.value })
                    }
                    placeholder="Cole aqui o inteiro teor da intimação, despacho ou publicação do DJEN/PJe para consulta rápida durante a elaboração da peça..."
                    className={`${inputClass} leading-relaxed py-3`}
                  />
                ) : dossier.intimationText.trim() ? (
                  <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed max-h-[420px] overflow-y-auto">
                    {dossier.intimationText}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 p-8 text-center space-y-2">
                    <FileText className="h-7 w-7 text-slate-300 dark:text-slate-700 mx-auto" />
                    <p className="text-xs font-semibold text-slate-500">
                      Nenhum inteiro teor de intimação anexado a este prazo.
                    </p>
                    <button
                      type="button"
                      onClick={() => setEditingIntimation(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0f172a] text-[#e2c690] text-xs font-bold cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Colar Intimação</span>
                    </button>
                  </div>
                )}
              </div>

              {dossier.originNote &&
                dossier.originNote.trim() &&
                dossier.originNote.trim() !== dossier.intimationText.trim() && (
                  <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-2">
                    <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider">
                      Observações de Origem
                    </h5>
                    <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                      {dossier.originNote}
                    </p>
                  </div>
                )}
            </div>
          )}
        </div>

        {/* Rodapé Executivo Fixo */}
        <div className="px-6 py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#13161e] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-slate-400">
            {savedToast ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Alterações salvas no Supabase!
              </span>
            ) : (
              'Tudo salvo fica sincronizado para toda a equipe.'
            )}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-extrabold rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Salvando...' : 'Salvar Dossiê'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
