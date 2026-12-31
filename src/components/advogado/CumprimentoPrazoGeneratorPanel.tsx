'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  FileText,
  Download,
  Printer,
  Copy,
  Check,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Scale,
  RefreshCw,
  X,
  CloudUpload,
  ChevronDown,
  ChevronUp,
  Search,
  Calculator,
  FolderOpen,
  Plus,
  Trash2,
  ExternalLink,
  ShieldCheck,
  ArrowUp,
  Briefcase,
  Mic,
  MicOff,
  MessageSquareText,
  RotateCcw,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { readOfficeConfigLocal, TORRES_SILVA_FULL_CONFIG } from '@/lib/officeConfig';
import { parseDossier, serializeDossier } from '@/lib/deadlineDetails';
import { normalizeClientName } from '@/lib/unifiedClientDirectory';
import type {
  ClientFolder,
  FolderFileItem,
  PrazoFatal,
  ProcessoAtivo,
} from '@/lib/types';
import {
  buildEmptyCivelFormState,
  type CivelFormState,
  type CivelIndexMode,
  type CivelInterestRegime,
} from '@/lib/civel/schema';
import {
  calculateCivelExecution,
  computeTextSha256,
  formatCentsBRL,
  formatIsoDateBr,
  isTaxaLegalRegime,
  resolveInterestRegime,
} from '@/lib/civel/calculatorEngine';
import { openCivelPdfReport } from '@/lib/civel/civelPdfReport';
import { parseInlineMarkdown, type PetitionDocBlock } from '@/lib/peticoes/documentAst';
import { openExecucaoPetitionPdfReport } from '@/lib/peticoes/execucaoPdfReport';
import {
  buildCivelStateFromCalcPlan,
  buildCumprimentoPetitionDocument,
  CUMPRIMENTO_HISTORY_STORAGE_KEY,
  findProcessGedFiles,
  normalizeProcessDigits,
  type CumprimentoAiBlock,
  type CumprimentoChatMessage,
  type CumprimentoElaboratedRecord,
  type CumprimentoPrazoAiResponse,
} from '@/lib/peticoes/cumprimentoPrazo';

const CLIENT_FOLDERS_STORAGE_KEY = 'ts_advbox_client_folders_v1';

interface CumprimentoPrazoGeneratorPanelProps {
  initialPrazoId?: string | null;
}

interface AnalyzedFileHash {
  fileName: string;
  sha256: string;
  sizeBytes: number;
  source: 'google_drive' | 'upload_local';
}

const SLASH_SKILLS = [
  {
    command: '/analisar',
    title: 'Analisar os autos e o despacho',
    prompt:
      'Analise a publicação deste prazo e os documentos anexados do processo. Resuma o que o juiz determinou, o prazo, eventuais riscos e a melhor estratégia processual (ainda sem gerar a petição).',
  },
  {
    command: '/peticao',
    title: 'Elaborar petição de cumprimento de prazo',
    prompt:
      'Leia a publicação deste prazo e os documentos do processo e elabore a petição de cumprimento de prazo completa no padrão Torres & Silva.',
  },
  {
    command: '/calculo',
    title: 'Petição + planilha de cálculo atualizada',
    prompt:
      'Leia integralmente a publicação e os documentos do processo, elabore a petição cumprindo o despacho e monte o cálculo atualizado do débito até a data de hoje.',
  },
  {
    command: '/arresto',
    title: 'Arresto Art. 830 CPC + SISBAJUD + planilha',
    prompt:
      'Com base nos autos e na publicação, elabore manifestação requerendo o ARRESTO ONLINE de ativos financeiros via SISBAJUD (art. 830 do CPC) e apresente planilha atualizada do débito até a data de hoje.',
  },
  {
    command: '/enderecos',
    title: 'Pesquisa de endereços (SISBAJUD/RENAJUD/INFOJUD)',
    prompt:
      'Com base nos autos, elabore manifestação sobre a tentativa frustrada de citação/intimação requerendo pesquisa de endereços atualizados nos sistemas SISBAJUD, RENAJUD, INFOJUD e SIEL.',
  },
  {
    command: '/teses',
    title: 'Mapear teses relevantes e riscos',
    prompt:
      'Mapeie as principais teses jurídicas favoráveis e eventuais riscos ou pontos frágeis neste processo, com base nos documentos anexados.',
  },
  {
    command: '/parecer',
    title: 'Elaborar parecer jurídico estratégico',
    prompt:
      'Elabore um parecer jurídico objetivo analisando a situação atual deste processo, os caminhos disponíveis e a recomendação técnica para o cliente.',
  },
];

const CHAT_SUGGESTIONS = [
  {
    label: 'Analise os autos desse processo',
    prompt:
      'Analise a publicação deste prazo e os documentos anexados do processo. Resuma o que o juiz determinou, os pontos críticos e o que precisamos providenciar.',
  },
  {
    label: 'Me ajude a construir a petição de cumprimento deste prazo',
    prompt:
      'Com base na publicação e nos documentos do processo, elabore a petição de cumprimento de prazo completa e pronta para protocolo.',
  },
  {
    label: 'Elabore a petição com planilha de cálculo atualizada',
    prompt:
      'Leia a publicação e os documentos do processo, elabore a petição cumprindo todos os pontos do despacho e monte o cálculo atualizado do débito até a data de hoje.',
  },
  {
    label: 'Requerer arresto online (Art. 830 CPC) + SISBAJUD + planilha',
    prompt:
      'Com base nos autos e na publicação, elabore manifestação requerendo o ARRESTO ONLINE de ativos financeiros via SISBAJUD (art. 830 do CPC) com planilha atualizada do débito até hoje.',
  },
  {
    label: 'Mapeie teses relevantes para o meu caso concreto',
    prompt:
      'Mapeie as principais teses jurídicas, fundamentos legais e jurisprudenciais relevantes para o nosso posicionamento neste processo.',
  },
  {
    label: 'Pesquisa de endereços (SISBAJUD, RENAJUD e INFOJUD)',
    prompt:
      'Elabore manifestação requerendo pesquisa de endereços atualizados do(a) executado(a) nos sistemas SISBAJUD, RENAJUD, INFOJUD e SIEL.',
  },
  {
    label: 'Me ajude a estudar a viabilidade e os riscos deste caso',
    prompt:
      'Estude a viabilidade jurídica e os principais riscos deste caso com base nos autos e na publicação atual.',
  },
  {
    label: 'Me ajude a elaborar um Parecer Jurídico',
    prompt:
      'Elabore um Parecer Jurídico claro e fundamentado sobre a situação deste processo e os próximos passos recomendados.',
  },
];

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function sanitizeSegment(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildProcessSubfolderName(lawsuit: ProcessoAtivo | null, processNumber: string): string {
  const cnj = (lawsuit?.process_number || processNumber || 'Processo').trim();
  if (!lawsuit) return `Processo ${cnj}`;
  const clientNorm = normalizeClientName(lawsuit.client_name || '');
  const activeFirst = (lawsuit.active_parties || '').split(',')[0]?.trim() || '';
  const passiveFirst = (lawsuit.passive_parties || '').split(',')[0]?.trim() || '';

  let opposing = passiveFirst;
  if (
    passiveFirst &&
    clientNorm &&
    normalizeClientName(passiveFirst).includes(clientNorm) &&
    activeFirst
  ) {
    opposing = activeFirst;
  }

  const cleanOpp = sanitizeSegment(opposing).slice(0, 42);
  return cleanOpp ? `Processo ${cnj} - ${cleanOpp}` : `Processo ${cnj}`;
}

function readElaboratedHistory(): Record<string, CumprimentoElaboratedRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CUMPRIMENTO_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveElaboratedHistory(map: Record<string, CumprimentoElaboratedRecord>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUMPRIMENTO_HISTORY_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // quota localStorage
  }
}

function makeMsgId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatDateBrShort(iso?: string | null): string {
  if (!iso) return '—';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('pt-BR');
}

