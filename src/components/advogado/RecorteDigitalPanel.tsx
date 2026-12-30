'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  RefreshCw,
  Search,
  CalendarPlus,
  Scale,
  ExternalLink,
  CheckCircle2,
  Eye,
  EyeOff,
  RotateCcw,
  Copy,
  Check,
  Plus,
  Trash2,
  X,
  Database,
  Zap,
  Gavel,
  ChevronDown,
  ChevronUp,
  Newspaper,
  Settings2,
  Video,
  Send,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { toDateKey } from '@/lib/businessDays';
import {
  buildClientPublicationMessage,
  createEmptyDossier,
  serializeDossier,
} from '@/lib/deadlineDetails';
import ClientNotifyModal, { type ClientNotifyModalData } from '@/components/advogado/ClientNotifyModal';
import {
  LEGAL_DEADLINE_PRESETS,
  buildStandardDeadlineTitle,
  calculateLegalDeadlineDate,
  cleanPartyNameForDeadline,
  inferDeadlineTypeLabel,
} from '@/lib/legalDeadlines';
import {
  normalizeDjenItem,
  type DjenHandlingStatus,
  type DjenPublication,
  type DjenRawItem,
  type MonitoredOab,
} from '@/lib/djenUtils';
import type { ClienteCadastrado, LawyerOption } from '@/lib/types';

const OABS_STORAGE_KEY = 'ts_advbox_monitored_oabs_v1';
const STATUS_STORAGE_KEY = 'ts_advbox_djen_status_v1';
const MUTED_PROCESSES_STORAGE_KEY = 'ts_advbox_djen_muted_processes_v1';

const DEFAULT_OABS: MonitoredOab[] = [
  {
    id: 'oab-default-1',
    lawyer_name: 'Dr. Márcio Augusto Ferreira da Silva',
    oab_number: '385787',
    oab_uf: 'SP',
    active: true,
  },
  {
    id: 'oab-default-2',
    lawyer_name: 'Dr. Antonio Washington de Souza Torres',
    oab_number: '432030',
    oab_uf: 'SP',
    active: true,
  },
];

const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

function getDateOffset(daysBack: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysBack);
  return toDateKey(d);
}

async function fetchDjenForOab(
  numeroOab: string,
  ufOab: string,
  dataInicio: string,
  dataFim: string
): Promise<DjenPublication[]> {
  const qs = new URLSearchParams({
    numeroOab: numeroOab.replace(/\D/g, ''),
    ufOab: ufOab.toUpperCase(),
    dataInicio,
    dataFim,
    itensPorPagina: '50',
  });

  // 1. Tenta pela nossa rota interna do servidor
  try {
    const res = await fetch(`/api/djen/comunicacoes?${qs.toString()}`);
    const data = await res.json();
    if (res.ok && data.success) {
      return (data.items || []) as DjenPublication[];
    }
  } catch {
    // cai no fallback direto do navegador
  }

  // 2. Fallback direto pelo navegador do usuário (API oficial CNJ aceita CORS no Brasil)
  const directQs = new URLSearchParams({
    numeroOab: numeroOab.replace(/\D/g, ''),
    ufOab: ufOab.toUpperCase(),
    itensPorPagina: '50',
    pagina: '1',
  });
  if (dataInicio) directQs.set('dataDisponibilizacaoInicio', dataInicio);
  if (dataFim) directQs.set('dataDisponibilizacaoFim', dataFim);

  const directRes = await fetch(
    `https://comunicaapi.pje.jus.br/api/v1/comunicacao?${directQs.toString()}`,
    { headers: { Accept: 'application/json' } }
  );
  if (!directRes.ok) {
    throw new Error(`DJEN CNJ indisponível (status ${directRes.status}).`);
  }
  const directRaw = (await directRes.json()) as { items?: DjenRawItem[] };
  return Array.isArray(directRaw.items) ? directRaw.items.map(normalizeDjenItem) : [];
}

