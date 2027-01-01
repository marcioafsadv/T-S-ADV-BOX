'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Upload,
  Check,
  Copy,
  MessageCircle,
  Trash2,
  FolderCheck,
  FileText,
  Download,
  X,
  Database,
  Camera,
  Save,
  FileSignature,
  UserRound,
  Building2,
  Calculator,
  Printer,
  ExternalLink,
  Search,
  Scale,
  Calendar,
  Wallet,
  ShieldCheck,
  ShieldAlert,
  FolderPlus,
  Users,
  CheckCircle2,
  Clock,
  HardDrive,
  Loader2,
  Receipt,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { formatWhatsAppUrl, parseLocalDate } from '@/lib/businessDays';
import {
  compressClientAvatar,
  countFilledProfileFields,
  detectIsCorporate,
  parseFolderProfile,
  serializeFolderProfile,
  type ClientFolderProfile,
} from '@/lib/clientFolderProfile';
import { cleanFieldValue, normalizeClientName } from '@/lib/unifiedClientDirectory';
import {
  deleteSavedCalculation,
  extractCalculationsFromFolder,
  setPendingCalculationToOpen,
  type SavedTrabalhistaCalculation,
} from '@/lib/trabalhista/calculationHistory';
import { calculateTrabalhistaLiquidation, formatCentsBRL } from '@/lib/trabalhista/calculatorEngine';
import { buildPjeCalcPrintableHtml } from '@/lib/trabalhista/pjeCalcReport';
import LawsuitDocumentsPanel from '@/components/advogado/LawsuitDocumentsPanel';
import ClientContractsPanel from '@/components/advogado/ClientContractsPanel';
import PreLawsuitsPanel from '@/components/advogado/PreLawsuitsPanel';
import ClientPortalAccessModal from '@/components/advogado/ClientPortalAccessModal';
import { parseEntryNfse, type IssuedNfseRecord } from '@/lib/nfse/types';
import { openDanfsePrintWindow } from '@/lib/nfse/danfseReport';
import type {
  ClientFolder,
  ClienteCadastrado,
  FinancialEntry,
  FolderChecklistItem,
  FolderFileItem,
  PrazoFatal,
  ProcessoAtivo,
} from '@/lib/types';

const STORAGE_KEY = 'ts_advbox_client_folders_v1';

const CASE_TEMPLATES: Record<string, string[]> = {
  Trabalhista: [
    'RG e CPF (ou CNH)',
    'Comprovante de residência',
    'Carteira de Trabalho (CTPS Digital/Física)',
    'Termo de Rescisão (TRCT)',
    'Extrato do FGTS e CNIS',
    'Holerites / Contracheques',
    'Provas (conversas WhatsApp, ponto, testemunhas)',
    'Procuração assinada',
    'Contrato de honorários assinado',
    'Declaração de hipossuficiência',
  ],
  'Previdenciário / INSS': [
    'RG e CPF (ou CNH)',
    'Comprovante de residência',
    'Extrato CNIS atualizado (Meu INSS)',
    'Carta de indeferimento / Processo administrativo',
    'Laudos, exames e receitas médicas',
    'Carteira de Trabalho / Carnês GPS',
    'Procuração assinada',
    'Contrato de honorários assinado',
  ],
  'Voo cancelado ou atrasado': [
    'RG ou CNH (com CPF)',
    'Comprovante de residência',
    'Passagem / cartão de embarque',
    'Aviso de cancelamento ou atraso',
    'Gastos extras (hotel, comida, transporte)',
    'Protocolo de reclamação',
    'Procuração assinada',
    'Contrato de honorários assinado',
  ],
  'Consumidor / Cobrança indevida': [
    'RG e CPF (ou CNH)',
    'Comprovante de residência',
    'Contrato / Fatura / Nota fiscal',
    'Print da cobrança indevida ou negativação',
    'Protocolos de atendimento / Procon / Consumidor.gov',
    'Procuração assinada',
    'Contrato de honorários assinado',
  ],
  'Conta bancária bloqueada': [
    'RG e CPF (ou CNH)',
    'Comprovante de residência',
    'Print da tela de bloqueio',
    'Extratos bancários recentes',
    'Protocolo no banco / Boletim de Ocorrência',
    'Comprovante de prejuízos / boletos vencidos',
    'Procuração assinada',
    'Contrato de honorários assinado',
  ],
  'Cível Geral': [
    'RG e CPF (ou CNH)',
    'Comprovante de residência',
    'Contrato ou documento principal',
    'Provas (e-mails, conversas, fotos, protocolos)',
    'Procuração assinada',
    'Contrato de honorários assinado',
  ],
  'Empresarial / Pessoa Jurídica': [
    'Contrato Social / Última Alteração Consolidada',
    'Cartão CNPJ (Receita Federal)',
    'Consulta Simples Nacional / Balanço Patrimonial',
    'RG e CPF do Sócio Administrador',
    'Comprovante de endereço da sede',
    'Contrato ou documento principal do caso',
    'Provas (notas fiscais, e-mails, notificações)',
    'Procuração assinada',
    'Contrato de honorários assinado',
  ],
  'Família (Divórcio / Pensão)': [
    'RG e CPF (ou CNH)',
    'Comprovante de residência',
    'Certidão de casamento / nascimento dos filhos',
    'Comprovante de renda',
    'Planilha de despesas ou relação de bens',
    'Procuração assinada',
    'Contrato de honorários assinado',
  ],
};

function makeChecklist(caseType: string): FolderChecklistItem[] {
  const labels = CASE_TEMPLATES[caseType] || CASE_TEMPLATES['Cível Geral'];
  return labels.map((label, idx) => ({
    id: `chk-${idx + 1}-${Date.now()}`,
    label,
    required: true,
    checked: false,
  }));
}

