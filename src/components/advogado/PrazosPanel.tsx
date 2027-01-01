'use client';

import { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  Clock,
  CheckCircle2,
  Plus,
  Inbox,
  FileText,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Gavel,
  Search,
  Check,
  Filter,
  Trash2,
  X,
  Video,
  Lightbulb,
  Copy,
  Paperclip,
  RotateCcw,
  Send,
  Handshake,
} from 'lucide-react';
import type { PrazoFatal, DocumentoRecebido, LawyerOption, ProcessoAtivo } from '@/lib/types';
import { diffFromToday, parseLocalDate, toDateKey } from '@/lib/businessDays';
import {
  computeSettlementSplit,
  formatAuditDateTime,
  isClaimantSettlement,
  openReceiptDocument,
  parseDossier,
  resolveFulfillment,
} from '@/lib/deadlineDetails';
import {
  buildStandardDeadlineTitle,
  getDeadlineVisualTheme,
  inferDeadlineTypeLabel,
  isAlreadyStandardDeadlineTitle,
} from '@/lib/legalDeadlines';

interface PrazosPanelProps {
  deadlines: PrazoFatal[];
  documents: DocumentoRecebido[];
  lawyers: LawyerOption[];
  lawsuitsList: ProcessoAtivo[];
  loading: boolean;
  onOpenNewModal: (presetType?: 'PRAZO' | 'AUDIENCIA' | 'ACORDO') => void;
  onSelectDeadline: (deadline: PrazoFatal) => void;
  onNotifyClient?: (deadline: PrazoFatal) => void;
  onOpenCompleteModal: (deadline: PrazoFatal) => void;
  onReopenDeadline: (deadline: PrazoFatal) => void;
  onDeleteDeadline: (id: string) => void;
  onOpenValidateDocModal: (doc: DocumentoRecebido) => void;
}

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];
const MONTH_SHORT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const WEEKDAY_SHORT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];

function inferTipo(d: PrazoFatal): 'PRAZO' | 'AUDIENCIA' {
  if (d.tipo === 'AUDIENCIA' || d.tipo === 'PRAZO') return d.tipo;
  return /audi[êe]ncia|concilia[çc][ãa]o|instru[çc][ãa]o|per[íi]cia/i.test(d.titulo)
    ? 'AUDIENCIA'
    : 'PRAZO';
}

function extractHorario(d: PrazoFatal): string | null {
  if (d.horario) return d.horario;
  const match = d.data_fatal?.match(/T(\d{2}:\d{2})/);
  if (match && match[1] !== '00:00' && match[1] !== '03:00') {
    const dt = new Date(d.data_fatal);
    if (!Number.isNaN(dt.getTime())) {
      const h = String(dt.getHours()).padStart(2, '0');
      const m = String(dt.getMinutes()).padStart(2, '0');
      if (`${h}:${m}` !== '00:00') return `${h}:${m}`;
    }
  }
  return null;
}

