'use client';

import { useState, useEffect } from 'react';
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
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Download,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  buildClientHearingWhatsAppMessage,
  buildGoogleCalendarUrl,
  downloadReceiptDocument,
  formatAuditDateTime,
  openReceiptDocument,
  parseDossier,
  resolveFulfillment,
  serializeDossier,
  type DeadlineDossier,
  type WitnessItem,
} from '@/lib/deadlineDetails';
import { formatWhatsAppUrl, parseLocalDate, toDateKey } from '@/lib/businessDays';
import { buildStandardDeadlineTitle, inferDeadlineTypeLabel } from '@/lib/legalDeadlines';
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
}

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
}: PrazoDetailDrawerProps) {
  const initialTipo = inferTipo(deadline);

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
  const [showIntimation, setShowIntimation] = useState(false);

  const fulfillment = resolveFulfillment(deadline);
  const [reopening, setReopening] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
      checklist: [...prev.checklist, { id: `chk-${Date.now()}`, label: newCheckLabel.trim(), done: false }],
    }));
    setNewCheckLabel('');
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const isoDate = horario
        ? new Date(`${dateStr}T${horario}:00`).toISOString()
        : new Date(`${dateStr}T18:00:00`).toISOString();

      // Preserva os metadados de auditoria mais recentes gravados no prazo
      const latestFulfillment = parseDossier(deadline.observacoes, tipo).fulfillment ?? dossier.fulfillment ?? null;

      await onSave({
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
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2200);
    } finally {
      setSaving(false);
    }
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
    deadline.cliente_nome || lawsuit?.client_name || lawsuit?.active_parties?.split(',')[0] || 'Cliente';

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

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="absolute inset-0" onClick={onClose} />

      <aside className="relative z-10 w-full max-w-2xl bg-white dark:bg-[#14171f] h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
        {/* Cabeçalho do Dossiê */}
        <div className="p-5 bg-[#111111] text-white border-b border-[#b8975a]/30 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {tipo === 'AUDIENCIA' ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-indigo-500/25 text-indigo-300 border border-indigo-400/30">
                  <Gavel className="h-3 w-3" />
                  Dossiê da Audiência
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#b8975a]/20 text-[#e2c690] border border-[#b8975a]/30">
                  <Clock className="h-3 w-3" />
                  Dossiê do Prazo Fatal
                </span>
              )}
              <span className="text-[11px] font-mono text-slate-300">{deadline.processo_numero}</span>
              <button
                onClick={() => copyText('cnj', deadline.processo_numero)}
                title="Copiar número CNJ"
                className="text-slate-400 hover:text-[#e2c690] cursor-pointer"
              >
                {copiedKey === 'cnj' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
            <h2 className="text-base sm:text-lg font-serif font-bold text-white leading-snug">
              {titulo}
            </h2>
            <p className="text-xs text-slate-400 truncate">
              {clientDisplayName}
              {lawsuit ? ` • ${lawsuit.court} (${lawsuit.comarca})` : ''}
            </p>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Fechar dossiê"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* STATUS CUMPRIDO + RETORNAR PARA A FILA */}
          {deadline.status === 'CONCLUIDO' && (
            <section className="p-4 rounded-2xl border bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/70 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-emerald-600 text-white shrink-0">
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
                      Prazo Cumprido
                    </h3>
                    {fulfillment?.completedAt && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                        Concluído por <strong>{fulfillment.completedBy}</strong> em{' '}
                        {formatAuditDateTime(fulfillment.completedAt)}
                      </p>
                    )}
                  </div>
                </div>

                {onReopenDeadline && (
                  <button
                    type="button"
                    disabled={reopening}
                    onClick={handleReopen}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#14171f] hover:bg-amber-50 dark:hover:bg-amber-950/30 text-slate-800 dark:text-slate-100 hover:text-amber-700 dark:hover:text-amber-300 border border-slate-200 dark:border-slate-700 hover:border-amber-300 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{reopening ? 'Retornando...' : 'Retornar para a fila'}</span>
                  </button>
                )}
              </div>

              {fulfillment && (fulfillment.protocolNumber || fulfillment.receiptUrl) && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-emerald-200/70 dark:border-emerald-800/50">
                  {fulfillment.protocolNumber && (
                    <button
                      type="button"
                      onClick={() => copyText('proto', fulfillment.protocolNumber)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#14171f] border border-emerald-300/80 dark:border-emerald-800 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 hover:border-[#b8975a] cursor-pointer"
                    >
                      <span>Protocolo: {fulfillment.protocolNumber}</span>
                      {copiedKey === 'proto' ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3 text-slate-400" />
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#14171f] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                        title="Baixar comprovante"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* BANNER DE ACESSO RÁPIDO À AUDIÊNCIA TELEPRESENCIAL */}
          {dossier.meetingLink.trim() && (
            <div className="p-4 rounded-2xl bg-gradient-to-r from-[#111111] to-[#1e2430] text-white border border-[#b8975a]/40 shadow-md space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400">
                    <Video className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="block text-xs font-bold uppercase tracking-wider text-[#e2c690]">
                      Sala Telepresencial Pronta
                    </span>
                    <span className="block text-[11px] text-slate-300 truncate max-w-[260px]">
                      {dossier.meetingLink}
                    </span>
                  </div>
                </div>

                <a
                  href={dossier.meetingLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#0c1117] font-extrabold text-xs shadow-lg transition-all shrink-0"
                >
                  <Video className="h-4 w-4" />
                  <span>Entrar na Audiência Agora</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>

              {(dossier.meetingId || dossier.meetingPassword) && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10 text-xs">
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

          {/* Ações Rápidas: Elaborar Prazo Agora (IA) + WhatsApp do Cliente + Google Agenda + Concluir */}
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/dashboard/advogado/ged?prazoId=${encodeURIComponent(deadline.id)}`}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold px-3.5 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/50 shadow-sm transition-all"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>Elaborar Prazo Agora (IA)</span>
            </Link>

            <button
              type="button"
              onClick={() => copyText('wamsg', waMessage)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {copiedKey === 'wamsg' ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-[#b8975a]" />
              )}
              <span>{copiedKey === 'wamsg' ? 'Convite copiado!' : 'Copiar convite p/ Cliente'}</span>
            </button>

            {waDirectUrl && (
              <a
                href={waDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>Enviar no WhatsApp</span>
              </a>
            )}

            <a
              href={gcalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
            >
              <CalendarPlus className="h-3.5 w-3.5 text-indigo-500" />
              <span>Google Agenda</span>
            </a>

            {deadline.status === 'PENDENTE' && (
              <button
                type="button"
                onClick={() => onOpenCompleteModal(deadline)}
                className="ml-auto inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-400 hover:text-white border border-emerald-500/30 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Marcar Cumprido</span>
              </button>
            )}
          </div>

          {/* 1. INFORMAÇÕES PROCESSUAIS & AGENDAMENTO */}
          <section className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              1. Dados do Compromisso & Processo
            </h3>

            {lawsuit && (
              <div className="p-3 rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-white">{lawsuit.court}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                    {lawsuit.comarca}
                  </span>
                </div>
                <p className="text-slate-500">{lawsuit.lawsuit_class}</p>
                {(lawsuit.active_parties || lawsuit.passive_parties) && (
                  <p className="text-slate-700 dark:text-slate-300 pt-1">
                    <strong>Polo Ativo:</strong> {lawsuit.active_parties || '—'} •{' '}
                    <strong>Polo Passivo:</strong> {lawsuit.passive_parties || '—'}
                  </p>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-[11px] font-semibold text-slate-500">Título / Ato</label>
                <button
                  type="button"
                  onClick={() => {
                    const autor = lawsuit?.active_parties || deadline.cliente_nome || lawsuit?.client_name || '';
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
                  Padronizar (Autor - Réu - Processo - Tipo)
                </button>
              </div>
              <input
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">Tipo</label>
                <select
                  value={tipo}
                  onChange={(e) => setTipo(e.target.value as 'PRAZO' | 'AUDIENCIA')}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                >
                  <option value="PRAZO">Prazo</option>
                  <option value="AUDIENCIA">Audiência</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">Data</label>
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">Horário</label>
                <input
                  type="time"
                  value={horario}
                  onChange={(e) => setHorario(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">Prioridade</label>
                <select
                  value={prioridade}
                  onChange={(e) => setPrioridade(e.target.value as 'ALTA' | 'MEDIA' | 'BAIXA')}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                >
                  <option value="ALTA">Alta</option>
                  <option value="MEDIA">Média</option>
                  <option value="BAIXA">Baixa</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">Advogado Responsável</label>
                <select
                  value={responsavelId}
                  onChange={(e) => setResponsavelId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                >
                  <option value="">Sem responsável</option>
                  {lawyers.map((l) => (
                    <option key={l.id} value={l.id}>{l.full_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  WhatsApp do Cliente (p/ envio do link)
                </label>
                <input
                  type="text"
                  value={dossier.clientWhatsapp}
                  onChange={(e) => setDossier({ ...dossier, clientWhatsapp: e.target.value })}
                  placeholder="(11) 99999-9999"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                />
              </div>
            </div>
          </section>

          {/* 2. LINK TELEPRESENCIAL / LOCAL DA AUDIÊNCIA */}
          <section className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Video className="h-3.5 w-3.5 text-[#b8975a]" />
                <span>2. Acesso Telepresencial / Local</span>
              </h3>
              <div className="flex bg-white dark:bg-[#1a1a1a] p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setDossier({ ...dossier, modality: 'telepresencial' })}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    dossier.modality === 'telepresencial'
                      ? 'bg-[#b8975a] text-[#111111]'
                      : 'text-slate-500'
                  }`}
                >
                  Telepresencial
                </button>
                <button
                  type="button"
                  onClick={() => setDossier({ ...dossier, modality: 'presencial' })}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    dossier.modality === 'presencial'
                      ? 'bg-[#b8975a] text-[#111111]'
                      : 'text-slate-500'
                  }`}
                >
                  Presencial
                </button>
              </div>
            </div>

            {dossier.modality === 'telepresencial' ? (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    Link da Sala (Zoom, Teams, Meet, PJe, Webex)
                  </label>
                  <input
                    type="url"
                    value={dossier.meetingLink}
                    onChange={(e) => setDossier({ ...dossier, meetingLink: e.target.value })}
                    placeholder="https://trt2-jus-br.zoom.us/j/..."
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">ID da Reunião</label>
                    <input
                      type="text"
                      value={dossier.meetingId}
                      onChange={(e) => setDossier({ ...dossier, meetingId: e.target.value })}
                      placeholder="Ex: 848 0191 2122"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">Senha de Acesso</label>
                    <input
                      type="text"
                      value={dossier.meetingPassword}
                      onChange={(e) => setDossier({ ...dossier, meetingPassword: e.target.value })}
                      placeholder="Ex: 929349"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1 flex items-center gap-1">
                  <MapPin className="h-3 w-3" /> Endereço do Fórum / Sala
                </label>
                <input
                  type="text"
                  value={dossier.locationAddress}
                  onChange={(e) => setDossier({ ...dossier, locationAddress: e.target.value })}
                  placeholder="Ex: Fórum Trabalhista Ruy Barbosa — Av. Marquês de São Vicente, 235, Sala 45"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                />
              </div>
            )}
          </section>

          {/* 3. ESTRATÉGIA JURÍDICA & FAIXA DE ACORDO */}
          <section className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Lightbulb className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>3. Estratégia da Audiência / Tese & Acordo</span>
            </h3>

            <textarea
              rows={4}
              value={dossier.strategy}
              onChange={(e) => setDossier({ ...dossier, strategy: e.target.value })}
              placeholder="Anote aqui os pontos-chave da sustentação, perguntas estratégicas para o depoimento pessoal, pontos fracos da defesa adversária, provas essenciais..."
              className="w-full px-3 py-2.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a] leading-relaxed"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  Piso mínimo p/ acordo (R$)
                </label>
                <input
                  type="text"
                  value={dossier.settlementMin}
                  onChange={(e) => setDossier({ ...dossier, settlementMin: e.target.value })}
                  placeholder="Ex: R$ 15.000,00"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  Proposta ideal / alvo (R$)
                </label>
                <input
                  type="text"
                  value={dossier.settlementMax}
                  onChange={(e) => setDossier({ ...dossier, settlementMax: e.target.value })}
                  placeholder="Ex: R$ 25.000,00"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                />
              </div>
            </div>
          </section>

          {/* 4. TESTEMUNHAS (Art. 455 CPC / Art. 825 CLT) */}
          <section className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>4. Testemunhas ({dossier.witnesses.length})</span>
            </h3>

            {dossier.witnesses.length > 0 && (
              <div className="space-y-2">
                {dossier.witnesses.map((w) => (
                  <div
                    key={w.id}
                    className="p-2.5 rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">{w.name}</span>
                      {w.phone && <span className="text-slate-400 ml-2">{w.phone}</span>}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={w.status}
                        onChange={(e) =>
                          setDossier((prev) => ({
                            ...prev,
                            witnesses: prev.witnesses.map((item) =>
                              item.id === w.id
                                ? { ...item, status: e.target.value as WitnessItem['status'] }
                                : item
                            ),
                          }))
                        }
                        className="px-2 py-1 text-[11px] font-semibold rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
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
                        className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={newWitnessName}
                onChange={(e) => setNewWitnessName(e.target.value)}
                placeholder="Nome da testemunha..."
                className="sm:col-span-6 px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
              />
              <input
                type="text"
                value={newWitnessPhone}
                onChange={(e) => setNewWitnessPhone(e.target.value)}
                placeholder="WhatsApp (opcional)"
                className="sm:col-span-4 px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
              />
              <button
                type="button"
                onClick={handleAddWitness}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 py-1.5 text-xs font-bold rounded-lg bg-[#b8975a] text-[#111111] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>
          </section>

          {/* 5. CHECKLIST DE PREPARAÇÃO */}
          <section className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <CheckSquare className="h-3.5 w-3.5 text-[#b8975a]" />
                <span>5. Checklist de Preparação</span>
              </h3>
              <span className="text-xs font-bold text-[#8c6b39] dark:text-[#e2c690]">
                {doneCount}/{totalCheck} ({checkPct}%)
              </span>
            </div>

            <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div style={{ width: `${checkPct}%` }} className="h-full bg-emerald-500 transition-all" />
            </div>

            <div className="space-y-1.5">
              {dossier.checklist.map((item) => (
                <label
                  key={item.id}
                  className={`flex items-center justify-between gap-2 p-2 rounded-lg border cursor-pointer text-xs ${
                    item.done
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/40 line-through text-slate-400'
                      : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span className="flex items-center gap-2">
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
                      className="accent-emerald-600 h-4 w-4 rounded"
                    />
                    <span>{item.label}</span>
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
                    className="p-1 text-slate-300 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </label>
              ))}
            </div>

            <div className="flex gap-2">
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
                placeholder="Adicionar tarefa ao checklist..."
                className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
              />
              <button
                type="button"
                onClick={handleAddChecklist}
                className="px-3 py-1.5 text-xs font-bold rounded-lg bg-slate-900 text-[#e2c690] cursor-pointer"
              >
                +
              </button>
            </div>
          </section>

          {/* 6. INTEIRO TEOR DA INTIMAÇÃO ORIGINAL (se veio do Recorte Digital) */}
          {dossier.intimationText && (
            <section className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => setShowIntimation((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-extrabold uppercase tracking-wider text-slate-500 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[#b8975a]" />
                  <span>6. Inteiro Teor da Intimação Original</span>
                </span>
                {showIntimation ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {showIntimation && (
                <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed bg-white dark:bg-[#1a1a1a] p-3 rounded-lg border border-slate-200 dark:border-slate-800 max-h-72 overflow-y-auto">
                  {dossier.intimationText}
                </p>
              )}
            </section>
          )}
        </div>

        {/* Rodapé Fixo: Salvar Dossiê */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#14171f] flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-slate-400">
            {savedToast ? (
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓ Alterações salvas no Supabase!</span>
            ) : (
              'Tudo salvo fica disponível para toda a equipe.'
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Salvando...' : 'Salvar Dossiê'}</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