export default function RecorteDigitalPanel() {
  const [oabs, setOabs] = useState<MonitoredOab[]>(DEFAULT_OABS);
  const [selectedOabId, setSelectedOabId] = useState<string>('all');
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');

  // Período
  const [periodPreset, setPeriodPreset] = useState<number>(15);
  const [dataInicio, setDataInicio] = useState<string>(() => getDateOffset(15));
  const [dataFim, setDataFim] = useState<string>(() => getDateOffset(0));

  // Publicações + Status de Leitura + Processos Silenciados
  const [publications, setPublications] = useState<DjenPublication[]>([]);
  const [statusMap, setStatusMap] = useState<Record<number, DjenHandlingStatus>>({});
  const [mutedProcesses, setMutedProcesses] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem(MUTED_PROCESSES_STORAGE_KEY);
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
    } catch {
      return new Set();
    }
  });
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  // Dados auxiliares do escritório (clientes, advogados, processos já na carteira)
  const [clients, setClients] = useState<ClienteCadastrado[]>([]);
  const [lawyers, setLawyers] = useState<LawyerOption[]>([]);
  const [existingLawsuitNumbers, setExistingLawsuitNumbers] = useState<Set<string>>(new Set());

  // Filtros UI
  const [tribunalFilter, setTribunalFilter] = useState<string>('Todos');
  const [statusFilter, setStatusFilter] = useState<
    'todas' | 'pendente' | 'com_prazo' | 'lida' | 'prazo_lancado' | 'descartada'
  >('todas');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [copiedCnj, setCopiedCnj] = useState<string | null>(null);

  // Modal Gerenciar OABs
  const [showOabModal, setShowOabModal] = useState<boolean>(false);
  const [newLawyerName, setNewLawyerName] = useState('');
  const [newOabNum, setNewOabNum] = useState('');
  const [newOabUf, setNewOabUf] = useState('SP');

  // Modal Lançar Prazo / Audiência a partir da Publicação (com dados telepresenciais extraídos!)
  const [deadlinePub, setDeadlinePub] = useState<DjenPublication | null>(null);
  const [dlType, setDlType] = useState<'PRAZO' | 'AUDIENCIA'>('PRAZO');
  const [dlPresetId, setDlPresetId] = useState<string>('');
  const [dlConsiderRecesso, setDlConsiderRecesso] = useState<boolean>(true);
  const [dlCalcSummary, setDlCalcSummary] = useState<string>('');
  const [dlAutor, setDlAutor] = useState('');
  const [dlReu, setDlReu] = useState('');
  const [dlTitle, setDlTitle] = useState('');
  const [dlDate, setDlDate] = useState('');
  const [dlTime, setDlTime] = useState('');
  const [dlPriority, setDlPriority] = useState<'ALTA' | 'MEDIA' | 'BAIXA'>('ALTA');
  const [dlLawyerId, setDlLawyerId] = useState('');
  const [dlMeetingLink, setDlMeetingLink] = useState('');
  const [dlMeetingId, setDlMeetingId] = useState('');
  const [dlMeetingPassword, setDlMeetingPassword] = useState('');
  const [dlStrategy, setDlStrategy] = useState('');
  const [savingDeadline, setSavingDeadline] = useState(false);

  // Modal Importar para Processos Ativos (com cadastro automático de cliente!)
  const [importPub, setImportPub] = useState<DjenPublication | null>(null);
  const [importClientMode, setImportClientMode] = useState<'auto' | 'existing'>('auto');
  const [importClientId, setImportClientId] = useState('');
  const [autoClientName, setAutoClientName] = useState('');
  const [autoClientType, setAutoClientType] = useState<'individual' | 'corporate'>('individual');
  const [autoClientCpf, setAutoClientCpf] = useState('');
  const [autoClientPhone, setAutoClientPhone] = useState('');
  const [autoClientEmail, setAutoClientEmail] = useState('');
  const [importingLawsuit, setImportingLawsuit] = useState(false);

  // Aviso ao Cliente (E-mail Timbrado + WhatsApp)
  const [lawsuitClientMap, setLawsuitClientMap] = useState<Record<string, string>>({});
  const [notifyModalData, setNotifyModalData] = useState<ClientNotifyModalData | null>(null);
  const [notifiedPubIds, setNotifiedPubIds] = useState<Set<number>>(new Set());
  const [notifyPubId, setNotifyPubId] = useState<number | null>(null);

  // 1. Carregar OABs monitoradas, status de leitura, clientes, advogados e processos existentes
  useEffect(() => {
    const init = async () => {
      let loadedOabs = DEFAULT_OABS;
      let dbOk = false;

      if (isSupabaseConfigured) {
        try {
          const [oabRes, stRes, cliRes, lawRes, lsRes] = await Promise.all([
            supabase.from('monitored_oabs').select('*').order('created_at', { ascending: true }),
            supabase.from('djen_publications_status').select('comunicacao_id, status'),
            supabase
              .from('clients')
              .select('id, cpf_cnpj, client_type, created_at, users(full_name, email, phone, lgpd_consent)'),
            supabase.from('users').select('id, full_name').eq('role', 'lawyer'),
            supabase.from('lawsuits').select('process_number, client_id'),
          ]);

          if (!oabRes.error && oabRes.data) {
            dbOk = true;
            if (oabRes.data.length > 0) {
              loadedOabs = oabRes.data as MonitoredOab[];
            }
          }

          if (!stRes.error && stRes.data) {
            const map: Record<number, DjenHandlingStatus> = {};
            stRes.data.forEach((r: { comunicacao_id: number; status: DjenHandlingStatus }) => {
              map[Number(r.comunicacao_id)] = r.status;
            });
            setStatusMap(map);
          }

          if (!cliRes.error && cliRes.data) {
            setClients(
              cliRes.data.map((c: Record<string, unknown>) => {
                const rawU = c.users as
                  | { full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }
                  | { full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }[]
                  | null;
                const u = Array.isArray(rawU) ? rawU[0] : rawU;
                return {
                  id: String(c.id),
                  client_name: u?.full_name || 'Cliente',
                  client_email: u?.email || '',
                  client_phone: u?.phone || '',
                  cpf_cnpj: String(c.cpf_cnpj || ''),
                  client_type: c.client_type === 'corporate' ? 'corporate' : 'individual',
                  lgpd_consent: !!u?.lgpd_consent,
                  created_at: String(c.created_at || ''),
                };
              })
            );
          }

          if (!lawRes.error && lawRes.data) {
            setLawyers(lawRes.data as LawyerOption[]);
          }

          if (!lsRes.error && lsRes.data) {
            const digitsSet = new Set<string>();
            const clientMap: Record<string, string> = {};
            for (const l of lsRes.data as Array<{ process_number: string; client_id?: string | null }>) {
              const clean = String(l.process_number || '').replace(/\D/g, '');
              if (clean) {
                digitsSet.add(clean);
                if (l.client_id) clientMap[clean] = String(l.client_id);
              }
            }
            setExistingLawsuitNumbers(digitsSet);
            setLawsuitClientMap(clientMap);
          }
        } catch {
          // fallback local
        }
      }

      if (dbOk) {
        setStorageMode('supabase');
        setOabs(loadedOabs);
      } else {
        setStorageMode('local');
        try {
          const rawOabs = localStorage.getItem(OABS_STORAGE_KEY);
          if (rawOabs) {
            const parsed = JSON.parse(rawOabs) as MonitoredOab[];
            if (parsed.length > 0) loadedOabs = parsed;
          }
          const rawSt = localStorage.getItem(STATUS_STORAGE_KEY);
          if (rawSt) setStatusMap(JSON.parse(rawSt));
        } catch {
          // ignora
        }
        setOabs(loadedOabs);
      }
    };

    init();
  }, []);

  const openNotifyClientForPublication = (pub: DjenPublication) => {
    const cleanNum = String(pub.numero_processo_limpo || pub.processo_cnj || '').replace(/\D/g, '');
    const linkedClientId = cleanNum ? lawsuitClientMap[cleanNum] : undefined;
    let matchedClient = linkedClientId ? clients.find((c) => c.id === linkedClientId) : undefined;

    if (!matchedClient) {
      const partiesText = `${pub.polo_ativo || ''} ${pub.polo_passivo || ''}`.toLowerCase();
      matchedClient = clients.find((c) => {
        const name = (c.client_name || '').trim().toLowerCase();
        return name.length >= 4 && partiesText.includes(name);
      });
    }

    const dispBr = pub.data_br || (pub.data_disponibilizacao
      ? pub.data_disponibilizacao.split('-').reverse().join('/')
      : '');
    const procLabel = pub.processo_cnj || pub.numero_processo_limpo || '';

    setNotifyPubId(pub.id);
    setNotifyModalData({
      category: pub.is_hearing ? 'audiencia' : 'movimentacao',
      clientName: matchedClient?.client_name || pub.polo_ativo || 'Cliente',
      clientEmail: matchedClient?.client_email || '',
      clientWhatsapp: matchedClient?.client_phone || '',
      processNumber: procLabel,
      court: `${pub.tribunal || ''} ${pub.orgao || ''}`.trim(),
      eventDateBr: dispBr || undefined,
      meetingLink: pub.extracted_meeting_link || undefined,
      defaultSubject: `Atualização do Processo ${procLabel} — Torres & Silva Advogados`,
      defaultMessage: buildClientPublicationMessage({
        processNumber: procLabel,
        court: `${pub.tribunal || ''} — ${pub.orgao || ''}`.trim(),
        publicationDateBr: dispBr,
        summaryText: pub.suggested_summary || pub.texto_limpo || '',
      }),
    });
  };

  // 2. Sincronizar publicações do DJEN CNJ
  const syncDjen = useCallback(
    async (targetOabs: MonitoredOab[], start: string, end: string) => {
      const activeList = targetOabs.filter((o) => o.active);
      if (activeList.length === 0) {
        setPublications([]);
        return;
      }

      setLoading(true);
      setErrorMsg('');

      try {
        const results = await Promise.allSettled(
          activeList.map((oab) => fetchDjenForOab(oab.oab_number, oab.oab_uf, start, end))
        );

        const dedup = new Map<number, DjenPublication>();
        let anyFailedMsg = '';

        results.forEach((res) => {
          if (res.status === 'fulfilled') {
            res.value.forEach((pub) => {
              if (!dedup.has(pub.id)) dedup.set(pub.id, pub);
            });
          } else {
            anyFailedMsg = res.reason instanceof Error ? res.reason.message : String(res.reason);
          }
        });

        const sorted = Array.from(dedup.values()).sort((a, b) =>
          b.data_disponibilizacao.localeCompare(a.data_disponibilizacao) || b.id - a.id
        );

        setPublications(sorted);
        setLastSyncedAt(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));

        if (sorted.length === 0 && anyFailedMsg) {
          setErrorMsg(anyFailedMsg);
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Dispara busca automaticamente ao carregar/alterar filtro de OAB ou período
  useEffect(() => {
    let cancelled = false;
    const listToQuery =
      selectedOabId === 'all' ? oabs : oabs.filter((o) => o.id === selectedOabId);

    const timer = setTimeout(() => {
      if (!cancelled) {
        void syncDjen(listToQuery, dataInicio, dataFim);
      }
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [oabs, selectedOabId, dataInicio, dataFim, syncDjen]);

  const handleSelectPeriod = (daysBack: number) => {
    setPeriodPreset(daysBack);
    setDataInicio(getDateOffset(daysBack));
    setDataFim(getDateOffset(0));
  };

  // Atualizar status de leitura / descarte de uma publicação
  const updatePublicationStatus = async (pub: DjenPublication, nextStatus: DjenHandlingStatus) => {
    setStatusMap((prev) => {
      const updated = { ...prev, [pub.id]: nextStatus };
      try {
        localStorage.setItem(STATUS_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignora
      }
      return updated;
    });

    if (storageMode === 'supabase') {
      await supabase.from('djen_publications_status').upsert({
        comunicacao_id: pub.id,
        processo_numero: pub.processo_cnj,
        tribunal: pub.tribunal,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      });
    }
  };

  // Silenciar (ou reativar) todas as publicações de um processo que o escritório não patrocina mais
  const handleToggleMuteProcess = async (pub: DjenPublication) => {
    const key = pub.numero_processo_limpo || pub.processo_cnj;
    if (!key) return;
    const isAlreadyMuted = mutedProcesses.has(key);

    if (
      !isAlreadyMuted &&
      !confirm(
        `Deseja silenciar o processo ${pub.processo_cnj}?\n\nTodas as publicações atuais e futuras deste processo ficarão ocultas (você poderá restaurar depois no filtro "Excluídas / Silenciadas").`
      )
    ) {
      return;
    }

    setMutedProcesses((prev) => {
      const next = new Set(prev);
      if (isAlreadyMuted) next.delete(key);
      else next.add(key);
      try {
        localStorage.setItem(MUTED_PROCESSES_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignora
      }
      return next;
    });

    // Marca todas as publicações carregadas deste processo como descartadas (ou pendentes ao reativar)
    const matchingPubs = publications.filter((p) => (p.numero_processo_limpo || p.processo_cnj) === key);
    for (const item of matchingPubs) {
      await updatePublicationStatus(item, isAlreadyMuted ? 'pendente' : 'descartada');
    }
  };

  // Adicionar nova OAB monitorada
  const handleAddOab = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = newOabNum.replace(/\D/g, '');
    if (!newLawyerName.trim() || !digits) return;

    const payload = {
      lawyer_name: newLawyerName.trim(),
      oab_number: digits,
      oab_uf: newOabUf.toUpperCase(),
      active: true,
    };

    try {
      if (storageMode === 'supabase') {
        const { data, error } = await supabase.from('monitored_oabs').insert(payload).select().single();
        if (error) throw error;
        setOabs((prev) => [...prev, data as MonitoredOab]);
      } else {
        const next = [...oabs, { id: `oab-${Date.now()}`, ...payload }];
        setOabs(next);
        localStorage.setItem(OABS_STORAGE_KEY, JSON.stringify(next));
      }
      setNewLawyerName('');
      setNewOabNum('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao adicionar OAB: ' + msg);
    }
  };

  const handleRemoveOab = async (id: string) => {
    if (oabs.length <= 1) {
      alert('Mantenha pelo menos uma OAB cadastrada para consultar o DJEN.');
      return;
    }
    const next = oabs.filter((o) => o.id !== id);
    setOabs(next);
    if (selectedOabId === id) setSelectedOabId('all');

    if (storageMode === 'supabase' && !id.startsWith('oab-')) {
      await supabase.from('monitored_oabs').delete().eq('id', id);
    } else {
      localStorage.setItem(OABS_STORAGE_KEY, JSON.stringify(next));
    }
  };

  const applyDeadlinePreset = (
    presetId: string,
    pub: DjenPublication | null,
    recessoFlag: boolean,
    autorOverride?: string,
    reuOverride?: string
  ) => {
    setDlPresetId(presetId);
    const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === presetId);
    if (!preset) {
      setDlCalcSummary('');
      return;
    }

    setDlType(preset.tipo);
    const effectiveRecesso = preset.isCriminal ? false : recessoFlag;
    if (preset.isCriminal) setDlConsiderRecesso(false);

    // Monta título no padrão oficial: AUTOR - RÉU - Nº PROCESSO - TIPO DE PRAZO
    const autor = autorOverride ?? dlAutor;
    const reu = reuOverride ?? dlReu;
    const processo = pub?.processo_cnj || pub?.numero_processo_limpo || '';
    setDlTitle(
      buildStandardDeadlineTitle({
        autor,
        reu,
        processo,
        tipoPrazo: preset.titlePrefix,
        fallbackTipo: preset.tipo,
      })
    );

    if (preset.days !== null) {
      const baseIso = pub?.data_disponibilizacao || toDateKey(new Date());
      const calc = calculateLegalDeadlineDate({
        baseDateIso: baseIso,
        days: preset.days,
        fromDisponibilizacao: !!pub?.data_disponibilizacao,
        considerRecesso: effectiveRecesso,
      });
      setDlDate(calc.fatalDateKey);
      setDlCalcSummary(calc.summary);
    } else {
      // Audiência ou Perícia: usa data extraída da intimação se houver
      if (pub?.extracted_hearing_date) {
        setDlDate(pub.extracted_hearing_date);
      }
      setDlCalcSummary(
        pub?.extracted_hearing_date
          ? `Data extraída da intimação: ${pub.extracted_hearing_date.split('-').reverse().join('/')}`
          : 'Informe a data e o horário designados na intimação.'
      );
    }
  };

  // Abrir modal de Lançar Prazo / Audiência pré-preenchido (com extração automática de data, hora e link telepresencial!)
  const openDeadlineModal = (pub: DjenPublication) => {
    const autorClean = cleanPartyNameForDeadline(pub.polo_ativo || '');
    const reuClean = cleanPartyNameForDeadline(pub.polo_passivo || '');
    const inferredTypeLabel = pub.is_hearing
      ? 'AUDIÊNCIA'
      : inferDeadlineTypeLabel(pub.suggested_summary || pub.texto_limpo.slice(0, 260), 'PRAZO');
    const matchedPreset = LEGAL_DEADLINE_PRESETS.find(
      (p) => p.titlePrefix.toLowerCase() === inferredTypeLabel.toLowerCase()
    );

    setDeadlinePub(pub);
    setDlType(pub.is_hearing ? 'AUDIENCIA' : 'PRAZO');
    setDlPresetId(matchedPreset?.id || (pub.is_hearing ? 'audiencia' : ''));
    setDlConsiderRecesso(true);
    setDlAutor(autorClean);
    setDlReu(reuClean);
    setDlTitle(
      buildStandardDeadlineTitle({
        autor: autorClean,
        reu: reuClean,
        processo: pub.processo_cnj || pub.numero_processo_limpo,
        tipoPrazo: inferredTypeLabel,
        fallbackTipo: pub.is_hearing ? 'AUDIENCIA' : 'PRAZO',
      })
    );

    if (pub.extracted_hearing_date) {
      setDlDate(pub.extracted_hearing_date);
      setDlCalcSummary(`Data da audiência extraída da intimação: ${pub.extracted_hearing_date.split('-').reverse().join('/')}`);
    } else if (pub.detected_deadline_days && pub.data_disponibilizacao) {
      const calc = calculateLegalDeadlineDate({
        baseDateIso: pub.data_disponibilizacao,
        days: pub.detected_deadline_days,
        fromDisponibilizacao: true,
        considerRecesso: true,
      });
      setDlDate(calc.fatalDateKey);
      setDlCalcSummary(calc.summary);
    } else {
      const calc = calculateLegalDeadlineDate({
        baseDateIso: pub.data_disponibilizacao || toDateKey(new Date()),
        days: 5,
        fromDisponibilizacao: !!pub.data_disponibilizacao,
        considerRecesso: true,
      });
      setDlDate(calc.fatalDateKey);
      setDlCalcSummary(calc.summary);
    }

    setDlTime(pub.extracted_hearing_time || '');
    setDlPriority('ALTA');
    setDlLawyerId(lawyers[0]?.id || '');
    setDlMeetingLink(pub.extracted_meeting_link || '');
    setDlMeetingId(pub.extracted_meeting_id || '');
    setDlMeetingPassword(pub.extracted_meeting_password || '');
    setDlStrategy('');
  };

  const handleSaveDeadlineFromPub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deadlinePub || !dlTitle.trim() || !dlDate) return;
    setSavingDeadline(true);

    const isoDate = dlTime
      ? new Date(`${dlDate}T${dlTime}:00`).toISOString()
      : new Date(`${dlDate}T18:00:00`).toISOString();

    const dossier = createEmptyDossier(dlType);
    dossier.modality = dlMeetingLink.trim() ? 'telepresencial' : 'presencial';
    dossier.meetingLink = dlMeetingLink.trim();
    dossier.meetingId = dlMeetingId.trim();
    dossier.meetingPassword = dlMeetingPassword.trim();
    dossier.strategy = dlStrategy.trim();
    dossier.intimationText = deadlinePub.texto_limpo;
    dossier.originNote = `Origem: Recorte Digital DJEN #${deadlinePub.id} (${deadlinePub.tribunal})${deadlinePub.suggested_summary ? ` • ${deadlinePub.suggested_summary}` : ''}`;

    const corePayload = {
      processo_numero: deadlinePub.processo_cnj || deadlinePub.numero_processo_limpo,
      titulo: dlTitle.trim(),
      data_fatal: isoDate,
      prioridade: dlPriority,
      status: 'PENDENTE' as const,
      responsavel_id: dlLawyerId || null,
      protocolo_comprovante_url: null,
    };

    const extendedPayload = {
      ...corePayload,
      tipo: dlType,
      horario: dlTime || null,
      cliente_nome: dlAutor.trim() || deadlinePub.polo_ativo || null,
      observacoes: serializeDossier(dossier),
    };

    try {
      if (isSupabaseConfigured) {
        const { error } = await supabase.from('prazos_fatais').insert(extendedPayload);
        if (error) {
          if (/column|schema cache/i.test(error.message)) {
            const { error: fbErr } = await supabase.from('prazos_fatais').insert(corePayload);
            if (fbErr) throw fbErr;
          } else {
            throw error;
          }
        }
      }

      await updatePublicationStatus(deadlinePub, 'prazo_lancado');
      alert('Compromisso lançado em Prazos & Audiências com sucesso!');
      setDeadlinePub(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao lançar prazo: ' + msg);
    } finally {
      setSavingDeadline(false);
    }
  };

  const cleanSuggestedPartyName = (raw: string) =>
    String(raw || '')
      .split(',')[0]
      .replace(/^\s*\d+\.\s*/, '')
      .replace(/\s*\([^)]*\)\s*$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

  const detectPartyType = (name: string): 'individual' | 'corporate' =>
    /\b(ltda|s\/a|s\.a\.|eireli|mei|me|epp|associa[çc][ãa]o|instituto|banco|companhia|cia|empresa|com[ée]rcio|ind[úu]stria|servi[çc]os|condom[íi]nio|munic[íi]pio|estado|prefeitura)\b/i.test(
      name
    )
      ? 'corporate'
      : 'individual';

  const openImportModal = (pub: DjenPublication) => {
    const suggestedName = cleanSuggestedPartyName(pub.polo_ativo || pub.polo_passivo || '');
    const matchedClient = suggestedName
      ? clients.find((c) => c.client_name.trim().toLowerCase() === suggestedName.toLowerCase())
      : undefined;

    setImportPub(pub);
    setAutoClientName(suggestedName);
    setAutoClientType(detectPartyType(suggestedName));
    setAutoClientCpf('');
    setAutoClientPhone('');
    setAutoClientEmail('');

    if (matchedClient) {
      setImportClientMode('existing');
      setImportClientId(matchedClient.id);
    } else {
      setImportClientMode('auto');
      setImportClientId(clients[0]?.id || '');
    }
  };

  // Importar processo diretamente para a carteira de Processos Ativos (com cadastro automático de cliente)
  const handleImportLawsuitFromPub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importPub) return;
    if (importClientMode === 'existing' && !importClientId) return;
    if (importClientMode === 'auto' && !autoClientName.trim()) return;

    setImportingLawsuit(true);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;

      const res = await fetch('/api/lawsuits/import-from-djen', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          process_number: importPub.processo_cnj,
          court: importPub.orgao,
          comarca: importPub.tribunal,
          lawsuit_class: importPub.classe,
          active_parties: importPub.polo_ativo || null,
          passive_parties: importPub.polo_passivo || null,
          publication_title: `${importPub.tipo_comunicacao} (${importPub.tribunal})`,
          publication_text: importPub.texto_limpo,
          publication_date: importPub.data_br || importPub.data_disponibilizacao,
          clientId: importClientMode === 'existing' ? importClientId : undefined,
          autoCreateClient:
            importClientMode === 'auto'
              ? {
                  name: autoClientName.trim(),
                  clientType: autoClientType,
                  cpfCnpj: autoClientCpf.trim(),
                  phone: autoClientPhone.trim(),
                  email: autoClientEmail.trim(),
                }
              : undefined,
        }),
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Falha ao importar processo.');

      if (resData.clientRecord) {
        setClients((prev) => [resData.clientRecord as ClienteCadastrado, ...prev]);
      }

      setExistingLawsuitNumbers((prev) => new Set([...prev, importPub.numero_processo_limpo]));
      alert(
        resData.clientCreated
          ? `Cliente "${resData.clientName}" cadastrado automaticamente e processo ${importPub.processo_cnj} importado para Processos Ativos!`
          : `Processo ${importPub.processo_cnj} importado para Processos Ativos com sucesso!`
      );
      setImportPub(null);
      setImportClientId('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao importar processo: ' + msg);
    } finally {
      setImportingLawsuit(false);
    }
  };

  // Helper: publicação foi descartada ou pertence a processo silenciado?
  const isPubHidden = useCallback(
    (p: DjenPublication) => {
      const st = statusMap[p.id] || 'pendente';
      const procKey = p.numero_processo_limpo || p.processo_cnj;
      return st === 'descartada' || mutedProcesses.has(procKey);
    },
    [statusMap, mutedProcesses]
  );

  // Tribunais disponíveis dinamicamente (apenas publicações ativas)
  const availableTribunals = useMemo(() => {
    const counts = new Map<string, number>();
    publications.forEach((p) => {
      if (!isPubHidden(p)) {
        counts.set(p.tribunal, (counts.get(p.tribunal) || 0) + 1);
      }
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [publications, isPubHidden]);

  // KPIs (ignoram excluídas/silenciadas para refletir só os processos patrocinados)
  const kpis = useMemo(() => {
    let total = 0;
    let pendentes = 0;
    let comPrazo = 0;
    let tratadas = 0;
    let descartadas = 0;

    publications.forEach((p) => {
      if (isPubHidden(p)) {
        descartadas += 1;
        return;
      }
      total += 1;
      const st = statusMap[p.id] || 'pendente';
      if (st === 'pendente') pendentes += 1;
      if (st === 'lida' || st === 'prazo_lancado') tratadas += 1;
      if (p.detected_deadline_days || p.is_hearing) comPrazo += 1;
    });

    return { total, pendentes, comPrazo, tratadas, descartadas };
  }, [publications, statusMap, isPubHidden]);

  // Publicações filtradas
  const filteredPublications = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return publications.filter((p) => {
      const hidden = isPubHidden(p);
      if (statusFilter === 'descartada') {
        if (!hidden) return false;
      } else {
        if (hidden) return false;
      }

      if (tribunalFilter !== 'Todos' && p.tribunal !== tribunalFilter) return false;
      const st = statusMap[p.id] || 'pendente';
      if (statusFilter === 'pendente' && st !== 'pendente') return false;
      if (statusFilter === 'lida' && st !== 'lida' && st !== 'prazo_lancado') return false;
      if (statusFilter === 'prazo_lancado' && st !== 'prazo_lancado') return false;
      if (statusFilter === 'com_prazo' && !p.detected_deadline_days && !p.is_hearing) return false;

      if (q) {
        const hay = `${p.processo_cnj} ${p.tribunal} ${p.orgao} ${p.classe} ${p.polo_ativo} ${p.polo_passivo} ${p.texto_limpo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [publications, tribunalFilter, statusFilter, statusMap, searchTerm, isPubHidden]);

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
              Recorte Digital OAB — DJEN CNJ
            </h1>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
              API Oficial CNJ • Gratuita
            </span>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Intimações e publicações oficiais em tempo real pelas OABs do escritório, com detector de prazos e envio em 1 clique para a agenda.
            {lastSyncedAt && <span className="ml-1.5 text-xs text-slate-400">(sincronizado às {lastSyncedAt})</span>}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowOabModal(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Gerenciar OABs ({oabs.length})</span>
          </button>

          <button
            onClick={() => {
              const list = selectedOabId === 'all' ? oabs : oabs.filter((o) => o.id === selectedOabId);
              syncDjen(list, dataInicio, dataFim);
            }}
            disabled={loading}
            className="inline-flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-sm px-4 py-2.5 rounded-xl shadow-md cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Consultando CNJ...' : 'Sincronizar Agora'}</span>
          </button>
        </div>
      </div>

      {storageMode === 'local' && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Consulta ao DJEN já está 100% ativa!</strong> Para salvar as OABs monitoradas e o status de leitura da equipe no Supabase, execute{' '}
            <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">src/lib/djen_schema.sql</code> no SQL Editor.
          </div>
        </div>
      )}

      {/* Barra de OABs + Período */}
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Chips de OAB */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">OABs:</span>
            <button
              onClick={() => setSelectedOabId('all')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg border cursor-pointer transition-all ${
                selectedOabId === 'all'
                  ? 'bg-[#111111] text-[#e2c690] border-[#b8975a]'
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              Todas ({oabs.length})
            </button>
            {oabs.map((o) => (
              <button
                key={o.id}
                onClick={() => setSelectedOabId(o.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-all ${
                  selectedOabId === o.id
                    ? 'bg-[#111111] text-[#e2c690] border-[#b8975a]'
                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                OAB/{o.oab_uf} {o.oab_number} • {o.lawyer_name.split(' ').slice(0, 2).join(' ')}
              </button>
            ))}
          </div>

          {/* Período */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { days: 0, label: 'Hoje' },
              { days: 7, label: '7 dias' },
              { days: 15, label: '15 dias' },
              { days: 30, label: '30 dias' },
              { days: 90, label: '90 dias' },
            ].map((p) => (
              <button
                key={p.days}
                onClick={() => handleSelectPeriod(p.days)}
                className={`px-2.5 py-1.5 text-xs font-bold rounded-lg border cursor-pointer transition-colors ${
                  periodPreset === p.days
                    ? 'bg-[#b8975a] text-[#111111] border-[#b8975a]'
                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {p.label}
              </button>
            ))}

            <input
              type="date"
              value={dataInicio}
              onChange={(e) => {
                setPeriodPreset(-1);
                setDataInicio(e.target.value);
              }}
              className="px-2 py-1 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            />
            <span className="text-xs text-slate-400">a</span>
            <input
              type="date"
              value={dataFim}
              onChange={(e) => {
                setPeriodPreset(-1);
                setDataFim(e.target.value);
              }}
              className="px-2 py-1 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            />
          </div>
        </div>
      </div>

      {/* 4 KPIs (Clicáveis para filtrar em 1 clique) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter('todas')}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-800 dark:border-t-white border-x border-b border-slate-200 dark:border-slate-800 shadow-sm transition-all cursor-pointer hover:shadow-md ${
            statusFilter === 'todas' ? 'ring-2 ring-slate-800/30 dark:ring-white/30' : ''
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Publicações no Período</span>
          <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : kpis.total}
          </span>
          <span className="text-xs text-slate-400">{availableTribunals.length} tribunal(is)</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'pendente' ? 'todas' : 'pendente'))}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-amber-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm transition-all cursor-pointer hover:shadow-md ${
            statusFilter === 'pendente' ? 'ring-2 ring-amber-500/50' : ''
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Pendentes de Leitura</span>
          <span className="block text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {loading ? '...' : kpis.pendentes}
          </span>
          <span className="text-xs text-slate-400">clique para filtrar pendentes</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'com_prazo' ? 'todas' : 'com_prazo'))}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-red-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm transition-all cursor-pointer hover:shadow-md ${
            statusFilter === 'com_prazo' ? 'ring-2 ring-red-500/50' : ''
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Com Prazo / Audiência</span>
          <span className="block text-3xl font-bold text-red-600 dark:text-red-400 mt-1">
            {loading ? '...' : kpis.comPrazo}
          </span>
          <span className="text-xs text-slate-400">detectados automaticamente</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'lida' ? 'todas' : 'lida'))}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm transition-all cursor-pointer hover:shadow-md ${
            statusFilter === 'lida' ? 'ring-2 ring-emerald-500/50' : ''
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Lidas / Tratadas</span>
          <span className="block text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {loading ? '...' : kpis.tratadas}
          </span>
          <span className="text-xs text-slate-400">clique para filtrar lidas</span>
        </button>
      </div>

      {/* Barra de Filtros Rápidos (Pendentes / Lidas / Todas / Com Prazo / Excluídas) */}
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'todas', label: `Todas (${kpis.total})`, activeCls: 'bg-[#111111] text-[#e2c690] border-[#b8975a]' },
              { id: 'pendente', label: `Pendentes (${kpis.pendentes})`, activeCls: 'bg-amber-500 text-white border-amber-500' },
              { id: 'lida', label: `Lidas (${kpis.tratadas})`, activeCls: 'bg-emerald-600 text-white border-emerald-600' },
              { id: 'com_prazo', label: `Com Prazo / Audiência (${kpis.comPrazo})`, activeCls: 'bg-red-600 text-white border-red-600' },
              { id: 'descartada', label: `Excluídas (${kpis.descartadas})`, activeCls: 'bg-slate-700 text-white border-slate-700' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                statusFilter === tab.id
                  ? `${tab.activeCls} shadow-xs`
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-[#b8975a]/50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={tribunalFilter}
            onChange={(e) => setTribunalFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <option value="Todos">Tribunal: Todos ({kpis.total})</option>
            {availableTribunals.map(([trib, count]) => (
              <option key={trib} value={trib}>
                {trib} ({count})
              </option>
            ))}
          </select>

          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por CNJ, cliente, réu, vara ou trecho da intimação..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
            />
          </div>
        </div>
      </div>

      {/* Erro */}
      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          <strong>Atenção:</strong> {errorMsg}
        </div>
      )}

      {/* Lista de Publicações */}
      {loading ? (
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-12 border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <RefreshCw className="h-7 w-7 text-[#b8975a] animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Consultando Diário de Justiça Eletrônico Nacional (CNJ)...
          </p>
        </div>
      ) : filteredPublications.length === 0 ? (
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-12 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
          <Newspaper className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Nenhuma publicação encontrada neste período / filtro.
          </p>
          <p className="text-xs text-slate-500">
            Tente ampliar o período (ex: 30 ou 90 dias) ou limpar os filtros acima.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPublications.map((pub) => {
            const st = statusMap[pub.id] || 'pendente';
            const isExpanded = expandedIds.has(pub.id);
            const inPortfolio = existingLawsuitNumbers.has(pub.numero_processo_limpo);
            const isLong = pub.texto_limpo.length > 420;

            const isReadOrHandled = st === 'lida' || st === 'prazo_lancado';

            const borderLeft =
              isReadOrHandled
                ? 'border-l-emerald-500'
                : pub.detected_deadline_days || pub.is_hearing
                  ? 'border-l-red-500'
                  : 'border-l-[#b8975a]';

            return (
              <article
                key={pub.id}
                className={`rounded-xl border border-l-4 ${borderLeft} p-5 shadow-sm space-y-3.5 transition-all ${
                  isReadOrHandled
                    ? 'bg-emerald-50/65 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/50'
                    : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Topo do Card */}
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded bg-[#111111] text-[#e2c690]">
                        {pub.tribunal}
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {pub.data_br}
                      </span>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                        {pub.tipo_comunicacao}
                        {pub.tipo_documento ? ` • ${pub.tipo_documento}` : ''}
                      </span>

                      {pub.detected_deadline_days && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/25">
                          <Zap className="h-3 w-3" />
                          Prazo detectado: {pub.detected_deadline_days} dias
                          {pub.suggested_fatal_date
                            ? ` (sug. ${pub.suggested_fatal_date.split('-').reverse().join('/')})`
                            : ''}
                        </span>
                      )}

                      {pub.is_hearing && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25">
                          <Gavel className="h-3 w-3" />
                          Audiência
                          {pub.extracted_hearing_date
                            ? ` ${pub.extracted_hearing_date.split('-').reverse().join('/')}${pub.extracted_hearing_time ? ` ${pub.extracted_hearing_time}` : ''}`
                            : ' mencionada'}
                        </span>
                      )}

                      {pub.extracted_meeting_link && (
                        <a
                          href={pub.extracted_meeting_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500 hover:text-white transition-colors"
                        >
                          <Video className="h-3 w-3" />
                          Link Telepresencial Detectado
                        </a>
                      )}

                      {st === 'prazo_lancado' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          Prazo lançado
                        </span>
                      )}

                      {inPortfolio && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                          ✓ Na carteira
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                        {pub.processo_cnj}
                      </span>
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(pub.processo_cnj);
                          setCopiedCnj(pub.processo_cnj);
                          setTimeout(() => setCopiedCnj(null), 1500);
                        }}
                        title="Copiar número CNJ"
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-[#b8975a] cursor-pointer"
                      >
                        {copiedCnj === pub.processo_cnj ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {pub.orgao} • <strong>{pub.classe}</strong>
                      </span>
                    </div>

                    {(pub.polo_ativo || pub.polo_passivo) && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {pub.polo_ativo || 'Polo Ativo'}
                        </span>{' '}
                        <span className="text-[#b8975a] font-bold">×</span>{' '}
                        <span>{pub.polo_passivo || 'Polo Passivo'}</span>
                      </p>
                    )}
                  </div>

                  {/* Ações Rápidas */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      onClick={() => openDeadlineModal(pub)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-xs cursor-pointer"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      <span>Lançar Prazo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openNotifyClientForPublication(pub)}
                      className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg border cursor-pointer transition-colors ${
                        notifiedPubIds.has(pub.id)
                          ? 'bg-emerald-600/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-900 hover:bg-slate-800 text-[#e2c690] border-[#b8975a]/40'
                      }`}
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{notifiedPubIds.has(pub.id) ? 'Cliente Avisado' : 'Avisar Cliente'}</span>
                    </button>

                    {!inPortfolio && (
                      <button
                        onClick={() => openImportModal(pub)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/30 cursor-pointer"
                      >
                        <Scale className="h-3.5 w-3.5" />
                        <span>Importar Processo</span>
                      </button>
                    )}

                    {statusFilter === 'descartada' ? (
                      <button
                        onClick={() => {
                          const procKey = pub.numero_processo_limpo || pub.processo_cnj;
                          if (mutedProcesses.has(procKey)) {
                            handleToggleMuteProcess(pub);
                          } else {
                            updatePublicationStatus(pub, 'pendente');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Restaurar</span>
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => updatePublicationStatus(pub, st === 'lida' ? 'pendente' : 'lida')}
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-2 rounded-lg border cursor-pointer ${
                            st === 'lida'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                              : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>{st === 'lida' ? 'Lida' : 'Marcar lida'}</span>
                        </button>

                        {pub.link && (
                          <a
                            href={pub.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Abrir documento oficial no tribunal"
                            className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-[#b8975a]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}

                        <button
                          onClick={() => updatePublicationStatus(pub, 'descartada')}
                          title="Excluir esta publicação"
                          className="p-2 rounded-lg bg-red-500/10 hover:bg-red-600 text-red-600 hover:text-white border border-red-500/20 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>

                        <button
                          onClick={() => handleToggleMuteProcess(pub)}
                          title="Silenciar este processo (ocultar publicações atuais e futuras de processos não patrocinados)"
                          className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900 hover:bg-red-500/15 text-slate-400 hover:text-red-500 border border-slate-200 dark:border-slate-800 transition-colors cursor-pointer"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Inteiro Teor */}
                <div
                  className={`border rounded-xl p-3.5 space-y-2 transition-colors ${
                    isReadOrHandled
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/25 border-emerald-200/60 dark:border-emerald-900/40'
                      : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200/70 dark:border-slate-800'
                  }`}
                >
                  <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {isLong && !isExpanded ? `${pub.texto_limpo.slice(0, 420)}...` : pub.texto_limpo}
                  </p>
                  {isLong && (
                    <button
                      onClick={() =>
                        setExpandedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(pub.id)) next.delete(pub.id);
                          else next.add(pub.id);
                          return next;
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" /> Recolher inteiro teor
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" /> Ler inteiro teor completo
                        </>
                      )}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal: Gerenciar OABs Monitoradas */}
      {showOabModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative">
            <button
              onClick={() => setShowOabModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">
              OABs Monitoradas pelo Escritório
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Adicione todas as OABs dos sócios e associados para centralizar as publicações do DJEN num só lugar.
            </p>

            <div className="space-y-2 mb-5 max-h-56 overflow-y-auto">
              {oabs.map((o) => (
                <div
                  key={o.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                >
                  <div>
                    <span className="block text-sm font-bold text-slate-900 dark:text-white">{o.lawyer_name}</span>
                    <span className="block text-xs font-mono text-[#8c6b39] dark:text-[#e2c690]">
                      OAB/{o.oab_uf} {o.oab_number}
                    </span>
                  </div>
                  <button
                    onClick={() => handleRemoveOab(o.id)}
                    className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                    title="Remover OAB"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddOab} className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <span className="block text-[11px] font-bold uppercase text-slate-500">Adicionar nova OAB</span>
              <input
                type="text"
                required
                value={newLawyerName}
                onChange={(e) => setNewLawyerName(e.target.value)}
                placeholder="Nome do(a) Advogado(a)"
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={newOabNum}
                  onChange={(e) => setNewOabNum(e.target.value)}
                  placeholder="Nº OAB (ex: 385787)"
                  className="col-span-2 px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
                <select
                  value={newOabUf}
                  onChange={(e) => setNewOabUf(e.target.value)}
                  className="px-2 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                >
                  {UFS.map((uf) => (
                    <option key={uf} value={uf}>{uf}</option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-sm cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Adicionar OAB ao Recorte</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Lançar Prazo / Audiência direto da Intimação */}
      {deadlinePub && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setDeadlinePub(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">
              Lançar em Prazos & Audiências
            </h3>
            <p className="text-xs font-mono text-[#8c6b39] dark:text-[#e2c690] mb-4">
              {deadlinePub.processo_cnj} • {deadlinePub.tribunal} (Disp. {deadlinePub.data_br})
            </p>

            <form onSubmit={handleSaveDeadlineFromPub} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl">
                <button
                  type="button"
                  onClick={() => setDlType('PRAZO')}
                  className={`py-2 text-xs font-bold rounded-lg cursor-pointer ${
                    dlType === 'PRAZO' ? 'bg-[#b8975a] text-[#111111]' : 'text-slate-500'
                  }`}
                >
                  Prazo Processual
                </button>
                <button
                  type="button"
                  onClick={() => setDlType('AUDIENCIA')}
                  className={`py-2 text-xs font-bold rounded-lg cursor-pointer ${
                    dlType === 'AUDIENCIA' ? 'bg-indigo-600 text-white' : 'text-slate-500'
                  }`}
                >
                  Audiência / Perícia
                </button>
              </div>

              {/* Seletor Inteligente de Tipo de Ato / Prazo Processual */}
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-[#b8975a]/40 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                    Tipo de Prazo / Ato (calcula dias úteis automático)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dlConsiderRecesso}
                      onChange={(e) => {
                        const nextRec = e.target.checked;
                        setDlConsiderRecesso(nextRec);
                        if (dlPresetId) {
                          applyDeadlinePreset(dlPresetId, deadlinePub, nextRec);
                        }
                      }}
                      className="accent-[#b8975a]"
                    />
                    <span>Recesso Art. 220 (20/12–20/01)</span>
                  </label>
                </div>

                <select
                  value={dlPresetId}
                  onChange={(e) => applyDeadlinePreset(e.target.value, deadlinePub, dlConsiderRecesso)}
                  className="w-full px-3 py-2 text-xs font-bold rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                >
                  <option value="">Selecione o tipo de prazo / ato processual...</option>
                  {LEGAL_DEADLINE_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>

                {dlCalcSummary && (
                  <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    📅 {dlCalcSummary}
                  </p>
                )}
              </div>

              {/* Partes (Autor e Réu) — atualizam automaticamente o padrão do título */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Parte Autora (Polo Ativo)
                  </label>
                  <input
                    type="text"
                    value={dlAutor}
                    onChange={(e) => {
                      const nextAutor = e.target.value;
                      setDlAutor(nextAutor);
                      const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === dlPresetId);
                      const tipoLabel = preset?.titlePrefix || inferDeadlineTypeLabel(dlTitle, dlType);
                      setDlTitle(
                        buildStandardDeadlineTitle({
                          autor: nextAutor,
                          reu: dlReu,
                          processo: deadlinePub.processo_cnj || deadlinePub.numero_processo_limpo,
                          tipoPrazo: tipoLabel,
                          fallbackTipo: dlType,
                        })
                      );
                    }}
                    placeholder="Nome da Parte Autora"
                    className="w-full px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Parte Ré (Polo Passivo)
                  </label>
                  <input
                    type="text"
                    value={dlReu}
                    onChange={(e) => {
                      const nextReu = e.target.value;
                      setDlReu(nextReu);
                      const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === dlPresetId);
                      const tipoLabel = preset?.titlePrefix || inferDeadlineTypeLabel(dlTitle, dlType);
                      setDlTitle(
                        buildStandardDeadlineTitle({
                          autor: dlAutor,
                          reu: nextReu,
                          processo: deadlinePub.processo_cnj || deadlinePub.numero_processo_limpo,
                          tipoPrazo: tipoLabel,
                          fallbackTipo: dlType,
                        })
                      );
                    }}
                    placeholder="Nome do Réu"
                    className="w-full px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-[11px] font-bold uppercase text-slate-500">
                    Nomenclatura / Título do Prazo *
                  </label>
                  <span className="text-[10px] text-slate-400">Autor - Réu - Processo - Tipo</span>
                </div>
                <textarea
                  rows={2}
                  required
                  value={dlTitle}
                  onChange={(e) => setDlTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[2, 5, 8, 10, 15, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      const calc = calculateLegalDeadlineDate({
                        baseDateIso: deadlinePub.data_disponibilizacao || toDateKey(new Date()),
                        days: d,
                        fromDisponibilizacao: !!deadlinePub.data_disponibilizacao,
                        considerRecesso: dlConsiderRecesso,
                      });
                      setDlDate(calc.fatalDateKey);
                      setDlCalcSummary(calc.summary);
                    }}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
                  >
                    +{d} d.ú. (da publ.)
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Data Fatal *</label>
                  <input
                    type="date"
                    required
                    value={dlDate}
                    onChange={(e) => setDlDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Horário</label>
                  <input
                    type="time"
                    value={dlTime}
                    onChange={(e) => setDlTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Prioridade</label>
                  <select
                    value={dlPriority}
                    onChange={(e) => setDlPriority(e.target.value as 'ALTA' | 'MEDIA' | 'BAIXA')}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="ALTA">Alta</option>
                    <option value="MEDIA">Média</option>
                    <option value="BAIXA">Baixa</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Responsável</label>
                  <select
                    value={dlLawyerId}
                    onChange={(e) => setDlLawyerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="">Selecione</option>
                    {lawyers.map((l) => (
                      <option key={l.id} value={l.id}>{l.full_name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Dados Telepresenciais e Estratégia (auto-extraídos da intimação!) */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                  Dados da Sala Telepresencial & Estratégia (opcional)
                </span>
                <input
                  type="url"
                  value={dlMeetingLink}
                  onChange={(e) => setDlMeetingLink(e.target.value)}
                  placeholder="Link Zoom / Teams / Meet (extraído automaticamente se houver)"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={dlMeetingId}
                    onChange={(e) => setDlMeetingId(e.target.value)}
                    placeholder="ID da reunião"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                  />
                  <input
                    type="text"
                    value={dlMeetingPassword}
                    onChange={(e) => setDlMeetingPassword(e.target.value)}
                    placeholder="Senha de acesso"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <textarea
                  rows={2}
                  value={dlStrategy}
                  onChange={(e) => setDlStrategy(e.target.value)}
                  placeholder="Estratégia inicial ou anotação para a audiência/prazo..."
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                />
              </div>

              <button
                type="submit"
                disabled={savingDeadline}
                className="w-full py-2.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-sm shadow-md cursor-pointer disabled:opacity-50"
              >
                {savingDeadline ? 'Lançando...' : 'Confirmar Lançamento na Agenda'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Importar Processo para Processos Ativos (com Cadastro Automático de Cliente) */}
      {importPub && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setImportPub(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">
              Importar para Processos Ativos
            </h3>
            <p className="text-xs font-mono text-[#8c6b39] dark:text-[#e2c690] mb-3">
              {importPub.processo_cnj} • {importPub.orgao} ({importPub.tribunal})
            </p>

            {/* Alternador: Cadastrar automaticamente vs Vincular existente */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl mb-4">
              <button
                type="button"
                onClick={() => setImportClientMode('auto')}
                className={`py-2 px-2 text-xs font-bold rounded-lg cursor-pointer transition-all ${
                  importClientMode === 'auto'
                    ? 'bg-[#b8975a] text-[#111111] shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Cadastrar Cliente Automático
              </button>
              <button
                type="button"
                onClick={() => setImportClientMode('existing')}
                className={`py-2 px-2 text-xs font-bold rounded-lg cursor-pointer transition-all ${
                  importClientMode === 'existing'
                    ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Vincular Já Cadastrado ({clients.length})
              </button>
            </div>

            <form onSubmit={handleImportLawsuitFromPub} className="space-y-3.5">
              {importClientMode === 'auto' ? (
                <>
                  {/* Atalhos Polo Ativo / Polo Passivo */}
                  {(importPub.polo_ativo || importPub.polo_passivo) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase text-slate-400">Nosso cliente é:</span>
                      {importPub.polo_ativo && (
                        <button
                          type="button"
                          onClick={() => {
                            const n = cleanSuggestedPartyName(importPub.polo_ativo);
                            setAutoClientName(n);
                            setAutoClientType(detectPartyType(n));
                          }}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] hover:bg-[#b8975a]/25 cursor-pointer"
                        >
                          Polo Ativo ({cleanSuggestedPartyName(importPub.polo_ativo).slice(0, 26)})
                        </button>
                      )}
                      {importPub.polo_passivo && (
                        <button
                          type="button"
                          onClick={() => {
                            const n = cleanSuggestedPartyName(importPub.polo_passivo);
                            setAutoClientName(n);
                            setAutoClientType(detectPartyType(n));
                          }}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          Polo Passivo ({cleanSuggestedPartyName(importPub.polo_passivo).slice(0, 26)})
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                        Nome do Cliente *
                      </label>
                      <input
                        type="text"
                        required
                        value={autoClientName}
                        onChange={(e) => setAutoClientName(e.target.value)}
                        placeholder="Nome completo extraído da publicação"
                        className="w-full px-3 py-2 text-sm font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Tipo</label>
                      <select
                        value={autoClientType}
                        onChange={(e) => setAutoClientType(e.target.value as 'individual' | 'corporate')}
                        className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                      >
                        <option value="individual">Pessoa Física</option>
                        <option value="corporate">Pessoa Jurídica</option>
                      </select>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400">
                    Campos abaixo são <strong>opcionais</strong> — você pode clicar direto em importar agora e completar CPF/contato depois em <em>Clientes Cadastrados</em>.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">CPF / CNPJ</label>
                      <input
                        type="text"
                        value={autoClientCpf}
                        onChange={(e) => setAutoClientCpf(e.target.value)}
                        placeholder="Opcional"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">WhatsApp</label>
                      <input
                        type="text"
                        value={autoClientPhone}
                        onChange={(e) => setAutoClientPhone(e.target.value)}
                        placeholder="Opcional"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">E-mail</label>
                      <input
                        type="email"
                        value={autoClientEmail}
                        onChange={(e) => setAutoClientEmail(e.target.value)}
                        placeholder="Opcional"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Cliente Vinculado *
                  </label>
                  <select
                    required
                    value={importClientId}
                    onChange={(e) => setImportClientId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="">Selecione um cliente...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.client_name} ({c.cpf_cnpj})</option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="submit"
                disabled={
                  importingLawsuit ||
                  (importClientMode === 'existing' ? !importClientId : !autoClientName.trim())
                }
                className="w-full py-2.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-sm shadow-md cursor-pointer disabled:opacity-50"
              >
                {importingLawsuit
                  ? 'Cadastrando e importando...'
                  : importClientMode === 'auto'
                    ? 'Cadastrar Cliente e Importar Processo'
                    : 'Importar Processo Agora'}
              </button>
            </form>
          </div>
        </div>
      )}
      {notifyModalData && (
        <ClientNotifyModal
          data={notifyModalData}
          onClose={() => {
            setNotifyModalData(null);
            setNotifyPubId(null);
          }}
          onNotificationLogged={() => {
            if (notifyPubId !== null) {
              setNotifiedPubIds((prev) => new Set(prev).add(notifyPubId));
            }
          }}
        />
      )}
    </main>
  );
}