export default function PrazosPanel({
  deadlines,
  documents,
  lawyers,
  lawsuitsList,
  loading,
  onOpenNewModal,
  onSelectDeadline,
  onNotifyClient,
  onOpenCompleteModal,
  onReopenDeadline,
  onDeleteDeadline,
  onOpenValidateDocModal,
}: PrazosPanelProps) {
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'ALTA' | 'MEDIA' | 'BAIXA'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'PRAZO' | 'AUDIENCIA'>('all');
  const [lawyerFilter, setLawyerFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [periodPreset, setPeriodPreset] = useState<'all' | 0 | 7 | 15 | 30 | 90 | -1>('all');
  const [periodDirection, setPeriodDirection] = useState<'proximos' | 'ultimos'>('proximos');
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopyProcessNumber = (e: React.MouseEvent, key: string, processNumber: string) => {
    e.stopPropagation();
    if (!processNumber) return;
    navigator.clipboard?.writeText(processNumber).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };
  const [kpiFilter, setKpiFilter] = useState<
    'all' | 'vencidos' | 'hoje' | 'proximos7' | 'audiencias_mes' | 'cumpridos'
  >('all');

  const toggleKpiFilter = (
    target: 'vencidos' | 'hoje' | 'proximos7' | 'audiencias_mes' | 'cumpridos'
  ) => {
    setKpiFilter((prev) => (prev === target ? 'all' : target));
  };

  const now = useMemo(() => new Date(), []);
  const [calMonth, setCalMonth] = useState<number>(() => new Date().getMonth());
  const [calYear, setCalYear] = useState<number>(() => new Date().getFullYear());

  const todayKey = toDateKey(now);
  const hasDateFilter = Boolean(dateStart || dateEnd || selectedDateKey);

  const KPI_FILTER_LABELS: Record<Exclude<typeof kpiFilter, 'all'>, string> = {
    vencidos: 'Vencidos',
    hoje: 'Vencem Hoje',
    proximos7: 'Próximos 7 Dias',
    audiencias_mes: hasDateFilter ? 'Audiências no Período' : 'Audiências no Mês',
    cumpridos: 'Cumpridos',
  };

  const applyPeriodPreset = (
    days: 'all' | 0 | 7 | 15 | 30 | 90,
    directionOverride?: 'proximos' | 'ultimos'
  ) => {
    setSelectedDateKey(null);
    if (days === 'all') {
      setPeriodPreset('all');
      setDateStart('');
      setDateEnd('');
      return;
    }
    if (days === 0) {
      setPeriodPreset(0);
      setDateStart(todayKey);
      setDateEnd(todayKey);
      return;
    }
    const effectiveDir =
      directionOverride ??
      (kpiFilter === 'cumpridos' || kpiFilter === 'vencidos' ? 'ultimos' : periodDirection);
    setPeriodDirection(effectiveDir);
    setPeriodPreset(days);

    const anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const offsetDate = new Date(anchor);
    if (effectiveDir === 'ultimos') {
      offsetDate.setDate(anchor.getDate() - days);
      setDateStart(toDateKey(offsetDate));
      setDateEnd(todayKey);
    } else {
      offsetDate.setDate(anchor.getDate() + days);
      setDateStart(todayKey);
      setDateEnd(toDateKey(offsetDate));
    }
  };

  const handleTogglePeriodDirection = (dir: 'proximos' | 'ultimos') => {
    setPeriodDirection(dir);
    if (
      periodPreset === 7 ||
      periodPreset === 15 ||
      periodPreset === 30 ||
      periodPreset === 90
    ) {
      applyPeriodPreset(periodPreset, dir);
    }
  };

  // Map rápido de número de processo (formatado e só dígitos) -> processo completo (partes + cliente)
  const processLawsuitMap = useMemo(() => {
    const map = new Map<string, ProcessoAtivo>();
    lawsuitsList.forEach((l) => {
      if (l.process_number) {
        map.set(l.process_number.trim(), l);
        const digits = l.process_number.replace(/\D/g, '');
        if (digits.length === 20) map.set(digits, l);
      }
    });
    return map;
  }, [lawsuitsList]);

  // Map rápido de responsavel_id -> nome
  const lawyerNameMap = useMemo(() => {
    const map = new Map<string, string>();
    lawyers.forEach((l) => map.set(l.id, l.full_name));
    return map;
  }, [lawyers]);

  // Enriquecer cada prazo com cálculo de dias úteis, tipo, horário, partes e nomenclatura padronizada
  const enriched = useMemo(() => {
    return deadlines.map((d) => {
      const diff = diffFromToday(d.data_fatal);
      const tipo = inferTipo(d);
      const horario = extractHorario(d);
      const localDate = parseLocalDate(d.data_fatal);
      const dateKey = toDateKey(localDate);
      const cleanProc = (d.processo_numero || '').replace(/\D/g, '');
      const matchedLawsuit =
        processLawsuitMap.get((d.processo_numero || '').trim()) ||
        (cleanProc.length === 20 ? processLawsuitMap.get(cleanProc) : undefined);

      const clienteNome = d.cliente_nome || matchedLawsuit?.client_name || '';
      const autorNome = matchedLawsuit?.active_parties || d.cliente_nome || matchedLawsuit?.client_name || '';
      const reuNome = matchedLawsuit?.passive_parties || '';
      const responsavelNome = d.responsavel_id ? (lawyerNameMap.get(d.responsavel_id) || 'Sem responsável') : 'Sem responsável';

      const alreadyStandard = isAlreadyStandardDeadlineTitle(d.titulo, d.processo_numero);
      const displayTitle = alreadyStandard
        ? d.titulo
        : buildStandardDeadlineTitle({
            autor: autorNome,
            reu: reuNome,
            processo: d.processo_numero,
            tipoPrazo: inferDeadlineTypeLabel(d.titulo, tipo),
            fallbackTipo: tipo,
          });
      const legacySummary =
        !alreadyStandard && d.titulo.trim().toLowerCase() !== displayTitle.trim().toLowerCase()
          ? d.titulo.trim()
          : '';

      const fulfillment = resolveFulfillment(d);
      let completedDateKey = '';
      if (fulfillment?.completedAt) {
        const cdt = new Date(fulfillment.completedAt);
        if (!Number.isNaN(cdt.getTime())) {
          completedDateKey = toDateKey(cdt);
        }
      }

      return {
        ...d,
        tipo,
        horario,
        localDate,
        dateKey,
        completedDateKey,
        clienteNome,
        autorNome,
        reuNome,
        displayTitle,
        legacySummary,
        responsavelNome,
        fulfillment,
        ...diff,
      };
    });
  }, [deadlines, processLawsuitMap, lawyerNameMap]);

  // Base filtrada pelo período selecionado (alimenta TODOS os 5 cards KPI + agenda)
  const periodEnriched = useMemo(() => {
    if (!dateStart && !dateEnd && !selectedDateKey) return enriched;

    const minDate = dateStart && dateEnd && dateStart > dateEnd ? dateEnd : dateStart;
    const maxDate = dateStart && dateEnd && dateStart > dateEnd ? dateStart : dateEnd;

    const matchesKey = (key: string) => {
      if (!key) return false;
      if (selectedDateKey) return key === selectedDateKey;
      if (minDate && key < minDate) return false;
      if (maxDate && key > maxDate) return false;
      return true;
    };

    return enriched.filter(
      (d) => matchesKey(d.dateKey) || (d.status === 'CONCLUIDO' && matchesKey(d.completedDateKey))
    );
  }, [enriched, dateStart, dateEnd, selectedDateKey]);

  // KPIs (reagem ao filtro de período selecionado)
  const kpis = useMemo(() => {
    const pending = periodEnriched.filter((d) => d.status === 'PENDENTE');
    const vencidos = pending.filter((d) => d.statusBucket === 'vencido');
    const hoje = pending.filter((d) => d.statusBucket === 'hoje');
    const hojeAudiencias = hoje.filter((d) => d.tipo === 'AUDIENCIA').length;
    const hojePrazos = hoje.filter((d) => d.tipo === 'PRAZO').length;
    const proximos7 = pending.filter((d) => d.statusBucket === 'proximos7');

    const audienciasMes = periodEnriched.filter((d) =>
      hasDateFilter
        ? d.tipo === 'AUDIENCIA'
        : d.tipo === 'AUDIENCIA' &&
          d.localDate.getMonth() === now.getMonth() &&
          d.localDate.getFullYear() === now.getFullYear()
    );
    const audienciasMesPendentes = audienciasMes.filter((d) => d.status === 'PENDENTE').length;
    const cumpridos = periodEnriched.filter((d) => d.status === 'CONCLUIDO').length;

    return {
      totalAbertos: pending.length,
      vencidos: vencidos.length,
      hoje: hoje.length,
      hojeAudiencias,
      hojePrazos,
      proximos7: proximos7.length,
      audienciasMes: audienciasMes.length,
      audienciasMesPendentes,
      cumpridos,
    };
  }, [periodEnriched, hasDateFilter, now]);

  // Em aberto por responsável (respeita o período selecionado)
  const openByLawyer = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    periodEnriched
      .filter((d) => d.status === 'PENDENTE')
      .forEach((d) => {
        const key = d.responsavel_id || '__none__';
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, {
            id: key,
            name: d.responsavelNome,
            count: 1,
          });
        }
      });
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [periodEnriched]);

  // Filtrados
  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return periodEnriched.filter((d) => {
      if (kpiFilter === 'vencidos' && !(d.status === 'PENDENTE' && d.statusBucket === 'vencido')) {
        return false;
      }
      if (kpiFilter === 'hoje' && !(d.status === 'PENDENTE' && d.statusBucket === 'hoje')) {
        return false;
      }
      if (kpiFilter === 'proximos7' && !(d.status === 'PENDENTE' && d.statusBucket === 'proximos7')) {
        return false;
      }
      if (
        kpiFilter === 'audiencias_mes' &&
        !(hasDateFilter
          ? d.tipo === 'AUDIENCIA'
          : d.tipo === 'AUDIENCIA' &&
            d.localDate.getMonth() === now.getMonth() &&
            d.localDate.getFullYear() === now.getFullYear())
      ) {
        return false;
      }
      if (kpiFilter === 'cumpridos' && d.status !== 'CONCLUIDO') {
        return false;
      }
      if (priorityFilter !== 'all' && d.prioridade !== priorityFilter) return false;
      if (typeFilter !== 'all' && d.tipo !== typeFilter) return false;
      if (lawyerFilter !== 'all') {
        if (lawyerFilter === '__none__' && d.responsavel_id) return false;
        if (lawyerFilter !== '__none__' && d.responsavel_id !== lawyerFilter) return false;
      }
      if (q) {
        const hay = `${d.displayTitle} ${d.titulo} ${d.processo_numero} ${d.clienteNome} ${d.autorNome} ${d.reuNome} ${d.responsavelNome} ${d.fulfillment?.protocolNumber || ''} ${d.fulfillment?.completedBy || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [periodEnriched, kpiFilter, hasDateFilter, now, priorityFilter, typeFilter, lawyerFilter, searchTerm]);

  const effectiveShowCompleted =
    showCompleted || kpiFilter === 'cumpridos' || kpiFilter === 'audiencias_mes';

  const hasAnyActiveFilter =
    kpiFilter !== 'all' ||
    hasDateFilter ||
    priorityFilter !== 'all' ||
    typeFilter !== 'all' ||
    lawyerFilter !== 'all' ||
    searchTerm.trim() !== '';

  const clearAllFilters = () => {
    setKpiFilter('all');
    setSelectedDateKey(null);
    setPeriodPreset('all');
    setDateStart('');
    setDateEnd('');
    setPriorityFilter('all');
    setTypeFilter('all');
    setLawyerFilter('all');
    setSearchTerm('');
  };

  const grouped = useMemo(() => {
    const pending = filtered.filter((d) => d.status === 'PENDENTE');
    const completed = filtered.filter((d) => d.status === 'CONCLUIDO');
    return {
      vencidos: pending.filter((d) => d.statusBucket === 'vencido'),
      hoje: pending.filter((d) => d.statusBucket === 'hoje'),
      proximos7: pending.filter((d) => d.statusBucket === 'proximos7'),
      futuros: pending.filter((d) => d.statusBucket === 'futuro'),
      concluidos: completed,
    };
  }, [filtered]);

  // Marcadores do calendário por data
  const calendarMarkers = useMemo(() => {
    const map = new Map<string, { vencido: boolean; prazo: boolean; audiencia: boolean; concluido: boolean }>();
    enriched.forEach((d) => {
      const curr = map.get(d.dateKey) || { vencido: false, prazo: false, audiencia: false, concluido: false };
      if (d.status === 'CONCLUIDO') {
        curr.concluido = true;
      } else if (d.statusBucket === 'vencido') {
        curr.vencido = true;
      } else if (d.tipo === 'AUDIENCIA') {
        curr.audiencia = true;
      } else {
        curr.prazo = true;
      }
      map.set(d.dateKey, curr);
    });
    return map;
  }, [enriched]);

  // Dias do grid mensal
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(calYear, calMonth, 1);
    const startWeekday = firstOfMonth.getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(calYear, calMonth, 0).getDate();

    const cells: { date: Date; key: string; inMonth: boolean }[] = [];

    for (let i = startWeekday - 1; i >= 0; i--) {
      const dt = new Date(calYear, calMonth - 1, daysInPrevMonth - i);
      cells.push({ date: dt, key: toDateKey(dt), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dt = new Date(calYear, calMonth, day);
      cells.push({ date: dt, key: toDateKey(dt), inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const nextIdx = cells.length - (startWeekday + daysInMonth) + 1;
      const dt = new Date(calYear, calMonth + 1, nextIdx);
      cells.push({ date: dt, key: toDateKey(dt), inMonth: false });
    }
    return cells;
  }, [calMonth, calYear]);

  const prevMonth = () => {
    if (calMonth === 0) {
      setCalMonth(11);
      setCalYear((y) => y - 1);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (calMonth === 11) {
      setCalMonth(0);
      setCalYear((y) => y + 1);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  const todayFormatted = now.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const renderItemCard = (item: (typeof enriched)[number], variant: 'vencido' | 'hoje' | 'normal' | 'concluido') => {
    const dayNum = String(item.localDate.getDate()).padStart(2, '0');
    const monthLabel = MONTH_SHORT[item.localDate.getMonth()];
    const weekLabel = WEEKDAY_SHORT[item.localDate.getDay()];
    const theme = getDeadlineVisualTheme(item.titulo, item.tipo);

    const borderClass =
      variant === 'vencido'
        ? 'border-red-300 dark:border-red-900/60 bg-red-50/75 dark:bg-red-950/25 ring-1 ring-red-400/20'
        : variant === 'concluido'
          ? 'border-emerald-200/60 dark:border-emerald-900/40 bg-emerald-50/35 dark:bg-emerald-950/10 opacity-85'
          : variant === 'hoje'
            ? `${theme.cardClass} ring-1 ring-[#b8975a]/50`
            : theme.cardClass;

    const leftBarColor =
      variant === 'vencido'
        ? 'bg-red-500'
        : variant === 'concluido'
          ? 'bg-emerald-500'
          : theme.barClass;

    const absBus = Math.abs(item.businessDays);
    const absCal = Math.abs(item.calendarDays);
    const dossier = parseDossier(item.observacoes, item.tipo);
    const fulfillment = item.fulfillment;
    const hasLink = !!dossier.meetingLink.trim();
    const hasStrategy = !!dossier.strategy.trim();
    const doneChecks = dossier.checklist.filter((c) => c.done).length;

    return (
      <div
        key={item.id}
        onClick={() => onSelectDeadline(item)}
        className={`relative overflow-hidden rounded-xl border p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all cursor-pointer hover:shadow-md ${borderClass}`}
      >
        <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${leftBarColor}`} />

        <div className="flex items-start gap-3.5 pl-1.5 min-w-0">
          {/* Bloco de Data */}
          <div className="w-14 shrink-0 text-center rounded-lg bg-white/90 dark:bg-[#141414] border border-slate-200/80 dark:border-slate-800 py-1.5 px-1 shadow-2xs">
            <span className="block text-lg font-bold leading-none text-slate-900 dark:text-white">
              {dayNum}
            </span>
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-1">
              {monthLabel} • {weekLabel}
            </span>
          </div>

          {/* Informações Principais */}
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {item.tipo === 'AUDIENCIA' ? (
                <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded ${theme.badgeClass}`}>
                  <Gavel className="h-3 w-3" />
                  {theme.categoryLabel}{item.horario ? ` ${item.horario}` : ''}
                </span>
              ) : (
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${theme.badgeClass}`}>
                  {theme.categoryLabel}
                </span>
              )}

              <span
                className={`text-[9px] font-bold px-2 py-0.5 rounded border ${
                  item.prioridade === 'ALTA'
                    ? 'bg-red-500/10 border-red-500/25 text-red-600 dark:text-red-400'
                    : item.prioridade === 'MEDIA'
                      ? 'bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400'
                      : 'bg-blue-500/10 border-blue-500/25 text-blue-600 dark:text-blue-400'
                }`}
              >
                {item.prioridade}
              </span>

              <span className="inline-flex items-center gap-1 min-w-0">
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  {item.processo_numero}
                </span>
                {item.processo_numero && (
                  <button
                    type="button"
                    onClick={(e) => handleCopyProcessNumber(e, item.id, item.processo_numero)}
                    title="Copiar número do processo"
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold transition-all cursor-pointer shrink-0 ${
                      copiedKey === item.id
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-400 hover:text-[#8c6b39] dark:hover:text-[#e2c690] hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    {copiedKey === item.id ? (
                      <>
                        <Check className="h-3 w-3" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                )}
              </span>

              {dossier.isSettlementPayment && (
                <span className="inline-flex items-center gap-1 text-[9px] font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  <Handshake className="h-2.5 w-2.5" />
                  Acordo{dossier.settlementAmount ? ` • ${dossier.settlementAmount}` : ''}
                </span>
              )}
              {(dossier.notifications?.length || 0) > 0 && (
                <span
                  title={`Último aviso: ${dossier.notifications?.[0]?.channel?.toUpperCase()} (${dossier.notifications?.[0]?.recipient})`}
                  className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30"
                >
                  <Send className="h-2.5 w-2.5" />
                  Avisado ({dossier.notifications?.length})
                </span>
              )}
              {hasStrategy && (
                <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                  <Lightbulb className="h-2.5 w-2.5" />
                  Estratégia
                </span>
              )}
              {doneChecks > 0 && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  Prep. {doneChecks}/{dossier.checklist.length}
                </span>
              )}
            </div>

            <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
              {item.displayTitle}
            </h3>

            {dossier.isSettlementPayment &&
              (dossier.settlementBeneficiary || dossier.settlementInstallment || dossier.settlementPaymentInfo) && (
                <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {dossier.settlementBeneficiary && (
                    <span>Beneficiário(a): <strong>{dossier.settlementBeneficiary}</strong></span>
                  )}
                  {dossier.settlementInstallment && <span>• Parcela {dossier.settlementInstallment}</span>}
                  {dossier.settlementPaymentInfo && <span>• Pix/Conta: {dossier.settlementPaymentInfo}</span>}
                </p>
              )}

            {/* Split 70/30 + Status de Depósito Reclamada & Repasse Cliente (Acordo Reclamante) */}
            {dossier.isSettlementPayment && isClaimantSettlement(dossier) && (() => {
              const split = computeSettlementSplit(
                dossier.settlementAmount,
                dossier.settlementFeePercent ?? 30,
                {
                  feeMode: dossier.settlementFeeMode,
                  fixedFeeRaw: dossier.settlementFixedFeeAmount,
                  feeLabel: dossier.settlementFeeLabel,
                }
              );
              const depositUrl = dossier.settlementDepositReceiptUrl || '';
              const transferUrl =
                dossier.settlementClientTransferReceiptUrl ||
                (item.status === 'CONCLUIDO' ? fulfillment?.receiptUrl || '' : '');
              const depositOk = Boolean(dossier.settlementDepositReceived || depositUrl);
              const transferOk = Boolean(dossier.settlementClientTransferred || transferUrl);

              return (
                <div
                  className="flex flex-wrap items-center gap-1.5 pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  {split.gross > 0 && (
                    <>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-extrabold">
                        Cliente ({split.clientPercent}%): {split.clientNetFormatted}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/35 text-[10px] font-extrabold">
                        Escritório ({split.feePercent}%): {split.officeFeeFormatted}
                      </span>
                    </>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                      depositOk
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {depositOk ? '✓ Depósito Reclamada' : '⏳ Aguard. Depósito'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                      transferOk
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
                    }`}
                  >
                    {transferOk ? '✓ Repasse Cliente' : '⏳ Aguard. Repasse'}
                  </span>

                  {depositUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        openReceiptDocument(
                          depositUrl,
                          dossier.settlementDepositReceiptName || 'comprovante-reclamada.pdf'
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-[10px] font-bold cursor-pointer"
                    >
                      <Paperclip className="h-3 w-3" />
                      <span>Comp. Reclamada</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </button>
                  )}

                  {transferUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        openReceiptDocument(
                          transferUrl,
                          dossier.settlementClientTransferReceiptName ||
                            fulfillment?.receiptFileName ||
                            'comprovante-repasse-cliente.pdf'
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold cursor-pointer"
                    >
                      <Paperclip className="h-3 w-3" />
                      <span>Comp. Repasse</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              );
            })()}

            {item.legacySummary && (
              <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1">
                {item.legacySummary}
              </p>
            )}

            {/* Protocolo e Comprovante genérico (para prazos que NÃO são acordo reclamante com duplo comprovante) */}
            {item.status === 'CONCLUIDO' &&
              fulfillment &&
              (fulfillment.protocolNumber ||
                (fulfillment.receiptUrl && !isClaimantSettlement(dossier))) && (
                <div
                  className="flex flex-wrap items-center gap-1.5 pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  {fulfillment.protocolNumber && (
                    <button
                      type="button"
                      onClick={(e) =>
                        handleCopyProcessNumber(e, `proto-${item.id}`, fulfillment.protocolNumber)
                      }
                      title="Copiar número de protocolo"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-[#14171f] border border-emerald-300/80 dark:border-emerald-800 text-[11px] font-mono font-bold text-slate-800 dark:text-slate-100 hover:border-[#b8975a] cursor-pointer"
                    >
                      <span>Protocolo: {fulfillment.protocolNumber}</span>
                      {copiedKey === `proto-${item.id}` ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3 text-slate-400" />
                      )}
                    </button>
                  )}

                  {fulfillment.receiptUrl && !isClaimantSettlement(dossier) && (
                    <button
                      type="button"
                      onClick={() =>
                        openReceiptDocument(
                          fulfillment.receiptUrl,
                          fulfillment.receiptFileName || 'comprovante-protocolo.pdf'
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-[10px] font-bold cursor-pointer"
                    >
                      <Paperclip className="h-3 w-3" />
                      <span>Abrir Comprovante</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              )}

            <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>resp.: {item.responsavelNome}</span>
              {item.status === 'CONCLUIDO' && fulfillment && fulfillment.completedAt && (
                <>
                  <span>•</span>
                  <span className="text-[11px] text-slate-600 dark:text-slate-300">
                    cumprido por <strong>{fulfillment.completedBy}</strong> em {formatAuditDateTime(fulfillment.completedAt)}
                  </span>
                </>
              )}
              <span>•</span>
              <span className="text-[11px] text-[#8c6b39] dark:text-[#e2c690] font-medium">
                clique para abrir dossiê
              </span>
            </p>
          </div>
        </div>

        {/* Contagem de Dias Úteis + Ações */}
        <div
          className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pl-1.5 sm:pl-0"
          onClick={(e) => e.stopPropagation()}
        >
          {item.status === 'PENDENTE' ? (
            <div className="text-left sm:text-right">
              {item.statusBucket === 'vencido' ? (
                <>
                  <span className="block text-xs font-bold text-red-600 dark:text-red-400">
                    Venceu há {absBus} {absBus === 1 ? 'd.ú.' : 'd.ú.'}
                  </span>
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                    {absCal} {absCal === 1 ? 'dia corrido' : 'dias corridos'}
                  </span>
                </>
              ) : item.statusBucket === 'hoje' ? (
                <>
                  <span className="block text-xs font-bold text-amber-700 dark:text-amber-400">
                    Vence hoje
                  </span>
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                    {item.horario ? `às ${item.horario}` : 'último dia'}
                  </span>
                </>
              ) : (
                <>
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    {item.businessDays} {item.businessDays === 1 ? 'dia útil' : 'dias úteis'}
                  </span>
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                    {item.calendarDays} {item.calendarDays === 1 ? 'dia corrido' : 'dias corridos'}
                  </span>
                </>
              )}
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Cumprido
            </span>
          )}

          <div className="flex items-center gap-1.5">
            {onNotifyClient && (
              <button
                type="button"
                onClick={() => onNotifyClient(item)}
                title="Avisar cliente por E-mail timbrado ou WhatsApp"
                className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 font-bold text-xs rounded-lg transition-all cursor-pointer flex items-center gap-1"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Avisar</span>
              </button>
            )}
            {hasLink && (
              <a
                href={dossier.meetingLink}
                target="_blank"
                rel="noopener noreferrer"
                title="Entrar diretamente na sala telepresencial"
                className="px-2.5 py-1.5 bg-[#111111] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 font-bold text-xs rounded-lg transition-all flex items-center gap-1"
              >
                <Video className="h-3.5 w-3.5 text-emerald-400" />
                <span>Sala</span>
              </a>
            )}
            {item.status === 'PENDENTE' ? (
              <button
                onClick={() => onOpenCompleteModal(item)}
                title="Marcar prazo como cumprido"
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-lg transition-all cursor-pointer flex items-center gap-1"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Concluir</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onReopenDeadline(item)}
                title="Retornar prazo para a fila de pendentes"
                className="px-2.5 py-1.5 bg-white dark:bg-[#14171f] hover:bg-amber-50 dark:hover:bg-amber-950/30 text-slate-700 dark:text-slate-200 hover:text-amber-700 dark:hover:text-amber-300 border border-slate-200 dark:border-slate-700 hover:border-amber-300 font-semibold text-xs rounded-lg transition-all cursor-pointer flex items-center gap-1"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Retornar p/ fila</span>
              </button>
            )}
            <button
              onClick={() => onDeleteDeadline(item.id)}
              title="Excluir prazo"
              className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-6 overflow-y-auto">
      {/* Cabeçalho */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Prazos & Audiências
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 capitalize">
            Hoje é {todayFormatted} •{' '}
            <span className="normal-case font-medium text-slate-700 dark:text-slate-300">
              {kpis.totalAbertos} {kpis.totalAbertos === 1 ? 'compromisso em aberto' : 'compromissos em aberto'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onOpenNewModal('ACORDO')}
            className="flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-emerald-500/40 transition-all cursor-pointer"
          >
            <Handshake className="h-4 w-4 text-emerald-200" />
            <span>Pagamento de Acordo</span>
          </button>
          <button
            onClick={() => onOpenNewModal('AUDIENCIA')}
            className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-semibold text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-[#b8975a]/30 transition-all cursor-pointer"
          >
            <Gavel className="h-4 w-4 text-[#b8975a]" />
            <span>Nova Audiência</span>
          </button>
          <button
            onClick={() => onOpenNewModal('PRAZO')}
            className="flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-semibold text-xs sm:text-sm px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer hover:shadow-lg"
          >
            <Plus className="h-4 w-4" />
            <span>Novo Prazo Fatal</span>
          </button>
        </div>
      </div>

      {/* Filtro Global de Período (aplica em TODOS os 5 cards KPI e na agenda) */}
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-3.5 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              <CalendarIcon className="h-3.5 w-3.5 text-[#b8975a]" />
              Período:
            </span>

            <button
              type="button"
              onClick={() => applyPeriodPreset('all')}
              className={`px-2.5 py-1.5 text-xs font-bold rounded-lg border cursor-pointer transition-colors ${
                periodPreset === 'all' && !hasDateFilter
                  ? 'bg-[#b8975a] text-[#111111] border-[#b8975a]'
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              Todos
            </button>

            {(
              [
                { days: 0, label: 'Hoje' },
                { days: 7, label: '7 dias' },
                { days: 15, label: '15 dias' },
                { days: 30, label: '30 dias' },
                { days: 90, label: '90 dias' },
              ] as const
            ).map((p) => (
              <button
                key={p.days}
                type="button"
                onClick={() => applyPeriodPreset(p.days)}
                className={`px-2.5 py-1.5 text-xs font-bold rounded-lg border cursor-pointer transition-colors ${
                  periodPreset === p.days
                    ? 'bg-[#b8975a] text-[#111111] border-[#b8975a]'
                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {p.label}
              </button>
            ))}

            {/* Direção dos atalhos de dias (Próximos vs Últimos) */}
            <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-800 ml-0.5">
              <button
                type="button"
                onClick={() => handleTogglePeriodDirection('proximos')}
                title="Atalhos de 7/15/30/90 dias para frente (prazos futuros)"
                className={`px-2 py-1 text-[10px] font-bold rounded-md cursor-pointer transition-colors ${
                  periodDirection === 'proximos'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                Próximos
              </button>
              <button
                type="button"
                onClick={() => handleTogglePeriodDirection('ultimos')}
                title="Atalhos de 7/15/30/90 dias para trás (vencidos e cumpridos)"
                className={`px-2 py-1 text-[10px] font-bold rounded-md cursor-pointer transition-colors ${
                  periodDirection === 'ultimos'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                Últimos
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="date"
              aria-label="Data inicial do período"
              value={dateStart}
              onChange={(e) => {
                setSelectedDateKey(null);
                setPeriodPreset(-1);
                setDateStart(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 outline-none focus:border-[#b8975a]"
            />
            <span className="text-xs text-slate-400">a</span>
            <input
              type="date"
              aria-label="Data final do período"
              value={dateEnd}
              onChange={(e) => {
                setSelectedDateKey(null);
                setPeriodPreset(-1);
                setDateEnd(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 outline-none focus:border-[#b8975a]"
            />
            {hasDateFilter && (
              <button
                type="button"
                onClick={() => applyPeriodPreset('all')}
                title="Limpar filtro de período"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>Limpar</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 5 KPI Cards Clicáveis (Filtro rápido por categoria/período) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => toggleKpiFilter('vencidos')}
          aria-pressed={kpiFilter === 'vencidos'}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-red-500 border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
            kpiFilter === 'vencidos'
              ? 'border-red-400 ring-2 ring-red-500/40 bg-red-50/50 dark:bg-red-950/20'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Vencidos
            </span>
            {kpiFilter === 'vencidos' && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-500 text-white">
                ATIVO
              </span>
            )}
          </div>
          <span className="block text-2xl sm:text-3xl font-bold text-red-600 dark:text-red-400 mt-1">
            {loading ? '...' : kpis.vencidos}
          </span>
          <span className="text-[11px] text-slate-400">
            {kpiFilter === 'vencidos' ? 'clique p/ mostrar todos' : 'não cumpridos'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleKpiFilter('hoje')}
          aria-pressed={kpiFilter === 'hoje'}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
            kpiFilter === 'hoje'
              ? 'border-[#b8975a] ring-2 ring-[#b8975a]/50 bg-[#b8975a]/10 dark:bg-[#b8975a]/15'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Vencem Hoje
            </span>
            {kpiFilter === 'hoje' && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#b8975a] text-[#111111]">
                ATIVO
              </span>
            )}
          </div>
          <span className="block text-2xl sm:text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {loading ? '...' : kpis.hoje}
          </span>
          <span className="text-[11px] text-slate-400">
            {kpiFilter === 'hoje'
              ? 'clique p/ mostrar todos'
              : `${kpis.hojeAudiencias} audiência(s) • ${kpis.hojePrazos} prazo(s)`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleKpiFilter('proximos7')}
          aria-pressed={kpiFilter === 'proximos7'}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-800 dark:border-t-slate-400 border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
            kpiFilter === 'proximos7'
              ? 'border-slate-700 dark:border-slate-400 ring-2 ring-slate-800/40 dark:ring-slate-400/40 bg-slate-100/80 dark:bg-slate-800/50'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Próximos 7 Dias
            </span>
            {kpiFilter === 'proximos7' && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900">
                ATIVO
              </span>
            )}
          </div>
          <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : kpis.proximos7}
          </span>
          <span className="text-[11px] text-slate-400">
            {kpiFilter === 'proximos7' ? 'clique p/ mostrar todos' : 'a partir de amanhã'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleKpiFilter('audiencias_mes')}
          aria-pressed={kpiFilter === 'audiencias_mes'}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-indigo-500 border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
            kpiFilter === 'audiencias_mes'
              ? 'border-indigo-400 ring-2 ring-indigo-500/40 bg-indigo-50/50 dark:bg-indigo-950/20'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {hasDateFilter ? 'Audiências no Período' : 'Audiências no Mês'}
            </span>
            {kpiFilter === 'audiencias_mes' && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                ATIVO
              </span>
            )}
          </div>
          <span className="block text-2xl sm:text-3xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">
            {loading ? '...' : kpis.audienciasMes}
          </span>
          <span className="text-[11px] text-slate-400">
            {kpiFilter === 'audiencias_mes'
              ? 'clique p/ mostrar todos'
              : `${kpis.audienciasMesPendentes} ainda por vir`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleKpiFilter('cumpridos')}
          aria-pressed={kpiFilter === 'cumpridos'}
          className={`col-span-2 md:col-span-1 text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
            kpiFilter === 'cumpridos'
              ? 'border-emerald-400 ring-2 ring-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-950/20'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Cumpridos
            </span>
            {kpiFilter === 'cumpridos' && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                ATIVO
              </span>
            )}
          </div>
          <span className="block text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {loading ? '...' : kpis.cumpridos}
          </span>
          <span className="text-[11px] text-slate-400">
            {kpiFilter === 'cumpridos' ? 'clique p/ mostrar todos' : 'marcados como concluídos'}
          </span>
        </button>
      </div>

      {/* Grid Principal: Agenda (2 cols) + Calendário & Docs (1 col) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Coluna Esquerda: Agenda Agrupada */}
        <div className="xl:col-span-2 bg-white dark:bg-[#1a1a1a] rounded-xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
          {/* Header + Filtros */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-lg font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarIcon className="h-5 w-5 text-[#b8975a]" />
                <span>Agenda de Prazos & Audiências</span>
              </h2>

              <div className="flex items-center gap-2 flex-wrap">
                {kpiFilter !== 'all' && (
                  <button
                    onClick={() => setKpiFilter('all')}
                    className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-900 text-[#e2c690] dark:bg-[#b8975a] dark:text-[#111111] border border-[#b8975a]/40 cursor-pointer"
                  >
                    <span>Filtro: {KPI_FILTER_LABELS[kpiFilter]}</span>
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}

                {hasDateFilter && (
                  <button
                    type="button"
                    onClick={() => applyPeriodPreset('all')}
                    className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30 cursor-pointer"
                  >
                    <span>
                      {selectedDateKey
                        ? `Dia: ${parseLocalDate(selectedDateKey).toLocaleDateString('pt-BR')}`
                        : dateStart && dateEnd && dateStart === dateEnd
                          ? `Dia: ${parseLocalDate(dateStart).toLocaleDateString('pt-BR')}`
                          : `Período: ${dateStart ? parseLocalDate(dateStart).toLocaleDateString('pt-BR') : '...'} a ${dateEnd ? parseLocalDate(dateEnd).toLocaleDateString('pt-BR') : '...'}`}
                    </span>
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}

                <button
                  onClick={() => {
                    if (kpiFilter === 'cumpridos') {
                      setKpiFilter('all');
                      setShowCompleted(false);
                    } else {
                      setShowCompleted((v) => !v);
                    }
                  }}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                    effectiveShowCompleted
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                      : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {effectiveShowCompleted ? 'Ocultar cumpridos' : `Ver cumpridos (${grouped.concluidos.length})`}
                </button>
              </div>
            </div>

            {/* Barra de Filtros */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar prazo, processo, protocolo..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | 'PRAZO' | 'AUDIENCIA')}
                className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              >
                <option value="all">Tipo: Todos</option>
                <option value="PRAZO">Somente Prazos</option>
                <option value="AUDIENCIA">Somente Audiências</option>
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as 'all' | 'ALTA' | 'MEDIA' | 'BAIXA')}
                className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              >
                <option value="all">Prioridade: Todas</option>
                <option value="ALTA">Alta</option>
                <option value="MEDIA">Média</option>
                <option value="BAIXA">Baixa</option>
              </select>

              <select
                value={lawyerFilter}
                onChange={(e) => setLawyerFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              >
                <option value="all">Responsável: Todos</option>
                {lawyers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.full_name}
                  </option>
                ))}
                <option value="__none__">Sem responsável</option>
              </select>
            </div>
          </div>

          {/* Lista Agrupada */}
          {loading ? (
            <p className="text-center text-sm text-slate-500 py-10">Carregando prazos e audiências...</p>
          ) : grouped.vencidos.length === 0 &&
            grouped.hoje.length === 0 &&
            grouped.proximos7.length === 0 &&
            grouped.futuros.length === 0 &&
            (!effectiveShowCompleted || grouped.concluidos.length === 0) ? (
            <div className="text-center py-12 px-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              <Clock className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Nenhum compromisso encontrado para os filtros atuais.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {hasAnyActiveFilter
                  ? 'Limpe o filtro selecionado para visualizar todos os compromissos da agenda.'
                  : 'Clique em "Novo Prazo Fatal" ou "Nova Audiência" para cadastrar o primeiro compromisso.'}
              </p>
              {hasAnyActiveFilter && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="mt-3 px-3.5 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold transition-colors cursor-pointer"
                >
                  Mostrar todos os prazos
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {grouped.vencidos.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-red-600 dark:text-red-400">
                      Vencidos
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500 text-white">
                      {grouped.vencidos.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {grouped.vencidos.map((item) => renderItemCard(item, 'vencido'))}
                  </div>
                </section>
              )}

              {grouped.hoje.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                      Hoje
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#b8975a] text-[#111111]">
                      {grouped.hoje.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {grouped.hoje.map((item) => renderItemCard(item, 'hoje'))}
                  </div>
                </section>
              )}

              {grouped.proximos7.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Próximos 7 Dias
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 dark:bg-slate-700 text-white">
                      {grouped.proximos7.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {grouped.proximos7.map((item) => renderItemCard(item, 'normal'))}
                  </div>
                </section>
              )}

              {grouped.futuros.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Demais Prazos Futuros
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {grouped.futuros.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {grouped.futuros.map((item) => renderItemCard(item, 'normal'))}
                  </div>
                </section>
              )}

              {effectiveShowCompleted && grouped.concluidos.length > 0 && (
                <section className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Cumpridos
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                      {grouped.concluidos.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {grouped.concluidos.map((item) => renderItemCard(item, 'concluido'))}
                  </div>
                </section>
              )}

              {/* Legenda discreta da paleta de cores */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[10px] text-slate-500">
                <span className="font-bold uppercase tracking-wider text-slate-400">Cores:</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-violet-500" /> Audiência</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-fuchsia-500" /> Perícia</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-400" /> Manifestação</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-cyan-500" /> Custas</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-yellow-500" /> Emb. Decl.</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" /> Contest./Réplica</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-blue-500" /> Rec. Cível/REsp</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-teal-500" /> Rec. Trabalhista</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-orange-400" /> Execução</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose-500" /> Criminal</span>
              </div>
            </div>
          )}
        </div>

        {/* Coluna Direita: Mini-Calendário + Por Responsável + Documentos Recebidos */}
        <div className="space-y-6">
          {/* Mini-Calendário Mensal */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <button
                onClick={prevMonth}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                aria-label="Mês anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                {MONTH_NAMES[calMonth]} {calYear}
              </span>
              <button
                onClick={nextMonth}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                aria-label="Próximo mês"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAYS.map((w, idx) => (
                <span key={idx} className="text-[10px] font-bold text-slate-400 py-1">
                  {w}
                </span>
              ))}

              {calendarDays.map((cell) => {
                const markers = calendarMarkers.get(cell.key);
                const isToday = cell.key === todayKey;
                const isSelected = cell.key === selectedDateKey;

                return (
                  <button
                    key={cell.key}
                    onClick={() => {
                      if (selectedDateKey === cell.key) {
                        setSelectedDateKey(null);
                        setDateStart('');
                        setDateEnd('');
                        setPeriodPreset('all');
                      } else {
                        setSelectedDateKey(cell.key);
                        setDateStart(cell.key);
                        setDateEnd(cell.key);
                        setPeriodPreset(cell.key === todayKey ? 0 : -1);
                      }
                    }}
                    className={`relative h-9 rounded-lg flex flex-col items-center justify-center text-xs transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#b8975a] text-[#111111] font-bold shadow-sm'
                        : isToday
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold'
                          : cell.inMonth
                            ? 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            : 'text-slate-300 dark:text-slate-600 hover:bg-slate-50 dark:hover:bg-slate-900'
                    }`}
                  >
                    <span>{cell.date.getDate()}</span>
                    {markers && (
                      <span className="flex items-center gap-0.5 mt-0.5">
                        {markers.vencido && <span className="h-1 w-1 rounded-full bg-red-500" />}
                        {markers.prazo && <span className="h-1 w-1 rounded-full bg-[#b8975a]" />}
                        {markers.audiencia && <span className="h-1 w-1 rounded-full bg-indigo-500" />}
                        {markers.concluido && <span className="h-1 w-1 rounded-full bg-emerald-500" />}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Legenda */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-red-500" /> Vencido
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#b8975a]" /> Prazo
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-indigo-500" /> Audiência
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Cumprido
              </span>
            </div>

            {/* Em Aberto por Responsável */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Em aberto por responsável
                </span>
                {lawyerFilter !== 'all' && (
                  <button
                    onClick={() => setLawyerFilter('all')}
                    className="text-[10px] font-semibold text-[#b8975a] hover:underline cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
              </div>

              {openByLawyer.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhum prazo pendente.</p>
              ) : (
                <div className="space-y-1.5">
                  {openByLawyer.map((row) => (
                    <button
                      key={row.id}
                      onClick={() => setLawyerFilter((prev) => (prev === row.id ? 'all' : row.id))}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                        lawyerFilter === row.id
                          ? 'bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] font-semibold'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="truncate flex items-center gap-1.5">
                        <Filter className="h-3 w-3 opacity-50" />
                        {row.name}
                      </span>
                      <span className="font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px]">
                        {row.count}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Documentos Recebidos (Preservado) */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <h2 className="text-base font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Inbox className="h-4 w-4 text-[#b8975a]" />
              <span>Documentos Recebidos</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Arquivos anexados por clientes pendentes de validação processual.
            </p>

            <div className="space-y-2.5">
              {loading ? (
                <p className="text-center text-xs text-slate-500 py-4">Carregando documentos...</p>
              ) : documents.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-4">Nenhum documento recebido.</p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-3 bg-slate-50 dark:bg-slate-900/40 border border-slate-200/70 dark:border-slate-800 rounded-lg space-y-2 hover:border-[#b8975a]/30 transition-all"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="h-4 w-4 text-[#b8975a] shrink-0" />
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate block">
                          {doc.documento_tipo}
                        </span>
                      </div>
                      {doc.arquivo_url && doc.arquivo_url !== '#' && (
                        <a
                          href={doc.arquivo_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-slate-400 hover:text-[#b8975a]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span>Autor: {doc.cliente_nome}</span>
                      <span>{doc.tamanho_kb} KB</span>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/60 dark:border-slate-800">
                      <span
                        className={`text-[9px] font-bold ${
                          doc.status_validacao === 'PENDENTE'
                            ? 'text-amber-500'
                            : doc.status_validacao === 'VALIDADO'
                              ? 'text-emerald-500'
                              : 'text-red-500'
                        }`}
                      >
                        {doc.status_validacao}
                      </span>

                      {doc.status_validacao === 'PENDENTE' && (
                        <button
                          onClick={() => onOpenValidateDocModal(doc)}
                          className="text-[10px] font-bold text-[#b8975a] hover:underline cursor-pointer"
                        >
                          Validar & Vincular
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