function sanitizeFileSegment(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getFileExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function guessChecklistItem(fileName: string, checklist: FolderChecklistItem[]): FolderChecklistItem | null {
  const lower = fileName.toLowerCase();
  const patterns: [RegExp, RegExp][] = [
    [/cnpj|receita/, /cnpj/i],
    [/simples|balan[çc]o|dre|contabil|optante/, /simples|balan[çc]o/i],
    [/contrato.?social|estatuto|altera[çc][ãa]o|junta/, /contrato social/i],
    [/rg|cnh|cpf|identidade/, /rg|cnh|cpf/i],
    [/resid|luz|agua|energia|endereco|conta|sede/, /resid[êe]ncia|sede/i],
    [/ctps|carteira/, /carteira|ctps/i],
    [/trct|rescis/, /rescis|trct/i],
    [/fgts|cnis/, /fgts|cnis/i],
    [/holerite|contracheque|salario/, /holerite|contracheque|renda/i],
    [/passagem|embarque|voo|bilhete/, /passagem|embarque/i],
    [/cancel|atraso/, /cancelamento|atraso/i],
    [/laudo|exame|receita|medic/, /laudo|exame/i],
    [/procura/, /procura[çc][ãa]o/i],
    [/contrato|honor/, /contrato/i],
    [/hipossuf|gratuid/, /hipossuf/i],
    [/protocolo|procon/, /protocolo/i],
    [/certidao|casamento|nascimento/, /certid[ãa]o/i],
  ];

  for (const [fileRe, labelRe] of patterns) {
    if (fileRe.test(lower)) {
      const match = checklist.find((item) => labelRe.test(item.label));
      if (match) return match;
    }
  }
  return null;
}

function computeStandardName(
  indexOneBased: number,
  docLabel: string,
  clientName: string,
  originalName: string
): string {
  const num = String(indexOneBased).padStart(2, '0');
  const ext = getFileExt(originalName);
  const safeDoc = sanitizeFileSegment(docLabel || 'Documento');
  const safeClient = sanitizeFileSegment(clientName || 'Cliente');
  return `${num} - ${safeDoc} - ${safeClient}${ext}`;
}

function formatMoneyBRL(val: number): string {
  return Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function buildFallbackProfileFromClient(client: ClienteCadastrado): ClientFolderProfile {
  const cpfClean = cleanFieldValue(client.cpf_cnpj);
  const isCorp = detectIsCorporate(client.client_name, cpfClean, client.client_type);
  return {
    clientType: isCorp ? 'corporate' : 'individual',
    fullName: client.client_name || '',
    rg: '',
    cpfCnpj: cpfClean,
    nationality: 'brasileiro(a)',
    maritalStatus: 'casado(a)',
    profession: '',
    email: cleanFieldValue(client.client_email),
    phone: cleanFieldValue(client.client_phone),
    address: cleanFieldValue(client.address),
    opposingParty: '',
    avatarUrl: '',
    legalRepName: '',
    legalRepRole: 'sócio(a) administrador(a)',
    legalRepCpf: '',
    legalRepRg: '',
    stateRegistration: '',
    linkedClientId: client.id,
    freeNotes: '',
  };
}

interface UnifiedClientItem {
  key: string;
  displayName: string;
  normName: string;
  client: ClienteCadastrado | null;
  folder: ClientFolder | null;
  baseProfile: ClientFolderProfile;
  clientType: 'individual' | 'corporate';
  lawsuits: ProcessoAtivo[];
  deadlines: PrazoFatal[];
  pendingDeadlinesCount: number;
  financials: FinancialEntry[];
  folderPct: number;
  folderDone: number;
  folderTotal: number;
}

type DetailTab = 'ficha' | 'processos' | 'a_distribuir' | 'contratos' | 'pasta' | 'financeiro';
type ListFilter = 'all' | 'individual' | 'corporate' | 'com_pasta' | 'com_processos';

export default function PastaClienteOrganizer() {
  const router = useRouter();
  const [folders, setFolders] = useState<ClientFolder[]>([]);
  const [clients, setClients] = useState<ClienteCadastrado[]>([]);
  const [lawsuits, setLawsuits] = useState<ProcessoAtivo[]>([]);
  const [deadlines, setDeadlines] = useState<PrazoFatal[]>([]);
  const [financialEntries, setFinancialEntries] = useState<FinancialEntry[]>([]);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('ficha');
  const [searchTerm, setSearchTerm] = useState('');
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [activateCaseType, setActivateCaseType] = useState('Cível Geral');

  const [loading, setLoading] = useState(true);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [driveStatus, setDriveStatus] = useState<{
    connected: boolean;
    autoSyncClientFolders: boolean;
    rootFolderUrl: string | null;
  } | null>(null);
  const [uploadingToDrive, setUploadingToDrive] = useState(false);
  const [pjePreviewHtml, setPjePreviewHtml] = useState<string | null>(null);
  const [calcRefreshTick, setCalcRefreshTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const checkDrive = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token || cancelled) return;
        const res = await fetch('/api/connectors/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled && json?.googleDrive) {
          setDriveStatus({
            connected: Boolean(json.googleDrive.connected),
            autoSyncClientFolders: Boolean(json.googleDrive.autoSyncClientFolders),
            rootFolderUrl: json.googleDrive.rootFolderUrl || null,
          });
        }
      } catch {
        // ignora se conectores indisponíveis
      }
    };
    void checkDrive();
    return () => {
      cancelled = true;
    };
  }, []);

  const fileBlobsRef = useRef<Map<string, File>>(new Map());
  const clientUserIdsRef = useRef<Map<string, string>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [newItemLabel, setNewItemLabel] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [copiedNames, setCopiedNames] = useState(false);
  const [copiedCnj, setCopiedCnj] = useState<string | null>(null);
  const [expandedLawsuitGedId, setExpandedLawsuitGedId] = useState<string | null>(null);
  const [fileLawsuitFilter, setFileLawsuitFilter] = useState<string>('all');

  // Rascunhos de ficha cadastral por key do cliente unificado
  const [profileDrafts, setProfileDrafts] = useState<Record<string, ClientFolderProfile>>({});
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedProfileFeedback, setSavedProfileFeedback] = useState(false);
  const [activatingFolder, setActivatingFolder] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  // Modal: Novo Cliente / Pasta Unificado
  const [showNewModal, setShowNewModal] = useState(false);
  const [showPortalAccessModal, setShowPortalAccessModal] = useState(false);
  const [newClientType, setNewClientType] = useState<'individual' | 'corporate'>('individual');
  const [newClientName, setNewClientName] = useState('');
  const [newClientCpfCnpj, setNewClientCpfCnpj] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientWa, setNewClientWa] = useState('');
  const [newCaseType, setNewCaseType] = useState('Trabalhista');
  const [newAlsoPortalAccount, setNewAlsoPortalAccount] = useState(true);
  const [creatingNew, setCreatingNew] = useState(false);

  const saveLocal = (next: ClientFolder[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignora
    }
  };

  // Escuta atualizações em tempo real do sincronizador global de e-mails (que continua rodando ao trocar de aba)
  useEffect(() => {
    const onFolderUpdated = (ev: Event) => {
      const updated = (ev as CustomEvent<ClientFolder>).detail;
      if (!updated?.id) return;
      setFolders((prev) => {
        const exists = prev.some((f) => f.id === updated.id);
        const next = exists
          ? prev.map((f) => (f.id === updated.id ? updated : f))
          : [updated, ...prev];
        saveLocal(next);
        return next;
      });
    };
    window.addEventListener('ts-client-folder-updated', onFolderUpdated);
    return () => {
      window.removeEventListener('ts-client-folder-updated', onFolderUpdated);
    };
  }, []);

  useEffect(() => {
    const loadAll = async () => {
      setLoading(true);
      let loadedFolders: ClientFolder[] = [];
      let loadedClients: ClienteCadastrado[] = [];

      if (isSupabaseConfigured) {
        // 1. Clientes cadastrados
        try {
          const { data: dbClients } = await supabase
            .from('clients')
            .select(
              'id, user_id, cpf_cnpj, address, client_type, created_at, users(id, full_name, email, phone, lgpd_consent)'
            )
            .order('created_at', { ascending: false });
          if (dbClients) {
            const uidMap = new Map<string, string>();
            loadedClients = dbClients.map((c: Record<string, unknown>) => {
              const rawU = c.users as
                | { id?: string; full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }
                | { id?: string; full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }[]
                | null;
              const u = Array.isArray(rawU) ? rawU[0] : rawU;
              const cid = String(c.id);
              const uid = u?.id ? String(u.id) : c.user_id ? String(c.user_id) : '';
              if (uid) uidMap.set(cid, uid);
              return {
                id: cid,
                client_name: u?.full_name || 'Cliente',
                client_email: u?.email || '',
                client_phone: u?.phone || '',
                cpf_cnpj: String(c.cpf_cnpj || ''),
                address: c.address ? String(c.address) : '',
                client_type: c.client_type === 'corporate' ? 'corporate' : 'individual',
                lgpd_consent: !!u?.lgpd_consent,
                created_at: String(c.created_at || ''),
              };
            });
            clientUserIdsRef.current = uidMap;
            setClients(loadedClients);
          }
        } catch {
          // ignora
        }

        // 2. Processos ativos
        try {
          const { data: dbLawsuits } = await supabase
            .from('lawsuits')
            .select(
              'id, process_number, court, comarca, lawsuit_class, status, client_id, value_of_cause, distribution_date, active_parties, passive_parties'
            );
          if (dbLawsuits) {
            setLawsuits(dbLawsuits as ProcessoAtivo[]);
          }
        } catch {
          // ignora
        }

        // 3. Prazos & Audiências
        try {
          const { data: dbPrazos } = await supabase
            .from('prazos_fatais')
            .select('*')
            .order('data_fatal', { ascending: true });
          if (dbPrazos) {
            setDeadlines(dbPrazos as PrazoFatal[]);
          }
        } catch {
          // ignora
        }

        // 4. Honorários / Lançamentos financeiros
        try {
          const { data: dbFin } = await supabase
            .from('financial_entries')
            .select('*')
            .order('due_date', { ascending: false });
          if (dbFin) {
            setFinancialEntries(dbFin as FinancialEntry[]);
          }
        } catch {
          // fallback local abaixo se não existir
        }

        // 5. Pastas de Clientes
        try {
          const { data, error } = await supabase
            .from('client_folders')
            .select('*')
            .order('updated_at', { ascending: false });
          if (error) throw error;
          setStorageMode('supabase');
          loadedFolders = (data || []) as ClientFolder[];
          setFolders(loadedFolders);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('Tabela client_folders indisponível, usando modo local:', msg);
          setStorageMode('local');
          try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
              loadedFolders = JSON.parse(raw) as ClientFolder[];
              setFolders(loadedFolders);
            }
          } catch {
            loadedFolders = [];
          }
        }
      } else {
        setStorageMode('local');
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            loadedFolders = JSON.parse(raw) as ClientFolder[];
            setFolders(loadedFolders);
          }
        } catch {
          loadedFolders = [];
        }
      }

      if (loadedFolders[0]) {
        setSelectedKey(`folder:${loadedFolders[0].id}`);
      } else if (loadedClients[0]) {
        setSelectedKey(`client:${loadedClients[0].id}`);
      }
      setLoading(false);
    };

    loadAll();
  }, []);

  // Lista unificada (todos os clientes cadastrados + todas as pastas, sem duplicidade)
  const unifiedClients = useMemo<UnifiedClientItem[]>(() => {
    const matchedClientIds = new Set<string>();
    const items: UnifiedClientItem[] = [];

    const buildLinkedData = (
      client: ClienteCadastrado | null,
      displayName: string
    ): {
      linkedLawsuits: ProcessoAtivo[];
      linkedDeadlines: PrazoFatal[];
      linkedFinancials: FinancialEntry[];
    } => {
      const norm = normalizeClientName(displayName);
      const linkedLawsuits = lawsuits.filter((l) => {
        if (client?.id && l.client_id === client.id) return true;
        if (!norm) return false;
        const activeNorm = normalizeClientName(l.active_parties || '');
        const passiveNorm = normalizeClientName(l.passive_parties || '');
        return (
          (activeNorm && (activeNorm.includes(norm) || norm.includes(activeNorm))) ||
          (passiveNorm && (passiveNorm.includes(norm) || norm.includes(passiveNorm)))
        );
      });

      const procDigitsSet = new Set(
        linkedLawsuits.map((l) => (l.process_number || '').replace(/\D/g, '')).filter(Boolean)
      );

      const linkedDeadlines = deadlines.filter((d) => {
        const dDigits = (d.processo_numero || '').replace(/\D/g, '');
        if (dDigits && procDigitsSet.has(dDigits)) return true;
        if (norm && d.cliente_nome) {
          const cn = normalizeClientName(d.cliente_nome);
          if (cn === norm || cn.includes(norm) || norm.includes(cn)) return true;
        }
        if (norm && d.titulo) {
          const tn = normalizeClientName(d.titulo);
          if (norm.length >= 6 && tn.includes(norm)) return true;
        }
        return false;
      });

      const linkedFinancials = financialEntries.filter((fe) => {
        const feDigits = (fe.process_number || '').replace(/\D/g, '');
        if (feDigits && procDigitsSet.has(feDigits)) return true;
        if (norm && fe.client_name) {
          const fn = normalizeClientName(fe.client_name);
          if (fn === norm || fn.includes(norm) || norm.includes(fn)) return true;
        }
        return false;
      });

      return { linkedLawsuits, linkedDeadlines, linkedFinancials };
    };

    // 1. Primeiro processa todas as pastas existentes (casando com o cliente cadastrado correspondente)
    for (const folder of folders) {
      const parsedWithoutClient = parseFolderProfile(folder, null);
      const normFolder = normalizeClientName(parsedWithoutClient.fullName || folder.client_name);

      const matchedClient =
        (parsedWithoutClient.linkedClientId
          ? clients.find((c) => c.id === parsedWithoutClient.linkedClientId)
          : undefined) ||
        clients.find((c) => normalizeClientName(c.client_name) === normFolder) ||
        clients.find((c) => {
          const nc = normalizeClientName(c.client_name);
          return nc.length >= 5 && normFolder.length >= 5 && (nc.includes(normFolder) || normFolder.includes(nc));
        }) ||
        null;

      if (matchedClient) matchedClientIds.add(matchedClient.id);

      const baseProfile = parseFolderProfile(folder, matchedClient);
      const displayName = baseProfile.fullName || folder.client_name;
      const { linkedLawsuits, linkedDeadlines, linkedFinancials } = buildLinkedData(
        matchedClient,
        displayName
      );
      const total = folder.checklist.length;
      const done = folder.checklist.filter((c) => c.checked).length;
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;

      items.push({
        key: `folder:${folder.id}`,
        displayName,
        normName: normalizeClientName(displayName),
        client: matchedClient,
        folder,
        baseProfile,
        clientType: baseProfile.clientType,
        lawsuits: linkedLawsuits,
        deadlines: linkedDeadlines,
        pendingDeadlinesCount: linkedDeadlines.filter((d) => d.status === 'PENDENTE').length,
        financials: linkedFinancials,
        folderPct: pct,
        folderDone: done,
        folderTotal: total,
      });
    }

    // 2. Adiciona todos os demais clientes cadastrados que ainda não têm pasta criada
    for (const client of clients) {
      if (matchedClientIds.has(client.id)) continue;
      const baseProfile = buildFallbackProfileFromClient(client);
      const displayName = baseProfile.fullName || client.client_name;
      const { linkedLawsuits, linkedDeadlines, linkedFinancials } = buildLinkedData(
        client,
        displayName
      );

      items.push({
        key: `client:${client.id}`,
        displayName,
        normName: normalizeClientName(displayName),
        client,
        folder: null,
        baseProfile,
        clientType: baseProfile.clientType,
        lawsuits: linkedLawsuits,
        deadlines: linkedDeadlines,
        pendingDeadlinesCount: linkedDeadlines.filter((d) => d.status === 'PENDENTE').length,
        financials: linkedFinancials,
        folderPct: 0,
        folderDone: 0,
        folderTotal: 0,
      });
    }

    // Ordenação: quem tem pasta ativa primeiro, depois alfabético
    return items.sort((a, b) => {
      if (a.folder && !b.folder) return -1;
      if (!a.folder && b.folder) return 1;
      if (a.lawsuits.length !== b.lawsuits.length) return b.lawsuits.length - a.lawsuits.length;
      return a.displayName.localeCompare(b.displayName, 'pt-BR');
    });
  }, [folders, clients, lawsuits, deadlines, financialEntries]);

  // Filtro da lista esquerda
  const filteredClients = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return unifiedClients.filter((item) => {
      if (listFilter === 'individual' && item.clientType !== 'individual') return false;
      if (listFilter === 'corporate' && item.clientType !== 'corporate') return false;
      if (listFilter === 'com_pasta' && !item.folder) return false;
      if (listFilter === 'com_processos' && item.lawsuits.length === 0) return false;

      if (q) {
        const procNumbers = item.lawsuits.map((l) => l.process_number).join(' ');
        const hay = `${item.displayName} ${item.baseProfile.cpfCnpj} ${item.baseProfile.email} ${item.baseProfile.phone} ${item.folder?.case_type || ''} ${procNumbers}`.toLowerCase();
        const matchText = hay.includes(q);
        const matchDigits =
          qDigits.length >= 3 &&
          `${item.baseProfile.cpfCnpj} ${item.baseProfile.phone} ${procNumbers}`
            .replace(/\D/g, '')
            .includes(qDigits);
        if (!matchText && !matchDigits) return false;
      }
      return true;
    });
  }, [unifiedClients, listFilter, searchTerm]);

  const selectedItem = useMemo(
    () =>
      unifiedClients.find((i) => i.key === selectedKey) ||
      filteredClients[0] ||
      unifiedClients[0] ||
      null,
    [unifiedClients, filteredClients, selectedKey]
  );

  const selectedFolder = selectedItem?.folder || null;

  const activeProfile: ClientFolderProfile | null = useMemo(() => {
    if (!selectedItem) return null;
    return profileDrafts[selectedItem.key] || selectedItem.baseProfile;
  }, [selectedItem, profileDrafts]);

  // KPIs globais
  const kpis = useMemo(() => {
    const totalClientes = unifiedClients.length;
    const totalPf = unifiedClients.filter((i) => i.clientType === 'individual').length;
    const totalPj = unifiedClients.filter((i) => i.clientType === 'corporate').length;
    const pastasAtivas = folders.length;
    const pastasCompletas = folders.filter(
      (f) => f.checklist.length > 0 && f.checklist.every((c) => c.checked)
    ).length;
    const mediaPct =
      folders.length > 0
        ? Math.round(
            folders.reduce((acc, f) => {
              const tot = f.checklist.length;
              const done = f.checklist.filter((c) => c.checked).length;
              return acc + (tot > 0 ? (done / tot) * 100 : 0);
            }, 0) / folders.length
          )
        : 0;
    const totalProcessos = lawsuits.length;
    const prazosAbertos = deadlines.filter((d) => d.status === 'PENDENTE').length;
    return {
      totalClientes,
      totalPf,
      totalPj,
      pastasAtivas,
      pastasCompletas,
      mediaPct,
      totalProcessos,
      prazosAbertos,
    };
  }, [unifiedClients, folders, lawsuits, deadlines]);

  const updateActiveProfileField = (patch: Partial<ClientFolderProfile>) => {
    if (!selectedItem || !activeProfile) return;
    const nextProfile: ClientFolderProfile = { ...activeProfile, ...patch };
    setProfileDrafts((prev) => ({ ...prev, [selectedItem.key]: nextProfile }));
  };

  const persistFolderUpdate = async (updated: ClientFolder) => {
    const withTimestamp = { ...updated, updated_at: new Date().toISOString() };
    const nextList = folders.map((f) => (f.id === updated.id ? withTimestamp : f));
    setFolders(nextList);

    if (storageMode === 'supabase') {
      const { error } = await supabase
        .from('client_folders')
        .update({
          client_name: withTimestamp.client_name,
          client_whatsapp: withTimestamp.client_whatsapp,
          case_type: withTimestamp.case_type,
          checklist: withTimestamp.checklist,
          files: withTimestamp.files,
          notes: withTimestamp.notes || '',
          updated_at: withTimestamp.updated_at,
        })
        .eq('id', withTimestamp.id);
      if (error) console.warn('Erro ao atualizar pasta no Supabase:', error.message);
    } else {
      saveLocal(nextList);
    }
  };

  // Garante a existência de uma pasta para o cliente selecionado (cria automaticamente se ainda não existir)
  const ensureFolderForItem = async (
    item: UnifiedClientItem,
    profileToSave: ClientFolderProfile,
    caseTypeOverride?: string
  ): Promise<ClientFolder | null> => {
    if (item.folder) return item.folder;

    const chosenCaseType =
      caseTypeOverride ||
      (profileToSave.clientType === 'corporate' ? 'Empresarial / Pessoa Jurídica' : activateCaseType || 'Cível Geral');
    const nowIso = new Date().toISOString();
    const payload = {
      client_name: profileToSave.fullName.trim() || item.displayName,
      client_whatsapp: profileToSave.phone.trim(),
      case_type: chosenCaseType,
      checklist: makeChecklist(chosenCaseType),
      files: [] as FolderFileItem[],
      notes: serializeFolderProfile({
        ...profileToSave,
        linkedClientId: item.client?.id || profileToSave.linkedClientId || '',
      }),
    };

    if (storageMode === 'supabase') {
      const { data, error } = await supabase
        .from('client_folders')
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      const created = data as ClientFolder;
      setFolders((prev) => [created, ...prev]);
      setSelectedKey(`folder:${created.id}`);
      return created;
    }

    const created: ClientFolder = {
      id: `folder-${Date.now()}`,
      ...payload,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const next = [created, ...folders];
    setFolders(next);
    saveLocal(next);
    setSelectedKey(`folder:${created.id}`);
    return created;
  };

  const handleActivateFolderForSelected = async (caseTypeChoice?: string) => {
    if (!selectedItem || !activeProfile) return;
    setActivatingFolder(true);
    try {
      await ensureFolderForItem(selectedItem, activeProfile, caseTypeChoice || activateCaseType);
    } catch (err: unknown) {
      alert('Erro ao ativar pasta: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setActivatingFolder(false);
    }
  };

  const handleSaveClientProfile = async (overrideProfile?: ClientFolderProfile) => {
    if (!selectedItem) return;
    const prof = overrideProfile || activeProfile;
    if (!prof) return;
    setSavingProfile(true);
    try {
      const linkedId = selectedItem.client?.id || prof.linkedClientId || '';
      const profToPersist: ClientFolderProfile = { ...prof, linkedClientId: linkedId };

      // 1. Cria ou atualiza a pasta em client_folders (garantindo foto, RG, estado civil, profissão, PJ etc.)
      if (selectedItem.folder) {
        const updatedFolder: ClientFolder = {
          ...selectedItem.folder,
          client_name: profToPersist.fullName.trim() || selectedItem.folder.client_name,
          client_whatsapp: profToPersist.phone.trim(),
          notes: serializeFolderProfile(profToPersist),
        };
        await persistFolderUpdate(updatedFolder);
      } else {
        await ensureFolderForItem(selectedItem, profToPersist);
      }

      // 2. Espelha em public.clients e public.users se o cliente existir no portal
      if (isSupabaseConfigured && selectedItem.client?.id) {
        const clientPatch: Record<string, string> = {
          client_type: profToPersist.clientType,
        };
        if (profToPersist.address.trim()) clientPatch.address = profToPersist.address.trim();
        if (profToPersist.cpfCnpj.trim()) {
          clientPatch.cpf_cnpj = profToPersist.cpfCnpj.trim().slice(0, 20);
        }
        await supabase.from('clients').update(clientPatch).eq('id', selectedItem.client.id);

        const linkedUserId = clientUserIdsRef.current.get(selectedItem.client.id);
        if (linkedUserId) {
          const userPatch: Record<string, string> = {};
          if (profToPersist.fullName.trim()) userPatch.full_name = profToPersist.fullName.trim();
          if (profToPersist.phone.trim()) userPatch.phone = profToPersist.phone.trim();
          if (profToPersist.email.trim() && !profToPersist.email.endsWith('.local')) {
            userPatch.email = profToPersist.email.trim();
          }
          if (Object.keys(userPatch).length > 0) {
            await supabase.from('users').update(userPatch).eq('id', linkedUserId);
          }
        }

        // Atualiza lista local de clients
        setClients((prev) =>
          prev.map((c) =>
            c.id === selectedItem.client?.id
              ? {
                  ...c,
                  client_name: profToPersist.fullName.trim() || c.client_name,
                  client_phone: profToPersist.phone.trim() || c.client_phone,
                  client_email: profToPersist.email.trim() || c.client_email,
                  cpf_cnpj: profToPersist.cpfCnpj.trim() || c.cpf_cnpj,
                  address: profToPersist.address.trim() || c.address,
                  client_type: profToPersist.clientType,
                }
              : c
          )
        );
      }

      setProfileDrafts((prev) => {
        const next = { ...prev };
        delete next[selectedItem.key];
        return next;
      });
      setSavedProfileFeedback(true);
      setTimeout(() => setSavedProfileFeedback(false), 2500);
    } catch (err: unknown) {
      alert('Erro ao salvar ficha: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarUpload = async (file: File | null) => {
    if (!file || !selectedItem || !activeProfile) return;
    try {
      const dataUrl = await compressClientAvatar(file);
      const nextProf: ClientFolderProfile = { ...activeProfile, avatarUrl: dataUrl };
      updateActiveProfileField({ avatarUrl: dataUrl });
      await handleSaveClientProfile(nextProf);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao carregar foto do cliente.');
    }
  };

  const handleCreateClientOrFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim()) return;
    setCreatingNew(true);

    try {
      let createdClientId = '';
      const cleanName = newClientName.trim();
      const cleanCpf = newClientCpfCnpj.trim();
      const cleanEmail = newClientEmail.trim();
      const cleanPhone = newClientWa.trim();
      const resolvedType: 'individual' | 'corporate' =
        newClientType === 'corporate' || detectIsCorporate(cleanName, cleanCpf, newClientType)
          ? 'corporate'
          : 'individual';

      // 1. Se marcado para cadastrar também no portal (e tiver e-mail + CPF/CNPJ), cria via /api/admin/create-client
      if (isSupabaseConfigured && newAlsoPortalAccount && cleanEmail && cleanCpf) {
        const res = await fetch('/api/admin/create-client', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            cpfCnpj: cleanCpf,
            clientType: resolvedType,
          }),
        });
        const resData = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(resData.error || 'Erro ao criar cadastro do cliente no portal.');
        }

        // Recarrega o registro recém-criado em public.clients
        const { data: freshClients } = await supabase
          .from('clients')
          .select(
            'id, user_id, cpf_cnpj, address, client_type, created_at, users(id, full_name, email, phone, lgpd_consent)'
          )
          .order('created_at', { ascending: false });
        if (freshClients) {
          const uidMap = new Map<string, string>();
          const mapped: ClienteCadastrado[] = freshClients.map((c: Record<string, unknown>) => {
            const rawU = c.users as
              | { id?: string; full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }
              | { id?: string; full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }[]
              | null;
            const u = Array.isArray(rawU) ? rawU[0] : rawU;
            const cid = String(c.id);
            const uid = u?.id ? String(u.id) : c.user_id ? String(c.user_id) : '';
            if (uid) uidMap.set(cid, uid);
            return {
              id: cid,
              client_name: u?.full_name || 'Cliente',
              client_email: u?.email || '',
              client_phone: u?.phone || '',
              cpf_cnpj: String(c.cpf_cnpj || ''),
              address: c.address ? String(c.address) : '',
              client_type: (c.client_type === 'corporate' ? 'corporate' : 'individual') as
                | 'individual'
                | 'corporate',
              lgpd_consent: !!u?.lgpd_consent,
              created_at: String(c.created_at || ''),
            };
          });
          clientUserIdsRef.current = uidMap;
          setClients(mapped);
          const foundNew = mapped.find(
            (c) => normalizeClientName(c.client_name) === normalizeClientName(cleanName)
          );
          if (foundNew) createdClientId = foundNew.id;
        }
      }

      // 2. Cria a Pasta com checklist automático
      const nowIso = new Date().toISOString();
      const initialNotes = serializeFolderProfile({
        clientType: resolvedType,
        fullName: cleanName,
        rg: '',
        cpfCnpj: cleanCpf,
        nationality: 'brasileiro(a)',
        maritalStatus: 'casado(a)',
        profession: '',
        email: cleanEmail,
        phone: cleanPhone,
        address: '',
        opposingParty: '',
        avatarUrl: '',
        legalRepName: '',
        legalRepRole: 'sócio(a) administrador(a)',
        legalRepCpf: '',
        legalRepRg: '',
        stateRegistration: '',
        linkedClientId: createdClientId,
        freeNotes: '',
      });

      const payload = {
        client_name: cleanName,
        client_whatsapp: cleanPhone,
        case_type: newCaseType,
        checklist: makeChecklist(newCaseType),
        files: [] as FolderFileItem[],
        notes: initialNotes,
      };

      if (storageMode === 'supabase') {
        const { data, error } = await supabase
          .from('client_folders')
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        const created = data as ClientFolder;
        setFolders((prev) => [created, ...prev]);
        setSelectedKey(`folder:${created.id}`);
      } else {
        const created: ClientFolder = {
          id: `folder-${Date.now()}`,
          ...payload,
          created_at: nowIso,
          updated_at: nowIso,
        };
        const next = [created, ...folders];
        setFolders(next);
        saveLocal(next);
        setSelectedKey(`folder:${created.id}`);
      }

      setNewClientType('individual');
      setNewClientName('');
      setNewClientCpfCnpj('');
      setNewClientEmail('');
      setNewClientWa('');
      setShowNewModal(false);
      setDetailTab('ficha');
    } catch (err: unknown) {
      alert('Erro ao cadastrar cliente/pasta: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setCreatingNew(false);
    }
  };

  const deleteFolderOnly = async (folder: ClientFolder) => {
    if (storageMode === 'supabase') {
      const { data: deletedRows, error } = await supabase
        .from('client_folders')
        .delete()
        .eq('id', folder.id)
        .select('id');

      if (error) throw error;

      if (!deletedRows || deletedRows.length === 0) {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        const res = await fetch(`/api/client-folders/${encodeURIComponent(folder.id)}`, {
          method: 'DELETE',
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
        });
        const resData = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(resData.error || 'Sem permissão para excluir a pasta no banco.');
        }
      }
    }

    const next = folders.filter((f) => f.id !== folder.id);
    setFolders(next);
    try {
      const rawLocal = localStorage.getItem(STORAGE_KEY);
      if (rawLocal) {
        const parsedLocal = JSON.parse(rawLocal) as ClientFolder[];
        saveLocal(parsedLocal.filter((f) => f.id !== folder.id));
      } else if (storageMode === 'local') {
        saveLocal(next);
      }
    } catch {
      if (storageMode === 'local') saveLocal(next);
    }
  };

  const handleDeleteUnifiedItem = async (
    item: UnifiedClientItem,
    mode: 'folder_only' | 'full_client' = 'full_client'
  ) => {
    if (mode === 'folder_only' && item.folder) {
      const ok = confirm(
        `Deseja excluir apenas a pasta/checklist de "${item.displayName}"?\n\nO cadastro do cliente no portal e seus processos permanecerão intactos.`
      );
      if (!ok) return;
      setDeletingKey(item.key);
      try {
        await deleteFolderOnly(item.folder);
        if (item.client) {
          setSelectedKey(`client:${item.client.id}`);
        } else {
          setSelectedKey(null);
        }
      } catch (err: unknown) {
        alert('Erro ao excluir pasta: ' + (err instanceof Error ? err.message : String(err)));
      } finally {
        setDeletingKey(null);
      }
      return;
    }

    // Exclusão completa (pasta e/ou cadastro do cliente)
    const msg = item.client
      ? `Deseja excluir permanentemente o cliente "${item.displayName}"${item.folder ? ' e sua pasta de documentos' : ''}?\n\nAtenção: clientes com processos vinculados precisam ter os processos desvinculados antes.`
      : `Deseja excluir permanentemente a pasta de "${item.displayName}"?`;

    if (!confirm(msg)) return;
    setDeletingKey(item.key);

    try {
      if (item.client && isSupabaseConfigured) {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        const qs = item.folder ? `?folderId=${encodeURIComponent(item.folder.id)}` : '';
        const res = await fetch(
          `/api/admin/delete-client/${encodeURIComponent(item.client.id)}${qs}`,
          {
            method: 'DELETE',
            headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
          }
        );
        const resData = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(resData.error || 'Erro ao excluir cadastro do cliente.');
        }

        setClients((prev) => prev.filter((c) => c.id !== item.client?.id));
        if (item.folder) {
          const nextFolders = folders.filter((f) => f.id !== item.folder?.id);
          setFolders(nextFolders);
          saveLocal(nextFolders);
        }
      } else if (item.folder) {
        await deleteFolderOnly(item.folder);
      }

      setProfileDrafts((prev) => {
        if (!prev[item.key]) return prev;
        const copy = { ...prev };
        delete copy[item.key];
        return copy;
      });
      if (selectedKey === item.key) setSelectedKey(null);
    } catch (err: unknown) {
      alert('Erro ao excluir: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setDeletingKey(null);
    }
  };

  const handleChangeCaseType = (nextType: string) => {
    if (!selectedFolder) {
      setActivateCaseType(nextType);
      return;
    }
    if (
      selectedFolder.checklist.some((c) => c.checked) &&
      !confirm(
        'Trocar o tipo de caso vai substituir o checklist atual pelos documentos padrão do novo tipo. Continuar?'
      )
    ) {
      return;
    }
    persistFolderUpdate({
      ...selectedFolder,
      case_type: nextType,
      checklist: makeChecklist(nextType),
    });
  };

  const handleToggleChecklist = (itemId: string) => {
    if (!selectedFolder) return;
    const nextChecklist = selectedFolder.checklist.map((item) =>
      item.id === itemId ? { ...item, checked: !item.checked } : item
    );
    persistFolderUpdate({ ...selectedFolder, checklist: nextChecklist });
  };

  const handleAddChecklistItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolder || !newItemLabel.trim()) return;
    const nextItem: FolderChecklistItem = {
      id: `chk-custom-${selectedFolder.checklist.length + 1}-${newItemLabel.trim().slice(0, 8).toLowerCase().replace(/\W+/g, '')}`,
      label: newItemLabel.trim(),
      required: true,
      checked: false,
    };
    persistFolderUpdate({
      ...selectedFolder,
      checklist: [...selectedFolder.checklist, nextItem],
    });
    setNewItemLabel('');
  };

  const handleFilesAdded = async (fileList: FileList | File[] | null) => {
    const incoming = fileList ? Array.from(fileList) : [];
    if (!selectedItem || !activeProfile || incoming.length === 0) return;

    let targetFolder = selectedFolder;
    if (!targetFolder) {
      try {
        targetFolder = await ensureFolderForItem(selectedItem, activeProfile);
      } catch (err: unknown) {
        alert('Erro ao criar pasta para anexar arquivos: ' + (err instanceof Error ? err.message : String(err)));
        return;
      }
    }
    if (!targetFolder) return;

    const updatedChecklist = [...targetFolder.checklist];
    const newFiles: FolderFileItem[] = [];
    const shouldUploadDrive = Boolean(driveStatus?.connected && driveStatus.autoSyncClientFolders);

    let authToken: string | null = null;
    if (shouldUploadDrive) {
      setUploadingToDrive(true);
      const { data } = await supabase.auth.getSession();
      authToken = data.session?.access_token || null;
    }

    try {
      for (let idx = 0; idx < incoming.length; idx++) {
        const file = incoming[idx];
        const guessed = guessChecklistItem(file.name, updatedChecklist);
        const fileId = `f-${Date.now()}-${idx}`;
        fileBlobsRef.current.set(fileId, file);

        let checklistItemId: string | null = null;
        let docLabel = 'Documento';

        if (guessed) {
          checklistItemId = guessed.id;
          docLabel = guessed.label;
          const cIdx = updatedChecklist.findIndex((c) => c.id === guessed.id);
          if (cIdx >= 0) updatedChecklist[cIdx] = { ...updatedChecklist[cIdx], checked: true };
        }

        const seq = targetFolder.files.length + idx + 1;
        const standardName = computeStandardName(seq, docLabel, targetFolder.client_name, file.name);

        let driveMeta: Partial<FolderFileItem> = { storageProvider: 'local' };
        if (shouldUploadDrive && authToken) {
          try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('scope', 'client_folder');
            fd.append('folderName', targetFolder.client_name);
            fd.append('standardFileName', standardName);
            const upRes = await fetch('/api/connectors/google/drive/upload', {
              method: 'POST',
              headers: { Authorization: `Bearer ${authToken}` },
              body: fd,
            });
            const upJson = await upRes.json();
            if (upRes.ok && upJson?.success && upJson.webViewLink) {
              driveMeta = {
                driveFileId: upJson.fileId,
                driveWebViewLink: upJson.webViewLink,
                driveFolderUrl: upJson.folderUrl,
                storageProvider: 'google_drive',
              };
            }
          } catch {
            // mantém fallback local sem perder o registro
          }
        }

        // Fallback para Supabase Storage quando o Google Drive não está conectado,
        // garantindo download permanente na Pasta e na Área do Cliente
        if (!driveMeta.driveWebViewLink && isSupabaseConfigured) {
          try {
            const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
            const storagePath = `pastas-clientes/${targetFolder.id}/${Date.now()}_${idx}_${safeName}`;
            const { error: sbUpErr } = await supabase.storage
              .from('process-documents')
              .upload(storagePath, file, { upsert: false });
            if (!sbUpErr) {
              const { data: pubData } = supabase.storage
                .from('process-documents')
                .getPublicUrl(storagePath);
              if (pubData?.publicUrl) {
                driveMeta = {
                  ...driveMeta,
                  driveWebViewLink: pubData.publicUrl,
                };
              }
            }
          } catch {
            // mantém fallback local
          }
        }

        newFiles.push({
          id: fileId,
          originalName: file.name,
          standardName,
          sizeKb: Math.max(1, Math.round(file.size / 1024)),
          checklistItemId,
          uploadedAt: new Date().toISOString(),
          clientVisible: true,
          ...driveMeta,
        });
      }
    } finally {
      setUploadingToDrive(false);
    }

    await persistFolderUpdate({
      ...targetFolder,
      checklist: updatedChecklist,
      files: [...targetFolder.files, ...newFiles],
    });
    setDetailTab('pasta');
  };

  const handleMapFileToChecklist = (fileId: string, checklistItemId: string) => {
    if (!selectedFolder) return;
    const item = selectedFolder.checklist.find((c) => c.id === checklistItemId) || null;

    const nextFiles = selectedFolder.files.map((f, idx) => {
      if (f.id !== fileId) return f;
      return {
        ...f,
        checklistItemId: item ? item.id : null,
        standardName: computeStandardName(
          idx + 1,
          item ? item.label : 'Documento',
          selectedFolder.client_name,
          f.originalName
        ),
      };
    });

    const nextChecklist = selectedFolder.checklist.map((c) =>
      item && c.id === item.id ? { ...c, checked: true } : c
    );

    persistFolderUpdate({
      ...selectedFolder,
      checklist: nextChecklist,
      files: nextFiles,
    });
  };

  const handleRemoveFile = (fileId: string) => {
    if (!selectedFolder) return;
    fileBlobsRef.current.delete(fileId);
    const nextFiles = selectedFolder.files.filter((f) => f.id !== fileId);
    persistFolderUpdate({ ...selectedFolder, files: nextFiles });
  };

  const handleToggleFileClientVisibility = (fileId: string) => {
    if (!selectedFolder) return;
    const nextFiles = selectedFolder.files.map((f) =>
      f.id === fileId ? { ...f, clientVisible: f.clientVisible === false ? true : false } : f
    );
    persistFolderUpdate({ ...selectedFolder, files: nextFiles });
  };

  const handleDownloadRenamed = (fileItem: FolderFileItem) => {
    if (fileItem.driveWebViewLink) {
      window.open(fileItem.driveWebViewLink, '_blank', 'noopener,noreferrer');
      return;
    }
    const blob = fileBlobsRef.current.get(fileItem.id);
    if (!blob) {
      alert(
        'Este arquivo foi registrado em uma sessão anterior sem Google Drive conectado. Conecte o Google Drive em Configurações → Conectores para manter todos os anexos na nuvem permanente (2 TB), ou anexe novamente para baixar agora.'
      );
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileItem.standardName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const missingItems = useMemo(() => {
    if (!selectedFolder) return [];
    return selectedFolder.checklist.filter((c) => !c.checked);
  }, [selectedFolder]);

  const folderSavedCalculations = useMemo(() => {
    void calcRefreshTick;
    if (!selectedFolder) return [];
    return extractCalculationsFromFolder(selectedFolder);
  }, [selectedFolder, calcRefreshTick]);

  const folderDocumentFiles = useMemo(() => {
    if (!selectedFolder) return [];
    return (selectedFolder.files || []).filter(
      (f) => !f.kind || f.kind === 'document' || f.kind === 'nfse_invoice'
    );
  }, [selectedFolder]);

  const clientIssuedNfses = useMemo(() => {
    const map = new Map<
      string,
      { nfse: IssuedNfseRecord; inFolder: boolean; fileId?: string }
    >();

    if (selectedFolder) {
      for (const f of selectedFolder.files || []) {
        if (f.kind === 'nfse_invoice' && f.nfseSnapshot) {
          const snap = f.nfseSnapshot as unknown as IssuedNfseRecord;
          if (snap?.chaveAcesso) {
            map.set(snap.chaveAcesso, { nfse: snap, inFolder: true, fileId: f.id });
          }
        }
      }
    }

    if (selectedItem) {
      for (const fe of selectedItem.financials || []) {
        const { nfse } = parseEntryNfse(fe.notes);
        if (nfse && nfse.chaveAcesso && !map.has(nfse.chaveAcesso)) {
          map.set(nfse.chaveAcesso, { nfse, inFolder: false });
        }
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      String(b.nfse.issuedAt || '').localeCompare(String(a.nfse.issuedAt || ''))
    );
  }, [selectedFolder, selectedItem]);

  const handleArchiveNfseToFolder = async (nfse: IssuedNfseRecord) => {
    if (!selectedFolder) return;
    const compParts = nfse.competenceDate.match(/^(\d{4})-(\d{2})/);
    const compLabel = compParts ? `${compParts[2]}/${compParts[1]}` : nfse.competenceDate;
    const moneyLabel = formatMoneyBRL(nfse.amount);
    const nowIso = new Date().toISOString();
    const itemId = `nfse-${nfse.chaveAcesso.slice(-16)}`;
    const newItem: FolderFileItem = {
      id: itemId,
      kind: 'nfse_invoice',
      checklistItemId: null,
      docTag: 'Nota Fiscal (NFS-e)',
      originalName: `NFSe_${nfse.numeroNfse}_${nfse.competenceDate}.pdf`,
      standardName: `NFS-e nº ${nfse.numeroNfse} (${compLabel}) — ${moneyLabel}`,
      sizeKb: 12,
      uploadedAt: nowIso,
      driveWebViewLink: nfse.drivePdfUrl || nfse.driveXmlUrl,
      driveFolderUrl: nfse.driveFolderUrl,
      storageProvider: nfse.drivePdfUrl ? 'google_drive' : 'local',
      clientVisible: true,
      nfseSnapshot: nfse as unknown as Record<string, unknown>,
    };
    const existingFiles = selectedFolder.files || [];
    if (existingFiles.some((f) => f.id === itemId)) return;
    await persistFolderUpdate({
      ...selectedFolder,
      files: [newItem, ...existingFiles],
      updated_at: nowIso,
    });
  };

  const preLawsuitsBadgeCount = useMemo(() => {
    if (!selectedFolder) return 0;
    return (selectedFolder.files || []).filter(
      (f) => f.kind === 'pre_lawsuit_case' && f.preLawsuitData?.status !== 'DISTRIBUIDO'
    ).length;
  }, [selectedFolder]);

  const contractsTabBadgeCount = useMemo(() => {
    if (!selectedFolder) return 0;
    return (selectedFolder.files || []).filter(
      (f) =>
        f.kind === 'contract_advisory' ||
        (f.kind === 'contract_deadline' && f.contractStatus !== 'CONCLUIDO')
    ).length;
  }, [selectedFolder]);

  const effectiveFileLawsuitFilter = useMemo(() => {
    if (
      fileLawsuitFilter === 'all' ||
      fileLawsuitFilter === 'general' ||
      fileLawsuitFilter === 'nfse'
    ) {
      return fileLawsuitFilter;
    }
    const belongsToCurrent = selectedItem?.lawsuits.some(
      (ls) => ls.id === fileLawsuitFilter || ls.process_number === fileLawsuitFilter
    );
    return belongsToCurrent ? fileLawsuitFilter : 'all';
  }, [fileLawsuitFilter, selectedItem]);

  const filteredFolderDocumentFiles = useMemo(() => {
    if (effectiveFileLawsuitFilter === 'all') return folderDocumentFiles;
    if (effectiveFileLawsuitFilter === 'nfse') {
      return folderDocumentFiles.filter((f) => f.kind === 'nfse_invoice');
    }
    if (effectiveFileLawsuitFilter === 'general') {
      return folderDocumentFiles.filter(
        (f) => f.kind !== 'nfse_invoice' && !f.lawsuitId && !f.lawsuitNumber
      );
    }
    return folderDocumentFiles.filter(
      (f) => f.lawsuitId === effectiveFileLawsuitFilter || f.lawsuitNumber === effectiveFileLawsuitFilter
    );
  }, [folderDocumentFiles, effectiveFileLawsuitFilter]);

  const handleSyncFolderFromProcessGed = (updatedFolder: ClientFolder) => {
    setFolders((prev) => {
      const exists = prev.some((f) => f.id === updatedFolder.id);
      return exists
        ? prev.map((f) => (f.id === updatedFolder.id ? updatedFolder : f))
        : [updatedFolder, ...prev];
    });
  };

  const handlePreviewSavedCalc = (calc: SavedTrabalhistaCalculation) => {
    const res = calculateTrabalhistaLiquidation(calc.form);
    const html = buildPjeCalcPrintableHtml(calc.form, res, calc.auditLog);
    setPjePreviewHtml(html);
  };

  const handlePrintPreviewHtml = (html: string) => {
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

  const handleReopenCalculation = (calc: SavedTrabalhistaCalculation) => {
    setPendingCalculationToOpen(calc);
    router.push('/dashboard/advogado/calculadora');
  };

  const handleDeleteFolderCalc = async (calc: SavedTrabalhistaCalculation) => {
    if (!selectedFolder) return;
    await deleteSavedCalculation(calc.id, selectedFolder.id);
    const nextFiles = (selectedFolder.files || []).filter((f) => f.id !== `clt-calc-${calc.id}`);
    setFolders((prev) =>
      prev.map((f) => (f.id === selectedFolder.id ? { ...f, files: nextFiles } : f))
    );
    setCalcRefreshTick((t) => t + 1);
  };

  const whatsAppMessage = useMemo(() => {
    if (!selectedFolder) return '';
    const firstName = selectedFolder.client_name.split(' ')[0] || 'Cliente';
    if (missingItems.length === 0) {
      return `Olá, ${firstName}! Tudo bem? Confirmamos que recebemos toda a documentação do seu caso (${selectedFolder.case_type}) aqui no escritório Torres & Silva Advogados. Já estamos seguindo com a preparação da ação!`;
    }
    const listText = missingItems.map((m) => `• ${m.label}`).join('\n');
    return `Olá, ${firstName}! Tudo bem? Já recebemos parte dos seus documentos, obrigado(a)!\n\nPara seguirmos com o seu caso (${selectedFolder.case_type}) aqui na Torres & Silva Advogados, ainda falta:\n${listText}\n\nPode nos enviar foto legível ou PDF por aqui mesmo.`;
  }, [selectedFolder, missingItems]);

  const handleCopyCnj = (cnj: string) => {
    if (!cnj) return;
    navigator.clipboard?.writeText(cnj).catch(() => {});
    setCopiedCnj(cnj);
    setTimeout(() => setCopiedCnj((prev) => (prev === cnj ? null : prev)), 1800);
  };

  const selectedContractHref = selectedFolder
    ? `/dashboard/advogado/documentos?folderId=${encodeURIComponent(selectedFolder.id)}`
    : selectedItem?.client
      ? `/dashboard/advogado/documentos?clientId=${encodeURIComponent(selectedItem.client.id)}`
      : '/dashboard/advogado/documentos';

  const selectedWhatsappDirectUrl = activeProfile?.phone
    ? formatWhatsAppUrl(activeProfile.phone, `Olá, ${(activeProfile.fullName || 'Cliente').split(' ')[0]}! Aqui é do escritório Torres & Silva Advogados.`)
    : null;

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho Unificado */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Clientes &amp; Pastas
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setShowNewModal(true)}
          className="inline-flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-sm px-4 py-2.5 rounded-xl shadow-md cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>Novo Cliente / Pasta</span>
        </button>
      </div>

      {storageMode === 'local' && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Modo local ativo para pastas:</strong> execute{' '}
            <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">
              src/lib/fase2_schema.sql
            </code>{' '}
            no Supabase para sincronizar as pastas na nuvem.
          </div>
        </div>
      )}

      {/* 4 KPIs Clicáveis */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setListFilter('all')}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border shadow-sm transition-all cursor-pointer hover:shadow-md ${
            listFilter === 'all'
              ? 'border-[#b8975a] ring-1 ring-[#b8975a]/40'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Base de Clientes
          </span>
          <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : kpis.totalClientes}
          </span>
          <span className="text-xs text-slate-400">
            {kpis.totalPf} PF • {kpis.totalPj} PJ
          </span>
        </button>

        <button
          type="button"
          onClick={() => setListFilter((prev) => (prev === 'com_pasta' ? 'all' : 'com_pasta'))}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border shadow-sm transition-all cursor-pointer hover:shadow-md ${
            listFilter === 'com_pasta'
              ? 'border-emerald-500 ring-1 ring-emerald-500/40'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Pastas Ativas
          </span>
          <span className="block text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {loading ? '...' : kpis.pastasAtivas}
          </span>
          <span className="text-xs text-slate-400">
            {kpis.pastasCompletas} completa(s) • média {kpis.mediaPct}%
          </span>
        </button>

        <button
          type="button"
          onClick={() => setListFilter((prev) => (prev === 'com_processos' ? 'all' : 'com_processos'))}
          className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border shadow-sm transition-all cursor-pointer hover:shadow-md ${
            listFilter === 'com_processos'
              ? 'border-indigo-500 ring-1 ring-indigo-500/40'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Processos na Carteira
          </span>
          <span className="block text-3xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">
            {loading ? '...' : kpis.totalProcessos}
          </span>
          <span className="text-xs text-slate-400">clique p/ filtrar clientes com ação</span>
        </button>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Prazos em Aberto
          </span>
          <span className="block text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {loading ? '...' : kpis.prazosAbertos}
          </span>
          <span className="text-xs text-slate-400">vinculados à agenda do escritório</span>
        </div>
      </div>

      {/* Área Principal: Diretório Unificado (esquerda) + Dossiê 360º (direita) */}
      {loading ? (
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-slate-200 dark:border-slate-800 p-12 text-center text-sm text-slate-500">
          Carregando clientes, pastas, processos e prazos...
        </div>
      ) : unifiedClients.length === 0 ? (
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center space-y-3">
          <Users className="h-10 w-10 text-[#b8975a] mx-auto" />
          <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white">
            Nenhum cliente ou pasta cadastrado ainda
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Cadastre o primeiro cliente para gerar automaticamente a ficha completa, pasta de documentos e integração com contratos e processos.
          </p>
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Cadastrar primeiro cliente</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Painel Esquerdo: Lista Unificada de Clientes & Pastas */}
          <div className="xl:col-span-4 bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Users className="h-4 w-4 text-[#b8975a]" />
                <span>Clientes &amp; Pastas</span>
              </h2>
              <span className="text-[11px] font-semibold text-slate-400">
                {filteredClients.length} de {unifiedClients.length}
              </span>
            </div>

            {/* Busca */}
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar nome, CPF/CNPJ, WhatsApp, processo..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            {/* Filtros Rápidos */}
            <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
              {(
                [
                  { id: 'all', label: `Todos (${unifiedClients.length})` },
                  { id: 'individual', label: `PF (${kpis.totalPf})` },
                  { id: 'corporate', label: `PJ (${kpis.totalPj})` },
                  { id: 'com_pasta', label: `Com Pasta (${kpis.pastasAtivas})` },
                  { id: 'com_processos', label: 'Com Processos' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setListFilter(f.id)}
                  className={`px-2 py-1 rounded-lg border cursor-pointer transition-colors ${
                    listFilter === f.id
                      ? 'bg-[#b8975a] text-[#111111] border-[#b8975a]'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Lista Rolável */}
            <div className="space-y-2 max-h-[620px] overflow-y-auto pr-1">
              {filteredClients.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  Nenhum cliente encontrado para esta busca.
                </p>
              ) : (
                filteredClients.map((item) => {
                  const active = selectedItem?.key === item.key;
                  const isPj = item.clientType === 'corporate';
                  const profStats = countFilledProfileFields(item.baseProfile);
                  const initials = item.displayName
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join('')
                    .toUpperCase();

                  return (
                    <div
                      key={item.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedKey(item.key)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedKey(item.key);
                        }
                      }}
                      className={`group w-full text-left p-3 rounded-xl border transition-all cursor-pointer space-y-2 ${
                        active
                          ? 'border-[#b8975a] bg-[#b8975a]/10 shadow-xs'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        {item.baseProfile.avatarUrl ? (
                          <img
                            src={item.baseProfile.avatarUrl}
                            alt={item.displayName}
                            className="h-9 w-9 rounded-full object-cover border border-[#b8975a]/40 shrink-0"
                          />
                        ) : (
                          <div className="h-9 w-9 rounded-full bg-[#111111] text-[#e2c690] border border-[#b8975a]/30 flex items-center justify-center text-[11px] font-bold shrink-0">
                            {isPj ? <Building2 className="h-4 w-4" /> : initials || 'CL'}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                              {item.displayName}
                            </span>
                            <span
                              className={`shrink-0 text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded ${
                                isPj
                                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30'
                                  : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {isPj ? 'PJ' : 'PF'}
                            </span>
                          </div>
                          <span className="block text-[11px] text-slate-500 truncate">
                            {item.baseProfile.cpfCnpj || 'CPF/CNPJ pendente'} • Ficha {profStats.filled}/{profStats.total}
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={deletingKey === item.key}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteUnifiedItem(item, 'full_client');
                          }}
                          title={`Excluir ${item.displayName}`}
                          aria-label={`Excluir ${item.displayName}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-500/10 opacity-60 group-hover:opacity-100 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Barra de status / chips */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-semibold">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.folder ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                              <FolderCheck className="h-3 w-3" />
                              Pasta {item.folderPct}%
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                              Só cadastro
                            </span>
                          )}
                          {item.lawsuits.length > 0 && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300">
                              <Scale className="h-3 w-3" />
                              {item.lawsuits.length} proc.
                            </span>
                          )}
                          {item.pendingDeadlinesCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                              <Clock className="h-3 w-3" />
                              {item.pendingDeadlinesCount} prazo(s)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Painel Direito: Dossiê 360º do Cliente Selecionado */}
          {selectedItem && activeProfile && (
            <div className="xl:col-span-8 space-y-4">
              {/* Cabeçalho Fixo do Cliente */}
              <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                <div className="p-4 sm:p-5 bg-slate-50/70 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {/* Foto de Perfil */}
                    <div className="relative shrink-0">
                      {activeProfile.avatarUrl ? (
                        <img
                          src={activeProfile.avatarUrl}
                          alt={activeProfile.fullName}
                          className="h-16 w-16 rounded-full object-cover border-2 border-[#b8975a] shadow-sm"
                        />
                      ) : (
                        <div className="h-16 w-16 rounded-full bg-[#111111] text-[#e2c690] border-2 border-[#b8975a]/50 flex items-center justify-center shadow-sm">
                          {activeProfile.clientType === 'corporate' ? (
                            <Building2 className="h-7 w-7" />
                          ) : (
                            <UserRound className="h-7 w-7" />
                          )}
                        </div>
                      )}
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          handleAvatarUpload(e.target.files?.[0] || null);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => avatarInputRef.current?.click()}
                        title={
                          activeProfile.clientType === 'corporate'
                            ? 'Enviar logotipo da empresa'
                            : 'Enviar foto de perfil do cliente'
                        }
                        className="absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] border-2 border-white dark:border-[#1a1a1a] flex items-center justify-center shadow-md cursor-pointer transition-colors"
                      >
                        <Camera className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="text-base sm:text-lg font-serif font-bold text-slate-900 dark:text-white truncate">
                          {activeProfile.fullName || selectedItem.displayName}
                        </h2>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            activeProfile.clientType === 'corporate'
                              ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                              : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {activeProfile.clientType === 'corporate' ? 'PJ' : 'PF'}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30">
                          Ficha {countFilledProfileFields(activeProfile).filled}/{countFilledProfileFields(activeProfile).total}
                        </span>
                        {selectedItem.client && (
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              selectedItem.client.lgpd_consent
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                                : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {selectedItem.client.lgpd_consent ? (
                              <>
                                <ShieldCheck className="h-3 w-3" /> LGPD OK
                              </>
                            ) : (
                              <>
                                <ShieldAlert className="h-3 w-3" /> LGPD Pendente
                              </>
                            )}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate">
                        {activeProfile.cpfCnpj ? `Doc.: ${activeProfile.cpfCnpj}` : 'CPF/CNPJ não preenchido'}
                        {activeProfile.phone ? ` • ${activeProfile.phone}` : ''}
                        {activeProfile.email ? ` • ${activeProfile.email}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Ações Rápidas */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedWhatsappDirectUrl && (
                      <a
                        href={selectedWhatsappDirectUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowPortalAccessModal(true)}
                      title="Liberar ou gerenciar login deste cliente na Área do Cliente"
                      className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/45 shadow-xs transition-all cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Acesso Portal</span>
                    </button>

                    <Link
                      href={selectedContractHref}
                      className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-xs transition-all"
                    >
                      <FileSignature className="h-3.5 w-3.5" />
                      <span>Contrato / Proc.</span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/30 cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Anexar</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
                        e.target.value = '';
                        if (selectedFiles.length > 0) {
                          void handleFilesAdded(selectedFiles);
                        }
                      }}
                    />

                    {selectedItem.folder && selectedItem.client && (
                      <button
                        type="button"
                        disabled={deletingKey === selectedItem.key}
                        onClick={() => handleDeleteUnifiedItem(selectedItem, 'folder_only')}
                        title="Excluir apenas a pasta/checklist (mantém cadastro do cliente)"
                        className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-600 hover:border-red-300 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Limpar Pasta</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={deletingKey === selectedItem.key}
                      onClick={() => handleDeleteUnifiedItem(selectedItem, 'full_client')}
                      title={selectedItem.client ? 'Excluir cliente' : 'Excluir pasta'}
                      className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 hover:border-red-300 dark:hover:border-red-800 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{deletingKey === selectedItem.key ? 'Excluindo...' : 'Excluir'}</span>
                    </button>
                  </div>
                </div>

                {/* Navegação Interna 360º (6 Sub-Abas) */}
                <div className="px-4 sm:px-5 pt-2.5 flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1a1a1a]">
                  {(
                    [
                      { id: 'ficha', label: 'Ficha Cadastral', icon: UserRound, badge: null },
                      {
                        id: 'processos',
                        label: 'Processos & Prazos',
                        icon: Scale,
                        badge: selectedItem.lawsuits.length + selectedItem.pendingDeadlinesCount,
                      },
                      {
                        id: 'a_distribuir',
                        label: 'Processos a Distribuir',
                        icon: FolderPlus,
                        badge: preLawsuitsBadgeCount,
                      },
                      {
                        id: 'contratos',
                        label: 'Contratos & Prazos',
                        icon: FileSignature,
                        badge: contractsTabBadgeCount,
                      },
                      {
                        id: 'pasta',
                        label: 'Pasta do Cliente',
                        icon: FolderCheck,
                        badge: selectedItem.folder ? `${selectedItem.folderPct}%` : 'Inativa',
                      },
                      {
                        id: 'financeiro',
                        label: 'Cálculos & Honorários',
                        icon: Wallet,
                        badge: folderSavedCalculations.length + selectedItem.financials.length,
                      },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    const isAct = detailTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDetailTab(t.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer -mb-px ${
                          isAct
                            ? 'border-[#b8975a] text-slate-900 dark:text-white'
                            : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 text-[#b8975a]" />
                        <span>{t.label}</span>
                        {t.badge !== null && t.badge !== 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {t.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* SUB-ABA 1: FICHA CADASTRAL COMPLETA (PF / PJ) */}
                {detailTab === 'ficha' && (
                  <div className="p-4 sm:p-5 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="inline-flex bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-bold">
                        <button
                          type="button"
                          onClick={() => updateActiveProfileField({ clientType: 'individual' })}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                            activeProfile.clientType === 'individual'
                              ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <UserRound className="h-3.5 w-3.5" />
                          <span>Pessoa Física (PF)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => updateActiveProfileField({ clientType: 'corporate' })}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                            activeProfile.clientType === 'corporate'
                              ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <Building2 className="h-3.5 w-3.5" />
                          <span>Pessoa Jurídica (PJ)</span>
                        </button>
                      </div>

                      <span className="text-[11px] text-slate-400">
                        Dados salvos aqui preenchem automaticamente <strong>Contrato, Procuração e Hipossuficiência</strong>.
                      </span>
                    </div>

                    {activeProfile.clientType === 'corporate' ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Razão Social / Nome Empresarial *
                            </label>
                            <input
                              type="text"
                              value={activeProfile.fullName}
                              onChange={(e) => updateActiveProfileField({ fullName: e.target.value })}
                              placeholder="Ex: Costa & Fonseca Serviços Ltda."
                              className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              CNPJ *
                            </label>
                            <input
                              type="text"
                              value={activeProfile.cpfCnpj}
                              onChange={(e) => updateActiveProfileField({ cpfCnpj: e.target.value })}
                              placeholder="00.000.000/0001-00"
                              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Inscrição Estadual / Registro (opc.)
                            </label>
                            <input
                              type="text"
                              value={activeProfile.stateRegistration}
                              onChange={(e) => updateActiveProfileField({ stateRegistration: e.target.value })}
                              placeholder="Ex: Isento ou nº IE / NIRE"
                              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200/70 dark:border-indigo-900/40 space-y-2.5">
                          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
                            Representante Legal / Sócio Administrador (quem assina Contrato e Procuração)
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Nome do Representante *
                              </label>
                              <input
                                type="text"
                                value={activeProfile.legalRepName}
                                onChange={(e) => updateActiveProfileField({ legalRepName: e.target.value })}
                                placeholder="Nome completo do sócio"
                                className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Cargo / Qualificação
                              </label>
                              <input
                                type="text"
                                value={activeProfile.legalRepRole}
                                onChange={(e) => updateActiveProfileField({ legalRepRole: e.target.value })}
                                placeholder="sócio(a) administrador(a)"
                                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                CPF do Representante *
                              </label>
                              <input
                                type="text"
                                value={activeProfile.legalRepCpf}
                                onChange={(e) => updateActiveProfileField({ legalRepCpf: e.target.value })}
                                placeholder="000.000.000-00"
                                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                RG do Representante (opc.)
                              </label>
                              <input
                                type="text"
                                value={activeProfile.legalRepRg}
                                onChange={(e) => updateActiveProfileField({ legalRepRg: e.target.value })}
                                placeholder="00.000.000-0 SSP/SP"
                                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Contato / WhatsApp
                            </label>
                            <input
                              type="text"
                              value={activeProfile.phone}
                              onChange={(e) => updateActiveProfileField({ phone: e.target.value })}
                              placeholder="(11) 99999-9999"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              E-mail Corporativo
                            </label>
                            <input
                              type="email"
                              value={activeProfile.email}
                              onChange={(e) => updateActiveProfileField({ email: e.target.value })}
                              placeholder="contato@empresa.com.br"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Tipo de Caso (Checklist)
                            </label>
                            <select
                              value={selectedFolder?.case_type || activateCaseType}
                              onChange={(e) => handleChangeCaseType(e.target.value)}
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            >
                              {Object.keys(CASE_TEMPLATES).map((k) => (
                                <option key={k} value={k}>
                                  {k}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-2 lg:col-span-4">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Endereço Completo da Sede (Rua, nº, bairro, cidade/UF, CEP)
                            </label>
                            <input
                              type="text"
                              value={activeProfile.address}
                              onChange={(e) => updateActiveProfileField({ address: e.target.value })}
                              placeholder="Rua..., nº..., Bairro - Cidade/SP - CEP: 00000-000"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Nome Completo *
                            </label>
                            <input
                              type="text"
                              value={activeProfile.fullName}
                              onChange={(e) => updateActiveProfileField({ fullName: e.target.value })}
                              placeholder="Nome completo do cliente"
                              className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              CPF
                            </label>
                            <input
                              type="text"
                              value={activeProfile.cpfCnpj}
                              onChange={(e) => updateActiveProfileField({ cpfCnpj: e.target.value })}
                              placeholder="000.000.000-00"
                              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              RG (nº e órgão)
                            </label>
                            <input
                              type="text"
                              value={activeProfile.rg}
                              onChange={(e) => updateActiveProfileField({ rg: e.target.value })}
                              placeholder="00.000.000-0 SSP/SP"
                              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Nacionalidade
                            </label>
                            <input
                              type="text"
                              value={activeProfile.nationality}
                              onChange={(e) => updateActiveProfileField({ nationality: e.target.value })}
                              placeholder="brasileiro(a)"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Estado Civil
                            </label>
                            <select
                              value={activeProfile.maritalStatus}
                              onChange={(e) => updateActiveProfileField({ maritalStatus: e.target.value })}
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            >
                              <option value="solteiro(a)">Solteiro(a)</option>
                              <option value="casado(a)">Casado(a)</option>
                              <option value="divorciado(a)">Divorciado(a)</option>
                              <option value="viúvo(a)">Viúvo(a)</option>
                              <option value="em união estável">União estável</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Profissão
                            </label>
                            <input
                              type="text"
                              value={activeProfile.profession}
                              onChange={(e) => updateActiveProfileField({ profession: e.target.value })}
                              placeholder="Ex: arquiteta e empresária"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Tipo de Caso (Checklist)
                            </label>
                            <select
                              value={selectedFolder?.case_type || activateCaseType}
                              onChange={(e) => handleChangeCaseType(e.target.value)}
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            >
                              {Object.keys(CASE_TEMPLATES).map((k) => (
                                <option key={k} value={k}>
                                  {k}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Contato / WhatsApp
                            </label>
                            <input
                              type="text"
                              value={activeProfile.phone}
                              onChange={(e) => updateActiveProfileField({ phone: e.target.value })}
                              placeholder="(11) 99999-9999"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              E-mail
                            </label>
                            <input
                              type="email"
                              value={activeProfile.email}
                              onChange={(e) => updateActiveProfileField({ email: e.target.value })}
                              placeholder="cliente@email.com"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Endereço Completo (Rua, nº, bairro, cidade/UF, CEP)
                            </label>
                            <input
                              type="text"
                              value={activeProfile.address}
                              onChange={(e) => updateActiveProfileField({ address: e.target.value })}
                              placeholder="Rua..., nº..., Bairro - Cidade/SP - CEP: 00000-000"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                          </div>
                        </div>
                      </>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex-1 max-w-md">
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Parte Contrária / Reclamada (opcional — pré-preenche contrato)
                        </label>
                        <input
                          type="text"
                          value={activeProfile.opposingParty}
                          onChange={(e) => updateActiveProfileField({ opposingParty: e.target.value })}
                          placeholder="Ex: Banco X S.A. / Empresa Ltda."
                          className="w-full px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                        />
                      </div>

                      <div className="flex items-center gap-2.5">
                        {activeProfile.avatarUrl && (
                          <button
                            type="button"
                            onClick={async () => {
                              const nextProf = { ...activeProfile, avatarUrl: '' };
                              updateActiveProfileField({ avatarUrl: '' });
                              await handleSaveClientProfile(nextProf);
                            }}
                            className="text-[11px] font-semibold text-slate-400 hover:text-red-500 cursor-pointer"
                          >
                            Remover foto
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleSaveClientProfile()}
                          disabled={savingProfile}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs cursor-pointer disabled:opacity-60 transition-colors"
                        >
                          {savedProfileFeedback ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              <span>Ficha Salva!</span>
                            </>
                          ) : (
                            <>
                              <Save className="h-3.5 w-3.5" />
                              <span>{savingProfile ? 'Salvando...' : 'Salvar Ficha do Cliente'}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* SUB-ABA 2: PROCESSOS ATIVOS & PRAZOS VINCULADOS */}
                {detailTab === 'processos' && (
                  <div className="p-4 sm:p-5 space-y-5">
                    {/* Processos */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Scale className="h-4 w-4 text-[#b8975a]" />
                          <span>Processos Vinculados ({selectedItem.lawsuits.length})</span>
                        </h3>
                        <Link
                          href="/dashboard/advogado/processos"
                          className="text-xs font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline inline-flex items-center gap-1"
                        >
                          <span>Abrir Processos Ativos</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>

                      {selectedItem.lawsuits.length === 0 ? (
                        <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                          Nenhum processo vinculado a este cliente ainda.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {selectedItem.lawsuits.map((ls) => {
                            const lsDocsCount = folderDocumentFiles.filter(
                              (f) => f.lawsuitId === ls.id || f.lawsuitNumber === ls.process_number
                            ).length;
                            const isGedOpen = expandedLawsuitGedId === ls.id;
                            return (
                              <div
                                key={ls.id}
                                className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 overflow-hidden"
                              >
                                <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                  <div className="space-y-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-xs font-mono font-extrabold text-slate-900 dark:text-white">
                                        {ls.process_number}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyCnj(ls.process_number)}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:border-[#b8975a] cursor-pointer"
                                      >
                                        {copiedCnj === ls.process_number ? (
                                          <>
                                            <Check className="h-3 w-3 text-emerald-500" /> Copiado
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="h-3 w-3" /> Copiar
                                          </>
                                        )}
                                      </button>
                                      <span
                                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                          ls.status === 'Ativo'
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                            : ls.status === 'Suspenso'
                                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                        }`}
                                      >
                                        {ls.status}
                                      </span>
                                    </div>
                                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                      {ls.lawsuit_class || 'Ação Judicial'} • {ls.court} {ls.comarca ? `(${ls.comarca})` : ''}
                                    </p>
                                    {(ls.active_parties || ls.passive_parties) && (
                                      <p className="text-[11px] text-slate-500 truncate">
                                        {ls.active_parties || '—'} × {ls.passive_parties || '—'}
                                      </p>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedLawsuitGedId((prev) => (prev === ls.id ? null : ls.id))
                                      }
                                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                                        isGedOpen
                                          ? 'bg-slate-900 text-[#e2c690] border-[#b8975a]/50 shadow-sm'
                                          : 'bg-white dark:bg-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                                      }`}
                                    >
                                      <FolderPlus className="h-3.5 w-3.5 text-[#b8975a]" />
                                      <span>GED / Docs ({lsDocsCount})</span>
                                    </button>
                                  </div>
                                </div>

                                {isGedOpen && (
                                  <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161616]">
                                    <LawsuitDocumentsPanel
                                      lawsuit={ls}
                                      compact
                                      onFolderSynced={handleSyncFolderFromProcessGed}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Prazos & Audiências */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Calendar className="h-4 w-4 text-[#b8975a]" />
                          <span>Prazos &amp; Audiências ({selectedItem.deadlines.length})</span>
                        </h3>
                        <Link
                          href="/dashboard/advogado"
                          className="text-xs font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline inline-flex items-center gap-1"
                        >
                          <span>Abrir Agenda</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>

                      {selectedItem.deadlines.length === 0 ? (
                        <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                          Nenhum prazo ou audiência encontrado para os processos deste cliente.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {selectedItem.deadlines.map((dl) => (
                            <div
                              key={dl.id}
                              className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                dl.status === 'CONCLUIDO'
                                  ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200/70 dark:border-emerald-900/40'
                                  : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                              }`}
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[11px] font-bold text-slate-900 dark:text-white">
                                    {parseLocalDate(dl.data_fatal).toLocaleDateString('pt-BR')}
                                    {dl.horario ? ` às ${dl.horario}` : ''}
                                  </span>
                                  <span className="text-[10px] font-mono text-slate-400">
                                    {dl.processo_numero}
                                  </span>
                                </div>
                                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                  {dl.titulo}
                                </p>
                              </div>
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                                  dl.status === 'CONCLUIDO'
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-400/40'
                                }`}
                              >
                                {dl.status === 'CONCLUIDO' ? (
                                  <>
                                    <CheckCircle2 className="h-3 w-3" /> Cumprido
                                  </>
                                ) : (
                                  <>
                                    <Clock className="h-3 w-3" /> Em aberto
                                  </>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* SUB-ABA 2A: PROCESSOS A DISTRIBUIR (PRÉ-PROTOCOLO / INICIAIS DE EXECUÇÃO) */}
                {detailTab === 'a_distribuir' && (
                  <PreLawsuitsPanel
                    clientId={selectedItem.client?.id || null}
                    clientName={selectedItem.displayName}
                    folder={selectedFolder}
                    driveConnected={Boolean(
                      driveStatus?.connected && driveStatus.autoSyncClientFolders
                    )}
                    onEnsureFolder={async () => {
                      if (!activeProfile) return null;
                      return ensureFolderForItem(selectedItem, activeProfile);
                    }}
                    onPersistFolder={async (updated) => {
                      await persistFolderUpdate(updated);
                    }}
                    onLawsuitDistributed={(created) => {
                      setLawsuits((prev) => [created, ...prev]);
                    }}
                  />
                )}

                {/* SUB-ABA 2B: CONTRATOS & PRAZOS (CONSULTIVO / NÃO PROCESSUAL) */}
                {detailTab === 'contratos' && (
                  <ClientContractsPanel
                    clientName={selectedItem.displayName}
                    folder={selectedFolder}
                    driveConnected={Boolean(
                      driveStatus?.connected && driveStatus.autoSyncClientFolders
                    )}
                    onEnsureFolder={async () => {
                      if (!activeProfile) return null;
                      return ensureFolderForItem(selectedItem, activeProfile);
                    }}
                    onPersistFolder={async (updated) => {
                      await persistFolderUpdate(updated);
                    }}
                  />
                )}

                {/* SUB-ABA 3: PASTA DO CLIENTE (DOCUMENTOS PESSOAIS & CHECKLIST) */}
                {detailTab === 'pasta' && (
                  <div className="p-4 sm:p-5">
                    {!selectedFolder ? (
                      <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 text-center space-y-4">
                        <div className="h-12 w-12 rounded-2xl bg-[#b8975a]/15 text-[#b8975a] flex items-center justify-center mx-auto">
                          <FolderPlus className="h-6 w-6" />
                        </div>
                        <div className="space-y-1 max-w-md mx-auto">
                          <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white">
                            Este cliente ainda não possui pasta de documentos ativa
                          </h3>
                          <p className="text-xs text-slate-500">
                            Escolha o tipo de ação abaixo para criar o checklist automático, organizar arquivos com nome padrão e gerar a cobrança no WhatsApp.
                          </p>
                        </div>
                        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 max-w-md mx-auto">
                          <select
                            value={activateCaseType}
                            onChange={(e) => setActivateCaseType(e.target.value)}
                            className="w-full sm:flex-1 px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                          >
                            {Object.keys(CASE_TEMPLATES).map((k) => (
                              <option key={k} value={k}>
                                {k}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={activatingFolder}
                            onClick={() => handleActivateFolderForSelected(activateCaseType)}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs shadow-sm cursor-pointer disabled:opacity-50"
                          >
                            <FolderPlus className="h-4 w-4" />
                            <span>{activatingFolder ? 'Ativando...' : 'Ativar Pasta & Checklist'}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                        {/* Checklist */}
                        <div className="lg:col-span-5 bg-slate-50/50 dark:bg-slate-900/30 rounded-xl p-4 border border-slate-200 dark:border-slate-800 space-y-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white truncate">
                              Checklist — {selectedFolder.case_type}
                            </h3>
                            <span className="text-xs font-bold text-[#8c6b39] dark:text-[#e2c690] shrink-0">
                              {selectedItem.folderPct}%
                            </span>
                          </div>

                          <div className="space-y-2">
                            {selectedFolder.checklist.map((item) => {
                              const filesCount = selectedFolder.files.filter(
                                (f) => f.checklistItemId === item.id
                              ).length;
                              return (
                                <label
                                  key={item.id}
                                  className={`flex items-start justify-between gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                                    item.checked
                                      ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/40'
                                      : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/40'
                                  }`}
                                >
                                  <span className="flex items-start gap-2.5">
                                    <input
                                      type="checkbox"
                                      checked={item.checked}
                                      onChange={() => handleToggleChecklist(item.id)}
                                      className="mt-0.5 accent-emerald-600 h-4 w-4 rounded"
                                    />
                                    <span
                                      className={`text-xs font-medium ${
                                        item.checked
                                          ? 'text-emerald-900 dark:text-emerald-200'
                                          : 'text-slate-700 dark:text-slate-300'
                                      }`}
                                    >
                                      {item.label}
                                    </span>
                                  </span>
                                  <span className="text-[10px] shrink-0 font-semibold text-slate-400">
                                    {filesCount > 0 ? `${filesCount} arq.` : item.checked ? 'ok' : 'falta'}
                                  </span>
                                </label>
                              );
                            })}
                          </div>

                          <form
                            onSubmit={handleAddChecklistItem}
                            className="flex gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800"
                          >
                            <input
                              type="text"
                              value={newItemLabel}
                              onChange={(e) => setNewItemLabel(e.target.value)}
                              placeholder="Adicionar documento extra..."
                              className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                            />
                            <button
                              type="submit"
                              className="px-3 py-1.5 text-xs font-bold rounded-lg bg-[#b8975a] text-[#111111] cursor-pointer"
                            >
                              +
                            </button>
                          </form>
                        </div>

                        {/* Arquivos Recebidos + WhatsApp */}
                        <div className="lg:col-span-7 space-y-4">
                          <div
                            onDragOver={(e) => {
                              e.preventDefault();
                              setIsDragOver(true);
                            }}
                            onDragLeave={() => setIsDragOver(false)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setIsDragOver(false);
                              handleFilesAdded(e.dataTransfer.files);
                            }}
                            className={`rounded-xl p-4 border-2 transition-colors space-y-3.5 ${
                              isDragOver
                                ? 'border-[#b8975a] bg-[#b8975a]/5'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/20'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                                  Arquivos recebidos e nome padrão
                                </h3>
                                {uploadingToDrive ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    Enviando ao Google Drive...
                                  </span>
                                ) : driveStatus?.connected && driveStatus.autoSyncClientFolders ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                                    <HardDrive className="h-3 w-3" />
                                    Google Drive ativo
                                  </span>
                                ) : (
                                  <Link
                                    href="/dashboard/advogado/configuracoes?tab=conectores"
                                    className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 hover:bg-amber-500/20 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/35 transition-colors"
                                  >
                                    <HardDrive className="h-3 w-3" />
                                    Conectar Google Drive
                                  </Link>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const txt = folderDocumentFiles.map((f) => f.standardName).join('\n');
                                    if (!txt) return;
                                    navigator.clipboard?.writeText(txt);
                                    setCopiedNames(true);
                                    setTimeout(() => setCopiedNames(false), 2000);
                                  }}
                                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-[#b8975a] cursor-pointer"
                                >
                                  {copiedNames ? '✓ Copiado' : 'Copiar nomes'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const txt = folderDocumentFiles
                                      .map((f) => `${f.standardName}  (original: ${f.originalName})`)
                                      .join('\n');
                                    const blob = new Blob([txt || 'Nenhum arquivo anexado.'], {
                                      type: 'text/plain;charset=utf-8',
                                    });
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = url;
                                    a.download = `indice-pasta-${sanitizeFileSegment(selectedFolder.client_name)}.txt`;
                                    a.click();
                                    URL.revokeObjectURL(url);
                                  }}
                                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-[#b8975a] cursor-pointer"
                                >
                                  Baixar lista .txt
                                </button>
                              </div>
                            </div>

                            {folderDocumentFiles.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <span className="text-[10px] font-bold uppercase text-slate-400">
                                  Filtrar arquivos:
                                </span>
                                <select
                                  value={effectiveFileLawsuitFilter}
                                  onChange={(e) => setFileLawsuitFilter(e.target.value)}
                                  className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 outline-none focus:border-[#b8975a]"
                                >
                                  <option value="all">
                                    Todos os arquivos ({folderDocumentFiles.length})
                                  </option>
                                  <option value="nfse">
                                    Notas Fiscais / NFS-e ({folderDocumentFiles.filter((f) => f.kind === 'nfse_invoice').length})
                                  </option>
                                  <option value="general">
                                    Gerais do cliente ({folderDocumentFiles.filter((f) => f.kind !== 'nfse_invoice' && !f.lawsuitId && !f.lawsuitNumber).length})
                                  </option>
                                  {selectedItem.lawsuits.map((ls) => {
                                    const cnt = folderDocumentFiles.filter(
                                      (f) => f.lawsuitId === ls.id || f.lawsuitNumber === ls.process_number
                                    ).length;
                                    return (
                                      <option key={ls.id} value={ls.id}>
                                        Proc. {ls.process_number} ({cnt})
                                      </option>
                                    );
                                  })}
                                </select>
                              </div>
                            )}

                            {filteredFolderDocumentFiles.length === 0 ? (
                              <div
                                onClick={() => fileInputRef.current?.click()}
                                className="p-7 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-center cursor-pointer hover:border-[#b8975a] bg-white dark:bg-[#1a1a1a] transition-colors"
                              >
                                <Upload className="h-6 w-6 text-slate-400 mx-auto mb-2" />
                                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                  Arraste os arquivos do cliente ou clique para selecionar
                                </p>
                                <p className="text-[11px] text-slate-400 mt-1">
                                  Renomeação automática no padrão: 01 - RG e CPF - Nome.pdf
                                </p>
                              </div>
                            ) : (
                              <div className="space-y-2">
                                {filteredFolderDocumentFiles.map((fileItem) => {
                                  const isNfseFile = fileItem.kind === 'nfse_invoice';
                                  const nfseSnap = isNfseFile
                                    ? (fileItem.nfseSnapshot as unknown as IssuedNfseRecord | undefined)
                                    : undefined;

                                  return (
                                  <div
                                    key={fileItem.id}
                                    className={`p-3 rounded-xl bg-white dark:bg-[#1a1a1a] border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                                      isNfseFile
                                        ? 'border-emerald-300/80 dark:border-emerald-800/70'
                                        : 'border-slate-200 dark:border-slate-800'
                                    }`}
                                  >
                                    <div className="flex items-start gap-2.5 min-w-0">
                                      {isNfseFile ? (
                                        <Receipt className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                      ) : (
                                        <FileText className="h-4 w-4 text-[#b8975a] shrink-0 mt-0.5" />
                                      )}
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                          <span className="block text-xs font-bold text-slate-900 dark:text-white truncate">
                                            {fileItem.standardName}
                                          </span>
                                          {isNfseFile && (
                                            <span className="shrink-0 inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                              NFS-e Oficial
                                            </span>
                                          )}
                                          {fileItem.clientVisible !== false && (
                                            <span className="shrink-0 inline-flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
                                              <ShieldCheck className="h-2.5 w-2.5" />
                                              Área do Cliente
                                            </span>
                                          )}
                                          {fileItem.driveWebViewLink && (
                                            <a
                                              href={fileItem.driveWebViewLink}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="shrink-0 inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/25 hover:bg-blue-500/25"
                                            >
                                              <HardDrive className="h-2.5 w-2.5" />
                                              Drive
                                            </a>
                                          )}
                                          {fileItem.lawsuitNumber && (
                                            <span className="shrink-0 text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30">
                                              Proc. {fileItem.lawsuitNumber}
                                            </span>
                                          )}
                                          {fileItem.docTag && !isNfseFile && (
                                            <span className="shrink-0 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                              {fileItem.docTag}
                                            </span>
                                          )}
                                        </div>
                                        <span className="block text-[10px] text-slate-400 truncate">
                                          {isNfseFile && nfseSnap?.chaveAcesso
                                            ? `Chave: ${nfseSnap.chaveAcesso}`
                                            : `Original: ${fileItem.originalName} • ${fileItem.sizeKb} KB`}
                                        </span>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {isNfseFile && nfseSnap ? (
                                        <button
                                          type="button"
                                          onClick={() => openDanfsePrintWindow(nfseSnap)}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-[11px] font-bold cursor-pointer"
                                        >
                                          <Printer className="h-3 w-3" />
                                          <span>DANFSe</span>
                                        </button>
                                      ) : (
                                        <>
                                          <select
                                            value={fileItem.checklistItemId || ''}
                                            onChange={(e) =>
                                              handleMapFileToChecklist(fileItem.id, e.target.value)
                                            }
                                            className="max-w-[155px] px-2 py-1 text-[11px] rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                                          >
                                            <option value="">— classificar —</option>
                                            {selectedFolder.checklist.map((c) => (
                                              <option key={c.id} value={c.id}>
                                                {c.label}
                                              </option>
                                            ))}
                                          </select>
                                          <button
                                            type="button"
                                            onClick={() => handleToggleFileClientVisibility(fileItem.id)}
                                            title={
                                              fileItem.clientVisible !== false
                                                ? 'Visível na Área do Cliente (clique para tornar interno)'
                                                : 'Interno do escritório (clique para liberar na Área do Cliente)'
                                            }
                                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                                              fileItem.clientVisible !== false
                                                ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/25'
                                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600'
                                            }`}
                                          >
                                            {fileItem.clientVisible !== false ? (
                                              <>
                                                <Eye className="h-3 w-3" />
                                                <span className="hidden md:inline">Portal</span>
                                              </>
                                            ) : (
                                              <>
                                                <EyeOff className="h-3 w-3" />
                                                <span className="hidden md:inline">Interno</span>
                                              </>
                                            )}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDownloadRenamed(fileItem)}
                                            title="Baixar com nome padronizado"
                                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-[#b8975a] cursor-pointer"
                                          >
                                            <Download className="h-3.5 w-3.5" />
                                          </button>
                                        </>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveFile(fileItem.id)}
                                        title="Remover arquivo"
                                        className="p-1.5 rounded-lg hover:bg-red-500/10 text-slate-400 hover:text-red-500 cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* Mensagem WhatsApp */}
                          <div className="rounded-xl p-4 border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/20 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                                Cobrança WhatsApp ({missingItems.length === 0 ? 'Completa!' : `${missingItems.length} faltando`})
                              </h3>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(whatsAppMessage);
                                    setCopiedWa(true);
                                    setTimeout(() => setCopiedWa(false), 2000);
                                  }}
                                  className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] cursor-pointer"
                                >
                                  {copiedWa ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                  <span>{copiedWa ? 'Copiado!' : 'Copiar'}</span>
                                </button>
                                {formatWhatsAppUrl(activeProfile.phone || selectedFolder.client_whatsapp, whatsAppMessage) && (
                                  <a
                                    href={
                                      formatWhatsAppUrl(
                                        activeProfile.phone || selectedFolder.client_whatsapp,
                                        whatsAppMessage
                                      ) || '#'
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                                  >
                                    <MessageCircle className="h-3.5 w-3.5" />
                                    <span>Enviar</span>
                                  </a>
                                )}
                              </div>
                            </div>
                            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-[#1a1a1a] p-3 rounded-xl border border-slate-200 dark:border-slate-800 leading-relaxed">
                              {whatsAppMessage}
                            </pre>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* SUB-ABA 4: CÁLCULOS & HONORÁRIOS */}
                {detailTab === 'financeiro' && (
                  <div className="p-4 sm:p-5 space-y-5">
                    {/* Cálculos Trabalhistas */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Calculator className="h-4 w-4 text-[#b8975a]" />
                          <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                            Cálculos Trabalhistas (PJe-Calc)
                          </h3>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                            {folderSavedCalculations.length} salvo(s)
                          </span>
                        </div>
                        <Link
                          href="/dashboard/advogado/calculadora"
                          className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-slate-900 text-[#e2c690] hover:bg-slate-800"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Novo Cálculo CLT</span>
                        </Link>
                      </div>

                      {folderSavedCalculations.length === 0 ? (
                        <div className="p-5 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                          Nenhum cálculo salvo na pasta deste cliente ainda. Ao salvar na{' '}
                          <strong>Calculadora Trabalhista</strong>, a Planilha PJe-Calc aparece aqui automaticamente.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {folderSavedCalculations.map((calc) => (
                            <div
                              key={calc.id}
                              className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                            >
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {calc.title}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    {new Date(calc.savedAt).toLocaleString('pt-BR')}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                                  <span className="text-slate-600 dark:text-slate-300">
                                    Bruto: <strong>{formatCentsBRL(calc.summary.brutoReclamanteCents)}</strong>
                                  </span>
                                  <span className="text-emerald-700 dark:text-emerald-400">
                                    Líquido: <strong>{formatCentsBRL(calc.summary.liquidoReclamanteCents)}</strong>
                                  </span>
                                  <span className="text-slate-900 dark:text-white">
                                    Total Reclamado:{' '}
                                    <strong>{formatCentsBRL(calc.summary.totalDevidoReclamadoCents)}</strong>
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handlePreviewSavedCalc(calc)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-[11px] font-bold cursor-pointer"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                  <span>Planilha PJe-Calc</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReopenCalculation(calc)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-[#e2c690] hover:bg-slate-800 text-[11px] font-semibold cursor-pointer"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  <span>Reabrir</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteFolderCalc(calc)}
                                  title="Remover do histórico"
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

                    {/* Notas Fiscais Emitidas (NFS-e Nacional Gov.br — Governança Fiscal) */}
                    <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Receipt className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                          <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                            Notas Fiscais Emitidas (NFS-e)
                          </h3>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                            {clientIssuedNfses.length} emitida(s)
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Guarda automática • Pronta para Área do Cliente
                        </span>
                      </div>

                      {clientIssuedNfses.length === 0 ? (
                        <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                          Nenhuma NFS-e emitida para este cliente ainda. Ao emitir no{' '}
                          <strong>Controle de Honorários</strong>, o PDF/XML fica guardado automaticamente aqui e na Pasta do Cliente.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {clientIssuedNfses.map(({ nfse, inFolder }) => {
                            const portalUrl =
                              nfse.environment === 'homologacao'
                                ? `https://www.producaorestrita.nfse.gov.br/ConsultaPublica/?tpc=2&chave=${encodeURIComponent(nfse.chaveAcesso)}`
                                : `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${encodeURIComponent(nfse.chaveAcesso)}`;
                            return (
                              <div
                                key={nfse.chaveAcesso}
                                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-emerald-200/80 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2.5 text-xs"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-bold text-slate-900 dark:text-white">
                                      NFS-e nº {nfse.numeroNfse}
                                    </span>
                                    <span
                                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                                        nfse.environment === 'homologacao'
                                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      }`}
                                    >
                                      {nfse.environment === 'homologacao' ? 'Homologação' : 'Produção'}
                                    </span>
                                    {inFolder && (
                                      <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-300">
                                        Arquivada na Pasta
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500 truncate max-w-md">
                                    Comp.: {nfse.competenceDate.split('-').reverse().join('/')} •{' '}
                                    {formatMoneyBRL(nfse.amount)} • {nfse.description}
                                  </p>
                                  <p className="text-[10px] font-mono text-slate-400 truncate max-w-md">
                                    Chave: {nfse.chaveAcesso}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openDanfsePrintWindow(nfse)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-[11px] font-bold cursor-pointer"
                                  >
                                    <Printer className="h-3.5 w-3.5" />
                                    <span>DANFSe v2.0</span>
                                  </button>
                                  {nfse.driveFolderUrl && (
                                    <a
                                      href={nfse.driveFolderUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-blue-700 dark:text-blue-300 text-[11px] font-bold"
                                    >
                                      <HardDrive className="h-3.5 w-3.5" />
                                      <span>Drive</span>
                                    </a>
                                  )}
                                  <a
                                    href={portalUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    <span>Gov.br</span>
                                  </a>
                                  {!inFolder && selectedFolder && (
                                    <button
                                      type="button"
                                      onClick={() => void handleArchiveNfseToFolder(nfse)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      <FolderCheck className="h-3.5 w-3.5" />
                                      <span>Arquivar na Pasta</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Honorários & Lançamentos */}
                    <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Wallet className="h-4 w-4 text-[#b8975a]" />
                          <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                            Honorários &amp; Lançamentos ({selectedItem.financials.length})
                          </h3>
                        </div>
                        <Link
                          href="/dashboard/advogado/honorarios"
                          className="text-xs font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline inline-flex items-center gap-1"
                        >
                          <span>Abrir Controle de Honorários</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>

                      {selectedItem.financials.length === 0 ? (
                        <div className="p-5 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                          Nenhum lançamento de honorários encontrado para este cliente.
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 gap-3">
                            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/60">
                              <span className="block text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                                Recebido
                              </span>
                              <span className="text-base font-extrabold text-emerald-800 dark:text-emerald-300">
                                {formatMoneyBRL(
                                  selectedItem.financials
                                    .filter((f) => f.status === 'pago')
                                    .reduce((s, f) => s + Number(f.amount || 0), 0)
                                )}
                              </span>
                            </div>
                            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60">
                              <span className="block text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">
                                A Receber / Pendente
                              </span>
                              <span className="text-base font-extrabold text-amber-800 dark:text-amber-300">
                                {formatMoneyBRL(
                                  selectedItem.financials
                                    .filter((f) => f.status !== 'pago')
                                    .reduce((s, f) => s + Number(f.amount || 0), 0)
                                )}
                              </span>
                            </div>
                          </div>

                          <div className="space-y-2">
                            {selectedItem.financials.map((fe) => {
                              const { nfse: feNfse } = parseEntryNfse(fe.notes);
                              return (
                                <div
                                  key={fe.id}
                                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="font-bold text-slate-900 dark:text-white truncate">
                                      {fe.description}
                                    </p>
                                    <p className="text-[11px] text-slate-500">
                                      Venc.: {fe.due_date ? parseLocalDate(fe.due_date).toLocaleDateString('pt-BR') : '—'}
                                      {fe.process_number ? ` • ${fe.process_number}` : ''}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    {feNfse && (
                                      <button
                                        type="button"
                                        onClick={() => openDanfsePrintWindow(feNfse)}
                                        className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
                                      >
                                        <Receipt className="h-3 w-3" />
                                        <span>NF #{feNfse.numeroNfse}</span>
                                      </button>
                                    )}
                                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                                      {formatMoneyBRL(fe.amount)}
                                    </span>
                                    <span
                                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                        fe.status === 'pago'
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                      }`}
                                    >
                                      {fe.status === 'pago' ? 'Pago' : 'Pendente'}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Novo Cliente / Pasta */}
      {showNewModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[92vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setShowNewModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">
              Novo Cliente &amp; Pasta
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Cria a pasta completa com ficha cadastral e checklist — e integra automaticamente ao portal.
            </p>

            <form onSubmit={handleCreateClientOrFolder} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setNewClientType('individual')}
                  className={`py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    newClientType === 'individual'
                      ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <UserRound className="h-3.5 w-3.5" />
                  <span>Pessoa Física</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewClientType('corporate');
                    if (newCaseType === 'Trabalhista') setNewCaseType('Empresarial / Pessoa Jurídica');
                  }}
                  className={`py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    newClientType === 'corporate'
                      ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" />
                  <span>Pessoa Jurídica</span>
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  {newClientType === 'corporate' ? 'Razão Social / Nome da Empresa *' : 'Nome Completo *'}
                </label>
                <input
                  type="text"
                  required
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  placeholder={
                    newClientType === 'corporate'
                      ? 'Ex: Costa & Fonseca Serviços Ltda.'
                      : 'Ex: Carlos Eduardo Lima'
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    {newClientType === 'corporate' ? 'CNPJ' : 'CPF'}
                  </label>
                  <input
                    type="text"
                    value={newClientCpfCnpj}
                    onChange={(e) => setNewClientCpfCnpj(e.target.value)}
                    placeholder={newClientType === 'corporate' ? '00.000.000/0001-00' : '000.000.000-00'}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    WhatsApp
                  </label>
                  <input
                    type="text"
                    value={newClientWa}
                    onChange={(e) => setNewClientWa(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  E-mail (opcional)
                </label>
                <input
                  type="email"
                  value={newClientEmail}
                  onChange={(e) => setNewClientEmail(e.target.value)}
                  placeholder="cliente@email.com"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Tipo de Caso (gera checklist automático)
                </label>
                <select
                  value={newCaseType}
                  onChange={(e) => setNewCaseType(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                >
                  {Object.keys(CASE_TEMPLATES).map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>

              {isSupabaseConfigured && (
                <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <input
                    type="checkbox"
                    checked={newAlsoPortalAccount}
                    onChange={(e) => setNewAlsoPortalAccount(e.target.checked)}
                    className="mt-0.5 accent-[#b8975a]"
                  />
                  <span>
                    Criar também acesso/cadastro na base de clientes do portal (requer CPF/CNPJ e e-mail preenchidos).
                  </span>
                </label>
              )}

              <button
                type="submit"
                disabled={creatingNew}
                className="w-full py-2.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-sm shadow-md cursor-pointer disabled:opacity-50"
              >
                {creatingNew ? 'Cadastrando...' : 'Criar Cliente & Pasta'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Liberar / Gerenciar Acesso à Área do Cliente */}
      {showPortalAccessModal && selectedItem && activeProfile && (
        <ClientPortalAccessModal
          clientId={selectedItem.client?.id || null}
          clientName={activeProfile.fullName || selectedItem.displayName}
          clientEmail={activeProfile.email || selectedItem.client?.client_email || ''}
          clientPhone={activeProfile.phone || selectedItem.client?.client_phone || ''}
          cpfCnpj={activeProfile.cpfCnpj || selectedItem.client?.cpf_cnpj || ''}
          clientType={activeProfile.clientType}
          onClose={() => setShowPortalAccessModal(false)}
        />
      )}

      {/* Modal: Visualização & Impressão da Planilha PJe-Calc salva na Pasta */}
      {pjePreviewHtml && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl w-full max-w-6xl h-[90vh] border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Printer className="h-4 w-4 text-[#b8975a]" />
                <span>Planilha de Cálculo PJe-Calc — {selectedItem?.displayName}</span>
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintPreviewHtml(pjePreviewHtml)}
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
                title="Planilha PJe-Calc salva na pasta"
                srcDoc={pjePreviewHtml}
                className="w-full h-full rounded-xl bg-white shadow-lg border border-slate-300"
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