export default function CumprimentoPrazoGeneratorPanel({
  initialPrazoId,
}: CumprimentoPrazoGeneratorPanelProps) {
  const [isExpanded, setIsExpanded] = useState(Boolean(initialPrazoId));
  const [queueFilter, setQueueFilter] = useState<'pending' | 'elaborated'>('pending');
  const [searchTerm, setSearchTerm] = useState('');
  const [loadingData, setLoadingData] = useState(true);

  const [deadlines, setDeadlines] = useState<PrazoFatal[]>([]);
  const [lawsuits, setLawsuits] = useState<ProcessoAtivo[]>([]);
  const [folders, setFolders] = useState<ClientFolder[]>([]);
  const [historyMap, setHistoryMap] = useState<Record<string, CumprimentoElaboratedRecord>>({});

  const [selectedPrazoId, setSelectedPrazoId] = useState<string | null>(initialPrazoId || null);
  const [selectedGedFileIds, setSelectedGedFileIds] = useState<string[]>([]);
  const [localExtraFiles, setLocalExtraFiles] = useState<File[]>([]);

  // Chat + Minuta IA
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState<CumprimentoChatMessage[]>([]);
  const [petitionTitle, setPetitionTitle] = useState('');
  const [petitionType, setPetitionType] = useState('Manifestação Processual');
  const [aiBlocks, setAiBlocks] = useState<CumprimentoAiBlock[]>([]);
  const [citations, setCitations] = useState<CumprimentoPrazoAiResponse['citations']>([]);
  const [missingItems, setMissingItems] = useState<CumprimentoPrazoAiResponse['missingItems']>([]);
  const [assumptions, setAssumptions] = useState<string[]>([]);
  const [analyzedHashes, setAnalyzedHashes] = useState<AnalyzedFileHash[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);

  // Cálculo Cível Integrado
  const [includeCalculation, setIncludeCalculation] = useState(false);
  const [calcState, setCalcState] = useState<CivelFormState>(() => buildEmptyCivelFormState());
  const [bcbRates, setBcbRates] = useState<Record<string, number>>({});
  const [taxaLegalRates, setTaxaLegalRates] = useState<Record<string, number>>({});
  const [loadingBcb, setLoadingBcb] = useState(false);
  const [newPayDate, setNewPayDate] = useState('');
  const [newPayAmount, setNewPayAmount] = useState('');
  const [newPayDesc, setNewPayDesc] = useState('');

  // Exportação e Salvamento no Drive/GED
  const [auditHash, setAuditHash] = useState<string | null>(null);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [exportingCalcPdf, setExportingCalcPdf] = useState(false);
  const [savingToDrive, setSavingToDrive] = useState(false);
  const [completingPrazo, setCompletingPrazo] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<{
    message: string;
    folderUrl?: string;
  } | null>(null);

  // UI limpa do Chat estilo Jusbrasil
  const [gedPopoverOpen, setGedPopoverOpen] = useState(false);
  const [showDeadlineDetails, setShowDeadlineDetails] = useState(false);
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  const [isListening, setIsListening] = useState(false);

  const panelRootRef = useRef<HTMLDivElement | null>(null);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const step4Ref = useRef<HTMLElement | null>(null);
  const gedPopoverRef = useRef<HTMLDivElement | null>(null);
  const speechRecRef = useRef<BrowserSpeechRecognition | null>(null);

  const loadAllSources = async () => {
    setLoadingData(true);
    try {
      const localHistory = readElaboratedHistory();
      setHistoryMap(localHistory);

      let loadedFolders: ClientFolder[] = [];
      let loadedLawsuits: ProcessoAtivo[] = [];
      let loadedDeadlines: PrazoFatal[] = [];

      if (isSupabaseConfigured) {
        const [prazosRes, lawsuitsRes, foldersRes] = await Promise.all([
          supabase.from('prazos_fatais').select('*').order('data_fatal', { ascending: true }),
          supabase.from('lawsuits').select('*').order('created_at', { ascending: false }),
          supabase.from('client_folders').select('*').order('updated_at', { ascending: false }),
        ]);

        if (Array.isArray(prazosRes.data)) loadedDeadlines = prazosRes.data as PrazoFatal[];
        if (Array.isArray(lawsuitsRes.data)) loadedLawsuits = lawsuitsRes.data as ProcessoAtivo[];
        if (Array.isArray(foldersRes.data)) {
          loadedFolders = foldersRes.data.map((row: Record<string, unknown>) => ({
            id: String(row.id || ''),
            client_name: String(row.client_name || ''),
            client_whatsapp: String(row.client_whatsapp || ''),
            case_type: String(row.case_type || 'Cível'),
            checklist: Array.isArray(row.checklist) ? (row.checklist as ClientFolder['checklist']) : [],
            notes: String(row.notes || ''),
            files: Array.isArray(row.files) ? (row.files as FolderFileItem[]) : [],
            created_at: String(row.created_at || ''),
            updated_at: String(row.updated_at || ''),
          }));
        }
      }

      if (loadedFolders.length === 0 && typeof window !== 'undefined') {
        try {
          const raw = window.localStorage.getItem(CLIENT_FOLDERS_STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) loadedFolders = parsed as ClientFolder[];
          }
        } catch {
          // ignora
        }
      }

      setDeadlines(loadedDeadlines);
      setLawsuits(loadedLawsuits);
      setFolders(loadedFolders);
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAllSources();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Reage quando chega de PrazoDetailDrawer via /dashboard/advogado/ged?prazoId=<id>
  useEffect(() => {
    if (!initialPrazoId) return;
    const timer = setTimeout(() => {
      setIsExpanded(true);
      setSelectedPrazoId(initialPrazoId);
      panelRootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => clearTimeout(timer);
  }, [initialPrazoId]);

  const lawsuitByDigits = useMemo(() => {
    const map = new Map<string, ProcessoAtivo>();
    for (const l of lawsuits) {
      const digits = normalizeProcessDigits(l.process_number);
      if (digits) map.set(digits, l);
    }
    return map;
  }, [lawsuits]);

  const getLawsuitForDeadline = (d: PrazoFatal): ProcessoAtivo | null => {
    const digits = normalizeProcessDigits(d.processo_numero);
    if (digits && lawsuitByDigits.has(digits)) {
      return lawsuitByDigits.get(digits) || null;
    }
    return null;
  };

  const selectedDeadline = useMemo(
    () => deadlines.find((d) => d.id === selectedPrazoId) || null,
    [deadlines, selectedPrazoId]
  );

  const selectedLawsuit = useMemo(
    () => (selectedDeadline ? getLawsuitForDeadline(selectedDeadline) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedDeadline, lawsuits, lawsuitByDigits]
  );

  const selectedGedBundle = useMemo(() => {
    if (!selectedDeadline) return { folder: null, files: [] as FolderFileItem[] };
    return findProcessGedFiles({
      folders,
      lawsuit: selectedLawsuit,
      processNumber: selectedDeadline.processo_numero,
    });
  }, [folders, selectedDeadline, selectedLawsuit]);

  // Quando seleciona um prazo, pré-marca automaticamente os arquivos do GED (priorizando Cópia Integral) e restaura histórico se existir
  useEffect(() => {
    if (!selectedDeadline) return;

    const timer = setTimeout(() => {
      const driveBacked = selectedGedBundle.files.filter((f) => Boolean(f.driveFileId));
      setSelectedGedFileIds(driveBacked.slice(0, 6).map((f) => f.id));
      setLocalExtraFiles([]);
      setGenerateError(null);
      setSavedFeedback(null);

      const existing = historyMap[selectedDeadline.id];
      if (existing) {
        setMessages(existing.messages || []);
        setPetitionTitle(existing.petitionTitle || '');
        setPetitionType(existing.petitionType || 'Manifestação Processual');
        setAiBlocks(existing.aiBlocks || []);
        setIncludeCalculation(Boolean(existing.includeCalculation));
        setCalcState(existing.calcState || buildEmptyCivelFormState());
        setAssumptions(existing.assumptions || []);
      } else {
        setMessages([]);
        setPetitionTitle('');
        setPetitionType('Manifestação Processual');
        setAiBlocks([]);
        setCitations([]);
        setMissingItems([]);
        setAssumptions([]);
        setAnalyzedHashes([]);
        setAuditHash(null);

        // Detecta automaticamente se a publicação já menciona planilha/cálculo/arresto
        const pubHay = `${selectedDeadline.titulo || ''} ${selectedDeadline.observacoes || ''}`.toLowerCase();
        const autoNeedsCalc = /planilha|c[áa]lculo|atualizad|d[ée]bito|arresto|art\.\s*830|art\.\s*523|penhora|sisbajud/.test(
          pubHay
        );
        setIncludeCalculation(autoNeedsCalc);
        setCalcState(
          buildCivelStateFromCalcPlan(null, {
            processNumber: selectedDeadline.processo_numero,
            defaultLabel: `Débito Atualizado — Processo ${selectedDeadline.processo_numero}`,
          })
        );
      }
    }, 0);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDeadline?.id, selectedGedBundle.files.length]);

  // Busca índices oficiais do Banco Central (BCB) — incluindo IPCA (433) e Taxa Legal (SELIC − IPCA)
  const fetchBcbRates = async (
    indexMode: CivelIndexMode,
    startDate: string,
    endDate: string,
    regimeOverride?: CivelInterestRegime
  ) => {
    const effRegime = regimeOverride ?? resolveInterestRegime(calcState);
    const wantsTaxaLegal =
      effRegime === 'taxa_legal_tema_1368' || effRegime === 'taxa_legal_transicao';
    if ((indexMode === 'manual' && !wantsTaxaLegal) || !startDate || !endDate) return;
    setLoadingBcb(true);
    try {
      if (wantsTaxaLegal && indexMode === 'IPCA') {
        const qs = new URLSearchParams({ index: 'TAXA_LEGAL', start: startDate, end: endDate });
        const res = await fetch(`/api/bcb/indices?${qs.toString()}`);
        if (res.ok) {
          const json = (await res.json()) as {
            rates?: Record<string, number>;
            ipcaRates?: Record<string, number>;
          };
          if (json.rates) setTaxaLegalRates(json.rates);
          if (json.ipcaRates) setBcbRates(json.ipcaRates);
        }
        return;
      }

      if (indexMode !== 'manual') {
        const qs = new URLSearchParams({ index: indexMode, start: startDate, end: endDate });
        const res = await fetch(`/api/bcb/indices?${qs.toString()}`);
        if (res.ok) {
          const json = (await res.json()) as { rates?: Record<string, number> };
          if (json.rates) setBcbRates(json.rates);
        }
      }

      if (wantsTaxaLegal) {
        const qsTl = new URLSearchParams({ index: 'TAXA_LEGAL', start: startDate, end: endDate });
        const resTl = await fetch(`/api/bcb/indices?${qsTl.toString()}`);
        if (resTl.ok) {
          const jsonTl = (await resTl.json()) as { rates?: Record<string, number> };
          if (jsonTl.rates) setTaxaLegalRates(jsonTl.rates);
        }
      }
    } catch {
      // mantém fallback manual se BCB indisponível
    } finally {
      setLoadingBcb(false);
    }
  };

  useEffect(() => {
    const wantsTl = isTaxaLegalRegime(calcState);
    const startRef = calcState.correctionStartDate || calcState.interestStartDate;
    if (
      !includeCalculation ||
      (calcState.indexMode === 'manual' && !wantsTl) ||
      !startRef ||
      !calcState.liquidationDate
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void fetchBcbRates(
        calcState.indexMode,
        startRef,
        calcState.liquidationDate,
        resolveInterestRegime(calcState)
      );
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    includeCalculation,
    calcState.indexMode,
    calcState.interestRegime,
    calcState.correctionStartDate,
    calcState.interestStartDate,
    calcState.liquidationDate,
  ]);

  // Cálculo Cível em tempo real (funciona no Passo 3 mesmo antes de gerar a petição do Passo 4)
  const liveCalcResult = useMemo(() => {
    if (!includeCalculation || calcState.baseAmount <= 0) return null;
    return calculateCivelExecution(calcState, bcbRates, taxaLegalRates);
  }, [includeCalculation, calcState, bcbRates, taxaLegalRates]);

  // Monta o documento AST oficial em tempo real (com cálculo determinístico injetado!)
  const builtPetition = useMemo(() => {
    if (aiBlocks.length === 0) return null;
    return buildCumprimentoPetitionDocument({
      petitionTitle:
        petitionTitle ||
        `Manifestacao_${selectedDeadline?.processo_numero || 'Prazo'}`,
      aiBlocks,
      includeCalculation,
      calcState,
      bcbRates,
      taxaLegalRates,
      auditHash,
    });
  }, [
    aiBlocks,
    petitionTitle,
    selectedDeadline?.processo_numero,
    includeCalculation,
    calcState,
    bcbRates,
    taxaLegalRates,
    auditHash,
  ]);

  // Fecha popover do GED ao clicar fora
  useEffect(() => {
    if (!gedPopoverOpen) return;
    const onDown = (e: MouseEvent) => {
      if (gedPopoverRef.current && !gedPopoverRef.current.contains(e.target as Node)) {
        setGedPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [gedPopoverOpen]);

  // Encerra reconhecimento de voz ao desmontar
  useEffect(() => {
    return () => {
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignora
      }
    };
  }, []);

  const filteredSlashSkills = useMemo(() => {
    if (!chatInput.startsWith('/')) return [];
    const q = chatInput.trim().toLowerCase();
    return SLASH_SKILLS.filter(
      (s) =>
        s.command.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q.slice(1))
    );
  }, [chatInput]);

  const handleToggleVoice = () => {
    if (typeof window === 'undefined') return;
    if (isListening) {
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignora
      }
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecCtor) {
      setGenerateError('Ditado por voz não suportado neste navegador. Use Chrome ou Edge.');
      return;
    }

    try {
      const rec = new RecCtor();
      rec.lang = 'pt-BR';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setChatInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
          chatTextareaRef.current?.focus();
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      speechRecRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
    }
  };

  const handleResetConversation = () => {
    if (!selectedDeadline) return;
    setMessages([]);
    setAiBlocks([]);
    setPetitionTitle('');
    setPetitionType('Manifestação Processual');
    setCitations([]);
    setMissingItems([]);
    setAssumptions([]);
    setGenerateError(null);
    setSavedFeedback(null);
    setHistoryMap((prev) => {
      const next = { ...prev };
      delete next[selectedDeadline.id];
      saveElaboratedHistory(next);
      return next;
    });
  };

  // Contadores e lista filtrada de prazos
  const pendingDeadlines = useMemo(
    () => deadlines.filter((d) => d.status === 'PENDENTE'),
    [deadlines]
  );

  const elaboratedIds = useMemo(() => new Set(Object.keys(historyMap)), [historyMap]);

  const elaboratedDeadlines = useMemo(() => {
    const fromAgenda = deadlines.filter((d) => elaboratedIds.has(d.id));
    return fromAgenda.sort((a, b) => {
      const ta = historyMap[a.id]?.updatedAt || '';
      const tb = historyMap[b.id]?.updatedAt || '';
      return tb.localeCompare(ta);
    });
  }, [deadlines, elaboratedIds, historyMap]);

  const visibleDeadlines = useMemo(() => {
    const source = queueFilter === 'pending' ? pendingDeadlines : elaboratedDeadlines;
    const q = searchTerm.trim().toLowerCase();
    if (!q) return source;
    return source.filter((d) => {
      const lw = getLawsuitForDeadline(d);
      const hay = [
        d.processo_numero,
        d.titulo,
        d.cliente_nome || '',
        lw?.client_name || '',
        lw?.active_parties || '',
        lw?.passive_parties || '',
        lw?.court || '',
        lw?.comarca || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueFilter, pendingDeadlines, elaboratedDeadlines, searchTerm, lawsuits]);

  const persistRecord = (params: {
    prazo: PrazoFatal;
    nextMessages: CumprimentoChatMessage[];
    nextTitle: string;
    nextType: string;
    nextBlocks: CumprimentoAiBlock[];
    nextIncludeCalc: boolean;
    nextCalcState: CivelFormState;
    nextAssumptions: string[];
    savedToDrive?: boolean;
    savedFolderUrl?: string;
    totalDueFormatted?: string;
  }) => {
    const clientName =
      params.prazo.cliente_nome ||
      selectedLawsuit?.client_name ||
      selectedLawsuit?.active_parties?.split(',')[0] ||
      'Cliente';
    const record: CumprimentoElaboratedRecord = {
      prazoId: params.prazo.id,
      processNumber: params.prazo.processo_numero,
      clientName,
      petitionTitle: params.nextTitle,
      petitionType: params.nextType,
      updatedAt: new Date().toISOString(),
      savedToDrive: params.savedToDrive ?? historyMap[params.prazo.id]?.savedToDrive,
      savedFolderUrl: params.savedFolderUrl ?? historyMap[params.prazo.id]?.savedFolderUrl,
      hasCalculation: params.nextIncludeCalc && params.nextCalcState.baseAmount > 0,
      totalDueFormatted: params.totalDueFormatted,
      messages: params.nextMessages,
      aiBlocks: params.nextBlocks,
      includeCalculation: params.nextIncludeCalc,
      calcState: params.nextCalcState,
      assumptions: params.nextAssumptions,
    };
    setHistoryMap((prev) => {
      const next = { ...prev, [params.prazo.id]: record };
      saveElaboratedHistory(next);
      return next;
    });
  };

  const handleSendChat = async (overridePrompt?: string) => {
    if (!selectedDeadline) return;
    const text = (overridePrompt ?? chatInput).trim();
    if (!text || generating) return;

    setGenerateError(null);
    setSavedFeedback(null);
    setGenerating(true);

    const userMsg: CumprimentoChatMessage = {
      id: makeMsgId('u'),
      role: 'user',
      text,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!overridePrompt) setChatInput('');

    setTimeout(() => {
      chatScrollRef.current?.scrollTo({
        top: chatScrollRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }, 60);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) {
        throw new Error('Sessão expirada. Faça login novamente para usar o Copiloto IA.');
      }

      const dossier = parseDossier(selectedDeadline.observacoes, selectedDeadline.tipo);
      const deadlineContext = [
        `Número do Processo (CNJ): ${selectedDeadline.processo_numero}`,
        `Título / Publicação do Prazo: ${selectedDeadline.titulo}`,
        `Data Fatal: ${formatDateBrShort(selectedDeadline.data_fatal)}`,
        `Prioridade: ${selectedDeadline.prioridade}`,
        selectedLawsuit?.court ? `Vara / Órgão Julgador: ${selectedLawsuit.court}` : '',
        selectedLawsuit?.comarca ? `Comarca: ${selectedLawsuit.comarca}` : '',
        selectedLawsuit?.lawsuit_class ? `Classe da Ação: ${selectedLawsuit.lawsuit_class}` : '',
        selectedLawsuit?.active_parties ? `Polo Ativo (Autor/Exequente): ${selectedLawsuit.active_parties}` : '',
        selectedLawsuit?.passive_parties ? `Polo Passivo (Réu/Executado): ${selectedLawsuit.passive_parties}` : '',
        selectedLawsuit?.client_name ? `Cliente do Escritório: ${selectedLawsuit.client_name}` : '',
        selectedLawsuit?.value_of_cause ? `Valor da Causa cadastrado: ${selectedLawsuit.value_of_cause}` : '',
        dossier.intimationText ? `Texto integral da intimação no Dossiê: ${dossier.intimationText}` : '',
        dossier.strategy ? `Notas / Estratégia no Dossiê do Prazo: ${dossier.strategy}` : '',
        dossier.originNote ? `Observações de origem: ${dossier.originNote}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const selectedDriveDocs = selectedGedBundle.files
        .filter((f) => selectedGedFileIds.includes(f.id) && f.driveFileId)
        .map((f) => ({
          driveFileId: f.driveFileId as string,
          fileName: f.standardName || f.originalName,
          tag: f.docTag || '',
        }));

      const fd = new FormData();
      fd.append('instruction', text);
      fd.append('deadlineContext', deadlineContext);
      fd.append('todayIso', new Date().toISOString().slice(0, 10));
      fd.append(
        'chatHistory',
        JSON.stringify(
          messages.map((m) => ({
            role: m.role,
            text: m.text,
          }))
        )
      );
      if (aiBlocks.length > 0) {
        fd.append(
          'currentDraft',
          JSON.stringify({
            petitionTitle,
            petitionType,
            includeCalculation,
            calcState,
            blocks: aiBlocks,
          })
        );
      }
      fd.append('driveAttachments', JSON.stringify(selectedDriveDocs));
      for (const f of localExtraFiles) {
        fd.append('localFiles', f);
      }

      const res = await fetch('/api/peticoes/cumprimento-prazo', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });

      const json = (await res.json()) as {
        success?: boolean;
        model?: string;
        fileHashes?: AnalyzedFileHash[];
        result?: CumprimentoPrazoAiResponse;
        error?: string;
      };

      if (!res.ok || !json.success || !json.result) {
        throw new Error(json.error || 'Falha ao gerar petição de cumprimento de prazo.');
      }

      const aiRes = json.result;
      const hasNewPetition = Array.isArray(aiRes.blocks) && aiRes.blocks.length > 0;
      const aiRequestedCalc = Boolean(aiRes.needsCalculation);
      const nextIncludeCalc = aiRequestedCalc ? true : includeCalculation;
      const nextCalcState =
        aiRequestedCalc && aiRes.calculationPlan
          ? buildCivelStateFromCalcPlan(aiRes.calculationPlan, {
              processNumber: selectedDeadline.processo_numero,
              defaultLabel: `Débito Atualizado — Processo ${selectedDeadline.processo_numero}`,
            })
          : calcState;

      const nextTitle = hasNewPetition
        ? aiRes.petitionTitle || petitionTitle || 'Manifestação Processual'
        : petitionTitle;
      const nextType = hasNewPetition
        ? aiRes.petitionType || petitionType || 'Manifestação Processual'
        : petitionType;
      const nextBlocks = hasNewPetition ? aiRes.blocks : aiBlocks;
      const nextAssumptions =
        aiRequestedCalc && aiRes.calculationPlan?.assumptions?.length
          ? aiRes.calculationPlan.assumptions
          : assumptions;

      const assistantMsg: CumprimentoChatMessage = {
        id: makeMsgId('a'),
        role: 'assistant',
        text: aiRes.assistantReply,
        createdAt: new Date().toISOString(),
        model: json.model,
        analyzedFiles: (json.fileHashes || []).map((h) => h.fileName),
        hadCalculation: aiRequestedCalc,
        hadPetition: hasNewPetition,
      };
      const updatedMsgs = [...nextHistory, assistantMsg];

      setMessages(updatedMsgs);
      if (hasNewPetition) {
        setPetitionTitle(nextTitle);
        setPetitionType(nextType);
        setAiBlocks(nextBlocks);
        setCitations(aiRes.citations || []);
        setMissingItems(aiRes.missingItems || []);
      }
      if (aiRequestedCalc && aiRes.calculationPlan) {
        setIncludeCalculation(true);
        setCalcState(nextCalcState);
        setAssumptions(nextAssumptions);
      }
      if ((json.fileHashes || []).length > 0) {
        setAnalyzedHashes(json.fileHashes || []);
      }

      if (hasNewPetition || aiRequestedCalc) {
        const hash = await computeTextSha256(
          JSON.stringify({
            prazoId: selectedDeadline.id,
            petitionTitle: nextTitle,
            blocks: nextBlocks,
            calcState: nextCalcState,
          })
        );
        setAuditHash(hash);
      }

      persistRecord({
        prazo: selectedDeadline,
        nextMessages: updatedMsgs,
        nextTitle,
        nextType,
        nextBlocks,
        nextIncludeCalc,
        nextCalcState,
        nextAssumptions,
      });

      setTimeout(() => {
        chatScrollRef.current?.scrollTo({
          top: chatScrollRef.current.scrollHeight,
          behavior: 'smooth',
        });
      }, 100);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao comunicar com a IA.';
      setGenerateError(msg);
    } finally {
      setGenerating(false);
    }
  };

  const buildPetitionFileBaseName = (): string => {
    const cleanTitle = sanitizeSegment(petitionTitle || 'Cumprimento_de_Prazo').slice(0, 50);
    const shortCnj = (selectedDeadline?.processo_numero || '').replace(/[^0-9-]/g, '').slice(0, 20);
    return `${cleanTitle}${shortCnj ? ` - ${shortCnj}` : ''}`;
  };

  const generatePetitionDocxBlob = async (): Promise<{ blob: Blob; fileName: string }> => {
    if (!builtPetition) throw new Error('Gere a petição primeiro pelo Chat IA.');
    const baseName = buildPetitionFileBaseName();
    const res = await fetch('/api/ged/export-docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: baseName,
        blocks: builtPetition.doc.blocks,
        content: builtPetition.doc.plainText,
        includePetitionClosing: false,
      }),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || 'Erro ao gerar arquivo Word (.docx) timbrado.');
    }
    const blob = await res.blob();
    return { blob, fileName: `${baseName}.docx` };
  };

  const generateCalcPdfBlob = async (
    resolvedHash: string
  ): Promise<{ blob: Blob; fileName: string }> => {
    const activeCalcResult = builtPetition?.calcResult || liveCalcResult;
    if (!activeCalcResult) {
      throw new Error('Cálculo não está habilitado ou está com valor base zerado.');
    }
    const office = readOfficeConfigLocal() || TORRES_SILVA_FULL_CONFIG;
    const shortCnj = (selectedDeadline?.processo_numero || '').replace(/[^0-9-]/g, '').slice(0, 20);
    const title = `Demonstrativo de Calculo${shortCnj ? ` - ${shortCnj}` : ''}`;

    const res = await fetch('/api/civel/export-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        state: calcState,
        result: activeCalcResult,
        bcbRates,
        taxaLegalRates,
        office,
        assumptions: [
          ...assumptions,
          selectedDeadline?.processo_numero
            ? `Processo judicial: ${selectedDeadline.processo_numero}.`
            : '',
          selectedLawsuit?.court ? `Órgão julgador: ${selectedLawsuit.court}.` : '',
        ].filter(Boolean),
        attachmentHashes: analyzedHashes.map((h) => ({
          fileName: h.fileName,
          sha256: h.sha256,
        })),
        auditHash: resolvedHash,
        auditTimestamp: new Date().toLocaleString('pt-BR'),
      }),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || 'Erro ao gerar PDF do Demonstrativo de Cálculo.');
    }
    const blob = await res.blob();
    return { blob, fileName: `${title}.pdf` };
  };

  const handleDownloadDocx = async () => {
    setExportingDocx(true);
    try {
      const { blob, fileName } = await generatePetitionDocxBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao baixar Word.');
    } finally {
      setExportingDocx(false);
    }
  };

  const handlePrintPetitionPdf = () => {
    if (!builtPetition) return;
    const office = readOfficeConfigLocal() || TORRES_SILVA_FULL_CONFIG;
    openExecucaoPetitionPdfReport({
      doc: builtPetition.doc,
      office,
      cleanExport: true,
    });
  };

  const handleDownloadCalcPdf = async () => {
    const activeCalcResult = builtPetition?.calcResult || liveCalcResult;
    if (!activeCalcResult) return;
    setExportingCalcPdf(true);
    try {
      const resolvedHash =
        auditHash ||
        (await computeTextSha256(
          JSON.stringify({ calcState, totalDueCents: activeCalcResult.totalDueCents })
        ));
      const { blob, fileName } = await generateCalcPdfBlob(resolvedHash);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao baixar PDF do cálculo.');
    } finally {
      setExportingCalcPdf(false);
    }
  };

  const handlePrintCalcPdf = () => {
    const activeCalcResult = builtPetition?.calcResult || liveCalcResult;
    if (!activeCalcResult) return;
    const office = readOfficeConfigLocal() || TORRES_SILVA_FULL_CONFIG;
    openCivelPdfReport({
      state: calcState,
      result: activeCalcResult,
      office,
      assumptions,
      attachmentHashes: analyzedHashes.map((h) => ({ fileName: h.fileName, sha256: h.sha256 })),
      auditHash: auditHash || undefined,
    });
  };

  const handleCopyPlainText = () => {
    if (!builtPetition) return;
    navigator.clipboard?.writeText(builtPetition.doc.plainText).catch(() => {});
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  const handleSaveToProcessGed = async () => {
    if (!selectedDeadline || !builtPetition) return;
    setSavingToDrive(true);
    setSavedFeedback(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) {
        throw new Error('Sessão expirada. Faça login novamente.');
      }

      const resolvedHash =
        auditHash ||
        (await computeTextSha256(
          JSON.stringify({
            prazoId: selectedDeadline.id,
            petitionTitle,
            totalDueCents: builtPetition.calcResult?.totalDueCents || 0,
          })
        ));
      if (!auditHash) setAuditHash(resolvedHash);

      const hasCalc = Boolean(includeCalculation && builtPetition.calcResult);
      const [petitionDocx, calcPdf] = await Promise.all([
        generatePetitionDocxBlob(),
        hasCalc ? generateCalcPdfBlob(resolvedHash) : Promise.resolve(null),
      ]);

      const clientName =
        selectedGedBundle.folder?.client_name ||
        selectedLawsuit?.client_name ||
        selectedDeadline.cliente_nome ||
        selectedLawsuit?.active_parties?.split(',')[0]?.trim() ||
        'Cliente Geral';

      const subFolderName = buildProcessSubfolderName(
        selectedLawsuit,
        selectedDeadline.processo_numero
      );

      const uploadOne = async (blob: Blob, fileName: string, mimeType: string) => {
        const file = new File([blob], fileName, { type: mimeType });
        const fd = new FormData();
        fd.append('file', file);
        fd.append('scope', 'client_folder');
        fd.append('folderName', clientName);
        fd.append('subFolderName', subFolderName);
        fd.append('standardFileName', fileName);

        const res = await fetch('/api/connectors/google/drive/upload', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: fd,
        });
        const json = (await res.json()) as {
          success?: boolean;
          fileId?: string;
          name?: string;
          webViewLink?: string;
          folderUrl?: string;
          sizeBytes?: number;
          error?: string;
        };
        if (!res.ok || !json.success) {
          throw new Error(json.error || `Falha ao enviar ${fileName} ao Google Drive.`);
        }
        return json;
      };

      const petUpload = await uploadOne(
        petitionDocx.blob,
        petitionDocx.fileName,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      const calcUpload = calcPdf
        ? await uploadOne(calcPdf.blob, calcPdf.fileName, 'application/pdf')
        : null;

      const nowIso = new Date().toISOString();
      const folderUrlFinal = calcUpload?.folderUrl || petUpload.folderUrl;

      const newItems: FolderFileItem[] = [
        {
          id: `lawdoc-pet-${Date.now()}`,
          kind: 'document',
          checklistItemId: null,
          docTag: 'Petição / Peça Processual',
          originalName: petitionDocx.fileName,
          standardName: petUpload.name || petitionDocx.fileName,
          sizeKb: Math.max(1, Math.round((petUpload.sizeBytes || petitionDocx.blob.size) / 1024)),
          uploadedAt: nowIso,
          driveFileId: petUpload.fileId,
          driveWebViewLink: petUpload.webViewLink,
          driveFolderUrl: folderUrlFinal,
          storageProvider: 'google_drive',
          lawsuitId: selectedLawsuit?.id || null,
          lawsuitNumber: selectedDeadline.processo_numero,
        },
      ];

      if (calcPdf && calcUpload) {
        newItems.push({
          id: `lawdoc-calc-${Date.now() + 1}`,
          kind: 'document',
          checklistItemId: null,
          docTag: 'Planilha / Cálculo',
          originalName: calcPdf.fileName,
          standardName: calcUpload.name || calcPdf.fileName,
          sizeKb: Math.max(1, Math.round((calcUpload.sizeBytes || calcPdf.blob.size) / 1024)),
          uploadedAt: nowIso,
          driveFileId: calcUpload.fileId,
          driveWebViewLink: calcUpload.webViewLink,
          driveFolderUrl: folderUrlFinal,
          storageProvider: 'google_drive',
          lawsuitId: selectedLawsuit?.id || null,
          lawsuitNumber: selectedDeadline.processo_numero,
        });
      }

      // Persiste na pasta do cliente em client_folders (Supabase + fallback local)
      if (isSupabaseConfigured) {
        if (selectedGedBundle.folder?.id) {
          const { data: currentRow } = await supabase
            .from('client_folders')
            .select('id, files')
            .eq('id', selectedGedBundle.folder.id)
            .maybeSingle();

          const currentFiles = Array.isArray(currentRow?.files)
            ? (currentRow.files as FolderFileItem[])
            : selectedGedBundle.folder.files || [];

          const updatedFiles = [...currentFiles, ...newItems];
          await supabase
            .from('client_folders')
            .update({ files: updatedFiles, updated_at: nowIso })
            .eq('id', selectedGedBundle.folder.id);

          setFolders((prev) =>
            prev.map((f) =>
              f.id === selectedGedBundle.folder?.id
                ? { ...f, files: updatedFiles, updated_at: nowIso }
                : f
            )
          );
        } else {
          const { data: created } = await supabase
            .from('client_folders')
            .insert({
              client_name: clientName,
              client_whatsapp: '',
              case_type: 'Cível',
              checklist: [],
              notes: `Pasta criada automaticamente pelo Cumprimento de Prazo (${selectedDeadline.processo_numero}).`,
              files: newItems,
              created_at: nowIso,
              updated_at: nowIso,
            })
            .select()
            .maybeSingle();

          if (created) {
            await loadAllSources();
          }
        }
      }

      persistRecord({
        prazo: selectedDeadline,
        nextMessages: messages,
        nextTitle: petitionTitle,
        nextType: petitionType,
        nextBlocks: aiBlocks,
        nextIncludeCalc: includeCalculation,
        nextCalcState: calcState,
        nextAssumptions: assumptions,
        savedToDrive: true,
        savedFolderUrl: folderUrlFinal,
        totalDueFormatted: builtPetition.calcResult
          ? formatCentsBRL(builtPetition.calcResult.totalDueCents)
          : undefined,
      });

      setSavedFeedback({
        message: hasCalc
          ? `Petição (.docx) + Demonstrativo de Cálculo (.pdf) salvos no GED do processo (${clientName} / ${subFolderName})!`
          : `Petição (.docx) salva no GED do processo (${clientName} / ${subFolderName})!`,
        folderUrl: folderUrlFinal,
      });
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao salvar no GED / Google Drive.');
    } finally {
      setSavingToDrive(false);
    }
  };

  const handleCompleteDeadlineNow = async () => {
    if (!selectedDeadline || !isSupabaseConfigured) return;
    if (!confirm('Marcar este prazo como CUMPRIDO na Agenda de Prazos & Audiências?')) return;
    setCompletingPrazo(true);
    try {
      const existingDossier = parseDossier(selectedDeadline.observacoes, selectedDeadline.tipo);
      const nowIso = new Date().toISOString();
      const updatedDossier = {
        ...existingDossier,
        fulfillment: {
          protocolNumber: existingDossier.fulfillment?.protocolNumber || '',
          receiptUrl: existingDossier.fulfillment?.receiptUrl || '',
          receiptFileName: existingDossier.fulfillment?.receiptFileName || '',
          receiptSizeKb: existingDossier.fulfillment?.receiptSizeKb || 0,
          receiptSha256: existingDossier.fulfillment?.receiptSha256 || '',
          completedBy: 'Gerador de Petições (IA)',
          completedByEmail: existingDossier.fulfillment?.completedByEmail || '',
          completedAt: nowIso,
          completionNotes: `Petição "${petitionTitle || 'Cumprimento de Prazo'}" elaborada via Cumprimento de Prazo IA.`,
          auditStatus: existingDossier.fulfillment?.auditStatus || ('auditado_ok' as const),
          auditedBy: existingDossier.fulfillment?.auditedBy || '',
          auditedByEmail: existingDossier.fulfillment?.auditedByEmail || '',
          auditedAt: existingDossier.fulfillment?.auditedAt || '',
          auditNotes: existingDossier.fulfillment?.auditNotes || '',
          history: [
            ...(existingDossier.fulfillment?.history || []),
            {
              id: `ev-${Date.now()}`,
              at: nowIso,
              actor: 'Advogado (IA Cumprimento)',
              action: 'concluido' as const,
              detail: `Prazo cumprido após elaboração da peça "${petitionTitle || 'Manifestação'}".`,
            },
          ],
        },
      };

      const { error } = await supabase
        .from('prazos_fatais')
        .update({
          status: 'CONCLUIDO',
          observacoes: serializeDossier(updatedDossier),
        })
        .eq('id', selectedDeadline.id);

      if (error) throw error;

      setDeadlines((prev) =>
        prev.map((d) =>
          d.id === selectedDeadline.id
            ? { ...d, status: 'CONCLUIDO', observacoes: serializeDossier(updatedDossier) }
            : d
        )
      );
      setSavedFeedback({
        message: 'Prazo marcado como CUMPRIDO na Agenda de Prazos & Audiências!',
        folderUrl: savedFeedback?.folderUrl,
      });
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao concluir prazo.');
    } finally {
      setCompletingPrazo(false);
    }
  };

  const renderPreviewBlock = (block: PetitionDocBlock, idx: number) => {
    const renderRuns = (md: string, defaults?: { bold?: boolean; italic?: boolean }) =>
      parseInlineMarkdown(md, defaults).map((run, rIdx) => {
        let content: React.ReactNode = run.text;
        if (run.underline) content = <u>{content}</u>;
        if (run.italic) content = <em>{content}</em>;
        if (run.bold) content = <strong>{content}</strong>;
        if (run.isPlaceholder) {
          content = (
            <mark className="px-1 rounded bg-amber-200 text-amber-950 font-bold">
              {content}
            </mark>
          );
        }
        return <span key={rIdx}>{content}</span>;
      });

    switch (block.type) {
      case 'addressing':
        return (
          <p key={idx} className="font-bold uppercase text-justify mb-8 leading-relaxed">
            {block.text}
          </p>
        );
      case 'meta_line':
        return (
          <p
            key={idx}
            className={`${block.bold !== false ? 'font-bold' : ''} ${block.uppercase ? 'uppercase' : ''} mb-1.5`}
          >
            {block.text}
          </p>
        );
      case 'action_title':
      case 'section_heading':
        return (
          <div
            key={idx}
            className="my-5 px-4 py-2 text-center border-y-4 border-double border-[#B8860B] bg-[#b8975a]/5"
          >
            <span className="font-bold uppercase tracking-wide text-[13px] text-slate-900">
              {block.text}
            </span>
          </div>
        );
      case 'paragraph':
        return (
          <p
            key={idx}
            className={`text-justify leading-[1.65] mb-3.5 ${
              block.noFirstLineIndent ? '' : 'indent-10'
            }`}
          >
            {renderRuns(block.markdown)}
          </p>
        );
      case 'quote':
        return (
          <div
            key={idx}
            className={`pl-10 pr-2 my-3 space-y-1.5 text-[12px] leading-snug text-slate-700 border-l-2 border-[#b8975a]/60 ${
              block.italic ? 'italic' : ''
            }`}
          >
            {block.paragraphs.map((p, pIdx) => (
              <p key={pIdx} className="text-justify">
                {renderRuns(p, { italic: block.italic })}
              </p>
            ))}
          </div>
        );
      case 'calc_table':
        return (
          <div key={idx} className="my-5 rounded-lg border border-slate-300 overflow-hidden text-[11px]">
            <div className="bg-[#0f172a] text-[#e2c690] font-bold uppercase px-3 py-2 text-center tracking-wide">
              {block.title}
            </div>
            {block.subtitleLines.length > 0 && (
              <div className="bg-slate-50 px-3 py-1.5 border-b border-slate-200 text-[10px] text-slate-700 space-y-0.5">
                {block.subtitleLines.map((s, sIdx) => (
                  <div key={sIdx}>{renderRuns(s)}</div>
                ))}
              </div>
            )}
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                  <th className="text-left px-2.5 py-1.5 font-bold">Rubrica / Fórmula</th>
                  <th className="text-center px-2 py-1.5 font-bold">Marco</th>
                  <th className="text-right px-2 py-1.5 font-bold">Base</th>
                  <th className="text-right px-2.5 py-1.5 font-bold">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {block.rows.map((r, rIdx) => (
                  <tr
                    key={rIdx}
                    className={`border-b border-slate-100 ${
                      r.isDeduction ? 'bg-rose-50/70' : rIdx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'
                    }`}
                  >
                    <td className="px-2.5 py-1.5">
                      <div className="font-semibold text-slate-900">{r.rubrica}</div>
                      {r.formula && <div className="text-[10px] text-slate-500">{r.formula}</div>}
                    </td>
                    <td className="px-2 py-1.5 text-center font-mono text-[10px]">{r.marco}</td>
                    <td className="px-2 py-1.5 text-right font-mono text-[10px]">{r.base}</td>
                    <td
                      className={`px-2.5 py-1.5 text-right font-mono font-bold ${
                        r.isDeduction ? 'text-rose-700' : 'text-slate-900'
                      }`}
                    >
                      {r.subtotal}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#0f172a] text-white font-bold">
                  <td colSpan={3} className="px-2.5 py-2 uppercase">
                    {block.totalLabel}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono text-[#e2c690]">
                    {block.totalValue}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        );
      case 'pedido_item':
        return (
          <p key={idx} className="pl-6 text-justify leading-[1.6] mb-2.5">
            {renderRuns(block.markdown)}
          </p>
        );
      case 'closing_line':
        return (
          <p key={idx} className="text-center mt-3 mb-1">
            {block.text}
          </p>
        );
      case 'signatures':
        return (
          <div key={idx} className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-6 text-center">
            {block.signers.map((s, sIdx) => (
              <div key={sIdx} className="space-y-0.5">
                <div className="w-48 mx-auto border-t border-slate-500 mb-1.5" />
                <p className="font-bold uppercase text-xs text-slate-900">{s.name}</p>
                <p className="text-[11px] text-slate-600">{s.oab}</p>
              </div>
            ))}
          </div>
        );
    }
  };

  const renderChatRichText = (text: string) => {
    const lines = text.split('\n');
    return (
      <div className="space-y-1.5">
        {lines.map((line, lIdx) => {
          const trimmed = line.trim();
          if (!trimmed) return <div key={lIdx} className="h-1" />;
          const runs = parseInlineMarkdown(line);
          return (
            <p key={lIdx} className="leading-relaxed">
              {runs.map((run, rIdx) => {
                let node: React.ReactNode = run.text;
                if (run.italic) node = <em>{node}</em>;
                if (run.bold) node = <strong className="font-semibold">{node}</strong>;
                return <span key={rIdx}>{node}</span>;
              })}
            </p>
          );
        })}
      </div>
    );
  };

  return (
    <div ref={panelRootRef} className="space-y-5">
      {/* Banner Executivo Colapsável (mesma identidade visual do card de Execução) */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0f172a] via-[#131d31] to-[#1a2438] text-white border border-[#b8975a]/40 shadow-lg px-5 py-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <h2 className="text-lg font-serif font-semibold text-white">
              Cumprimento de Prazo
            </h2>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/10 text-slate-200 border border-white/15">
              {pendingDeadlines.length} pendente{pendingDeadlines.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isExpanded && (
              <button
                type="button"
                onClick={() => void loadAllSources()}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-100 border border-white/15 cursor-pointer transition-all"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                <span>Atualizar Prazos</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              aria-expanded={isExpanded}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold px-4 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer transition-all"
            >
              {isExpanded ? (
                <>
                  <ChevronUp className="h-4 w-4" />
                  <span>Recolher</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-4 w-4" />
                  <span>Abrir Cumprimento</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {isExpanded && (
        <div className="space-y-5">
          {/* PASSO 1: SELETOR DE PRAZO DA AGENDA */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <span className="h-6 w-6 rounded-full bg-[#0f172a] text-[#e2c690] text-xs font-bold inline-flex items-center justify-center">
                  1
                </span>
                <span>Selecione o Prazo da Agenda para Cumprir</span>
              </h3>

              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setQueueFilter('pending')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    queueFilter === 'pending'
                      ? 'bg-[#0f172a] text-[#e2c690] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Pendentes ({pendingDeadlines.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQueueFilter('elaborated')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    queueFilter === 'elaborated'
                      ? 'bg-[#0f172a] text-[#e2c690] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Elaborados IA ({elaboratedDeadlines.length})
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por número CNJ, cliente, parte ou teor da publicação..."
                className="w-full pl-10 pr-4 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>

            {loadingData ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#b8975a]" />
                <span>Carregando prazos da agenda e documentos do GED...</span>
              </div>
            ) : visibleDeadlines.length === 0 ? (
              <div className="py-8 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                {queueFilter === 'pending'
                  ? 'Nenhum prazo pendente encontrado na agenda com este filtro.'
                  : 'Nenhum prazo elaborado pela IA ainda. Selecione um prazo pendente e converse com o Copiloto abaixo.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[300px] overflow-y-auto pr-1">
                {visibleDeadlines.map((d) => {
                  const lw = getLawsuitForDeadline(d);
                  const ged = findProcessGedFiles({
                    folders,
                    lawsuit: lw,
                    processNumber: d.processo_numero,
                  });
                  const isSel = selectedPrazoId === d.id;
                  const rec = historyMap[d.id];
                  const hasCopiaIntegral = ged.files.some((f) =>
                    `${f.docTag || ''} ${f.standardName || ''} ${f.originalName || ''}`
                      .toLowerCase()
                      .includes('copia integral') ||
                    `${f.docTag || ''} ${f.standardName || ''} ${f.originalName || ''}`
                      .toLowerCase()
                      .includes('cópia integral')
                  );

                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedPrazoId(d.id)}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer space-y-2 ${
                        isSel
                          ? 'bg-[#0f172a] text-white border-[#b8975a] ring-2 ring-[#b8975a]/40 shadow-md'
                          : 'bg-slate-50 dark:bg-slate-900/60 hover:border-[#b8975a]/70 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[10px] font-mono font-bold truncate ${
                            isSel ? 'text-[#e2c690]' : 'text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {d.processo_numero}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                            d.prioridade === 'ALTA'
                              ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                              : d.prioridade === 'MEDIA'
                                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                                : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                          }`}
                        >
                          {formatDateBrShort(d.data_fatal)}
                        </span>
                      </div>

                      <p
                        className={`text-xs font-bold line-clamp-2 leading-snug ${
                          isSel ? 'text-white' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {d.titulo}
                      </p>

                      <p
                        className={`text-[11px] truncate ${
                          isSel ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {d.cliente_nome || lw?.client_name || lw?.active_parties || 'Cliente não vinculado'}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {ged.files.length > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                            <FolderOpen className="h-3 w-3" />
                            {ged.files.length} doc(s) GED
                            {hasCopiaIntegral ? ' · Cópia Integral' : ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                            Sem GED (anexe local)
                          </span>
                        )}
                        {rec && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#b8975a]/20 text-[#e2c690] border border-[#b8975a]/40">
                            <Sparkles className="h-2.5 w-2.5" />
                            Minuta IA
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* WORKSPACE DO PRAZO SELECIONADO */}
          {selectedDeadline && (
            <>
              {/* PASSO 2: CHAT JURÍDICO GERAL + CUMPRIMENTO (ESTILO LIMPO JUSBRASIL) */}
              <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-6 space-y-5">
                {/* Barra superior enxuta */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100 flex items-center gap-2 shrink-0">
                      <span className="h-6 w-6 rounded-full bg-[#0f172a] text-[#e2c690] text-xs font-bold inline-flex items-center justify-center">
                        2
                      </span>
                      <span>Chat Jurídico</span>
                    </h3>

                    <button
                      type="button"
                      onClick={() => setShowDeadlineDetails((prev) => !prev)}
                      title="Ver ou recolher detalhes da publicação"
                      className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a]/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 max-w-full cursor-pointer transition-colors"
                    >
                      <span className="font-mono font-semibold text-slate-900 dark:text-[#e2c690] shrink-0">
                        {selectedDeadline.processo_numero}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="truncate max-w-[260px] sm:max-w-[420px]">
                        {selectedDeadline.titulo}
                      </span>
                      {showDeadlineDetails ? (
                        <ChevronUp className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      )}
                    </button>
                  </div>

                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleResetConversation}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Nova conversa</span>
                    </button>
                  )}
                </div>

                {/* Detalhes da publicação (recolhido por padrão para manter a tela limpa) */}
                {showDeadlineDetails && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 px-4 py-3 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400 font-bold">
                        Data Fatal
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {formatDateBrShort(selectedDeadline.data_fatal)}
                      </span>
                    </div>
                    {selectedLawsuit?.court && (
                      <div className="sm:col-span-2">
                        <span className="block text-[10px] uppercase text-slate-400 font-bold">
                          Juízo / Vara
                        </span>
                        <span className="text-slate-700 dark:text-slate-200">
                          {selectedLawsuit.court}
                          {selectedLawsuit.comarca ? ` — ${selectedLawsuit.comarca}` : ''}
                        </span>
                      </div>
                    )}
                    {(selectedLawsuit?.active_parties || selectedLawsuit?.passive_parties) && (
                      <div className="sm:col-span-3">
                        <span className="block text-[10px] uppercase text-slate-400 font-bold">
                          Partes
                        </span>
                        <span className="text-slate-700 dark:text-slate-200">
                          {selectedLawsuit.active_parties || '—'} <strong>×</strong>{' '}
                          {selectedLawsuit.passive_parties || '—'}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Área Central do Chat */}
                <div className="max-w-3xl mx-auto w-full space-y-5">
                  {messages.length === 0 ? (
                    <div className="text-center pt-4 pb-1 space-y-1.5">
                      <h4 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-slate-900 dark:text-white">
                        O que vamos fazer neste processo?
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {selectedGedFileIds.length > 0
                          ? `${selectedGedFileIds.length} documento(s) do GED vinculados automaticamente`
                          : 'Anexe arquivos no botão + ou converse livremente com a IA'}
                      </p>
                    </div>
                  ) : (
                    <div
                      ref={chatScrollRef}
                      className="max-h-[460px] overflow-y-auto pr-1 space-y-4 py-1"
                    >
                      {messages.map((m) => (
                        <div
                          key={m.id}
                          className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`rounded-2xl px-4 py-3 text-[13px] ${
                              m.role === 'user'
                                ? 'max-w-[85%] bg-[#0f172a] text-white border border-[#b8975a]/30 shadow-xs'
                                : 'max-w-[95%] bg-slate-50 dark:bg-[#141923] text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800'
                            }`}
                          >
                            {m.role === 'user' ? (
                              <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                            ) : (
                              renderChatRichText(m.text)
                            )}

                            {m.role === 'assistant' &&
                              ((m.analyzedFiles && m.analyzedFiles.length > 0) ||
                                m.hadPetition ||
                                m.hadCalculation) && (
                                <div className="mt-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 flex flex-wrap items-center gap-1.5">
                                  {m.analyzedFiles?.map((fn, i) => (
                                    <span
                                      key={i}
                                      className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
                                    >
                                      {fn}
                                    </span>
                                  ))}
                                  {m.hadCalculation && (
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] font-semibold">
                                      Cálculo atualizado no Passo 3
                                    </span>
                                  )}
                                  {m.hadPetition && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        step4Ref.current?.scrollIntoView({
                                          behavior: 'smooth',
                                          block: 'start',
                                        })
                                      }
                                      className="text-[10px] px-2.5 py-0.5 rounded-full bg-[#0f172a] text-[#e2c690] font-semibold hover:bg-slate-800 cursor-pointer"
                                    >
                                      Ver petição no Passo 4 ↓
                                    </button>
                                  )}
                                </div>
                              )}
                          </div>
                        </div>
                      ))}

                      {generating && (
                        <div className="flex justify-start">
                          <div className="rounded-2xl px-4 py-3 bg-slate-50 dark:bg-[#141923] border border-emerald-500/30 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2.5">
                            <Loader2 className="h-4 w-4 animate-spin text-emerald-600 dark:text-emerald-400" />
                            <span>Analisando documentos e preparando resposta...</span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {generateError && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{generateError}</span>
                    </div>
                  )}

                  {/* COMPOSER LIMPO ESTILO JUSBRASIL */}
                  <div className="relative">
                    {/* Menu de Habilidades (/) */}
                    {filteredSlashSkills.length > 0 && (
                      <div className="absolute bottom-full left-0 right-0 mb-2 z-30 rounded-2xl bg-white dark:bg-[#161b26] border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden py-1.5">
                        {filteredSlashSkills.map((skill) => (
                          <button
                            key={skill.command}
                            type="button"
                            onClick={() => {
                              setChatInput('');
                              void handleSendChat(skill.prompt);
                            }}
                            className="w-full text-left px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/80 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                                {skill.command}
                              </span>
                              <span className="text-xs text-slate-700 dark:text-slate-200 truncate">
                                {skill.title}
                              </span>
                            </div>
                            <ArrowUp className="h-3.5 w-3.5 text-slate-400 rotate-45 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Caixa Arredondada Principal do Composer */}
                    <div className="rounded-2xl bg-white dark:bg-[#141923] border border-emerald-500/35 dark:border-emerald-500/30 shadow-[0_4px_24px_-6px_rgba(16,185,129,0.16)] focus-within:border-emerald-500/80 focus-within:shadow-[0_0_0_3px_rgba(16,185,129,0.14)] transition-all px-4 pt-3.5 pb-3">
                      {/* Chips de anexos locais adicionados via + */}
                      {localExtraFiles.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-2.5">
                          {localExtraFiles.map((f, idx) => (
                            <span
                              key={`${f.name}-${idx}`}
                              className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                            >
                              <FileText className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                              <span className="max-w-[180px] truncate">{f.name}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setLocalExtraFiles((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="hover:text-rose-500 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      <textarea
                        ref={chatTextareaRef}
                        rows={2}
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape' && chatInput.startsWith('/')) {
                            setChatInput('');
                            return;
                          }
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            if (filteredSlashSkills.length === 1 && chatInput.startsWith('/')) {
                              const picked = filteredSlashSkills[0];
                              setChatInput('');
                              void handleSendChat(picked.prompt);
                            } else {
                              void handleSendChat();
                            }
                          }
                        }}
                        placeholder="Digite sua mensagem ou use / para habilidades"
                        className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none resize-none leading-relaxed"
                      />

                      {/* Toolbar inferior do Composer (+ | Maleta GED | Mic | Enviar ↑) */}
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 relative" ref={gedPopoverRef}>
                          {/* Botão + Anexar arquivo local */}
                          <button
                            type="button"
                            onClick={() => localFileInputRef.current?.click()}
                            title="Anexar PDF, DOCX, print ou comprovante"
                            className="h-8 w-8 rounded-xl inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer transition-colors"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                          <input
                            ref={localFileInputRef}
                            type="file"
                            multiple
                            accept=".pdf,.docx,.txt,image/*"
                            className="hidden"
                            onChange={(e) => {
                              const picked = e.target.files ? Array.from(e.target.files) : [];
                              e.target.value = '';
                              if (picked.length > 0) {
                                setLocalExtraFiles((prev) => [...prev, ...picked].slice(0, 6));
                              }
                            }}
                          />

                          {/* Botão Maleta (Documentos do GED vinculados ao processo) */}
                          <button
                            type="button"
                            onClick={() => setGedPopoverOpen((prev) => !prev)}
                            title="Documentos do GED vinculados a este processo"
                            className={`h-8 px-2 rounded-xl inline-flex items-center gap-1.5 text-xs cursor-pointer transition-colors ${
                              selectedGedFileIds.length > 0
                                ? 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'
                                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Briefcase className="h-4 w-4" />
                            {selectedGedFileIds.length > 0 && (
                              <span className="text-[11px] font-semibold">
                                {selectedGedFileIds.length}
                              </span>
                            )}
                          </button>

                          {/* Popover leve do GED (só abre quando clicar na maleta) */}
                          {gedPopoverOpen && (
                            <div className="absolute bottom-full left-0 mb-2 z-30 w-80 max-w-[85vw] rounded-2xl bg-white dark:bg-[#161b26] border border-slate-200 dark:border-slate-700 shadow-xl p-3 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                  GED do Processo
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setGedPopoverOpen(false)}
                                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>

                              {selectedGedBundle.files.length === 0 ? (
                                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                                  Nenhum arquivo no GED deste processo. Use o botão <strong>+</strong> ao lado para anexar arquivos diretamente aqui.
                                </p>
                              ) : (
                                <div className="space-y-1 max-h-52 overflow-y-auto pr-1">
                                  {selectedGedBundle.files.map((file) => {
                                    const canReadDrive = Boolean(file.driveFileId);
                                    const checked = selectedGedFileIds.includes(file.id);
                                    return (
                                      <label
                                        key={file.id}
                                        className={`flex items-start gap-2 p-2 rounded-xl text-xs transition-colors ${
                                          canReadDrive
                                            ? 'hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer'
                                            : 'opacity-50'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          disabled={!canReadDrive}
                                          checked={checked}
                                          onChange={(e) => {
                                            setSelectedGedFileIds((prev) =>
                                              e.target.checked
                                                ? [...prev, file.id]
                                                : prev.filter((id) => id !== file.id)
                                            );
                                          }}
                                          className="mt-0.5 accent-emerald-600"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <p className="font-medium text-slate-800 dark:text-slate-100 truncate">
                                            {file.standardName || file.originalName}
                                          </p>
                                          <span className="text-[10px] text-slate-400">
                                            {file.docTag || 'Documento'} · {file.sizeKb} KB
                                          </span>
                                        </div>
                                      </label>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {/* Botão Microfone (ditado pt-BR) */}
                          <button
                            type="button"
                            onClick={handleToggleVoice}
                            title={isListening ? 'Parar ditado por voz' : 'Ditar mensagem por voz'}
                            className={`h-8 w-8 rounded-xl inline-flex items-center justify-center cursor-pointer transition-colors ${
                              isListening
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 animate-pulse'
                                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {isListening ? (
                              <MicOff className="h-4 w-4" />
                            ) : (
                              <Mic className="h-4 w-4" />
                            )}
                          </button>

                          {/* Botão Enviar ↑ */}
                          <button
                            type="button"
                            disabled={generating || !chatInput.trim()}
                            onClick={() => void handleSendChat()}
                            title="Enviar mensagem (Enter)"
                            className={`h-8 w-8 rounded-xl inline-flex items-center justify-center transition-all cursor-pointer ${
                              generating || !chatInput.trim()
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                                : 'bg-[#0f172a] hover:bg-emerald-700 text-white shadow-xs'
                            }`}
                          >
                            {generating ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <ArrowUp className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Lista Minimalista de Sugestões (estilo Print 4, visível antes da 1ª mensagem) */}
                  {messages.length === 0 && (
                    <div className="divide-y divide-slate-200/75 dark:divide-slate-800/80 pt-1">
                      {(showAllSuggestions
                        ? CHAT_SUGGESTIONS
                        : CHAT_SUGGESTIONS.slice(0, 4)
                      ).map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          disabled={generating}
                          onClick={() => void handleSendChat(item.prompt)}
                          className="w-full py-2.5 px-2 text-left flex items-center gap-3 text-[13px] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-50/80 dark:hover:bg-slate-800/40 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <MessageSquareText className="h-4 w-4 text-slate-400 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setShowAllSuggestions((prev) => !prev)}
                        className="w-full py-2.5 px-2 text-left flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        {showAllSuggestions ? (
                          <>
                            <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                            <span>Mostrar menos sugestões</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                            <span>Mostrar mais sugestões</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {/* PASSO 3: CÁLCULO CÍVEL (OPCIONAL / DISPONÍVEL QUANDO O ADVOGADO QUISER USAR) */}
              <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <span className="h-6 w-6 rounded-full bg-[#0f172a] text-[#e2c690] text-xs font-bold inline-flex items-center justify-center">
                      3
                    </span>
                    <Calculator className="h-4 w-4 text-[#b8975a]" />
                    <span>Cálculo Cível</span>
                  </h3>

                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={includeCalculation}
                      onChange={(e) => setIncludeCalculation(e.target.checked)}
                      className="accent-[#b8975a]"
                    />
                    <span>Usar Cálculo Cível</span>
                  </label>
                </div>

                {includeCalculation && (
                  <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Valor Principal / Base (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={calcState.baseAmount || ''}
                          onChange={(e) =>
                            setCalcState((prev) => ({
                              ...prev,
                              baseAmount: Number(e.target.value) || 0,
                            }))
                          }
                          placeholder="0.00"
                          className="w-full px-3 py-2 text-xs font-mono font-bold rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Marco Inicial Correção
                        </label>
                        <input
                          type="date"
                          value={calcState.correctionStartDate}
                          onChange={(e) =>
                            setCalcState((prev) => ({
                              ...prev,
                              correctionStartDate: e.target.value,
                              interestStartDate: prev.interestStartDate || e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Marco Inicial Juros
                        </label>
                        <input
                          type="date"
                          value={calcState.interestStartDate}
                          onChange={(e) =>
                            setCalcState((prev) => ({
                              ...prev,
                              interestStartDate: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Data-Base Liquidação
                        </label>
                        <input
                          type="date"
                          value={calcState.liquidationDate}
                          onChange={(e) =>
                            setCalcState((prev) => ({
                              ...prev,
                              liquidationDate: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Índice Oficial (BCB)
                        </label>
                        <div className="flex gap-1.5">
                          <select
                            value={calcState.indexMode}
                            onChange={(e) => {
                              const nextIdx = e.target.value as CivelIndexMode;
                              setCalcState((prev) => ({
                                ...prev,
                                indexMode: nextIdx,
                                interestRatePct: nextIdx === 'SELIC' ? 0 : prev.interestRatePct || 1,
                              }));
                            }}
                            className="flex-1 px-3 py-2 text-xs font-bold rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                          >
                            <option value="IPCA">IPCA (BCB 433 — Lei 14.905/24)</option>
                            <option value="IPCA-E">IPCA-E (BCB)</option>
                            <option value="INPC">INPC (BCB)</option>
                            <option value="IGP-M">IGP-M (BCB)</option>
                            <option value="SELIC">SELIC (BCB)</option>
                            <option value="manual">Taxa Mensal Manual</option>
                          </select>
                          {(calcState.indexMode !== 'manual' || isTaxaLegalRegime(calcState)) && (
                            <button
                              type="button"
                              onClick={() =>
                                void fetchBcbRates(
                                  calcState.indexMode,
                                  calcState.correctionStartDate || calcState.interestStartDate,
                                  calcState.liquidationDate
                                )
                              }
                              title="Atualizar índices no Banco Central"
                              className="px-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] cursor-pointer"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 text-[#b8975a] ${
                                  loadingBcb ? 'animate-spin' : ''
                                }`}
                              />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Tipo dos Juros Moratórios (Lei 14.905/24 · STJ Tema 1368)
                        </label>
                        <select
                          value={resolveInterestRegime(calcState)}
                          onChange={(e) => {
                            const nextReg = e.target.value as CivelInterestRegime;
                            const isTl =
                              nextReg === 'taxa_legal_tema_1368' ||
                              nextReg === 'taxa_legal_transicao';
                            setCalcState((prev) => ({
                              ...prev,
                              interestRegime: nextReg,
                              capitalization: nextReg === 'composta' ? 'composta' : 'simples',
                              indexMode:
                                isTl && (prev.indexMode === 'SELIC' || prev.indexMode === 'manual')
                                  ? 'IPCA'
                                  : prev.indexMode,
                            }));
                          }}
                          className="w-full px-3 py-2 text-xs font-bold rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                        >
                          <option value="taxa_legal_tema_1368">
                            Taxa Legal — Art. 406/Lei 14.905/24 + STJ Tema 1368 (SELIC − IPCA)
                          </option>
                          <option value="taxa_legal_transicao">
                            Taxa Legal/Art. 406 CC: a partir de 30/08/24; antes 12% ou 6% a.a.
                          </option>
                          <option value="simples">Capitalização simples (% fixa a.m.)</option>
                          <option value="composta">Capitalização composta (% fixa a.m.)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          {isTaxaLegalRegime(calcState)
                            ? 'Juros (Automático BCB)'
                            : 'Juros Moratórios (% a.m.)'}
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          disabled={calcState.indexMode === 'SELIC' || isTaxaLegalRegime(calcState)}
                          value={
                            calcState.indexMode === 'SELIC' || isTaxaLegalRegime(calcState)
                              ? 0
                              : calcState.interestRatePct
                          }
                          onChange={(e) =>
                            setCalcState((prev) => ({
                              ...prev,
                              interestRatePct: Number(e.target.value) || 0,
                            }))
                          }
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a] disabled:opacity-50"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Custas / Taxa SISBAJUD (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={calcState.courtCosts || ''}
                          onChange={(e) =>
                            setCalcState((prev) => ({
                              ...prev,
                              courtCosts: Number(e.target.value) || 0,
                            }))
                          }
                          placeholder="0.00"
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Honorários Execução (%)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          value={calcState.succumbenceFeePct || ''}
                          onChange={(e) =>
                            setCalcState((prev) => ({
                              ...prev,
                              succumbenceFeePct: Number(e.target.value) || 0,
                            }))
                          }
                          placeholder="0"
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                        />
                      </div>
                    </div>

                    {/* Flags Art. 523 CPC + Abatimentos */}
                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={calcState.applyArt523Fine}
                          onChange={(e) =>
                            setCalcState((prev) => ({ ...prev, applyArt523Fine: e.target.checked }))
                          }
                          className="accent-[#b8975a]"
                        />
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          Multa 10% (Art. 523, § 1º, CPC)
                        </span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={calcState.applyArt523Fees}
                          onChange={(e) =>
                            setCalcState((prev) => ({ ...prev, applyArt523Fees: e.target.checked }))
                          }
                          className="accent-[#b8975a]"
                        />
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          Honorários 10% (Art. 523, § 1º, CPC)
                        </span>
                      </label>
                    </div>

                    {/* Pagamentos / Bloqueios Parciais (Abatimentos) */}
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                      <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        Abatimentos / Pagamentos ou Bloqueios Parciais ({calcState.payments.length})
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="date"
                          value={newPayDate}
                          onChange={(e) => setNewPayDate(e.target.value)}
                          className="sm:col-span-3 px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={newPayAmount}
                          onChange={(e) => setNewPayAmount(e.target.value)}
                          placeholder="Valor abatido (R$)"
                          className="sm:col-span-3 px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                        <input
                          type="text"
                          value={newPayDesc}
                          onChange={(e) => setNewPayDesc(e.target.value)}
                          placeholder="Descrição (ex.: Bloqueio SISBAJUD parcial)"
                          className="sm:col-span-4 px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const amt = Number(newPayAmount);
                            if (!newPayDate || !Number.isFinite(amt) || amt <= 0) return;
                            setCalcState((prev) => ({
                              ...prev,
                              payments: [
                                ...prev.payments,
                                {
                                  id: `pay-${Date.now()}`,
                                  date: newPayDate,
                                  amount: amt,
                                  description: newPayDesc.trim() || 'Abatimento / Pagamento parcial',
                                  origin: 'manual',
                                },
                              ],
                            }));
                            setNewPayDate('');
                            setNewPayAmount('');
                            setNewPayDesc('');
                          }}
                          className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-[#e2c690] text-xs font-bold cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Abater</span>
                        </button>
                      </div>
                      {calcState.payments.length > 0 && (
                        <div className="space-y-1 pt-1">
                          {calcState.payments.map((p) => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                            >
                              <span>
                                <strong>{formatIsoDateBr(p.date)}</strong> — {p.description}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-rose-600">
                                  -{formatCentsBRL(Math.round(p.amount * 100))}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCalcState((prev) => ({
                                      ...prev,
                                      payments: prev.payments.filter((item) => item.id !== p.id),
                                    }))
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
                    </div>

                    {/* KPI Cards do Cálculo */}
                    {liveCalcResult && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <span className="block text-[10px] font-bold uppercase text-slate-400">
                              Principal Corrigido
                            </span>
                            <span className="block text-base font-mono font-extrabold text-slate-900 dark:text-white mt-0.5">
                              {formatCentsBRL(liveCalcResult.correctedPrincipalCents)}
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <span className="block text-[10px] font-bold uppercase text-slate-400">
                              Juros Moratórios
                            </span>
                            <span className="block text-base font-mono font-extrabold text-slate-900 dark:text-white mt-0.5">
                              {formatCentsBRL(liveCalcResult.interestAmountCents)}
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <span className="block text-[10px] font-bold uppercase text-slate-400">
                              Multas / Custas / Hon.
                            </span>
                            <span className="block text-base font-mono font-extrabold text-slate-900 dark:text-white mt-0.5">
                              {formatCentsBRL(liveCalcResult.penaltiesAndChargesTotalCents)}
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-[#0f172a] border border-[#b8975a]/50">
                            <span className="block text-[10px] font-bold uppercase text-[#e2c690]">
                              Total Devido Atualizado
                            </span>
                            <span className="block text-base font-mono font-extrabold text-white mt-0.5">
                              {formatCentsBRL(liveCalcResult.totalDueCents)}
                            </span>
                          </div>
                        </div>

                        {!builtPetition && (
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={exportingCalcPdf}
                              onClick={() => void handleDownloadCalcPdf()}
                              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
                            >
                              {exportingCalcPdf ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Download className="h-3.5 w-3.5" />
                              )}
                              <span>Baixar Cálculo (.pdf)</span>
                            </button>
                            <button
                              type="button"
                              onClick={handlePrintCalcPdf}
                              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <Printer className="h-3.5 w-3.5 text-indigo-500" />
                              <span>Ver / Imprimir Cálculo</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* PASSO 4: PRÉVIA FIEL + EXPORTAÇÃO + SALVAR NO GED DO PROCESSO */}
              {builtPetition && (
                <section
                  ref={step4Ref}
                  className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-4"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        <span className="h-6 w-6 rounded-full bg-[#0f172a] text-[#e2c690] text-xs font-bold inline-flex items-center justify-center">
                          4
                        </span>
                        <Scale className="h-4 w-4 text-[#b8975a]" />
                        <span>Petição Gerada</span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {petitionType} · {builtPetition.doc.title}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyPlainText}
                        className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        {copiedText ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-[#b8975a]" />
                        )}
                        <span>{copiedText ? 'Copiado!' : 'Copiar Texto'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={exportingDocx}
                        onClick={() => void handleDownloadDocx()}
                        className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 cursor-pointer disabled:opacity-50"
                      >
                        {exportingDocx ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        <span>Word (.docx) Timbrado</span>
                      </button>

                      <button
                        type="button"
                        onClick={handlePrintPetitionPdf}
                        className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5 text-[#b8975a]" />
                        <span>Imprimir / PDF Petição</span>
                      </button>

                      {includeCalculation && builtPetition.calcResult && (
                        <>
                          <button
                            type="button"
                            disabled={exportingCalcPdf}
                            onClick={() => void handleDownloadCalcPdf()}
                            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
                          >
                            {exportingCalcPdf ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Calculator className="h-3.5 w-3.5" />
                            )}
                            <span>Baixar Cálculo (.pdf)</span>
                          </button>

                          <button
                            type="button"
                            onClick={handlePrintCalcPdf}
                            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <Printer className="h-3.5 w-3.5 text-indigo-500" />
                            <span>Ver Cálculo</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={savingToDrive}
                        onClick={() => void handleSaveToProcessGed()}
                        className="inline-flex items-center gap-1.5 text-xs font-extrabold px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer disabled:opacity-50"
                      >
                        {savingToDrive ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CloudUpload className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {includeCalculation && builtPetition.calcResult
                            ? 'Salvar Petição + Cálculo no GED'
                            : 'Salvar Petição no GED'}
                        </span>
                      </button>

                      {selectedDeadline.status === 'PENDENTE' && (
                        <button
                          type="button"
                          disabled={completingPrazo}
                          onClick={() => void handleCompleteDeadlineNow()}
                          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white border border-emerald-500/35 cursor-pointer transition-colors disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{completingPrazo ? 'Concluindo...' : 'Concluir Prazo'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Alertas de itens ausentes / placeholders */}
                  {(missingItems.length > 0 || builtPetition.doc.pendingPlaceholders.length > 0) && (
                    <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                      <div className="font-extrabold flex items-center gap-1.5">
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                        <span>Pontos para conferência antes do protocolo:</span>
                      </div>
                      <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                        {missingItems.map((m, idx) => (
                          <li key={idx}>
                            <strong>{m.label}:</strong> {m.reason}
                          </li>
                        ))}
                        {builtPetition.doc.pendingPlaceholders.map((p, idx) => (
                          <li key={`ph-${idx}`}>Marcador pendente na minuta: {p}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {savedFeedback && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        <span>{savedFeedback.message}</span>
                      </div>
                      {savedFeedback.folderUrl && (
                        <a
                          href={savedFeedback.folderUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
                        >
                          <span>Abrir pasta no Drive</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  )}

                  {/* Citações / Evidências extraídas pela IA */}
                  {citations.length > 0 && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                        Trechos Auditados nos Documentos do GED ({citations.length})
                      </span>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {citations.slice(0, 6).map((c, idx) => (
                          <div
                            key={idx}
                            className="p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-[11px]"
                          >
                            <div className="font-bold text-slate-700 dark:text-slate-200">
                              {c.field}{' '}
                              <span className="font-normal text-slate-400">
                                ({c.fileName}
                                {c.page ? ` · ${c.page}` : ''})
                              </span>
                            </div>
                            <p className="text-slate-500 dark:text-slate-400 italic line-clamp-2 mt-0.5">
                              &ldquo;{c.quote}&rdquo;
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Prévia Visual em Folha A4 */}
                  <div className="rounded-2xl bg-slate-200/70 dark:bg-slate-950 p-4 sm:p-6 overflow-x-auto">
                    <div className="max-w-[780px] mx-auto bg-white text-slate-900 shadow-xl rounded-md border border-slate-300 px-8 sm:px-14 py-10 text-[13px] font-serif">
                      {builtPetition.doc.blocks.map((block, idx) =>
                        renderPreviewBlock(block, idx)
                      )}
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
