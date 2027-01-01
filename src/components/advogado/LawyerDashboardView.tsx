'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { 
  Scale, 
  Calendar, 
  User, 
  FileText, 
  ChevronRight, 
  LogOut, 
  CheckCircle2, 
  Inbox, 
  Plus, 
  AlertCircle, 
  Clock, 
  Check, 
  X, 
  Upload,
  ExternalLink,
  ChevronDown,
  FolderOpen,
  Users,
  ShieldAlert,
  ShieldCheck,
  Pencil,
  Trash2,
  RefreshCw,
  FileSignature,
  Search,
  Copy,
  Camera,
  Sparkles,
  Loader2,
  Image as ImageIcon,
  Banknote,
  FileSpreadsheet,
  FileDown,
  Calculator,
  GitBranch,
  Lock,
  Handshake
} from 'lucide-react';
import Logo from '@/components/Logo';
import PrazosPanel from '@/components/advogado/PrazosPanel';
import PrazoDetailDrawer from '@/components/advogado/PrazoDetailDrawer';
import LawsuitDocumentsPanel from '@/components/advogado/LawsuitDocumentsPanel';
import LawsuitCalculationsPanel from '@/components/advogado/LawsuitCalculationsPanel';
import LawsuitIncidentsPanel from '@/components/advogado/LawsuitIncidentsPanel';
import LawsuitSettlementForm from '@/components/advogado/LawsuitSettlementForm';
import {
  getEffectiveLawsuitStatus,
  getLawsuitStatusBadgeStyle,
  INCIDENT_TYPE_OPTIONS,
  inferIncidentTypeFromClass,
  mergeLawsuitWithRelation,
  toDbLawsuitStatus,
  type LawsuitDisplayStatus,
  type LawsuitRelationsMap,
} from '@/lib/lawsuitIncidents';
import ClientNotifyModal, { type ClientNotifyModalData } from '@/components/advogado/ClientNotifyModal';
import BatchLawsuitMigrationModal from '@/components/advogado/BatchLawsuitMigrationModal';
import { addBusinessDays, parseLocalDate, toDateKey } from '@/lib/businessDays';
import {
  LEGAL_DEADLINE_PRESETS,
  buildStandardDeadlineTitle,
  calculateLegalDeadlineDate,
  cleanPartyNameForDeadline,
  inferDeadlineTypeLabel,
  isAlreadyStandardDeadlineTitle,
} from '@/lib/legalDeadlines';
import { parseFolderProfile } from '@/lib/clientFolderProfile';
import {
  buildClientAgreementMessage,
  buildClientHearingWhatsAppMessage,
  buildClientTransferWhatsAppMessage,
  computeFileSha256,
  computeSettlementSplit,
  createEmptyDossier,
  fileToDataUrl,
  isClaimantSettlement,
  parseDossier,
  resolveFulfillment,
  serializeDossier,
  type ClientNotificationLogItem,
  type DeadlineFulfillmentAudit,
} from '@/lib/deadlineDetails';
import { cleanFieldValue, normalizeClientName } from '@/lib/unifiedClientDirectory';
import { parseEsajClipboardText } from '@/lib/esajTextParser';
import {
  downloadLawsuitPortfolioExcel,
  openLawsuitPortfolioPdfReport,
} from '@/lib/lawsuitPortfolioExport';
import { aggregateDjenProcessItems, formatCnjMask, type DjenRawItem } from '@/lib/djenUtils';
import type { PrazoFatal, DocumentoRecebido, ProcessoAtivo, ClienteCadastrado } from '@/lib/types';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';

export interface LawyerDashboardViewProps {
  defaultTab?: 'prazos' | 'processos';
}

export default function LawyerDashboardView({ defaultTab = 'prazos' }: LawyerDashboardViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');

  // Navegação determinística por rota dedicada (/dashboard/advogado vs /dashboard/advogado/processos),
  // mantendo retrocompatibilidade para links antigos com ?tab=processos ou ?tab=clientes
  const activeTab: 'prazos' | 'processos' | 'clientes' =
    defaultTab === 'processos'
      ? 'processos'
      : tabParam === 'processos'
        ? 'processos'
        : tabParam === 'clientes'
          ? 'clientes'
          : 'prazos';

  useEffect(() => {
    if (defaultTab === 'prazos' && tabParam === 'processos') {
      router.replace('/dashboard/advogado/processos');
      return;
    }
    if (tabParam === 'clientes') {
      router.replace('/dashboard/advogado/pastas');
    }
  }, [defaultTab, tabParam, router]);

  // Estados de Dados
  const [deadlines, setDeadlines] = useState<PrazoFatal[]>([]);
  const [documents, setDocuments] = useState<DocumentoRecebido[]>([]);
  const [lawyers, setLawyers] = useState<any[]>([]);
  const [lawsuitsList, setLawsuitsList] = useState<ProcessoAtivo[]>([]);
  const [clientsList, setClientsList] = useState<ClienteCadastrado[]>([]);
  
  // Estado do Usuário Logado
  const [lawyerName, setLawyerName] = useState('Dr. Advogado');
  const [lawyerEmail, setLawyerEmail] = useState('advogado@torressilva.com.br');
  
  // Estados de Interface e Modais
  const [filter, setFilter] = useState<'all' | 'ALTA' | 'MEDIA' | 'BAIXA'>('all');
  const [processFilter, setProcessFilter] = useState<'all' | 'Ativo' | 'Suspenso' | 'Extinto' | 'Arquivado'>('all');
  const [lawsuitRelations, setLawsuitRelations] = useState<LawsuitRelationsMap>({});
  const [processSearch, setProcessSearch] = useState('');
  const [processClientFilter, setProcessClientFilter] = useState('all');
  const [processTribunalFilter, setProcessTribunalFilter] = useState('all');
  const [copiedProcessKey, setCopiedProcessKey] = useState<string | null>(null);
  const [clientFilter, setClientFilter] = useState<'all' | 'individual' | 'corporate'>('all');

  const handleCopyProcessNumber = (e: React.MouseEvent, key: string, processNumber: string) => {
    e.stopPropagation();
    if (!processNumber) return;
    navigator.clipboard?.writeText(processNumber).catch(() => {});
    setCopiedProcessKey(key);
    setTimeout(() => setCopiedProcessKey((prev) => (prev === key ? null : prev)), 1800);
  };
  const [clientSearch, setClientSearch] = useState('');
  const [loading, setLoading] = useState(true);
  
  // Modal de Cadastro de Novo Prazo / Audiência
  const [showAddModal, setShowAddModal] = useState(false);
  const [newProcesso, setNewProcesso] = useState('');
  const [newAutor, setNewAutor] = useState('');
  const [newReu, setNewReu] = useState('');
  const [newTitulo, setNewTitulo] = useState('');
  const [newDataFatal, setNewDataFatal] = useState('');
  const [newPrioridade, setNewPrioridade] = useState<'ALTA' | 'MEDIA' | 'BAIXA'>('ALTA');
  const [newResponsavel, setNewResponsavel] = useState('');
  const [newTipoPrazo, setNewTipoPrazo] = useState<'PRAZO' | 'AUDIENCIA'>('PRAZO');
  const [newIsAcordo, setNewIsAcordo] = useState(false);
  const [newAcordoSide, setNewAcordoSide] = useState<'reclamante' | 'reclamada'>('reclamante');
  const [newAcordoFeeMode, setNewAcordoFeeMode] = useState<'percentual' | 'valor_fixo'>('percentual');
  const [newAcordoFeePercent, setNewAcordoFeePercent] = useState('30');
  const [newAcordoFixedFee, setNewAcordoFixedFee] = useState('');
  const [newAcordoFeeLabel, setNewAcordoFeeLabel] = useState('');
  const [newAcordoClientPix, setNewAcordoClientPix] = useState('');
  const [newAcordoValor, setNewAcordoValor] = useState('');
  const [newAcordoBeneficiario, setNewAcordoBeneficiario] = useState('');
  const [newAcordoParcela, setNewAcordoParcela] = useState('');
  const [newAcordoPix, setNewAcordoPix] = useState('');
  const [newAcordoMulta, setNewAcordoMulta] = useState('');
  const [newAcordoAiSummary, setNewAcordoAiSummary] = useState('');
  const [newAcordoParcelas, setNewAcordoParcelas] = useState<
    Array<{ id: string; label: string; due_date: string; amount: string }>
  >([]);
  const [extractingAcordo, setExtractingAcordo] = useState(false);
  const [extractAcordoError, setExtractAcordoError] = useState<string | null>(null);
  const [newHorario, setNewHorario] = useState('');
  const [notifyDeadlineTarget, setNotifyDeadlineTarget] = useState<PrazoFatal | null>(null);
  const [considerRecesso, setConsiderRecesso] = useState(true);
  const [newPresetId, setNewPresetId] = useState('');
  const [newBaseIntimacaoDate, setNewBaseIntimacaoDate] = useState(() => toDateKey(new Date()));
  const [newCalcSummary, setNewCalcSummary] = useState('');
  const [isSavingDeadline, setIsSavingDeadline] = useState(false);

  // Modal de Cadastro de Novo Processo + Migração Excel em Lote
  const [showAddProcessModal, setShowAddProcessModal] = useState(false);
  const [showBatchMigrationModal, setShowBatchMigrationModal] = useState(false);
  const [isBatchSyncingPortfolio, setIsBatchSyncingPortfolio] = useState(false);
  const [batchSyncProgress, setBatchSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const [procNumber, setProcNumber] = useState('');
  const [procCourt, setProcCourt] = useState('');
  const [procComarca, setProcComarca] = useState('');
  const [procClass, setProcClass] = useState('');
  const [procStatus, setProcStatus] = useState<LawsuitDisplayStatus>('Ativo');
  const [procIsSecret, setProcIsSecret] = useState(false);
  const [procParentLawsuitId, setProcParentLawsuitId] = useState('');
  const [procIncidentType, setProcIncidentType] = useState('Cumprimento de Sentença');
  const [procClientId, setProcClientId] = useState('');
  const [procCustomClientName, setProcCustomClientName] = useState('');

  // Modal de Cadastro de Novo Cliente
  const [showAddClientModal, setShowAddClientModal] = useState(false);
  const [newClientName, setNewClientName] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newClientCpfCnpj, setNewClientCpfCnpj] = useState('');
  const [newClientType, setNewClientType] = useState<'individual' | 'corporate'>('individual');
  const [newClientPassword, setNewClientPassword] = useState('');
  const [isSavingClient, setIsSavingClient] = useState(false);

  // Modal de Conclusão de Prazo + Drawer Dossiê do Prazo/Audiência
  const [selectedDeadlineForDetail, setSelectedDeadlineForDetail] = useState<PrazoFatal | null>(null);
  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [selectedDeadline, setSelectedDeadline] = useState<PrazoFatal | null>(null);
  const [protocoloNum, setProtocoloNum] = useState('');
  const [comprovanteFile, setComprovanteFile] = useState<File | null>(null);
  const [depositReceiptFile, setDepositReceiptFile] = useState<File | null>(null);
  const [transferReceiptFile, setTransferReceiptFile] = useState<File | null>(null);
  const [completeFeePercent, setCompleteFeePercent] = useState('30');
  const [launchOfficeFeeInFinancials, setLaunchOfficeFeeInFinancials] = useState(true);
  const [completionNotes, setCompletionNotes] = useState('');
  const [allowWithoutReceipt, setAllowWithoutReceipt] = useState(false);
  const [completionError, setCompletionError] = useState('');
  const [isCompleting, setIsCompleting] = useState(false);

  // Modal de Validação de Documento
  const [showValidateModal, setShowValidateModal] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<DocumentoRecebido | null>(null);
  const [linkedProcessId, setLinkedProcessId] = useState('');
  const [isValidating, setIsValidating] = useState(false);

  // Modal de Importação via OAB (Escavador)
  const [showImportOabModal, setShowImportOabModal] = useState(false);
  const [oabNumber, setOabNumber] = useState('');
  const [oabUf, setOabUf] = useState('SP');
  const [isSearchingOab, setIsSearchingOab] = useState(false);
  const [foundProcessos, setFoundProcessos] = useState<any[]>([]);
  const [selectedProcessos, setSelectedProcessos] = useState<string[]>([]);
  const [processoClients, setProcessoClients] = useState<Record<string, string>>({});
  const [isImporting, setIsImporting] = useState(false);
  const [isSearchingCNJ, setIsSearchingCNJ] = useState(false);
  const [procValueOfCause, setProcValueOfCause] = useState<string>('');
  const [procDistributionDate, setProcDistributionDate] = useState<string>('');
  const [procMovements, setProcMovements] = useState<any[]>([]);
  const [procActiveParties, setProcActiveParties] = useState<string>('');
  const [procPassiveParties, setProcPassiveParties] = useState<string>('');
  const [showEsajPasteBox, setShowEsajPasteBox] = useState(false);
  const [esajPasteText, setEsajPasteText] = useState('');
  const [importPasteMode, setImportPasteMode] = useState<'screenshot' | 'text'>('screenshot');
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState<string | null>(null);
  const [screenshotFileName, setScreenshotFileName] = useState<string | null>(null);
  const [isExtractingScreenshot, setIsExtractingScreenshot] = useState(false);
  const [screenshotFeedback, setScreenshotFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isDraggingScreenshot, setIsDraggingScreenshot] = useState(false);
  const [isSyncingDrawerPdf, setIsSyncingDrawerPdf] = useState(false);
  const [drawerPdfFeedback, setDrawerPdfFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [editExtractedMovements, setEditExtractedMovements] = useState<
    Array<{ title: string; description_leiga: string; event_date: string }>
  >([]);

  // Estados do Drawer Lateral de Detalhes do Processo
  const [selectedLawsuitForDetail, setSelectedLawsuitForDetail] = useState<ProcessoAtivo | null>(null);
  const [showDetailDrawer, setShowDetailDrawer] = useState(false);
  const [detailActiveTab, setDetailActiveTab] = useState<'resumo' | 'incidentes' | 'documentos' | 'calculos' | 'prazos' | 'tarefas' | 'historico'>('resumo');
  const [drawerPrazoMode, setDrawerPrazoMode] = useState<'prazo' | 'acordo'>('prazo');
  const [drawerDeadlines, setDrawerDeadlines] = useState<any[]>([]);
  const [drawerTasks, setDrawerTasks] = useState<any[]>([]);
  const [drawerEvents, setDrawerEvents] = useState<any[]>([]);
  const [isLoadingDrawerData, setIsLoadingDrawerData] = useState(false);
  const [isSyncingLawsuit, setIsSyncingLawsuit] = useState(false);
  const [newDrawerDeadlineDesc, setNewDrawerDeadlineDesc] = useState('');
  const [newDrawerDeadlineDate, setNewDrawerDeadlineDate] = useState('');
  const [newDrawerDeadlineTime, setNewDrawerDeadlineTime] = useState('');
  const [newDrawerDeadlinePriority, setNewDrawerDeadlinePriority] = useState<'high' | 'medium' | 'low'>('high');
  const [newDrawerDeadlineLawyer, setNewDrawerDeadlineLawyer] = useState('');
  const [newDrawerDeadlinePresetId, setNewDrawerDeadlinePresetId] = useState('');
  const [newDrawerDeadlineBaseDate, setNewDrawerDeadlineBaseDate] = useState(() => toDateKey(new Date()));
  const [isSavingDrawerDeadline, setIsSavingDrawerDeadline] = useState(false);
  const [newDrawerTaskTitle, setNewDrawerTaskTitle] = useState('');
  const [newDrawerEventTitle, setNewDrawerEventTitle] = useState('');
  const [newDrawerEventDesc, setNewDrawerEventDesc] = useState('');

  // Estados do Modal de Edição de Processo
  const [showEditProcessModal, setShowEditProcessModal] = useState(false);
  const [editingProcess, setEditingProcess] = useState<ProcessoAtivo | null>(null);
  const [editNumber, setEditNumber] = useState('');
  const [editCourt, setEditCourt] = useState('');
  const [editComarca, setEditComarca] = useState('');
  const [editClass, setEditClass] = useState('');
  const [editStatus, setEditStatus] = useState<LawsuitDisplayStatus>('Ativo');
  const [editIsSecret, setEditIsSecret] = useState(false);
  const [editParentLawsuitId, setEditParentLawsuitId] = useState('');
  const [editIncidentType, setEditIncidentType] = useState('Cumprimento de Sentença');
  const [editClientId, setEditClientId] = useState('');
  const [editValueOfCause, setEditValueOfCause] = useState('');
  const [editDistributionDate, setEditDistributionDate] = useState('');
  const [editActiveParties, setEditActiveParties] = useState('');
  const [editPassiveParties, setEditPassiveParties] = useState('');
  const [extractingEditPrint, setExtractingEditPrint] = useState(false);
  const [editPrintFeedback, setEditPrintFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Função para buscar processos com os nomes dos clientes
  const fetchLawsuits = async () => {
    try {
      const { data: dbLawsuits, error } = await supabase
        .from('lawsuits')
        .select(`
          id,
          process_number,
          court,
          comarca,
          lawsuit_class,
          status,
          client_id,
          value_of_cause,
          distribution_date,
          active_parties,
          passive_parties,
          clients (
            id,
            users (
              full_name
            )
          )
        `);
      
      if (error) throw error;
      
      if (dbLawsuits) {
        let relMap: LawsuitRelationsMap = lawsuitRelations;
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.access_token) {
            const relRes = await fetch('/api/lawsuits/incidents', {
              headers: { Authorization: `Bearer ${session.access_token}` },
              cache: 'no-store',
            });
            if (relRes.ok) {
              const relJson = (await relRes.json()) as { relations?: LawsuitRelationsMap };
              if (relJson.relations && typeof relJson.relations === 'object') {
                relMap = relJson.relations;
                setLawsuitRelations(relMap);
              }
            }
          }
        } catch {
          // Segue sem interromper o carregamento da carteira
        }

        const mapped: ProcessoAtivo[] = dbLawsuits.map((l: any) => {
          // Trata se l.clients vier como array (caso comum em relacionamentos do Supabase) ou objeto
          const clientData = Array.isArray(l.clients) ? l.clients[0] : l.clients;
          const base: ProcessoAtivo = {
            id: l.id,
            process_number: l.process_number,
            court: l.court,
            comarca: l.comarca,
            lawsuit_class: l.lawsuit_class,
            status: l.status,
            client_id: l.client_id,
            client_name: clientData?.users?.full_name || 'Cliente Geral',
            value_of_cause: l.value_of_cause,
            distribution_date: l.distribution_date,
            active_parties: l.active_parties,
            passive_parties: l.passive_parties
          };
          return mergeLawsuitWithRelation(base, relMap);
        });
        setLawsuitsList(mapped);
        setSelectedLawsuitForDetail((prev) =>
          prev ? mapped.find((m) => m.id === prev.id) || prev : prev
        );
      }
    } catch (err: any) {
      console.error('Erro ao buscar processos:', err);
      alert('Erro ao buscar processos no Supabase: ' + err.message);
    }
  };

  // Função para buscar a lista de clientes cadastrados
  const fetchClients = async () => {
    try {
      const { data: dbClients, error } = await supabase
        .from('clients')
        .select(`
          id,
          cpf_cnpj,
          client_type,
          created_at,
          users (
            full_name,
            email,
            phone,
            lgpd_consent
          )
        `);

      if (error) throw error;

      if (dbClients) {
        // Também busca Pastas do Cliente para enriquecer telefone, e-mail e CPF preenchidos lá
        let foldersByNorm = new Map<string, ReturnType<typeof parseFolderProfile>>();
        try {
          const { data: dbFolders } = await supabase.from('client_folders').select('*');
          if (Array.isArray(dbFolders)) {
            foldersByNorm = new Map();
            for (const f of dbFolders) {
              const prof = parseFolderProfile(f as any, null);
              const norm = normalizeClientName(prof.fullName || f.client_name || '');
              if (norm) foldersByNorm.set(norm, prof);
            }
          }
        } catch {
          // ignora se tabela client_folders não existir ainda
        }

        const mapped: ClienteCadastrado[] = dbClients.map((c: any) => {
          const userData = Array.isArray(c.users) ? c.users[0] : c.users;
          const fullName = userData?.full_name || 'Cliente Sem Nome';
          const folderProf = foldersByNorm.get(normalizeClientName(fullName));
          const resolvedEmail =
            cleanFieldValue(folderProf?.email) || cleanFieldValue(userData?.email) || 'Sem e-mail';
          const resolvedPhone =
            cleanFieldValue(folderProf?.phone) || cleanFieldValue(userData?.phone) || 'Sem telefone';
          const resolvedCpf =
            cleanFieldValue(folderProf?.cpfCnpj) || cleanFieldValue(c.cpf_cnpj) || c.cpf_cnpj;
          return {
            id: c.id,
            client_name: fullName,
            client_email: resolvedEmail,
            client_phone: resolvedPhone,
            cpf_cnpj: resolvedCpf,
            client_type: folderProf?.clientType || c.client_type,
            lgpd_consent: userData?.lgpd_consent || false,
            created_at: c.created_at
          };
        });
        setClientsList(mapped);
      }
    } catch (err: any) {
      console.error('Erro ao buscar clientes:', err);
      alert('Erro ao buscar clientes no Supabase: ' + err.message);
    }
  };

  // 1. Carregamento de Dados Iniciais e Subs de Realtime
  useEffect(() => {
    const loadInitialData = async () => {
      setLoading(true);
      
      // Se Supabase não estiver configurado, carregar dados Mocks
      if (!isSupabaseConfigured) {
        setDeadlines([
          {
            id: 'mock-1',
            processo_numero: '0012345-67.2024.8.19.0001',
            titulo: 'Réplica à Contestação apresentada pelo Réu',
            data_fatal: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            prioridade: 'ALTA',
            status: 'PENDENTE',
            responsavel_id: null,
            protocolo_comprovante_url: null
          },
          {
            id: 'mock-2',
            processo_numero: '0038765-43.2023.8.26.0100',
            titulo: 'Manifestar-se sobre laudo de avaliação pericial',
            data_fatal: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
            prioridade: 'MEDIA',
            status: 'PENDENTE',
            responsavel_id: null,
            protocolo_comprovante_url: null
          },
          {
            id: 'mock-3',
            processo_numero: '0012345-67.2024.8.19.0001',
            titulo: 'Recolhimento de custas para expedição de mandado',
            data_fatal: new Date(Date.now() + 8 * 24 * 60 * 60 * 1000).toISOString(),
            prioridade: 'BAIXA',
            status: 'PENDENTE',
            responsavel_id: null,
            protocolo_comprovante_url: null
          }
        ]);
        setDocuments([
          {
            id: 'mock-doc-1',
            cliente_nome: 'Roberto Albuquerque',
            documento_tipo: 'Procuracao_Assinada_Roberto.pdf',
            arquivo_url: '#',
            tamanho_kb: 425,
            status_validacao: 'PENDENTE',
            processo_vinculado_id: null
          },
          {
            id: 'mock-doc-2',
            cliente_nome: 'Roberto Albuquerque',
            documento_tipo: 'Comprovante_Residencia.jpg',
            arquivo_url: '#',
            tamanho_kb: 1228,
            status_validacao: 'PENDENTE',
            processo_vinculado_id: null
          }
        ]);
        setLawyers([{ id: 'mock-l1', full_name: 'Dr. Carlos Silva' }]);
        setClientsList([
          {
            id: 'mock-c1',
            client_name: 'Roberto Albuquerque',
            client_email: 'roberto.albuquerque@gmail.com',
            client_phone: '(11) 99888-7766',
            cpf_cnpj: '123.456.789-00',
            client_type: 'individual',
            lgpd_consent: true,
            created_at: new Date().toISOString()
          }
        ]);
        setLawsuitsList([
          {
            id: 'mock-lawsuit-1',
            process_number: '0012345-67.2024.8.19.0001',
            court: '3ª Vara Cível de Madureira',
            comarca: 'Rio de Janeiro / RJ',
            lawsuit_class: 'Procedimento Comum Cível',
            status: 'Ativo',
            client_id: 'mock-c1',
            client_name: 'Roberto Albuquerque'
          }
        ]);
        setLoading(false);
        return;
      }

      try {
        // Carrega dados de usuário autenticado
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: dbUser } = await supabase
            .from('users')
            .select('full_name, email')
            .eq('id', user.id)
            .single();

          if (dbUser) {
            setLawyerName(dbUser.full_name || 'Dr. Advogado');
            setLawyerEmail(dbUser.email || user.email || '');
          } else {
            setLawyerName(user.user_metadata?.full_name || 'Dr. Advogado');
            setLawyerEmail(user.email || '');
          }
        }

        // Buscar Advogados do escritório
        const { data: dbLawyers } = await supabase
          .from('users')
          .select('id, full_name')
          .eq('role', 'lawyer');
        if (dbLawyers) setLawyers(dbLawyers);

        // Buscar Clientes cadastrados
        await fetchClients();

        // Buscar Processos Iniciais
        await fetchLawsuits();

        // Buscar Prazos Fatais
        const { data: dbPrazos } = await supabase
          .from('prazos_fatais')
          .select('*')
          .order('data_fatal', { ascending: true });
        if (dbPrazos) setDeadlines(dbPrazos);

        // Buscar Documentos Recebidos
        const { data: dbDocs } = await supabase
          .from('documentos_recebidos')
          .select('*')
          .order('created_at', { ascending: false });
        if (dbDocs) setDocuments(dbDocs);

      } catch (err) {
        console.error('Erro ao carregar dados do Supabase:', err);
      } finally {
        setLoading(false);
      }
    };

    loadInitialData();

    // Habilitar escutas em tempo real (Supabase Realtime)
    if (isSupabaseConfigured) {
      const prazosChannel = supabase
        .channel('prazos_realtime_changes')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'prazos_fatais' },
          (payload: any) => {
            if (payload.eventType === 'INSERT') {
              const incoming = payload.new as PrazoFatal;
              setDeadlines(prev => [incoming, ...prev.filter(p => p.id !== incoming.id)].sort((a, b) => new Date(a.data_fatal).getTime() - new Date(b.data_fatal).getTime()));
            } else if (payload.eventType === 'UPDATE') {
              setDeadlines(prev => prev.map(p => p.id === payload.new.id ? (payload.new as PrazoFatal) : p));
            } else if (payload.eventType === 'DELETE') {
              setDeadlines(prev => prev.filter(p => p.id !== payload.old.id));
            }
          }
        )
        .subscribe();

      const docsChannel = supabase
        .channel('docs_realtime_changes')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'documentos_recebidos' },
          (payload: any) => {
            if (payload.eventType === 'INSERT') {
              const incoming = payload.new as DocumentoRecebido;
              setDocuments(prev => [incoming, ...prev.filter(d => d.id !== incoming.id)]);
            } else if (payload.eventType === 'UPDATE') {
              setDocuments(prev => prev.map(d => d.id === payload.new.id ? (payload.new as DocumentoRecebido) : d));
            } else if (payload.eventType === 'DELETE') {
              setDocuments(prev => prev.filter(d => d.id !== payload.old.id));
            }
          }
        )
        .subscribe();

      const lawsuitsChannel = supabase
        .channel('lawsuits_realtime_changes')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'lawsuits' },
          async () => {
            await fetchLawsuits();
          }
        )
        .subscribe();

      const clientsChannel = supabase
        .channel('clients_realtime_changes')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'clients' },
          async () => {
            await fetchClients();
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(prazosChannel);
        supabase.removeChannel(docsChannel);
        supabase.removeChannel(lawsuitsChannel);
        supabase.removeChannel(clientsChannel);
      };
    }
  }, []);

  const handleExtractAcordoFile = async (fileOrBlob: File | Blob, fileName = 'ata-acordo.png') => {
    setExtractingAcordo(true);
    setExtractAcordoError(null);
    try {
      const fd = new FormData();
      const file =
        fileOrBlob instanceof File
          ? fileOrBlob
          : new File([fileOrBlob], fileName, { type: fileOrBlob.type || 'image/png' });
      fd.append('file', file);

      const res = await fetch('/api/ai/extract-acordo', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: {
          process_number: string | null;
          author: string | null;
          defendant: string | null;
          beneficiary: string | null;
          payment_info: string | null;
          penalty_clause: string | null;
          total_amount: string | null;
          summary: string | null;
          installments: Array<{ label: string; due_date: string; amount: string }>;
        };
      };

      if (!res.ok || !json.success || !json.data) {
        setExtractAcordoError(json.error || 'Não foi possível extrair os dados da ata.');
        return;
      }

      const d = json.data;
      let resolvedProc = newProcesso;
      let matchedLawsuitFromAi: ProcessoAtivo | undefined;
      if (d.process_number) {
        const cleanDigits = d.process_number.replace(/\D/g, '');
        matchedLawsuitFromAi = lawsuitsList.find(
          (ls) => ls.process_number.replace(/\D/g, '') === cleanDigits || ls.process_number === d.process_number
        );
        resolvedProc = matchedLawsuitFromAi ? matchedLawsuitFromAi.process_number : d.process_number;
        setNewProcesso(resolvedProc);
        if (matchedLawsuitFromAi) {
          if (!d.author && (matchedLawsuitFromAi.active_parties || matchedLawsuitFromAi.client_name)) {
            setNewAutor(cleanPartyNameForDeadline(matchedLawsuitFromAi.active_parties || matchedLawsuitFromAi.client_name || ''));
          }
          if (!d.defendant && matchedLawsuitFromAi.passive_parties) {
            setNewReu(cleanPartyNameForDeadline(matchedLawsuitFromAi.passive_parties));
          }
        }
      }
      const nextAuthor = d.author ? cleanPartyNameForDeadline(d.author) : newAutor;
      const nextDefendant = d.defendant ? cleanPartyNameForDeadline(d.defendant) : newReu;
      const nextBeneficiary = d.beneficiary || nextAuthor || newAcordoBeneficiario;
      if (d.author) setNewAutor(nextAuthor);
      if (d.defendant) setNewReu(nextDefendant);
      if (d.beneficiary) setNewAcordoBeneficiario(d.beneficiary);
      if (d.payment_info) setNewAcordoPix(d.payment_info);
      // Detecta automaticamente se o pagamento cai na conta do escritório (lado Reclamante)
      const detectedClaimant =
        /torres\s*(?:&|e)\s*silva|55\.?698\.?582|262729597|conta\s+do\s+escrit[oó]rio/i.test(
          `${d.beneficiary || ''} ${d.payment_info || ''}`
        );
      setNewAcordoSide(detectedClaimant ? 'reclamante' : 'reclamada');
      if (d.penalty_clause) setNewAcordoMulta(d.penalty_clause);
      if (d.summary) {
        setNewAcordoAiSummary(
          `${d.summary}${d.total_amount ? ` (Total: ${d.total_amount})` : ''}${d.penalty_clause ? ` • ${d.penalty_clause}` : ''}`
        );
      }

      // Padrão de nomenclatura do acordo: CLIENTE - BENEFICIÁRIO - PROCESSO - PAGAMENTO DE ACORDO
      const clientFirst = cleanPartyNameForDeadline(
        matchedLawsuitFromAi?.client_name || nextDefendant || nextAuthor || ''
      ).toUpperCase();
      const counterParty = cleanPartyNameForDeadline(
        nextBeneficiary && nextBeneficiary.toUpperCase() !== clientFirst
          ? nextBeneficiary
          : nextAuthor.toUpperCase() !== clientFirst
            ? nextAuthor
            : nextDefendant
      ).toUpperCase();
      const autoAcordoTitle = [clientFirst, counterParty, resolvedProc.trim(), 'PAGAMENTO DE ACORDO']
        .filter(Boolean)
        .join(' - ');
      if (autoAcordoTitle) setNewTitulo(autoAcordoTitle);

      if (Array.isArray(d.installments) && d.installments.length > 1) {
        setNewAcordoParcelas(
          d.installments.map((it, idx) => ({
            id: `inst-${Date.now()}-${idx}`,
            label: it.label || `${idx + 1}/${d.installments.length}`,
            due_date: it.due_date || '',
            amount: it.amount || '',
          }))
        );
        setNewAcordoValor(d.installments[0]?.amount || '');
        setNewAcordoParcela(d.installments[0]?.label || '');
        setNewDataFatal(d.installments[0]?.due_date || '');
      } else if (Array.isArray(d.installments) && d.installments.length === 1) {
        setNewAcordoParcelas([]);
        setNewAcordoValor(d.installments[0].amount || d.total_amount || '');
        setNewAcordoParcela(d.installments[0].label || 'Parcela única');
        if (d.installments[0].due_date) setNewDataFatal(d.installments[0].due_date);
      } else if (d.total_amount) {
        setNewAcordoValor(d.total_amount);
      }
    } catch (err: unknown) {
      setExtractAcordoError(err instanceof Error ? err.message : 'Erro ao enviar arquivo para a IA.');
    } finally {
      setExtractingAcordo(false);
    }
  };

  const handlePasteAcordoPrint = async () => {
    setExtractAcordoError(null);
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
        setExtractAcordoError('Use Ctrl+V dentro deste modal ou clique em "Subir PDF ou Print".');
        return;
      }
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const imgType = it.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await it.getType(imgType);
          await handleExtractAcordoFile(blob, 'print-ata-acordo.png');
          return;
        }
      }
      setExtractAcordoError('Nenhuma imagem encontrada na área de transferência. Tire o print (Win + Shift + S) e clique novamente.');
    } catch {
      setExtractAcordoError('O navegador bloqueou o botão de colar. Aperte Ctrl+V aqui dentro ou use "Subir PDF ou Print".');
    }
  };

  // 2. Ações de Prazos Fatais
  const handleCreateDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    const hasBatchAcordo = newIsAcordo && newAcordoParcelas.length > 0;
    const validBatchParcelas = hasBatchAcordo
      ? newAcordoParcelas.filter((p) => p.due_date.trim())
      : [];

    if (isSavingDeadline || !newProcesso || !newTitulo) return;
    if (hasBatchAcordo && validBatchParcelas.length === 0) {
      alert('Preencha a data de vencimento de pelo menos uma parcela do acordo.');
      return;
    }
    if (!hasBatchAcordo && !newDataFatal) return;

    setIsSavingDeadline(true);

    const matchedLawsuit = lawsuitsList.find((ls) => ls.process_number === newProcesso);
    const resolvedAutor = newAutor.trim() || matchedLawsuit?.active_parties || matchedLawsuit?.client_name || '';
    const resolvedReu = newReu.trim() || matchedLawsuit?.passive_parties || '';
    const resolvedClientName = matchedLawsuit?.client_name || resolvedReu || resolvedAutor || null;

    const buildAcordoTitleForParcela = (parcelaLabel?: string) => {
      const trimmedManual = newTitulo.trim();
      const suffix = parcelaLabel?.trim() ? ` (${parcelaLabel.trim()})` : '';
      // Se o advogado já tem a nomenclatura completa (com nº do processo ou traços), preserva exatamente como está!
      if (
        trimmedManual &&
        (isAlreadyStandardDeadlineTitle(trimmedManual, newProcesso) ||
          (trimmedManual.includes(' - ') && trimmedManual.toUpperCase() !== 'PAGAMENTO DE ACORDO'))
      ) {
        return suffix && !trimmedManual.endsWith(suffix)
          ? `${trimmedManual}${suffix}`
          : trimmedManual;
      }
      const clientFirst = cleanPartyNameForDeadline(
        matchedLawsuit?.client_name || resolvedReu || resolvedAutor
      ).toUpperCase();
      const benefOrOther = cleanPartyNameForDeadline(
        newAcordoBeneficiario.trim() ||
          (resolvedAutor.toUpperCase() !== clientFirst ? resolvedAutor : resolvedReu)
      ).toUpperCase();
      return [
        clientFirst,
        benefOrOther && benefOrOther !== clientFirst ? benefOrOther : '',
        newProcesso.trim(),
        `PAGAMENTO DE ACORDO${suffix}`,
      ]
        .filter(Boolean)
        .join(' - ');
    };

    const itemsToInsert = hasBatchAcordo
      ? validBatchParcelas.map((p) => {
          const tituloItem = buildAcordoTitleForParcela(p.label || 'Parcela');
          const isoDate = newHorario
            ? new Date(`${p.due_date}T${newHorario}:00`).toISOString()
            : new Date(`${p.due_date}T18:00:00`).toISOString();
          const acordoDossier = createEmptyDossier('PRAZO');
          acordoDossier.isSettlementPayment = true;
          acordoDossier.settlementSide = newAcordoSide;
          acordoDossier.settlementFeeMode = newAcordoFeeMode;
          acordoDossier.settlementFeePercent = Math.max(
            0,
            Math.min(100, Number(newAcordoFeePercent) || 30)
          );
          acordoDossier.settlementFixedFeeAmount =
            newAcordoFeeMode === 'valor_fixo' ? newAcordoFixedFee.trim() : '';
          acordoDossier.settlementFeeLabel = newAcordoFeeLabel.trim();
          acordoDossier.settlementClientPix = newAcordoClientPix.trim();
          acordoDossier.settlementAmount = (p.amount || newAcordoValor).trim();
          acordoDossier.settlementBeneficiary = newAcordoBeneficiario.trim();
          acordoDossier.settlementInstallment = p.label.trim();
          acordoDossier.settlementPaymentInfo = newAcordoPix.trim();
          if (newAcordoMulta.trim()) acordoDossier.originNote = `Multa/Observação do acordo: ${newAcordoMulta.trim()}`;
          return {
            core: {
              processo_numero: newProcesso,
              titulo: tituloItem,
              data_fatal: isoDate,
              prioridade: newPrioridade,
              status: 'PENDENTE' as const,
              responsavel_id: newResponsavel || null,
              protocolo_comprovante_url: null,
            },
            extended: {
              processo_numero: newProcesso,
              titulo: tituloItem,
              data_fatal: isoDate,
              prioridade: newPrioridade,
              status: 'PENDENTE' as const,
              responsavel_id: newResponsavel || null,
              protocolo_comprovante_url: null,
              tipo: 'PRAZO' as const,
              horario: newHorario || null,
              cliente_nome: resolvedClientName,
              observacoes: serializeDossier(acordoDossier),
            },
          };
        })
      : (() => {
          const finalTitulo = newIsAcordo
            ? buildAcordoTitleForParcela(newAcordoParcela)
            : isAlreadyStandardDeadlineTitle(newTitulo, newProcesso)
              ? newTitulo.trim()
              : buildStandardDeadlineTitle({
                  autor: resolvedAutor,
                  reu: resolvedReu,
                  processo: newProcesso,
                  tipoPrazo: newTitulo.trim(),
                  fallbackTipo: newTipoPrazo,
                });
          const isoDate = newHorario
            ? new Date(`${newDataFatal}T${newHorario}:00`).toISOString()
            : new Date(`${newDataFatal}T18:00:00`).toISOString();
          let observacoesPayload: string | null = null;
          if (newIsAcordo) {
            const acordoDossier = createEmptyDossier('PRAZO');
            acordoDossier.isSettlementPayment = true;
            acordoDossier.settlementSide = newAcordoSide;
            acordoDossier.settlementFeeMode = newAcordoFeeMode;
            acordoDossier.settlementFeePercent = Math.max(
              0,
              Math.min(100, Number(newAcordoFeePercent) || 30)
            );
            acordoDossier.settlementFixedFeeAmount =
              newAcordoFeeMode === 'valor_fixo' ? newAcordoFixedFee.trim() : '';
            acordoDossier.settlementFeeLabel = newAcordoFeeLabel.trim();
            acordoDossier.settlementClientPix = newAcordoClientPix.trim();
            acordoDossier.settlementAmount = newAcordoValor.trim();
            acordoDossier.settlementBeneficiary = newAcordoBeneficiario.trim();
            acordoDossier.settlementInstallment = newAcordoParcela.trim();
            acordoDossier.settlementPaymentInfo = newAcordoPix.trim();
            if (newAcordoMulta.trim()) acordoDossier.originNote = `Multa/Observação do acordo: ${newAcordoMulta.trim()}`;
            observacoesPayload = serializeDossier(acordoDossier);
          }
          const core = {
            processo_numero: newProcesso,
            titulo: finalTitulo,
            data_fatal: isoDate,
            prioridade: newPrioridade,
            status: 'PENDENTE' as const,
            responsavel_id: newResponsavel || null,
            protocolo_comprovante_url: null,
          };
          return [
            {
              core,
              extended: {
                ...core,
                tipo: newTipoPrazo,
                horario: newHorario || null,
                cliente_nome: resolvedAutor || matchedLawsuit?.client_name || null,
                ...(observacoesPayload ? { observacoes: observacoesPayload } : {}),
              },
            },
          ];
        })();

    try {
      const insertedAll: PrazoFatal[] = [];

      if (isSupabaseConfigured) {
        const { data, error } = await supabase
          .from('prazos_fatais')
          .insert(itemsToInsert.map((x) => x.extended))
          .select();

        if (error) {
          if (/column|schema cache/i.test(error.message)) {
            const { data: fallbackData, error: fallbackError } = await supabase
              .from('prazos_fatais')
              .insert(itemsToInsert.map((x) => x.core))
              .select();
            if (fallbackError) throw fallbackError;
            if (Array.isArray(fallbackData)) {
              fallbackData.forEach((row, idx) => {
                insertedAll.push({
                  ...(row as PrazoFatal),
                  tipo: itemsToInsert[idx]?.extended.tipo || newTipoPrazo,
                  horario: itemsToInsert[idx]?.extended.horario || null,
                  observacoes: itemsToInsert[idx]?.extended.observacoes,
                });
              });
            }
          } else {
            throw error;
          }
        } else if (Array.isArray(data)) {
          insertedAll.push(...(data as PrazoFatal[]));
        }
      } else {
        itemsToInsert.forEach((item, idx) => {
          insertedAll.push({
            id: `prazo-mock-${Date.now()}-${idx}`,
            ...item.extended,
          });
        });
      }

      if (insertedAll.length > 0) {
        const insertedIds = new Set(insertedAll.map((d) => d.id));
        setDeadlines((prev) =>
          [...insertedAll, ...prev.filter((p) => !insertedIds.has(p.id))].sort(
            (a, b) => new Date(a.data_fatal).getTime() - new Date(b.data_fatal).getTime()
          )
        );
      }

      setNewProcesso('');
      setNewAutor('');
      setNewReu('');
      setNewTitulo('');
      setNewPresetId('');
      setNewCalcSummary('');
      setNewDataFatal('');
      setNewPrioridade('ALTA');
      setNewResponsavel('');
      setNewTipoPrazo('PRAZO');
      setNewIsAcordo(false);
      setNewAcordoSide('reclamante');
      setNewAcordoFeeMode('percentual');
      setNewAcordoFeePercent('30');
      setNewAcordoFixedFee('');
      setNewAcordoFeeLabel('');
      setNewAcordoClientPix('');
      setNewAcordoValor('');
      setNewAcordoBeneficiario('');
      setNewAcordoParcela('');
      setNewAcordoPix('');
      setNewAcordoMulta('');
      setNewAcordoAiSummary('');
      setNewAcordoParcelas([]);
      setExtractAcordoError(null);
      setNewHorario('');
      setShowAddModal(false);
    } catch (err: any) {
      alert('Erro ao cadastrar prazo: ' + err.message);
    } finally {
      setIsSavingDeadline(false);
    }
  };

  const handleUpdateDeadlineDossier = async (updated: {
    id: string;
    titulo: string;
    data_fatal: string;
    prioridade: 'ALTA' | 'MEDIA' | 'BAIXA';
    responsavel_id: string | null;
    tipo: 'PRAZO' | 'AUDIENCIA';
    horario: string | null;
    observacoes: string;
  }) => {
    if (isSupabaseConfigured) {
      const { error } = await supabase
        .from('prazos_fatais')
        .update({
          titulo: updated.titulo,
          data_fatal: updated.data_fatal,
          prioridade: updated.prioridade,
          responsavel_id: updated.responsavel_id,
          tipo: updated.tipo,
          horario: updated.horario,
          observacoes: updated.observacoes,
        })
        .eq('id', updated.id);
      if (error) {
        alert('Erro ao salvar dossiê no Supabase: ' + error.message);
        return;
      }
    }
    setDeadlines((prev) =>
      prev
        .map((p) => (p.id === updated.id ? { ...p, ...updated } : p))
        .sort((a, b) => new Date(a.data_fatal).getTime() - new Date(b.data_fatal).getTime())
    );
    setSelectedDeadlineForDetail((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
  };

  const handleDeleteDeadline = async (id: string) => {
    if (!confirm('Deseja realmente excluir este compromisso?')) return;
    if (isSupabaseConfigured) {
      try {
        // 1. Tenta exclusão direta verificando se realmente removeu 1 linha
        const { data: deletedRows, error } = await supabase
          .from('prazos_fatais')
          .delete()
          .eq('id', id)
          .select('id');

        if (error) throw error;

        // 2. Se RLS bloqueou silenciosamente (0 linhas removidas), usa rota autenticada do servidor
        if (!deletedRows || deletedRows.length === 0) {
          const { data: sessionData } = await supabase.auth.getSession();
          const accessToken = sessionData.session?.access_token;
          const res = await fetch(`/api/prazos/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
          });
          const resData = await res.json();
          if (!res.ok) {
            throw new Error(resData.error || 'Sem permissão para excluir o registro no banco.');
          }
        }
      } catch (err: any) {
        alert('Erro ao excluir prazo: ' + err.message);
        return;
      }
    }
    setDeadlines(prev => prev.filter(p => p.id !== id));
  };

  const uploadProtocolReceipt = async (
    deadlineId: string,
    file: File
  ): Promise<{ receiptUrl: string; receiptStoragePath: string; receiptSha256: string; receiptSizeKb: number }> => {
    const receiptSha256 = await computeFileSha256(file);
    const receiptSizeKb = Math.max(1, Math.round(file.size / 1024));
    let receiptUrl = '';
    let receiptStoragePath = '';

    if (isSupabaseConfigured) {
      try {
        const fileExt = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
        const fileName = `${deadlineId}_${Date.now()}.${fileExt}`;
        const filePath = `comprovantes/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('process-documents')
          .upload(filePath, file, { upsert: true });

        if (!uploadError) {
          const { data } = supabase.storage
            .from('process-documents')
            .getPublicUrl(filePath);
          if (data?.publicUrl) {
            receiptUrl = data.publicUrl;
            receiptStoragePath = filePath;
          }
        }
      } catch {
        // Fallback abaixo para garantir que o comprovante nunca se perca
      }
    }

    if (!receiptUrl) {
      const maxInlineBytes = 1.5 * 1024 * 1024; // 1.5 MB
      if (file.size > maxInlineBytes) {
        throw new Error(
          'O bucket de arquivos do Supabase recusou o upload e o PDF excede 1,5 MB para armazenamento interno. Reduza o arquivo ou verifique as permissões do bucket "process-documents".'
        );
      }
      receiptUrl = await fileToDataUrl(file);
    }

    return { receiptUrl, receiptStoragePath, receiptSha256, receiptSizeKb };
  };

  const resetCompleteModal = () => {
    setShowCompleteModal(false);
    setSelectedDeadline(null);
    setProtocoloNum('');
    setComprovanteFile(null);
    setDepositReceiptFile(null);
    setTransferReceiptFile(null);
    setCompleteFeePercent('30');
    setLaunchOfficeFeeInFinancials(true);
    setCompletionNotes('');
    setAllowWithoutReceipt(false);
    setCompletionError('');
  };

  const openCompleteModalForDeadline = (dl: PrazoFatal) => {
    const parsed = parseDossier(dl.observacoes, dl.tipo || 'PRAZO');
    setSelectedDeadline(dl);
    setProtocoloNum('');
    setComprovanteFile(null);
    setDepositReceiptFile(null);
    setTransferReceiptFile(null);
    setCompleteFeePercent(String(parsed.settlementFeePercent ?? 30));
    setLaunchOfficeFeeInFinancials(!parsed.settlementFeeLaunched);
    setCompletionNotes('');
    setCompletionError('');
    setShowCompleteModal(true);
  };

  const handleCompleteDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeadline) return;

    const cleanProtocol = protocoloNum.trim();
    setCompletionError('');
    setIsCompleting(true);

    try {
      const nowIso = new Date().toISOString();
      const existingDossier = parseDossier(
        selectedDeadline.observacoes,
        selectedDeadline.tipo || 'PRAZO'
      );
      const isClaimantAcordo = isClaimantSettlement(existingDossier);

      let receiptUrl = '';
      let receiptStoragePath = '';
      let receiptFileName = '';
      let receiptSizeKb = 0;
      let receiptSha256 = '';

      let nextDepositUrl = existingDossier.settlementDepositReceiptUrl || '';
      let nextDepositName = existingDossier.settlementDepositReceiptName || '';
      let nextTransferUrl = existingDossier.settlementClientTransferReceiptUrl || '';
      let nextTransferName = existingDossier.settlementClientTransferReceiptName || '';
      let nextFeeLaunched = Boolean(existingDossier.settlementFeeLaunched);
      const appliedFeePercent = Math.max(
        0,
        Math.min(100, Number(completeFeePercent) || existingDossier.settlementFeePercent || 30)
      );

      if (isClaimantAcordo) {
        if (depositReceiptFile) {
          const upDep = await uploadProtocolReceipt(
            `${selectedDeadline.id}-reclamada`,
            depositReceiptFile
          );
          nextDepositUrl = upDep.receiptUrl;
          nextDepositName = depositReceiptFile.name;
          receiptUrl = upDep.receiptUrl;
          receiptStoragePath = upDep.receiptStoragePath;
          receiptFileName = depositReceiptFile.name;
          receiptSizeKb = upDep.receiptSizeKb;
          receiptSha256 = upDep.receiptSha256;
        }
        if (transferReceiptFile) {
          const upTrf = await uploadProtocolReceipt(
            `${selectedDeadline.id}-repasse`,
            transferReceiptFile
          );
          nextTransferUrl = upTrf.receiptUrl;
          nextTransferName = transferReceiptFile.name;
          receiptUrl = upTrf.receiptUrl;
          receiptStoragePath = upTrf.receiptStoragePath;
          receiptFileName = transferReceiptFile.name;
          receiptSizeKb = upTrf.receiptSizeKb;
          receiptSha256 = upTrf.receiptSha256;
        }
        if (!receiptUrl) {
          receiptUrl = nextTransferUrl || nextDepositUrl || '';
          receiptFileName = nextTransferName || nextDepositName || '';
        }

        // Lança automaticamente a cota de honorários do escritório (30%) em Controle de Honorários
        const split = computeSettlementSplit(existingDossier.settlementAmount, appliedFeePercent, {
          feeMode: existingDossier.settlementFeeMode,
          fixedFeeRaw: existingDossier.settlementFixedFeeAmount,
          feeLabel: existingDossier.settlementFeeLabel,
        });
        if (launchOfficeFeeInFinancials && !nextFeeLaunched && split.officeFee > 0) {
          const todayDateKey = toDateKey(new Date());
          const clientLabel =
            selectedDeadline.cliente_nome ||
            existingDossier.settlementBeneficiary ||
            'Cliente';
          const parcelaTxt = existingDossier.settlementInstallment
            ? ` — Parcela ${existingDossier.settlementInstallment}`
            : '';
          const feeRow = {
            client_name: clientLabel,
            client_whatsapp: existingDossier.clientWhatsapp || '',
            process_number: selectedDeadline.processo_numero,
            description: `Honorários de Acordo (${split.feePercent}%)${parcelaTxt}`,
            entry_type: 'exito',
            amount: split.officeFee,
            due_date: todayDateKey,
            paid_at: todayDateKey,
            status: 'pago',
            installment_label: `Acordo ${split.feePercent}%`,
            notes: `Depósito bruto ${split.grossFormatted} • Repasse cliente (${split.clientPercent}%): ${split.clientNetFormatted}`,
          };

          if (isSupabaseConfigured) {
            const { error: finErr } = await supabase
              .from('financial_entries')
              .insert(feeRow);
            if (!finErr) nextFeeLaunched = true;
          } else {
            nextFeeLaunched = true;
          }
        }
      } else if (comprovanteFile) {
        const uploaded = await uploadProtocolReceipt(selectedDeadline.id, comprovanteFile);
        receiptUrl = uploaded.receiptUrl;
        receiptStoragePath = uploaded.receiptStoragePath;
        receiptFileName = comprovanteFile.name;
        receiptSizeKb = uploaded.receiptSizeKb;
        receiptSha256 = uploaded.receiptSha256;
      }

      const previousFulfillment = resolveFulfillment(selectedDeadline);
      const previousHistory = previousFulfillment?.history || [];

      const eventDetails = [
        cleanProtocol ? `Protocolo: ${cleanProtocol}` : '',
        isClaimantAcordo && nextDepositName ? `Reclamada: ${nextDepositName}` : '',
        isClaimantAcordo && nextTransferName ? `Repasse: ${nextTransferName}` : '',
        !isClaimantAcordo && receiptFileName
          ? `Anexo: ${receiptFileName} (${receiptSizeKb} KB${receiptSha256 ? `, SHA-256 ${receiptSha256.slice(0, 10)}…` : ''})`
          : '',
        completionNotes.trim() ? `Obs.: ${completionNotes.trim()}` : '',
      ]
        .filter(Boolean)
        .join(' • ');

      const fulfillment: DeadlineFulfillmentAudit = {
        protocolNumber: cleanProtocol,
        receiptUrl,
        receiptStoragePath,
        receiptFileName,
        receiptSizeKb,
        receiptSha256,
        completedBy: lawyerName || 'Advogado logado',
        completedByEmail: lawyerEmail || '',
        completedAt: nowIso,
        completionNotes: completionNotes.trim(),
        declaredWithoutReceipt: !receiptUrl,
        auditStatus: 'auditado_ok',
        auditedBy: '',
        auditedByEmail: '',
        auditedAt: '',
        auditNotes: '',
        history: [
          ...previousHistory,
          {
            id: `evt-${Date.now()}`,
            action: 'concluido',
            actor: lawyerName || 'Advogado logado',
            actorEmail: lawyerEmail || '',
            at: nowIso,
            detail: eventDetails || 'Prazo marcado como cumprido.',
          },
        ],
      };

      const nextObservacoes = serializeDossier({
        ...existingDossier,
        ...(isClaimantAcordo
          ? {
              settlementSide: 'reclamante' as const,
              settlementFeePercent: appliedFeePercent,
              settlementDepositReceived: true,
              settlementDepositReceivedAt: existingDossier.settlementDepositReceivedAt || nowIso,
              settlementDepositReceiptUrl: nextDepositUrl,
              settlementDepositReceiptName: nextDepositName,
              settlementClientTransferred: true,
              settlementClientTransferredAt: existingDossier.settlementClientTransferredAt || nowIso,
              settlementClientTransferReceiptUrl: nextTransferUrl,
              settlementClientTransferReceiptName: nextTransferName,
              settlementFeeLaunched: nextFeeLaunched,
            }
          : {}),
        fulfillment,
      });

      const columnProofValue =
        receiptUrl && !receiptUrl.startsWith('data:')
          ? receiptUrl
          : cleanProtocol || 'Finalizado';

      if (isSupabaseConfigured) {
        const { error } = await supabase
          .from('prazos_fatais')
          .update({
            status: 'CONCLUIDO',
            protocolo_comprovante_url: columnProofValue,
            observacoes: nextObservacoes,
          })
          .eq('id', selectedDeadline.id);

        if (error) throw error;
      }

      const updatedPatch: Partial<PrazoFatal> = {
        status: 'CONCLUIDO',
        protocolo_comprovante_url: columnProofValue,
        observacoes: nextObservacoes,
      };

      setDeadlines((prev) =>
        prev.map((p) => (p.id === selectedDeadline.id ? { ...p, ...updatedPatch } : p))
      );
      setSelectedDeadlineForDetail((prev) =>
        prev && prev.id === selectedDeadline.id ? { ...prev, ...updatedPatch } : prev
      );

      resetCompleteModal();
    } catch (err: unknown) {
      setCompletionError(err instanceof Error ? err.message : 'Erro ao concluir prazo.');
    } finally {
      setIsCompleting(false);
    }
  };

  const handleReopenDeadline = async (deadline: PrazoFatal) => {
    const nowIso = new Date().toISOString();
    const existingDossier = parseDossier(deadline.observacoes, deadline.tipo || 'PRAZO');
    const previousHistory = existingDossier.fulfillment?.history || [];

    const nextObservacoes = serializeDossier({
      ...existingDossier,
      fulfillment: existingDossier.fulfillment
        ? {
            ...existingDossier.fulfillment,
            auditStatus: 'pendente_conferencia',
            auditNotes: '',
            history: [
              ...previousHistory,
              {
                id: `evt-${Date.now()}`,
                action: 'contestado_reaberto',
                actor: lawyerName || 'Advogado',
                actorEmail: lawyerEmail || '',
                at: nowIso,
                detail: 'Retornado para a fila de prazos pendentes.',
              },
            ],
          }
        : null,
    });

    if (isSupabaseConfigured) {
      const { error } = await supabase
        .from('prazos_fatais')
        .update({
          status: 'PENDENTE',
          observacoes: nextObservacoes,
        })
        .eq('id', deadline.id);

      if (error) {
        alert('Erro ao retornar prazo para a fila: ' + error.message);
        return;
      }
    }

    const updatedPatch: Partial<PrazoFatal> = {
      status: 'PENDENTE',
      observacoes: nextObservacoes,
    };

    setDeadlines((prev) =>
      prev.map((p) => (p.id === deadline.id ? { ...p, ...updatedPatch } : p))
    );
    setSelectedDeadlineForDetail((prev) =>
      prev && prev.id === deadline.id ? { ...prev, ...updatedPatch } : prev
    );
  };

  const handleAuditDeadline = async (
    deadline: PrazoFatal,
    payload:
      | { action: 'approve'; notes: string }
      | { action: 'contest_reopen'; notes: string }
      | { action: 'attach_receipt'; protocolNumber: string; file: File | null; notes: string }
  ) => {
    const nowIso = new Date().toISOString();
    const existingDossier = parseDossier(deadline.observacoes, deadline.tipo || 'PRAZO');
    const current = resolveFulfillment(deadline) || {
      protocolNumber: '',
      receiptUrl: '',
      receiptStoragePath: '',
      receiptFileName: '',
      receiptSizeKb: 0,
      receiptSha256: '',
      completedBy: lawyerName || 'Advogado',
      completedByEmail: lawyerEmail || '',
      completedAt: nowIso,
      completionNotes: '',
      declaredWithoutReceipt: true,
      auditStatus: 'pendente_conferencia' as const,
      auditedBy: '',
      auditedByEmail: '',
      auditedAt: '',
      auditNotes: '',
      history: [],
    };

    let nextStatus: PrazoFatal['status'] = deadline.status;
    let nextFulfillment: DeadlineFulfillmentAudit = { ...current };

    if (payload.action === 'approve') {
      nextFulfillment = {
        ...current,
        auditStatus: 'auditado_ok',
        auditedBy: lawyerName || 'Sócio Revisor',
        auditedByEmail: lawyerEmail || '',
        auditedAt: nowIso,
        auditNotes: payload.notes.trim(),
        history: [
          ...current.history,
          {
            id: `evt-${Date.now()}`,
            action: 'auditado_ok',
            actor: lawyerName || 'Sócio Revisor',
            actorEmail: lawyerEmail || '',
            at: nowIso,
            detail: payload.notes.trim() || 'Cumprimento conferido e aprovado na auditoria.',
          },
        ],
      };
    } else if (payload.action === 'contest_reopen') {
      if (!payload.notes.trim()) {
        throw new Error('Informe o motivo da contestação para reabrir o prazo.');
      }
      nextStatus = 'PENDENTE';
      nextFulfillment = {
        ...current,
        auditStatus: 'reaberto_divergencia',
        auditedBy: lawyerName || 'Sócio Revisor',
        auditedByEmail: lawyerEmail || '',
        auditedAt: nowIso,
        auditNotes: payload.notes.trim(),
        history: [
          ...current.history,
          {
            id: `evt-${Date.now()}`,
            action: 'contestado_reaberto',
            actor: lawyerName || 'Sócio Revisor',
            actorEmail: lawyerEmail || '',
            at: nowIso,
            detail: `Prazo contestado e reaberto: ${payload.notes.trim()}`,
          },
        ],
      };
    } else if (payload.action === 'attach_receipt') {
      let receiptUrl = current.receiptUrl;
      let receiptStoragePath = current.receiptStoragePath || '';
      let receiptFileName = current.receiptFileName;
      let receiptSizeKb = current.receiptSizeKb;
      let receiptSha256 = current.receiptSha256;

      if (payload.file) {
        const uploaded = await uploadProtocolReceipt(deadline.id, payload.file);
        receiptUrl = uploaded.receiptUrl;
        receiptStoragePath = uploaded.receiptStoragePath;
        receiptFileName = payload.file.name;
        receiptSizeKb = uploaded.receiptSizeKb;
        receiptSha256 = uploaded.receiptSha256;
      }

      const nextProtocol = payload.protocolNumber.trim() || current.protocolNumber;
      const detailParts = [
        nextProtocol ? `Protocolo: ${nextProtocol}` : '',
        payload.file
          ? `Anexo: ${payload.file.name} (${receiptSizeKb} KB${receiptSha256 ? `, SHA-256 ${receiptSha256.slice(0, 10)}…` : ''})`
          : '',
        payload.notes.trim() ? `Obs.: ${payload.notes.trim()}` : '',
      ].filter(Boolean);

      nextFulfillment = {
        ...current,
        protocolNumber: nextProtocol,
        receiptUrl,
        receiptStoragePath,
        receiptFileName,
        receiptSizeKb,
        receiptSha256,
        completionNotes: payload.notes.trim() || current.completionNotes,
        declaredWithoutReceipt: !receiptUrl,
        history: [
          ...current.history,
          {
            id: `evt-${Date.now()}`,
            action: 'comprovante_anexado',
            actor: lawyerName || 'Advogado',
            actorEmail: lawyerEmail || '',
            at: nowIso,
            detail: detailParts.join(' • ') || 'Dados de comprovação atualizados.',
          },
        ],
      };
    }

    const nextObservacoes = serializeDossier({
      ...existingDossier,
      fulfillment: nextFulfillment,
    });

    const columnProofValue =
      nextFulfillment.receiptUrl && !nextFulfillment.receiptUrl.startsWith('data:')
        ? nextFulfillment.receiptUrl
        : nextFulfillment.protocolNumber || deadline.protocolo_comprovante_url || 'COMPROVANTE_ANEXADO_DOSSIE';

    if (isSupabaseConfigured) {
      const { error } = await supabase
        .from('prazos_fatais')
        .update({
          status: nextStatus,
          protocolo_comprovante_url: columnProofValue,
          observacoes: nextObservacoes,
        })
        .eq('id', deadline.id);

      if (error) throw error;
    }

    const updatedPatch: Partial<PrazoFatal> = {
      status: nextStatus,
      protocolo_comprovante_url: columnProofValue,
      observacoes: nextObservacoes,
    };

    setDeadlines((prev) =>
      prev.map((p) => (p.id === deadline.id ? { ...p, ...updatedPatch } : p))
    );
    setSelectedDeadlineForDetail((prev) =>
      prev && prev.id === deadline.id ? { ...prev, ...updatedPatch } : prev
    );
  };

  const applyAutoMatchedClient = (
    activeParties?: string | null,
    passiveParties?: string | null,
    legalRepresentative?: string | null
  ) => {
    const activeList = String(activeParties || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const passiveList = String(passiveParties || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const repList = String(legalRepresentative || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const allParties = [...repList, ...activeList, ...passiveList];

    const matched = clientsList.find((c) => {
      const cname = normalizeClientName(c.client_name);
      return allParties.some((party) => {
        const pNorm = normalizeClientName(party);
        if (!cname || !pNorm) return false;
        if (cname === pNorm || cname.includes(pNorm) || pNorm.includes(cname)) return true;
        // Tolera pequenas variações (ex.: "Kassiane Guedes de Mota" vs "Kassiane Guedes da Mota")
        const cTokens = cname.split(' ').filter((t) => t.length >= 3);
        const pTokens = pNorm.split(' ').filter((t) => t.length >= 3);
        if (cTokens.length >= 2 && pTokens.length >= 2) {
          const common = pTokens.filter((t) => cTokens.includes(t));
          return common.length >= Math.min(cTokens.length, pTokens.length);
        }
        return false;
      });
    });

    if (matched) {
      setProcClientId(matched.id);
    } else if (activeList.length > 0 && passiveList.length === 0) {
      setProcClientId(`__AUTO_NAME__:${activeList[0]}`);
    } else if (passiveList.length > 0 && activeList.length === 0) {
      setProcClientId(`__AUTO_NAME__:${passiveList[0]}`);
    } else if (activeList.length > 0) {
      setProcClientId(`__AUTO_NAME__:${activeList[0]}`);
    }
  };

  const applyExtractedLawsuitFields = (parsed: {
    process_number?: string | null;
    parent_process_number?: string | null;
    court?: string | null;
    comarca?: string | null;
    lawsuit_class?: string | null;
    value_of_cause?: string | null;
    distribution_date?: string | null;
    active_parties?: string | null;
    passive_parties?: string | null;
    legal_representative?: string | null;
    status?: 'Ativo' | 'Suspenso' | 'Arquivado' | null;
    display_status?: LawsuitDisplayStatus | null;
    is_secret?: boolean;
    movements?: Array<{ title: string; description_leiga: string; event_date: string }>;
  }) => {
    if (parsed.process_number) setProcNumber(parsed.process_number);
    if (parsed.court) setProcCourt(parsed.court);
    if (parsed.comarca) setProcComarca(parsed.comarca);
    if (parsed.lawsuit_class) setProcClass(parsed.lawsuit_class);
    if (parsed.value_of_cause) setProcValueOfCause(parsed.value_of_cause);
    if (parsed.distribution_date) setProcDistributionDate(parsed.distribution_date);
    if (parsed.active_parties) setProcActiveParties(parsed.active_parties);
    if (parsed.passive_parties) setProcPassiveParties(parsed.passive_parties);
    if (parsed.display_status) {
      setProcStatus(parsed.display_status);
    } else if (parsed.status) {
      setProcStatus(parsed.status);
    }
    if (typeof parsed.is_secret === 'boolean') {
      setProcIsSecret(parsed.is_secret);
    }
    if (parsed.parent_process_number) {
      const parentDigits = parsed.parent_process_number.replace(/\D/g, '');
      const matchedParent = lawsuitsList.find(
        (l) =>
          l.process_number === parsed.parent_process_number ||
          (parentDigits.length >= 15 && l.process_number.replace(/\D/g, '') === parentDigits)
      );
      if (matchedParent) {
        setProcParentLawsuitId(matchedParent.id);
        setProcIncidentType(inferIncidentTypeFromClass(parsed.lawsuit_class));
        // Se o principal já tem cliente vinculado, herda automaticamente caso não dê match por nome
        if (matchedParent.client_id) {
          setProcClientId(matchedParent.client_id);
        }
      }
    }
    if (Array.isArray(parsed.movements) && parsed.movements.length > 0) {
      setProcMovements(parsed.movements);
    }
    const effectiveActive = parsed.active_parties || procActiveParties;
    const effectivePassive = parsed.passive_parties || procPassiveParties;
    if (effectiveActive || effectivePassive || parsed.legal_representative) {
      applyAutoMatchedClient(effectiveActive, effectivePassive, parsed.legal_representative);
    }
  };

  const extractLawsuitFromScreenshotFile = async (file: File | Blob) => {
    setShowEsajPasteBox(true);
    setImportPasteMode('screenshot');
    setScreenshotFeedback(null);
    setIsExtractingScreenshot(true);

    try {
      const fileName = file instanceof File ? file.name : 'print-processo.png';
      const isPdf =
        file.type === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf');

      if (isPdf) {
        setScreenshotPreviewUrl(null);
        setScreenshotFileName(fileName);
      } else {
        setScreenshotFileName(null);
        // Gera prévia visual da imagem colada/selecionada
        const previewDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Falha ao ler a imagem.'));
          reader.readAsDataURL(file);
        });
        setScreenshotPreviewUrl(previewDataUrl);
      }

      const formData = new FormData();
      const uploadFile =
        file instanceof File
          ? file
          : new File([file], 'print-processo.png', { type: file.type || 'image/png' });
      formData.append('image', uploadFile);

      const res = await fetch('/api/lawsuits/extract-from-screenshot', {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();

      if (!res.ok || !json.success || !json.data) {
        setScreenshotFeedback({
          type: 'error',
          message:
            json?.error ||
            'Não foi possível ler os dados deste arquivo. Tente um PDF de consulta processual ou print mais nítido.',
        });
        return;
      }

      const data = json.data;
      applyExtractedLawsuitFields(data);

      const sysLabel =
        data.detected_system === 'eproc'
          ? 'eproc'
          : data.detected_system === 'esaj'
            ? 'e-SAJ'
            : data.detected_system === 'pje'
              ? 'PJe'
              : 'Tribunal';

      const extras: string[] = [];
      if (Array.isArray(data.movements) && data.movements.length > 0) {
        extras.push(`${data.movements.length} andamento(s) capturado(s)`);
      }
      if (data.display_status) extras.push(`Status: ${data.display_status}`);
      if (data.is_secret) extras.push('Segredo de Justiça');
      if (data.parent_process_number) extras.push(`Principal: ${data.parent_process_number}`);

      const sourceLabel = isPdf ? 'PDF' : 'print';
      setScreenshotFeedback({
        type: 'success',
        message: `${json.fieldsFilled || 0} campo(s) preenchido(s) via ${sourceLabel} (${sysLabel})${
          extras.length ? ` • ${extras.join(' • ')}` : ''
        }`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao enviar arquivo para leitura por IA.';
      setScreenshotFeedback({ type: 'error', message: msg });
    } finally {
      setIsExtractingScreenshot(false);
    }
  };

  const handleReadScreenshotFromClipboard = async () => {
    setScreenshotFeedback(null);
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
        setScreenshotFeedback({
          type: 'error',
          message:
            'Pressione Ctrl + V agora (com este modal aberto) para colar o print diretamente da sua área de transferência.',
        });
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          await extractLawsuitFromScreenshotFile(blob);
          return;
        }
      }
      setScreenshotFeedback({
        type: 'error',
        message:
          'Nenhuma imagem encontrada na área de transferência. Tire um print da tela do processo (Win + Shift + S ou PrtSc) e clique aqui novamente (ou pressione Ctrl + V).',
      });
    } catch {
      setScreenshotFeedback({
        type: 'error',
        message:
          'Seu navegador bloqueou a leitura automática do botão: basta pressionar Ctrl + V agora com este modal aberto que lemos o print na hora!',
      });
    }
  };

  const closeAddProcessModal = () => {
    setShowAddProcessModal(false);
    setScreenshotPreviewUrl(null);
    setScreenshotFileName(null);
    setScreenshotFeedback(null);
    setIsExtractingScreenshot(false);
    setIsDraggingScreenshot(false);
  };

  // Listener global de Ctrl+V de imagem enquanto o modal "Novo Processo Judicial" estiver aberto
  useEffect(() => {
    if (!showAddProcessModal) return;

    const onWindowPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void extractLawsuitFromScreenshotFile(file);
            return;
          }
        }
      }
    };

    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAddProcessModal, clientsList, procActiveParties, procPassiveParties]);

  const handleSearchCNJ = async () => {
    const cleanNumber = procNumber.replace(/\D/g, '');
    if (cleanNumber.length !== 20) {
      alert('Por favor, digite o número do processo com os 20 dígitos (Padrão CNJ) antes de buscar.');
      return;
    }

    const formattedCNJ = formatCnjMask(cleanNumber);
    setProcNumber(formattedCNJ);
    setIsSearchingCNJ(true);

    try {
      // 1. Consulta unificada no Backend (DataJud + DJEN / eproc CNJ em paralelo)
      const res = await fetch('/api/lawsuits/import-by-cnj', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ processNumber: formattedCNJ })
      });
      const resData = await res.json();

      if (res.ok && resData.success && resData.data) {
        const {
          court,
          comarca,
          lawsuit_class,
          value_of_cause,
          distribution_date,
          active_parties,
          passive_parties,
          movements
        } = resData.data;

        setProcCourt(court || '');
        setProcComarca(comarca || '');
        setProcClass(lawsuit_class || '');
        setProcValueOfCause(value_of_cause || '');
        setProcDistributionDate(distribution_date || '');
        setProcActiveParties(active_parties || '');
        setProcPassiveParties(passive_parties || '');
        setProcMovements(movements || []);
        applyAutoMatchedClient(active_parties, passive_parties);

        const sourceText = resData.source || 'CNJ';
        const movCount = Array.isArray(movements) ? movements.length : 0;
        alert(
          `Dados do processo importados com sucesso via ${sourceText}!` +
            (movCount > 0 ? `\n\n• ${movCount} movimentação(ões) carregada(s) para a linha do tempo.` : '')
        );
        return;
      }

      if (resData.notFound) {
        setShowEsajPasteBox(true);
        setImportPasteMode('screenshot');
        alert(
          resData.message ||
            'Processo ainda não indexado nas bases públicas (comum em processos novos do eproc TJSP). Tire um print da tela do processo (Win + Shift + S) e pressione Ctrl + V aqui para a IA preencher todos os campos — inclusive Autor e Réu!'
        );
        return;
      }

      throw new Error(resData.message || resData.error || 'Erro no servidor.');
    } catch (err: unknown) {
      // 2. Fallback direto no navegador via API Oficial DJEN (suporta CORS nativamente — ideal para eproc/PJe/TJSP)
      console.warn('Backend indisponível, tentando consulta direta na API oficial DJEN (CNJ)...', err);
      try {
        const djenUrl = `https://comunicaapi.pje.jus.br/api/v1/comunicacao?numeroProcesso=${encodeURIComponent(cleanNumber)}&itensPorPagina=30`;
        const directRes = await fetch(djenUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(15000)
        });

        if (!directRes.ok) {
          throw new Error(`API oficial DJEN indisponível no momento (Status ${directRes.status}).`);
        }

        const directPayload = await directRes.json();
        const items: DjenRawItem[] = Array.isArray(directPayload?.items) ? directPayload.items : [];
        const aggregated = aggregateDjenProcessItems(items, formattedCNJ);

        if (!aggregated) {
          throw new Error(
            'Processo não localizado nas bases públicas do CNJ (DataJud e DJEN/eproc). Preencha os campos manualmente.'
          );
        }

        setProcCourt(aggregated.court || 'Vara Judicial');
        setProcComarca(aggregated.comarca || 'TJSP');
        setProcClass(aggregated.lawsuit_class || 'Procedimento Comum Cível');
        setProcValueOfCause('');
        setProcDistributionDate(aggregated.distribution_date || '');
        setProcActiveParties(aggregated.active_parties || '');
        setProcPassiveParties(aggregated.passive_parties || '');
        setProcMovements(aggregated.movements || []);
        applyAutoMatchedClient(aggregated.active_parties, aggregated.passive_parties);

        alert(
          `Dados do processo importados com sucesso via DJEN / eproc (CNJ)!` +
            (aggregated.movements.length > 0
              ? `\n\n• ${aggregated.movements.length} movimentação(ões) carregada(s) para a linha do tempo.`
              : '')
        );
      } catch (directErr: unknown) {
        const msg = directErr instanceof Error ? directErr.message : String(directErr);
        alert('Não foi possível autopreencher o processo: ' + msg);
      }
    } finally {
      setIsSearchingCNJ(false);
    }
  };

  // 3. Ações de Processos Ativos
  const handleCreateLawsuit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!procNumber || !procCourt || !procComarca || !procClass || !procClientId) return;

    const isAutoCreateMode =
      procClientId === '__AUTO_CREATE__' ||
      procClientId === '__AUTO_CUSTOM__' ||
      procClientId.startsWith('__AUTO_NAME__:');

    const resolvedAutoName =
      procClientId === '__AUTO_CUSTOM__'
        ? procCustomClientName.trim()
        : procClientId.startsWith('__AUTO_NAME__:')
          ? procClientId.slice('__AUTO_NAME__:'.length).trim()
          : (procActiveParties || procPassiveParties || 'Cliente Novo').split(',')[0].trim();

    if (isAutoCreateMode && !resolvedAutoName) {
      alert('Digite o nome do cliente para cadastrar automaticamente.');
      return;
    }

    if (isSupabaseConfigured && isAutoCreateMode) {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const token = session?.access_token;
        if (!token) {
          alert('Sessão expirada. Faça login novamente para cadastrar o cliente automaticamente.');
          return;
        }

        const res = await fetch('/api/lawsuits/import-from-djen', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            process_number: procNumber,
            court: procCourt,
            comarca: procComarca,
            lawsuit_class: procClass,
            status: toDbLawsuitStatus(procStatus),
            value_of_cause: procValueOfCause || null,
            distribution_date: procDistributionDate || null,
            active_parties: procActiveParties || null,
            passive_parties: procPassiveParties || null,
            movements: procMovements,
            autoCreateClient: {
              name: resolvedAutoName,
            },
          }),
        });

        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload.error || 'Erro ao cadastrar cliente e processo automaticamente.');
        }

        if (payload.lawsuitId && (procStatus === 'Extinto' || procIsSecret || procParentLawsuitId)) {
          await fetch('/api/lawsuits/incidents', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: 'link',
              lawsuitId: payload.lawsuitId,
              parentLawsuitId: procParentLawsuitId || null,
              incidentType: procParentLawsuitId ? procIncidentType || 'Cumprimento de Sentença' : null,
              displayStatus: procStatus,
              isSecret: procIsSecret,
            }),
          }).catch(() => {});
        }

        alert(
          payload.alreadyExists
            ? payload.message
            : payload.clientCreated
              ? `Cliente "${payload.clientName}" cadastrado automaticamente e processo salvo com ${procMovements.length || 0} andamento(s)!`
              : `Processo vinculado ao cliente "${payload.clientName}" e salvo com sucesso!`
        );

        await Promise.all([fetchClients(), fetchLawsuits()]);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        alert('Erro ao cadastrar processo: ' + msg);
        return;
      }
    } else {
      const dataNew = {
        process_number: procNumber,
        court: procCourt,
        comarca: procComarca,
        lawsuit_class: procClass,
        status: toDbLawsuitStatus(procStatus),
        client_id: procClientId,
        value_of_cause: procValueOfCause || null,
        distribution_date: procDistributionDate || null,
        active_parties: procActiveParties || null,
        passive_parties: procPassiveParties || null
      };

      if (isSupabaseConfigured) {
        try {
          const { data: inserted, error } = await supabase
            .from('lawsuits')
            .insert(dataNew)
            .select('id')
            .single();
          if (error) throw error;

          const {
            data: { session },
          } = await supabase.auth.getSession();
          const token = session?.access_token;

          // Sincroniza todas as movimentações capturadas (CNJ, PDF ou Print) via API do servidor (sem bloqueio RLS)
          let syncedMovs = 0;
          if (inserted && procMovements.length > 0 && token) {
            const syncRes = await fetch('/api/lawsuits/sync-from-document', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                lawsuitId: inserted.id,
                movements: procMovements,
              }),
            });
            if (syncRes.ok) {
              const syncJson = await syncRes.json();
              syncedMovs = Number(syncJson.addedCount || 0);
            }
          }

          // Salva status Extinto, Segredo de Justiça e vínculo de Processo Principal (se houver)
          if (inserted && token && (procStatus === 'Extinto' || procIsSecret || procParentLawsuitId)) {
            await fetch('/api/lawsuits/incidents', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                action: 'link',
                lawsuitId: inserted.id,
                parentLawsuitId: procParentLawsuitId || null,
                incidentType: procParentLawsuitId ? procIncidentType || 'Cumprimento de Sentença' : null,
                displayStatus: procStatus,
                isSecret: procIsSecret,
              }),
            }).catch(() => {});
          }

          alert(
            syncedMovs > 0
              ? `Processo cadastrado e ${syncedMovs} movimentação(ões) sincronizada(s) com sucesso!`
              : 'Processo cadastrado com sucesso!'
          );
          fetchLawsuits(); // Recarrega a lista
        } catch (err: any) {
          alert('Erro ao cadastrar processo: ' + err.message);
          return;
        }
      } else {
        const selectedClient = clientsList.find(c => c.id === procClientId);
        const mockNew: ProcessoAtivo = {
          id: `processo-mock-${Date.now()}`,
          client_name: selectedClient?.client_name || resolvedAutoName || 'Cliente Geral',
          ...dataNew,
          display_status: procStatus,
          is_secret: procIsSecret,
          parent_lawsuit_id: procParentLawsuitId || null,
          incident_type: procParentLawsuitId ? procIncidentType : null,
        };
        setLawsuitsList(prev => [mockNew, ...prev]);
      }
    }

    setProcNumber('');
    setProcCourt('');
    setProcComarca('');
    setProcClass('');
    setProcStatus('Ativo');
    setProcIsSecret(false);
    setProcParentLawsuitId('');
    setProcIncidentType('Cumprimento de Sentença');
    setProcClientId('');
    setProcCustomClientName('');
    setProcValueOfCause('');
    setProcDistributionDate('');
    setProcMovements([]);
    setProcActiveParties('');
    setProcPassiveParties('');
    setScreenshotPreviewUrl(null);
    setScreenshotFileName(null);
    setScreenshotFeedback(null);
    setShowAddProcessModal(false);
  };

  const handleDeleteLawsuit = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation(); // Evita abrir o drawer lateral ao clicar no botão de excluir
    if (!confirm('Deseja realmente excluir este processo? Esta ação é irreversível e apagará todos os prazos, tarefas e movimentações vinculadas.')) return;

    try {
      if (isSupabaseConfigured) {
        const { error } = await supabase
          .from('lawsuits')
          .delete()
          .eq('id', id);
        if (error) throw error;
        // Limpa eventual vínculo de incidente associado ao processo excluído
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.access_token) {
            await fetch('/api/lawsuits/incidents', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${session.access_token}`,
              },
              body: JSON.stringify({ action: 'cleanup', lawsuitId: id }),
            });
          }
        } catch {
          // Não bloqueia a exclusão
        }
        alert('Processo excluído com sucesso!');
        fetchLawsuits();
      } else {
        setLawsuitsList(prev => prev.filter(l => l.id !== id));
      }
    } catch (err: any) {
      alert('Erro ao excluir processo: ' + err.message);
    }
  };

  const handleExtractEditPrint = async (fileOrBlob: File | Blob) => {
    setExtractingEditPrint(true);
    setEditPrintFeedback(null);
    try {
      const fd = new FormData();
      const file =
        fileOrBlob instanceof File
          ? fileOrBlob
          : new File([fileOrBlob], 'print-eproc-edit.png', { type: fileOrBlob.type || 'image/png' });
      fd.append('image', file);

      const res = await fetch('/api/lawsuits/extract-from-screenshot', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: {
          process_number?: string | null;
          court?: string | null;
          comarca?: string | null;
          lawsuit_class?: string | null;
          value_of_cause?: string | null;
          distribution_date?: string | null;
          active_parties?: string | null;
          passive_parties?: string | null;
          status?: 'Ativo' | 'Suspenso' | 'Arquivado' | null;
          display_status?: LawsuitDisplayStatus | null;
          is_secret?: boolean;
          movements?: Array<{ title: string; description_leiga: string; event_date: string }>;
        };
      };

      if (!res.ok || !json.success || !json.data) {
        setEditPrintFeedback({
          ok: false,
          text: json.error || 'Não foi possível ler os dados deste arquivo.',
        });
        return;
      }

      const d = json.data;
      if (d.process_number) setEditNumber(d.process_number);
      if (d.court) setEditCourt(d.court);
      if (d.comarca) setEditComarca(d.comarca);
      if (d.lawsuit_class) setEditClass(d.lawsuit_class);
      if (d.value_of_cause) setEditValueOfCause(d.value_of_cause);
      if (d.distribution_date) setEditDistributionDate(d.distribution_date);
      if (d.active_parties) setEditActiveParties(d.active_parties);
      if (d.passive_parties) setEditPassiveParties(d.passive_parties);
      if (d.display_status) {
        setEditStatus(d.display_status);
      } else if (d.status) {
        setEditStatus(d.status);
      }
      if (typeof d.is_secret === 'boolean') {
        setEditIsSecret(d.is_secret);
      }
      if (Array.isArray(d.movements) && d.movements.length > 0) {
        setEditExtractedMovements(d.movements);
      }

      const highlights: string[] = [];
      if (d.value_of_cause) highlights.push(`Valor da Causa: ${d.value_of_cause}`);
      if (d.display_status || d.status) highlights.push(`Status: ${d.display_status || d.status}`);
      if (d.is_secret) highlights.push('Segredo de Justiça');
      if (d.court) highlights.push(`Vara atualizada`);
      if (d.movements?.length) highlights.push(`${d.movements.length} andamento(s)`);
      setEditPrintFeedback({
        ok: true,
        text: `Arquivo lido com IA! ${highlights.length ? highlights.join(' · ') : 'Campos preenchidos'} — clique em Salvar Alterações.`,
      });
    } catch (err: unknown) {
      setEditPrintFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao processar o print do eproc.',
      });
    } finally {
      setExtractingEditPrint(false);
    }
  };

  const handlePasteEditPrint = async () => {
    setEditPrintFeedback(null);
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
        setEditPrintFeedback({
          ok: false,
          text: 'Aperte Ctrl+V dentro deste modal ou clique em "Escolher imagem".',
        });
        return;
      }
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const imgType = it.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await it.getType(imgType);
          await handleExtractEditPrint(blob);
          return;
        }
      }
      setEditPrintFeedback({
        ok: false,
        text: 'Nenhuma imagem na área de transferência. Tire o print do eproc (Win + Shift + S) e clique novamente.',
      });
    } catch {
      setEditPrintFeedback({
        ok: false,
        text: 'O navegador bloqueou o botão. Aperte Ctrl+V direto aqui ou use "Escolher imagem".',
      });
    }
  };

  const handleSaveEditLawsuit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProcess || !editNumber || !editCourt || !editComarca || !editClass || !editClientId) return;

    const dbSafeStatus = toDbLawsuitStatus(editStatus);
    const dataUpdated = {
      process_number: editNumber,
      court: editCourt,
      comarca: editComarca,
      lawsuit_class: editClass,
      status: dbSafeStatus,
      client_id: editClientId,
      value_of_cause: editValueOfCause || null,
      distribution_date: editDistributionDate || null,
      active_parties: editActiveParties || null,
      passive_parties: editPassiveParties || null
    };

    try {
      if (isSupabaseConfigured) {
        const { error } = await supabase
          .from('lawsuits')
          .update(dataUpdated)
          .eq('id', editingProcess.id);
        if (error) throw error;

        // Salva também os metadados estendidos (Status Extinto, Segredo de Justiça e Vínculo de Incidente)
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.access_token) {
          await fetch('/api/lawsuits/incidents', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({
              action: 'link',
              lawsuitId: editingProcess.id,
              parentLawsuitId: editParentLawsuitId || null,
              incidentType: editParentLawsuitId ? editIncidentType || 'Cumprimento de Sentença' : null,
              displayStatus: editStatus,
              isSecret: editIsSecret,
            }),
          });

          // Se houve andamentos extraídos de um PDF/print no modal de edição, sincroniza na linha do tempo
          if (editExtractedMovements.length > 0) {
            await fetch('/api/lawsuits/sync-from-document', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${session.access_token}`,
              },
              body: JSON.stringify({
                lawsuitId: editingProcess.id,
                movements: editExtractedMovements,
              }),
            }).catch(() => {});
          }
        }

        setEditExtractedMovements([]);
        alert('Processo atualizado com sucesso!');
        fetchLawsuits();
      } else {
        setLawsuitsList(prev =>
          prev.map(l =>
            l.id === editingProcess.id
              ? {
                  ...l,
                  ...dataUpdated,
                  display_status: editStatus,
                  is_secret: editIsSecret,
                  parent_lawsuit_id: editParentLawsuitId || null,
                  incident_type: editParentLawsuitId ? editIncidentType : null,
                  client_name: clientsList.find(c => c.id === editClientId)?.client_name || 'Cliente Geral',
                }
              : l
          )
        );
      }
      setShowEditProcessModal(false);
      setEditingProcess(null);
    } catch (err: any) {
      alert('Erro ao atualizar processo: ' + err.message);
    }
  };

  // Sincronização inteligente de andamentos via PDF / Print (ideal para processos em Segredo de Justiça)
  const handleSyncDrawerFromDocument = async (file: File) => {
    if (!selectedLawsuitForDetail) return;
    setIsSyncingDrawerPdf(true);
    setDrawerPdfFeedback(null);
    try {
      const fd = new FormData();
      fd.append('image', file);

      const extRes = await fetch('/api/lawsuits/extract-from-screenshot', {
        method: 'POST',
        body: fd,
      });
      const extJson = (await extRes.json()) as {
        success?: boolean;
        error?: string;
        data?: {
          court?: string | null;
          comarca?: string | null;
          lawsuit_class?: string | null;
          value_of_cause?: string | null;
          distribution_date?: string | null;
          active_parties?: string | null;
          passive_parties?: string | null;
          display_status?: LawsuitDisplayStatus | null;
          is_secret?: boolean;
          movements?: Array<{ title: string; description_leiga: string; event_date: string }>;
        };
      };

      if (!extRes.ok || !extJson.success || !extJson.data) {
        throw new Error(extJson.error || 'Não foi possível ler este PDF/print com IA.');
      }

      const extracted = extJson.data;
      const movements = Array.isArray(extracted.movements) ? extracted.movements : [];

      const {
        data: { session },
      } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        throw new Error('Sessão expirada. Faça login novamente.');
      }

      const syncRes = await fetch('/api/lawsuits/sync-from-document', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          lawsuitId: selectedLawsuitForDetail.id,
          movements,
          meta: {
            display_status: extracted.display_status || undefined,
            is_secret: typeof extracted.is_secret === 'boolean' ? extracted.is_secret : undefined,
            value_of_cause: extracted.value_of_cause || undefined,
            distribution_date: extracted.distribution_date || undefined,
            active_parties: extracted.active_parties || undefined,
            passive_parties: extracted.passive_parties || undefined,
            court: extracted.court || undefined,
            comarca: extracted.comarca || undefined,
            lawsuit_class: extracted.lawsuit_class || undefined,
          },
        }),
      });
      const syncJson = await syncRes.json();
      if (!syncRes.ok) {
        throw new Error(syncJson.error || 'Erro ao gravar andamentos no banco.');
      }

      await Promise.all([fetchDrawerData(selectedLawsuitForDetail.id), fetchLawsuits()]);

      const added = Number(syncJson.addedCount || 0);
      const skipped = Number(syncJson.skippedCount || 0);
      const extras: string[] = [];
      if (extracted.display_status) extras.push(`Status: ${extracted.display_status}`);
      if (extracted.is_secret) extras.push('Segredo de Justiça');

      setDrawerPdfFeedback({
        ok: true,
        text:
          added > 0
            ? `Sincronizado com sucesso! ${added} novo(s) andamento(s) importado(s)${
                skipped > 0 ? ` (${skipped} já existente(s) ignorado(s))` : ''
              }${extras.length ? ` • ${extras.join(' • ')}` : ''}.`
            : skipped > 0
              ? `Todos os ${skipped} andamento(s) deste arquivo já estavam sincronizados na linha do tempo!`
              : 'Documento lido com sucesso, mas nenhuma tabela de movimentações foi identificada neste arquivo.',
      });
    } catch (err: unknown) {
      setDrawerPdfFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao sincronizar andamentos via PDF.',
      });
    } finally {
      setIsSyncingDrawerPdf(false);
    }
  };

  // Funções do Drawer Lateral de Detalhes
  const fetchDrawerData = async (lawsuitId: string) => {
    setIsLoadingDrawerData(true);
    try {
      if (isSupabaseConfigured) {
        // 1. Busca prazos
        const { data: deadlines, error: dlErr } = await supabase
          .from('deadlines')
          .select('*')
          .eq('lawsuit_id', lawsuitId)
          .order('deadline_date', { ascending: true });
        if (dlErr) throw dlErr;

        // 2. Busca tarefas
        const { data: tasks, error: tskErr } = await supabase
          .from('tasks')
          .select('*')
          .eq('lawsuit_id', lawsuitId)
          .order('created_at', { ascending: false });
        if (tskErr) throw tskErr;

        // 3. Busca histórico de andamentos (timeline_events)
        const { data: events, error: evErr } = await supabase
          .from('timeline_events')
          .select('*')
          .eq('lawsuit_id', lawsuitId)
          .order('created_at', { ascending: false });
        if (evErr) throw evErr;

        setDrawerDeadlines(deadlines || []);
        setDrawerTasks(tasks || []);
        setDrawerEvents(events || []);
      } else {
        // Fallbacks offline para Modo Demo
        setDrawerDeadlines([
          { id: 'dl-1', description: 'Manifestação sobre Contestação', deadline_date: '2026-08-10', priority: 'high', status: 'Pendente' }
        ]);
        setDrawerTasks([
          { id: 'tsk-1', title: 'Falar com o cliente Kassiane Guedes', status: 'Pendente' },
          { id: 'tsk-2', title: 'Solicitar extratos bancários', status: 'Concluído' }
        ]);
        setDrawerEvents([
          { id: 'ev-1', title: 'Distribuição da Ação', description_leiga: 'O processo foi iniciado com sucesso.', event_date: '28 Jul 2026', status: 'done' }
        ]);
      }
    } catch (err: any) {
      console.error('Erro ao buscar dados do painel:', err);
      alert('Erro ao carregar dados do processo: ' + err.message);
    } finally {
      setIsLoadingDrawerData(false);
    }
  };

  const handleSyncLawsuit = async () => {
    if (!selectedLawsuitForDetail) return;
    setIsSyncingLawsuit(true);
    try {
      const cleanNumber = selectedLawsuitForDetail.process_number.replace(/\D/g, '');
      if (cleanNumber.length !== 20) {
        throw new Error('Número de processo CNJ inválido para sincronização.');
      }

      // 1. Busca os dados mais recentes do CNJ (DataJud + DJEN / eproc) via nossa API
      let syncedData: any = null;
      try {
        const res = await fetch('/api/lawsuits/import-by-cnj', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ processNumber: selectedLawsuitForDetail.process_number })
        });
        const resData = await res.json();
        if (res.ok && resData.success && resData.data) {
          syncedData = resData.data;
        } else if (resData.notFound) {
          throw new Error(resData.message || 'Processo não localizado nas bases do CNJ (DataJud e DJEN/eproc).');
        } else {
          throw new Error(resData.message || resData.error || 'Erro no servidor de importação.');
        }
      } catch (backendErr) {
        // Fallback direto via API Oficial DJEN (suporta CORS nativamente — cobre eproc/PJe/TJSP)
        console.warn('Backend de sincronização falhou, tentando consulta direta no DJEN (CNJ)...', backendErr);
        const djenUrl = `https://comunicaapi.pje.jus.br/api/v1/comunicacao?numeroProcesso=${encodeURIComponent(cleanNumber)}&itensPorPagina=30`;
        const directRes = await fetch(djenUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(15000)
        });

        if (!directRes.ok) {
          throw backendErr instanceof Error ? backendErr : new Error(`CNJ indisponível no momento (Status ${directRes.status}).`);
        }

        const directPayload = await directRes.json();
        const items: DjenRawItem[] = Array.isArray(directPayload?.items) ? directPayload.items : [];
        const aggregated = aggregateDjenProcessItems(items, selectedLawsuitForDetail.process_number);
        if (!aggregated) {
          throw new Error('Processo não encontrado nas bases públicas do CNJ (DataJud e DJEN/eproc).');
        }

        syncedData = {
          court: aggregated.court || selectedLawsuitForDetail.court,
          comarca: aggregated.comarca || selectedLawsuitForDetail.comarca,
          lawsuit_class: aggregated.lawsuit_class || selectedLawsuitForDetail.lawsuit_class,
          value_of_cause: null,
          distribution_date: aggregated.distribution_date,
          active_parties: aggregated.active_parties,
          passive_parties: aggregated.passive_parties,
          movements: aggregated.movements,
        };
      }

      if (!syncedData) {
        throw new Error('Não foi possível obter dados do CNJ para sincronizar.');
      }

      // 2. Atualiza a capa do processo no Supabase
      const dataUpdated = {
        court: syncedData.court,
        comarca: syncedData.comarca,
        lawsuit_class: syncedData.lawsuit_class,
        value_of_cause: syncedData.value_of_cause || selectedLawsuitForDetail.value_of_cause || null,
        distribution_date: syncedData.distribution_date || selectedLawsuitForDetail.distribution_date || null,
        active_parties: syncedData.active_parties || selectedLawsuitForDetail.active_parties || null,
        passive_parties: syncedData.passive_parties || selectedLawsuitForDetail.passive_parties || null
      };

      if (isSupabaseConfigured) {
        const { error: updateErr } = await supabase
          .from('lawsuits')
          .update(dataUpdated)
          .eq('id', selectedLawsuitForDetail.id);
        if (updateErr) throw updateErr;

        // 3. Busca andamentos existentes para evitar duplicidade
        const { data: existingEvents, error: fetchEvErr } = await supabase
          .from('timeline_events')
          .select('title, event_date')
          .eq('lawsuit_id', selectedLawsuitForDetail.id);
        if (fetchEvErr) throw fetchEvErr;

        const existingMap = new Set(
          (existingEvents || []).map((ev: any) => `${ev.title.trim().toLowerCase()}_${ev.event_date.trim().toLowerCase()}`)
        );

        // Filtra novos andamentos que não existem na nossa base
        const newEventsToInsert = (syncedData.movements || [])
          .filter((m: any) => {
            const key = `${m.title.trim().toLowerCase()}_${m.event_date.trim().toLowerCase()}`;
            return !existingMap.has(key);
          })
          .map((m: any) => ({
            lawsuit_id: selectedLawsuitForDetail.id,
            title: m.title,
            description_leiga: m.description_leiga,
            event_date: m.event_date,
            status: 'done'
          }));

        let insertedCount = 0;
        if (newEventsToInsert.length > 0) {
          const { error: insertEvErr } = await supabase
            .from('timeline_events')
            .insert(newEventsToInsert);
          if (insertEvErr) {
            console.warn('Erro ao inserir novas movimentações:', insertEvErr);
          } else {
            insertedCount = newEventsToInsert.length;
          }
        }

        const valNote = dataUpdated.value_of_cause
          ? `• Valor da causa: ${dataUpdated.value_of_cause}`
          : '• Valor da causa: não disponibilizado publicamente pelo tribunal neste processo (em processos eproc TJSP, você pode colar o print no botão Editar para preencher em 1 clique).';

        alert(`Sincronização concluída com sucesso!\n\n• Capa do processo atualizada.\n${valNote}\n• ${insertedCount} novas movimentações inseridas na linha do tempo.`);
        
        // Recarrega os dados do drawer e a lista principal
        const updatedProcess: ProcessoAtivo = {
          ...selectedLawsuitForDetail,
          ...dataUpdated
        };
        setSelectedLawsuitForDetail(updatedProcess);
        fetchDrawerData(selectedLawsuitForDetail.id);
        fetchLawsuits();
      } else {
        alert('Sincronização simulada em Modo Demo (sem gravação real no Supabase).');
      }
    } catch (err: any) {
      console.error('Erro na sincronização:', err);
      alert('Não foi possível sincronizar o processo com o tribunal: ' + err.message);
    } finally {
      setIsSyncingLawsuit(false);
    }
  };

  // Sincronização em lote da carteira visível (puxa Valor da Causa, Vara, Partes, Distribuição e Movimentações)
  const handleBatchSyncPortfolio = async () => {
    const targets = filteredLawsuits.filter(
      (ls) => String(ls.process_number || '').replace(/\D/g, '').length === 20
    );
    if (targets.length === 0 || isBatchSyncingPortfolio) return;

    if (
      !confirm(
        `Sincronizar ${targets.length} processo(s) da carteira atual com os tribunais (e-SAJ, DataJud e DJEN/eproc)?\n\nIsso atualizará Vara, Comarca, Classe, Partes, Valor da Causa (quando disponível no tribunal) e novas movimentações.`
      )
    ) {
      return;
    }

    setIsBatchSyncingPortfolio(true);
    setBatchSyncProgress({ done: 0, total: targets.length });

    let done = 0;
    let updatedCount = 0;
    let valuesFilled = 0;
    let movementsAdded = 0;
    let cursor = 0;
    const concurrency = 4;

    const worker = async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= targets.length) break;
        const ls = targets[idx];
        try {
          const res = await fetch('/api/lawsuits/import-by-cnj', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ processNumber: ls.process_number }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            success?: boolean;
            data?: {
              court?: string | null;
              comarca?: string | null;
              lawsuit_class?: string | null;
              value_of_cause?: string | null;
              distribution_date?: string | null;
              active_parties?: string | null;
              passive_parties?: string | null;
              movements?: Array<{ title: string; description_leiga: string; event_date: string }>;
            };
          };

          if (res.ok && json.success && json.data) {
            const d = json.data;
            const hadValue = Boolean(ls.value_of_cause && ls.value_of_cause.trim());
            const nextValue = d.value_of_cause || ls.value_of_cause || null;
            if (!hadValue && d.value_of_cause) valuesFilled++;

            const updatePayload = {
              court: d.court || ls.court,
              comarca: d.comarca || ls.comarca,
              lawsuit_class: d.lawsuit_class || ls.lawsuit_class,
              value_of_cause: nextValue,
              distribution_date: d.distribution_date || ls.distribution_date || null,
              active_parties: d.active_parties || ls.active_parties || null,
              passive_parties: d.passive_parties || ls.passive_parties || null,
            };

            if (isSupabaseConfigured) {
              const { error: upErr } = await supabase
                .from('lawsuits')
                .update(updatePayload)
                .eq('id', ls.id);
              if (!upErr) updatedCount++;

              if (Array.isArray(d.movements) && d.movements.length > 0) {
                const { data: existingEvs } = await supabase
                  .from('timeline_events')
                  .select('title, event_date')
                  .eq('lawsuit_id', ls.id);
                const seen = new Set(
                  ((existingEvs || []) as Array<{ title?: string; event_date?: string }>).map(
                    (ev) => `${(ev.title || '').trim().toLowerCase()}_${(ev.event_date || '').trim().toLowerCase()}`
                  )
                );
                const toIns = d.movements
                  .filter(
                    (m) =>
                      !seen.has(`${m.title.trim().toLowerCase()}_${m.event_date.trim().toLowerCase()}`)
                  )
                  .slice(0, 15)
                  .map((m) => ({
                    lawsuit_id: ls.id,
                    title: m.title,
                    description_leiga: m.description_leiga,
                    event_date: m.event_date,
                    status: 'done',
                  }));
                if (toIns.length > 0) {
                  const { error: mErr } = await supabase.from('timeline_events').insert(toIns);
                  if (!mErr) movementsAdded += toIns.length;
                }
              }
            }
          }
        } catch {
          // segue para o próximo CNJ
        } finally {
          done++;
          setBatchSyncProgress({ done, total: targets.length });
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
      await fetchLawsuits();
      alert(
        `Sincronização da carteira concluída!\n\n` +
          `• ${updatedCount} de ${targets.length} processo(s) enriquecido(s) nos tribunais\n` +
          `• ${valuesFilled} novo(s) Valor(es) da Causa preenchido(s) automaticamente\n` +
          `• ${movementsAdded} nova(s) movimentação(ões) adicionada(s)`
      );
    } finally {
      setIsBatchSyncingPortfolio(false);
      setBatchSyncProgress(null);
    }
  };

  const syncToPrazosFatais = async (params: {
    processNumber: string;
    title: string;
    dateYmd: string;
    priority: 'ALTA' | 'MEDIA' | 'BAIXA';
    responsavelId: string | null;
    horario: string | null;
    clientName: string | null;
    autor?: string | null;
    reu?: string | null;
  }): Promise<PrazoFatal | null> => {
    const cleanDate = params.dateYmd.slice(0, 10);
    const isoDate = params.horario
      ? new Date(`${cleanDate}T${params.horario}:00`).toISOString()
      : new Date(`${cleanDate}T18:00:00`).toISOString();

    const inferredTipo: 'PRAZO' | 'AUDIENCIA' = /audi[êe]ncia|per[íi]cia|concilia[çc][ãa]o|instru[çc][ãa]o/i.test(
      params.title
    )
      ? 'AUDIENCIA'
      : 'PRAZO';

    const formattedTitle = isAlreadyStandardDeadlineTitle(params.title, params.processNumber)
      ? params.title.trim()
      : buildStandardDeadlineTitle({
          autor: params.autor || params.clientName,
          reu: params.reu,
          processo: params.processNumber,
          tipoPrazo: params.title,
          fallbackTipo: inferredTipo,
        });

    const corePayload = {
      processo_numero: params.processNumber,
      titulo: formattedTitle,
      data_fatal: isoDate,
      prioridade: params.priority,
      status: 'PENDENTE' as const,
      responsavel_id: params.responsavelId,
      protocolo_comprovante_url: null,
    };

    const extendedPayload = {
      ...corePayload,
      tipo: inferredTipo,
      horario: params.horario,
      cliente_nome: params.clientName,
    };

    if (!isSupabaseConfigured) {
      const mockNew: PrazoFatal = {
        id: `prazo-mock-${Date.now()}`,
        ...extendedPayload,
      };
      setDeadlines((prev) =>
        [mockNew, ...prev].sort((a, b) => new Date(a.data_fatal).getTime() - new Date(b.data_fatal).getTime())
      );
      return mockNew;
    }

    const { data, error } = await supabase.from('prazos_fatais').insert(extendedPayload).select();
    let created: PrazoFatal | null = null;

    if (error) {
      if (/column|schema cache/i.test(error.message)) {
        const { data: fallbackData, error: fallbackError } = await supabase
          .from('prazos_fatais')
          .insert(corePayload)
          .select();
        if (fallbackError) throw fallbackError;
        if (fallbackData?.[0]) {
          created = {
            ...(fallbackData[0] as PrazoFatal),
            tipo: inferredTipo,
            horario: params.horario,
            cliente_nome: params.clientName,
          };
        }
      } else {
        throw error;
      }
    } else if (data?.[0]) {
      created = data[0] as PrazoFatal;
    }

    if (created) {
      const createdFinal = created;
      setDeadlines((prev) =>
        [createdFinal, ...prev.filter((p) => p.id !== createdFinal.id)].sort(
          (a, b) => new Date(a.data_fatal).getTime() - new Date(b.data_fatal).getTime()
        )
      );
    }

    return created;
  };

  const handleAddDrawerDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingDrawerDeadline || !selectedLawsuitForDetail || !newDrawerDeadlineDesc || !newDrawerDeadlineDate) return;

    setIsSavingDrawerDeadline(true);

    const mappedPriority: 'ALTA' | 'MEDIA' | 'BAIXA' =
      newDrawerDeadlinePriority === 'high'
        ? 'ALTA'
        : newDrawerDeadlinePriority === 'low'
          ? 'BAIXA'
          : 'MEDIA';

    const formattedDrawerTitle = isAlreadyStandardDeadlineTitle(
      newDrawerDeadlineDesc,
      selectedLawsuitForDetail.process_number
    )
      ? newDrawerDeadlineDesc.trim()
      : buildStandardDeadlineTitle({
          autor: selectedLawsuitForDetail.active_parties || selectedLawsuitForDetail.client_name,
          reu: selectedLawsuitForDetail.passive_parties,
          processo: selectedLawsuitForDetail.process_number,
          tipoPrazo: newDrawerDeadlineDesc,
        });

    const dataNew = {
      lawsuit_id: selectedLawsuitForDetail.id,
      description: formattedDrawerTitle,
      deadline_date: newDrawerDeadlineDate,
      priority: newDrawerDeadlinePriority,
      status: 'Pendente'
    };

    try {
      // 1. Salva na aba Prazos & Audiências (tabela prazos_fatais)
      await syncToPrazosFatais({
        processNumber: selectedLawsuitForDetail.process_number,
        title: formattedDrawerTitle,
        dateYmd: newDrawerDeadlineDate,
        priority: mappedPriority,
        responsavelId: newDrawerDeadlineLawyer || null,
        horario: newDrawerDeadlineTime || null,
        clientName: selectedLawsuitForDetail.client_name || null,
        autor: selectedLawsuitForDetail.active_parties || selectedLawsuitForDetail.client_name || null,
        reu: selectedLawsuitForDetail.passive_parties || null,
      });

      // 2. Mantém sincronizado também na tabela deadlines (Portal do Cliente)
      if (isSupabaseConfigured) {
        const { data, error } = await supabase.from('deadlines').insert(dataNew).select();
        if (error) {
          console.warn('Aviso ao espelhar prazo em deadlines:', error);
        } else if (data?.[0]) {
          setDrawerDeadlines(prev => [...prev, data[0]]);
        }
      } else {
        setDrawerDeadlines(prev => [...prev, { id: `dl-${Date.now()}`, ...dataNew }]);
      }

      setNewDrawerDeadlineDesc('');
      setNewDrawerDeadlineDate('');
      setNewDrawerDeadlineTime('');
      setNewDrawerDeadlinePresetId('');
      alert('Prazo salvo e sincronizado automaticamente com a aba "Prazos & Audiências"!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao criar prazo: ' + msg);
    } finally {
      setIsSavingDrawerDeadline(false);
    }
  };

  const handleSyncLegacyDrawerDeadline = async (dl: any) => {
    if (!selectedLawsuitForDetail) return;
    const mappedPriority: 'ALTA' | 'MEDIA' | 'BAIXA' =
      dl.priority === 'high' ? 'ALTA' : dl.priority === 'low' ? 'BAIXA' : 'MEDIA';
    try {
      await syncToPrazosFatais({
        processNumber: selectedLawsuitForDetail.process_number,
        title: dl.description,
        dateYmd: String(dl.deadline_date || '').slice(0, 10),
        priority: mappedPriority,
        responsavelId: lawyers[0]?.id || null,
        horario: null,
        clientName: selectedLawsuitForDetail.client_name || null,
        autor: selectedLawsuitForDetail.active_parties || selectedLawsuitForDetail.client_name || null,
        reu: selectedLawsuitForDetail.passive_parties || null,
      });
      alert(`"${dl.description}" enviado para a aba "Prazos & Audiências" com sucesso!`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao enviar prazo para a agenda: ' + msg);
    }
  };

  const handleAddDrawerTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLawsuitForDetail || !newDrawerTaskTitle) return;

    const dataNew = {
      lawsuit_id: selectedLawsuitForDetail.id,
      title: newDrawerTaskTitle,
      status: 'Pendente'
    };

    try {
      if (isSupabaseConfigured) {
        const { data, error } = await supabase.from('tasks').insert(dataNew).select();
        if (error) throw error;
        if (data) setDrawerTasks(prev => [data[0], ...prev]);
      } else {
        setDrawerTasks(prev => [{ id: `tsk-${Date.now()}`, ...dataNew }, ...prev]);
      }
      setNewDrawerTaskTitle('');
    } catch (err: any) {
      alert('Erro ao criar tarefa: ' + err.message);
    }
  };

  const handleToggleDrawerTask = async (taskId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'Pendente' ? 'Concluído' : 'Pendente';
    try {
      if (isSupabaseConfigured) {
        const { error } = await supabase
          .from('tasks')
          .update({ status: nextStatus })
          .eq('id', taskId);
        if (error) throw error;
      }
      setDrawerTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: nextStatus } : t));
    } catch (err: any) {
      alert('Erro ao atualizar tarefa: ' + err.message);
    }
  };

  const handleAddDrawerEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLawsuitForDetail || !newDrawerEventTitle || !newDrawerEventDesc) return;

    const dataNew = {
      lawsuit_id: selectedLawsuitForDetail.id,
      title: newDrawerEventTitle,
      description_leiga: newDrawerEventDesc,
      event_date: new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }),
      status: 'done'
    };

    try {
      if (isSupabaseConfigured) {
        const { data, error } = await supabase.from('timeline_events').insert(dataNew).select();
        if (error) throw error;
        if (data) setDrawerEvents(prev => [data[0], ...prev]);
      } else {
        setDrawerEvents(prev => [{ id: `ev-${Date.now()}`, ...dataNew }, ...prev]);
      }
      setNewDrawerEventTitle('');
      setNewDrawerEventDesc('');
      alert('Movimentação adicionada com sucesso!');
    } catch (err: any) {
      alert('Erro ao criar andamento: ' + err.message);
    }
  };

  const handleSearchOab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oabNumber || !oabUf) return;

    setIsSearchingOab(true);
    setFoundProcessos([]);
    setSelectedProcessos([]);
    setProcessoClients({});

    try {
      const res = await fetch('/api/lawsuits/import-by-oab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oabNumber, oabUf })
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Erro ao buscar processos pela OAB.');

      setFoundProcessos(data.processos || []);
      if ((data.processos || []).length === 0) {
        alert('Nenhuma publicação/processo recente encontrado no DJEN CNJ para esta OAB.');
      }
    } catch (err: any) {
      alert('Erro ao buscar OAB: ' + err.message);
    } finally {
      setIsSearchingOab(false);
    }
  };

  const handleImportProcessos = async () => {
    if (selectedProcessos.length === 0) return;

    setIsImporting(true);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;

      let createdClientsCount = 0;

      for (const procNum of selectedProcessos) {
        const proc = foundProcessos.find(p => p.process_number === procNum);
        if (!proc) continue;

        const chosenClient = processoClients[procNum] || '__auto__';

        if (isSupabaseConfigured) {
          const res = await fetch('/api/lawsuits/import-from-djen', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            body: JSON.stringify({
              process_number: proc.process_number,
              court: proc.court,
              comarca: proc.comarca,
              lawsuit_class: proc.lawsuit_class,
              active_parties: proc.active_parties || null,
              passive_parties: proc.passive_parties || null,
              publication_title: `Publicação DJEN (${proc.comarca})`,
              publication_text: proc.last_publication_summary || '',
              publication_date: proc.last_publication_date || '',
              clientId: chosenClient !== '__auto__' ? chosenClient : undefined,
              autoCreateClient:
                chosenClient === '__auto__'
                  ? { name: proc.active_parties || proc.passive_parties || 'Cliente DJEN' }
                  : undefined,
            }),
          });
          const resData = await res.json();
          if (!res.ok) throw new Error(resData.error || `Erro ao importar ${procNum}`);
          if (resData.clientCreated) createdClientsCount += 1;
        } else {
          const selectedClient = clientsList.find(c => c.id === chosenClient);
          const mockNew: ProcessoAtivo = {
            id: `processo-mock-${Date.now()}-${Math.random()}`,
            client_id: chosenClient,
            client_name: selectedClient?.client_name || proc.active_parties || 'Cliente Geral',
            process_number: proc.process_number,
            court: proc.court,
            comarca: proc.comarca,
            lawsuit_class: proc.lawsuit_class,
            status: proc.status || 'Ativo',
            active_parties: proc.active_parties || null,
            passive_parties: proc.passive_parties || null,
          };
          setLawsuitsList(prev => [mockNew, ...prev]);
        }
      }

      alert(
        createdClientsCount > 0
          ? `${selectedProcessos.length} processo(s) importado(s) e ${createdClientsCount} cliente(s) cadastrado(s) automaticamente!`
          : `${selectedProcessos.length} processo(s) importado(s) com sucesso!`
      );
      setShowImportOabModal(false);
      setOabNumber('');
      setFoundProcessos([]);
      setSelectedProcessos([]);
      setProcessoClients({});
      
      if (isSupabaseConfigured) {
        await Promise.all([fetchLawsuits(), fetchClients()]);
      }
    } catch (err: any) {
      alert('Erro ao importar processos: ' + err.message);
    } finally {
      setIsImporting(false);
    }
  };

  // 4. Ações de Cadastro de Clientes
  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName || !newClientEmail || !newClientCpfCnpj) return;

    setIsSavingClient(true);

    if (isSupabaseConfigured) {
      try {
        // Envia requisição para a nossa API interna que usa o cliente administrativo do Supabase
        // para cadastrar o cliente com e-mail já confirmado, sem exigir digitação de senha
        const res = await fetch('/api/admin/create-client', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            name: newClientName,
            email: newClientEmail,
            phone: newClientPhone,
            cpfCnpj: newClientCpfCnpj,
            clientType: newClientType
          })
        });

        const resData = await res.json();
        if (!res.ok || resData.error) {
          throw new Error(resData.error || 'Erro na requisição de cadastro.');
        }

        alert('Cliente cadastrado e integrado com sucesso ao Supabase!');
        await fetchClients();
      } catch (err: any) {
        alert('Erro ao cadastrar cliente: ' + err.message);
      } finally {
        setIsSavingClient(false);
        setShowAddClientModal(false);
        setNewClientName('');
        setNewClientEmail('');
        setNewClientPhone('');
        setNewClientCpfCnpj('');
        setNewClientType('individual');
        setNewClientPassword('');
      }
    } else {
      // Mock Offline
      const mockNew: ClienteCadastrado = {
        id: `client-mock-${Date.now()}`,
        client_name: newClientName,
        client_email: newClientEmail,
        client_phone: newClientPhone,
        cpf_cnpj: newClientCpfCnpj,
        client_type: newClientType,
        lgpd_consent: true,
        created_at: new Date().toISOString()
      };
      setClientsList(prev => [mockNew, ...prev]);
      setIsSavingClient(false);
      setShowAddClientModal(false);
      setNewClientName('');
      setNewClientEmail('');
      setNewClientPhone('');
      setNewClientCpfCnpj('');
      setNewClientType('individual');
      setNewClientPassword('');
    }
  };

  // 5. Ações de Documentos Recebidos
  const handleValidateDoc = async (action: 'VALIDADO' | 'REJEITADO') => {
    if (!selectedDoc) return;

    setIsValidating(true);

    if (isSupabaseConfigured) {
      try {
        const { error } = await supabase
          .from('documentos_recebidos')
          .update({
            status_validacao: action,
            processo_vinculado_id: action === 'VALIDADO' ? (linkedProcessId || null) : null
          })
          .eq('id', selectedDoc.id);

        if (error) throw error;
      } catch (err: any) {
        alert('Erro ao validar documento: ' + err.message);
      } finally {
        setIsValidating(false);
        setShowValidateModal(false);
        setSelectedDoc(null);
        setLinkedProcessId('');
      }
    } else {
      setDocuments(prev => 
        prev.map(d => d.id === selectedDoc.id 
          ? { ...d, status_validacao: action, processo_vinculado_id: action === 'VALIDADO' ? linkedProcessId : null } 
          : d
        )
      );
      setIsValidating(false);
      setShowValidateModal(false);
      setSelectedDoc(null);
      setLinkedProcessId('');
    }
  };

  // 6. Contagem Regressiva e Filtros
  const calculateDaysLeft = (targetDate: string) => {
    const diffTime = new Date(targetDate).getTime() - Date.now();
    const diffHours = Math.ceil(diffTime / (1000 * 60 * 60));
    
    if (diffHours <= 0) return 'Expirado';
    if (diffHours <= 24) return `Restam 24h`;
    
    const diffDays = Math.ceil(diffHours / 24);
    return `Restam ${diffDays} dias`;
  };

  // Filtragens
  const filteredDeadlines = deadlines.filter(d => {
    if (filter === 'all') return true;
    return d.prioridade === filter;
  });

  // Opções dinâmicas de Clientes e Tribunais na carteira de processos
  const lawsuitClientOptions = Array.from(
    lawsuitsList.reduce((acc, l) => {
      const name = l.client_name || 'Cliente Geral';
      acc.set(name, (acc.get(name) || 0) + 1);
      return acc;
    }, new Map<string, number>()).entries()
  ).sort((a, b) => a[0].localeCompare(b[0]));

  const lawsuitTribunalOptions = Array.from(
    lawsuitsList.reduce((acc, l) => {
      const trib = (l.comarca || 'Geral').trim();
      acc.set(trib, (acc.get(trib) || 0) + 1);
      return acc;
    }, new Map<string, number>()).entries()
  ).sort((a, b) => b[1] - a[1]);

  const filteredLawsuits = lawsuitsList.filter(l => {
    const effStatus = getEffectiveLawsuitStatus(l);
    if (processFilter !== 'all' && effStatus !== processFilter) return false;
    if (processClientFilter !== 'all' && (l.client_name || 'Cliente Geral') !== processClientFilter) return false;
    if (processTribunalFilter !== 'all' && (l.comarca || 'Geral').trim() !== processTribunalFilter) return false;
    const q = processSearch.trim().toLowerCase();
    if (q) {
      const qDigits = q.replace(/\D/g, '');
      const procDigits = (l.process_number || '').replace(/\D/g, '');
      const hay = `${l.process_number} ${l.client_name || ''} ${l.lawsuit_class || ''} ${l.court || ''} ${l.comarca || ''} ${l.active_parties || ''} ${l.passive_parties || ''} ${l.value_of_cause || ''} ${l.incident_type || ''}`.toLowerCase();
      const matchText = hay.includes(q);
      const matchDigits = qDigits.length >= 3 && procDigits.includes(qDigits);
      if (!matchText && !matchDigits) return false;
    }
    return true;
  });

  const hasActiveProcessFilters =
    processFilter !== 'all' ||
    processClientFilter !== 'all' ||
    processTribunalFilter !== 'all' ||
    processSearch.trim().length > 0;

  const filteredClients = clientsList.filter(c => {
    if (clientFilter !== 'all' && c.client_type !== clientFilter) return false;
    const q = clientSearch.trim().toLowerCase();
    if (q) {
      const hay = `${c.client_name} ${c.cpf_cnpj} ${c.client_email} ${c.client_phone}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // KPIs Prazos
  const activeDeadlinesCount = deadlines.filter(d => d.status === 'PENDENTE').length;
  const highPriorityCriticalCount = deadlines.filter(d => d.status === 'PENDENTE' && d.prioridade === 'ALTA').length;
  const currentMonthCompletedCount = deadlines.filter(d => d.status === 'CONCLUIDO').length;

  // KPIs Processos
  const parseLawsuitValue = (raw?: string | null): number => {
    if (!raw) return 0;
    const cleaned = raw.replace(/[^\d.,]/g, '').trim();
    if (!cleaned) return 0;
    let normalized = cleaned;
    if (cleaned.includes(',') && cleaned.includes('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else if (cleaned.includes(',')) {
      normalized = cleaned.replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      normalized = cleaned.replace(/\./g, '');
    }
    const n = Number.parseFloat(normalized);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  const formatLawsuitCurrency = (raw?: string | null): string | null => {
    if (!raw || !raw.trim()) return null;
    const numeric = parseLawsuitValue(raw);
    if (numeric > 0) {
      return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(numeric);
    }
    return raw.trim();
  };

  const formatLawsuitDateBr = (raw?: string | null): string | null => {
    if (!raw || !raw.trim()) return null;
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    const br = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (br) return `${br[1]}/${br[2]}/${br[3]}`;
    return raw.trim();
  };

  const totalLawsuitsCount = lawsuitsList.length;
  const activeLawsuitsCount = lawsuitsList.filter(l => l.status === 'Ativo').length;
  const suspendedLawsuitsCount = lawsuitsList.filter(l => l.status === 'Suspenso').length;
  const portfolioTotalCents = filteredLawsuits.reduce(
    (acc, l) => acc + Math.round(parseLawsuitValue(l.value_of_cause) * 100),
    0
  );
  const portfolioTotalFormatted = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(portfolioTotalCents / 100);

  // KPIs Clientes
  const totalClientsCount = clientsList.length;
  const individualClientsCount = clientsList.filter(c => c.client_type === 'individual').length;
  const corporateClientsCount = clientsList.filter(c => c.client_type === 'corporate').length;

  return (
    <div className="flex-1 flex flex-col min-w-0">
      {/* ------------------------------------------------------------- */}
      {/* TAB 1: PRAZOS & AUDIÊNCIAS (PAINEL EVOLUÍDO FASE 1)           */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'prazos' && (
        <PrazosPanel
          deadlines={deadlines}
          documents={documents}
          lawyers={lawyers}
          lawsuitsList={lawsuitsList}
          loading={loading}
          onOpenNewModal={(presetType = 'PRAZO') => {
            if (presetType === 'ACORDO') {
              setNewTipoPrazo('PRAZO');
              setNewIsAcordo(true);
              setNewTitulo('PAGAMENTO DE ACORDO');
            } else {
              setNewTipoPrazo(presetType);
              setNewIsAcordo(false);
            }
            setShowAddModal(true);
          }}
          onSelectDeadline={(deadline) => setSelectedDeadlineForDetail(deadline)}
          onNotifyClient={(deadline) => setNotifyDeadlineTarget(deadline)}
          onOpenCompleteModal={(deadline) => {
            openCompleteModalForDeadline(deadline);
          }}
          onReopenDeadline={handleReopenDeadline}
          onDeleteDeadline={handleDeleteDeadline}
          onOpenValidateDocModal={(doc) => {
            setSelectedDoc(doc);
            setShowValidateModal(true);
          }}
        />
      )}

        {/* ------------------------------------------------------------- */}
        {/* TAB 2: PROCESSOS ATIVOS */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'processos' && (
          <main className="flex-grow p-6 space-y-6 overflow-y-auto">
            
            {/* Header */}
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">Processos Ativos</h1>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBatchMigrationModal(true)}
                  className="flex items-center justify-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-emerald-500/40 shadow-sm transition-all cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-200" />
                  <span>Migração / Importar Excel</span>
                </button>
                <Link
                  href="/dashboard/advogado/publicacoes"
                  className="flex items-center justify-center gap-2 bg-white dark:bg-[#1a1a1a] hover:border-[#b8975a] text-slate-800 dark:text-slate-200 font-semibold text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 transition-all"
                >
                  <FileText className="h-4 w-4 text-[#b8975a]" />
                  <span>Recorte Digital (DJEN)</span>
                </Link>
                <button
                  onClick={() => setShowImportOabModal(true)}
                  className="flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-[#e2c690] font-semibold text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-[#b8975a]/40 shadow-sm transition-all cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>Puxar pela OAB</span>
                </button>
                <button
                  onClick={() => setShowAddProcessModal(true)}
                  className="flex items-center justify-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-semibold text-xs sm:text-sm px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer hover:shadow-lg"
                >
                  <Plus className="h-4 w-4" />
                  <span>Novo Processo</span>
                </button>
              </div>
            </div>

            {/* KPIs Card */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
              <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">Total de Processos</span>
                  <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">
                    {loading ? '...' : totalLawsuitsCount}
                  </span>
                </div>
                <div className="p-3 bg-slate-500/10 rounded-xl text-slate-500 dark:text-slate-400">
                  <FolderOpen className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">Em Tramitação (Ativo)</span>
                  <span className="block text-3xl font-bold text-emerald-500 mt-1">
                    {loading ? '...' : activeLawsuitsCount}
                  </span>
                </div>
                <div className="p-3 bg-emerald-500/10 rounded-xl text-emerald-500">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">Suspensos</span>
                  <span className="block text-3xl font-bold text-amber-500 mt-1">
                    {loading ? '...' : suspendedLawsuitsCount}
                  </span>
                </div>
                <div className="p-3 bg-amber-500/10 rounded-xl text-amber-500">
                  <AlertCircle className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
                <div className="min-w-0">
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">
                    Valor em Carteira
                  </span>
                  <span className="block text-2xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1 tabular-nums truncate" title={portfolioTotalFormatted}>
                    {loading ? '...' : portfolioTotalFormatted}
                  </span>
                  <span className="block text-[10px] text-slate-400 mt-0.5">
                    {hasActiveProcessFilters
                      ? `nos ${filteredLawsuits.length} processo(s) filtrados`
                      : `soma dos valores da causa`}
                  </span>
                </div>
                <div className="p-3 bg-[#b8975a]/15 rounded-xl text-[#8c6b39] dark:text-[#e2c690] shrink-0">
                  <Banknote className="h-6 w-6" />
                </div>
              </div>
            </div>

            {/* List Table container */}
            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
              <div className="space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <h2 className="text-lg font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Scale className="h-5 w-5 text-[#b8975a]" />
                      <span>Carteira de Processos Judiciais</span>
                    </h2>
                    <span className="text-xs font-semibold text-slate-400">
                      ({filteredLawsuits.length} de {lawsuitsList.length})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {/* Botões de Sincronização em Lote e Exportação Executiva (respeitam os filtros ativos!) */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={filteredLawsuits.length === 0 || isBatchSyncingPortfolio}
                        onClick={() => void handleBatchSyncPortfolio()}
                        title={`Sincronizar todos os ${filteredLawsuits.length} processo(s) filtrados com e-SAJ, DataJud e DJEN`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/30 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isBatchSyncingPortfolio ? 'animate-spin' : ''}`} />
                        <span>
                          {isBatchSyncingPortfolio && batchSyncProgress
                            ? `Sincronizando ${batchSyncProgress.done}/${batchSyncProgress.total}...`
                            : 'Sincronizar Carteira'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={filteredLawsuits.length === 0}
                        onClick={() =>
                          downloadLawsuitPortfolioExcel(filteredLawsuits, {
                            clientFilter: processClientFilter,
                            statusFilter: processFilter,
                            tribunalFilter: processTribunalFilter,
                            searchQuery: processSearch,
                            lawyerName,
                          })
                        }
                        title={`Exportar ${filteredLawsuits.length} processo(s) em planilha Excel (.xlsx) com 2 abas`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        <span>Exportar Excel</span>
                      </button>

                      <button
                        type="button"
                        disabled={filteredLawsuits.length === 0}
                        onClick={() =>
                          openLawsuitPortfolioPdfReport(filteredLawsuits, {
                            clientFilter: processClientFilter,
                            statusFilter: processFilter,
                            tribunalFilter: processTribunalFilter,
                            searchQuery: processSearch,
                            lawyerName,
                          })
                        }
                        title={`Gerar relatório executivo em PDF dos ${filteredLawsuits.length} processo(s) para apresentação ao cliente`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-[#b8975a]/15 dark:hover:bg-[#b8975a]/25 text-[#e2c690] border border-[#b8975a]/40 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        <span>Exportar PDF</span>
                      </button>
                    </div>

                    {/* Filter Status */}
                    <div className="flex flex-wrap bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-semibold">
                      {(['all', 'Ativo', 'Suspenso', 'Extinto', 'Arquivado'] as const).map((opt) => (
                        <button
                          key={opt}
                          onClick={() => setProcessFilter(opt)}
                          className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                            processFilter === opt
                              ? 'bg-[#b8975a] text-[#111111]'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          {opt === 'all' ? 'Todos' : opt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Barra de Busca: Número do Processo, Cliente, Tribunal */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                  <div className="md:col-span-5 relative">
                    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={processSearch}
                      onChange={(e) => setProcessSearch(e.target.value)}
                      placeholder="Buscar por nº do processo, cliente, parte, vara ou classe..."
                      className="w-full pl-9 pr-8 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a] text-slate-800 dark:text-slate-100"
                    />
                    {processSearch && (
                      <button
                        type="button"
                        onClick={() => setProcessSearch('')}
                        title="Limpar busca"
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="md:col-span-4">
                    <select
                      value={processClientFilter}
                      onChange={(e) => setProcessClientFilter(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a] text-slate-700 dark:text-slate-200"
                    >
                      <option value="all">Cliente: Todos ({lawsuitClientOptions.length})</option>
                      {lawsuitClientOptions.map(([name, count]) => (
                        <option key={name} value={name}>
                          {name} ({count})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3 flex items-center gap-2">
                    <select
                      value={processTribunalFilter}
                      onChange={(e) => setProcessTribunalFilter(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs font-medium rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a] text-slate-700 dark:text-slate-200"
                    >
                      <option value="all">Tribunal: Todos</option>
                      {lawsuitTribunalOptions.map(([trib, count]) => (
                        <option key={trib} value={trib}>
                          {trib} ({count})
                        </option>
                      ))}
                    </select>

                    {hasActiveProcessFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setProcessFilter('all');
                          setProcessClientFilter('all');
                          setProcessTribunalFilter('all');
                          setProcessSearch('');
                        }}
                        className="shrink-0 text-[11px] font-bold px-2.5 py-2 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 cursor-pointer"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Lawsuits Grid */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-500 dark:text-slate-400">
                  <thead className="text-[11px] uppercase tracking-wider bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700/60">
                    <tr>
                      <th className="px-4 py-3.5">NÚMERO DO PROCESSO</th>
                      <th className="px-4 py-3.5">CLIENTE</th>
                      <th className="px-4 py-3.5">PARTES (AUTOR × RÉU)</th>
                      <th className="px-4 py-3.5">CLASSE</th>
                      <th className="px-4 py-3.5 text-right">VALOR DA CAUSA</th>
                      <th className="px-4 py-3.5">FÓRUM / TRIBUNAL</th>
                      <th className="px-4 py-3.5">STATUS</th>
                      <th className="px-4 py-3.5 text-center">AÇÕES</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-700/50">
                    {loading ? (
                      <tr>
                        <td colSpan={8} className="px-6 py-8 text-center text-slate-500">
                          Carregando processos ativos...
                        </td>
                      </tr>
                    ) : filteredLawsuits.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-6 py-8 text-center text-slate-500">
                          Nenhum processo cadastrado.
                        </td>
                      </tr>
                    ) : (
                      filteredLawsuits.map((lawsuit) => {
                        const formattedValue = formatLawsuitCurrency(lawsuit.value_of_cause);
                        const formattedDistDate = formatLawsuitDateBr(lawsuit.distribution_date);
                        const effStatus = getEffectiveLawsuitStatus(lawsuit);
                        const statusStyle = getLawsuitStatusBadgeStyle(effStatus);
                        const parentProc = lawsuit.parent_lawsuit_id
                          ? lawsuitsList.find((p) => p.id === lawsuit.parent_lawsuit_id)
                          : null;
                        const childCount = lawsuitsList.filter((c) => c.parent_lawsuit_id === lawsuit.id).length;
                        return (
                        <tr 
                          key={lawsuit.id}
                          onClick={() => {
                            setSelectedLawsuitForDetail(lawsuit);
                            setDetailActiveTab('resumo');
                            setShowDetailDrawer(true);
                            fetchDrawerData(lawsuit.id);
                          }}
                          className="hover:bg-slate-100/70 dark:hover:bg-slate-800/50 transition-colors cursor-pointer select-none"
                        >
                          <td className="px-4 py-3.5 font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <span className="text-[13px] tracking-tight text-slate-900 dark:text-white">{lawsuit.process_number}</span>
                              <button
                                type="button"
                                onClick={(e) => handleCopyProcessNumber(e, lawsuit.id, lawsuit.process_number)}
                                title="Copiar número do processo"
                                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] font-sans font-semibold transition-all cursor-pointer shrink-0 ${
                                  copiedProcessKey === lawsuit.id
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-[#8c6b39] dark:hover:text-[#e2c690] hover:bg-slate-200/70 dark:hover:bg-slate-700'
                                }`}
                              >
                                {copiedProcessKey === lawsuit.id ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Copiado</span>
                                  </>
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1 font-sans">
                              {formattedDistDate && (
                                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                  Dist.: {formattedDistDate}
                                </span>
                              )}
                              {parentProc && (
                                <span
                                  title={`Incidente vinculado ao processo principal ${parentProc.process_number}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-extrabold bg-[#0f172a] text-[#e2c690]"
                                >
                                  <GitBranch className="h-2.5 w-2.5" />
                                  <span>↳ {lawsuit.incident_type || 'Incidente'}</span>
                                </span>
                              )}
                              {childCount > 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-extrabold bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30">
                                  <GitBranch className="h-2.5 w-2.5" />
                                  <span>+{childCount} incidente{childCount > 1 ? 's' : ''}</span>
                                </span>
                              )}
                              {lawsuit.is_secret && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-extrabold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                                  <Lock className="h-2.5 w-2.5" />
                                  <span>Segredo</span>
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-slate-800 dark:text-slate-200 font-semibold text-xs max-w-[170px]">
                            <span className="block truncate" title={lawsuit.client_name}>
                              {lawsuit.client_name}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 min-w-[230px] max-w-[290px]">
                            {lawsuit.active_parties || lawsuit.passive_parties ? (
                              <div className="space-y-1">
                                {lawsuit.active_parties && (
                                  <div className="flex items-center gap-1.5 min-w-0" title={`Polo Ativo (Autor): ${lawsuit.active_parties}`}>
                                    <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                                      Autor
                                    </span>
                                    <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                                      {lawsuit.active_parties}
                                    </span>
                                  </div>
                                )}
                                {lawsuit.passive_parties && (
                                  <div className="flex items-center gap-1.5 min-w-0" title={`Polo Passivo (Réu): ${lawsuit.passive_parties}`}>
                                    <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                                      Réu
                                    </span>
                                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
                                      {lawsuit.passive_parties}
                                    </span>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] italic text-slate-400">Não informadas</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300 max-w-[190px]">
                            <span className="block line-clamp-2" title={lawsuit.lawsuit_class}>
                              {lawsuit.lawsuit_class}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            {formattedValue ? (
                              <span className="inline-block text-xs font-bold tabular-nums px-2.5 py-1 rounded-lg bg-[#b8975a]/10 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/25">
                                {formattedValue}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 max-w-[230px]">
                            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 line-clamp-2" title={lawsuit.court}>
                              {lawsuit.court}
                            </span>
                            <span className="block text-[10px] text-slate-400 mt-0.5 truncate" title={lawsuit.comarca}>
                              {lawsuit.comarca}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full border ${statusStyle.pill}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${statusStyle.dot}`} />
                              {effStatus}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center justify-center gap-2 bg-transparent">
                              <button
                                title="Editar Processo"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingProcess(lawsuit);
                                  setEditNumber(lawsuit.process_number);
                                  setEditCourt(lawsuit.court);
                                  setEditComarca(lawsuit.comarca);
                                  setEditClass(lawsuit.lawsuit_class);
                                  setEditStatus(getEffectiveLawsuitStatus(lawsuit));
                                  setEditIsSecret(Boolean(lawsuit.is_secret));
                                  setEditParentLawsuitId(lawsuit.parent_lawsuit_id || '');
                                  setEditIncidentType(lawsuit.incident_type || 'Cumprimento de Sentença');
                                  setEditClientId(lawsuit.client_id);
                                  setEditValueOfCause(lawsuit.value_of_cause || '');
                                  setEditDistributionDate(lawsuit.distribution_date || '');
                                  setEditActiveParties(lawsuit.active_parties || '');
                                  setEditPassiveParties(lawsuit.passive_parties || '');
                                  setShowEditProcessModal(true);
                                }}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                title="Excluir Processo"
                                onClick={(e) => handleDeleteLawsuit(e, lawsuit.id)}
                                className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/25 text-red-500 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </main>
        )}

        {/* ------------------------------------------------------------- */}
        {/* TAB 3: CLIENTES CADASTRADOS */}
        {/* ------------------------------------------------------------- */}
        {activeTab === 'clientes' && (
          <main className="flex-grow p-6 space-y-6 overflow-y-auto">
            
            {/* Header */}
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">Clientes Cadastrados</h1>
                  <span className={`text-[9px] px-2 py-0.5 rounded-full font-semibold border w-fit ${
                    isSupabaseConfigured
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                      : 'bg-yellow-500/10 border-yellow-500/30 text-yellow-600 dark:text-yellow-500'
                  }`}>
                    {isSupabaseConfigured ? 'Supabase Ativo' : 'Modo Demo (Mocks)'}
                  </span>
                </div>
                <p className="text-sm text-slate-500 dark:text-slate-400">Consulte a listagem de clientes integrados à plataforma e verifique os termos da LGPD.</p>
              </div>
              
              <button
                onClick={() => setShowAddClientModal(true)}
                className="flex items-center justify-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-semibold text-sm px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer hover:shadow-lg"
              >
                <Plus className="h-4 w-4" />
                <span>Novo Cliente</span>
              </button>
            </div>

            {/* KPIs Card */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">Total de Clientes</span>
                  <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">
                    {loading ? '...' : totalClientsCount}
                  </span>
                </div>
                <div className="p-3 bg-slate-500/10 rounded-xl text-slate-500 dark:text-slate-400">
                  <Users className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">Pessoa Física (PF)</span>
                  <span className="block text-3xl font-bold text-[#b8975a] mt-1">
                    {loading ? '...' : individualClientsCount}
                  </span>
                </div>
                <div className="p-3 bg-[#b8975a]/10 rounded-xl text-[#b8975a]">
                  <User className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">Pessoa Jurídica (PJ)</span>
                  <span className="block text-3xl font-bold text-blue-500 mt-1">
                    {loading ? '...' : corporateClientsCount}
                  </span>
                </div>
                <div className="p-3 bg-blue-500/10 rounded-xl text-blue-500">
                  <Scale className="h-6 w-6" />
                </div>
              </div>
            </div>

            {/* List Table container */}
            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <h2 className="text-lg font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Users className="h-5 w-5 text-[#b8975a]" />
                      <span>Base de Clientes Cadastrados</span>
                    </h2>
                    <span className="text-xs font-semibold text-slate-400">
                      ({filteredClients.length} de {clientsList.length})
                    </span>
                  </div>

                  {/* Filter */}
                  <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-semibold">
                    {(['all', 'individual', 'corporate'] as const).map((opt) => (
                      <button
                        key={opt}
                        onClick={() => setClientFilter(opt)}
                        className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                          clientFilter === opt
                            ? 'bg-[#b8975a] text-[#111111]'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        {opt === 'all' ? 'Todos' : opt === 'individual' ? 'Pessoa Física' : 'Pessoa Jurídica'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Busca de Clientes */}
                <div className="relative max-w-md">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    placeholder="Buscar cliente por nome, CPF/CNPJ, e-mail ou telefone..."
                    className="w-full pl-9 pr-8 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a] text-slate-800 dark:text-slate-100"
                  />
                  {clientSearch && (
                    <button
                      type="button"
                      onClick={() => setClientSearch('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Clients Grid */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-500 dark:text-slate-400">
                  <thead className="text-xs uppercase bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-6 py-4">NOME DO CLIENTE</th>
                      <th className="px-6 py-4">CPF / CNPJ</th>
                      <th className="px-6 py-4">TIPO</th>
                      <th className="px-6 py-4">CONTATO</th>
                      <th className="px-6 py-4">STATUS LGPD</th>
                      <th className="px-6 py-4">CADASTRO</th>
                      <th className="px-6 py-4">AÇÕES</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {loading ? (
                      <tr>
                        <td colSpan={7} className="px-6 py-8 text-center text-slate-500">
                          Carregando clientes cadastrados...
                        </td>
                      </tr>
                    ) : filteredClients.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-6 py-8 text-center text-slate-500">
                          Nenhum cliente cadastrado.
                        </td>
                      </tr>
                    ) : (
                      filteredClients.map((client) => (
                        <tr 
                          key={client.id}
                          className="hover:bg-slate-50/50 dark:hover:bg-slate-900/10 transition-colors"
                        >
                          <td className="px-6 py-4 font-semibold text-slate-800 dark:text-slate-100">
                            {client.client_name}
                          </td>
                          <td className="px-6 py-4 font-mono text-slate-700 dark:text-slate-300">
                            {client.cpf_cnpj}
                          </td>
                          <td className="px-6 py-4 text-xs font-semibold">
                            {client.client_type === 'individual' ? (
                              <span className="text-[#b8975a] px-2 py-0.5 bg-[#b8975a]/10 rounded border border-[#b8975a]/20">Pessoa Física</span>
                            ) : (
                              <span className="text-blue-500 px-2 py-0.5 bg-blue-500/10 rounded border border-blue-500/20">Pessoa Jurídica</span>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <span className="block font-semibold text-slate-700 dark:text-slate-200">{client.client_email}</span>
                            <span className="block text-[10px] text-slate-400">{client.client_phone}</span>
                          </td>
                          <td className="px-6 py-4">
                            {client.lgpd_consent ? (
                              <span className="text-emerald-500 flex items-center gap-1 text-xs font-semibold">
                                <ShieldCheck className="h-4 w-4" />
                                <span>Consentido</span>
                              </span>
                            ) : (
                              <span className="text-red-500 flex items-center gap-1 text-xs font-semibold">
                                <ShieldAlert className="h-4 w-4" />
                                <span>Pendente</span>
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-xs">
                            {new Date(client.created_at).toLocaleDateString('pt-BR')}
                          </td>
                          <td className="px-6 py-4">
                            <Link
                              href={`/dashboard/advogado/documentos?clientId=${client.id}`}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] hover:bg-[#b8975a]/25 transition-colors"
                            >
                              <FileSignature className="h-3.5 w-3.5" />
                              <span>Contrato / Proc.</span>
                            </Link>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </main>
        )}

      {/* Modal: Novo Prazo / Audiência / Pagamento de Acordo */}
      {showAddModal && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onPaste={(e) => {
            if (!newIsAcordo || extractingAcordo) return;
            const items = Array.from(e.clipboardData?.items || []);
            const imgItem = items.find((it) => it.type.startsWith('image/'));
            if (imgItem) {
              const file = imgItem.getAsFile();
              if (file) {
                e.preventDefault();
                void handleExtractAcordoFile(file, 'print-ata-acordo.png');
              }
            }
          }}
        >
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[92vh] overflow-y-auto">
            <button 
              onClick={() => setShowAddModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-4">
              {newIsAcordo
                ? 'Novo Pagamento de Acordo'
                : newTipoPrazo === 'AUDIENCIA'
                  ? 'Nova Audiência'
                  : 'Novo Prazo Fatal'}
            </h3>
            
            <form onSubmit={handleCreateDeadline} className="space-y-4">
              {/* Tipo: Prazo vs Audiência vs Pagamento de Acordo */}
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setNewTipoPrazo('PRAZO');
                    setNewIsAcordo(false);
                  }}
                  className={`py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                    !newIsAcordo && newTipoPrazo === 'PRAZO'
                      ? 'bg-[#b8975a] text-[#111111]'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Prazo Processual
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewTipoPrazo('AUDIENCIA');
                    setNewIsAcordo(false);
                  }}
                  className={`py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                    !newIsAcordo && newTipoPrazo === 'AUDIENCIA'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Audiência / Perícia
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewTipoPrazo('PRAZO');
                    setNewIsAcordo(true);
                    if (!newTitulo.trim()) setNewTitulo('PAGAMENTO DE ACORDO');
                  }}
                  className={`py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                    newIsAcordo
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Pagto. de Acordo
                </button>
              </div>

              {newIsAcordo && (
                <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/25 border border-emerald-300/70 dark:border-emerald-800 space-y-3">
                  {/* Modalidade do Acordo: Reclamante (Receber p/ Repasse 70/30) vs Reclamada (Cliente Paga) */}
                  <div className="space-y-1.5">
                    <span className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      Polo do Escritório neste Acordo
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setNewAcordoSide('reclamante')}
                        className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                          newAcordoSide === 'reclamante'
                            ? 'bg-[#0f172a] text-white border-[#b8975a]/60 shadow-xs'
                            : 'bg-white dark:bg-[#14171f] text-slate-600 dark:text-slate-300 border-emerald-200 dark:border-emerald-900'
                        }`}
                      >
                        <span
                          className={`block text-[11px] font-extrabold ${
                            newAcordoSide === 'reclamante' ? 'text-[#e2c690]' : ''
                          }`}
                        >
                          Autor / Reclamante — Receber &amp; Repassar
                        </span>
                        <span
                          className={`block text-[10px] mt-0.5 ${
                            newAcordoSide === 'reclamante' ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          Trabalhista, Cível ou Família • parte contrária deposita e separamos honorários + repasse
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setNewAcordoSide('reclamada')}
                        className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                          newAcordoSide === 'reclamada'
                            ? 'bg-[#0f172a] text-white border-[#b8975a]/60 shadow-xs'
                            : 'bg-white dark:bg-[#14171f] text-slate-600 dark:text-slate-300 border-emerald-200 dark:border-emerald-900'
                        }`}
                      >
                        <span
                          className={`block text-[11px] font-extrabold ${
                            newAcordoSide === 'reclamada' ? 'text-[#e2c690]' : ''
                          }`}
                        >
                          Réu / Reclamada — Cliente Paga
                        </span>
                        <span
                          className={`block text-[10px] mt-0.5 ${
                            newAcordoSide === 'reclamada' ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          Lembrete de pagamento p/ nosso cliente quitar a parcela do acordo
                        </span>
                      </button>
                    </div>
                  </div>

                  {newAcordoSide === 'reclamante' && (() => {
                    const sampleAmount =
                      newAcordoParcelas[0]?.amount || newAcordoValor || '';
                    const previewSplit = computeSettlementSplit(
                      sampleAmount,
                      Number(newAcordoFeePercent) || 30,
                      {
                        feeMode: newAcordoFeeMode,
                        fixedFeeRaw: newAcordoFixedFee,
                        feeLabel: newAcordoFeeLabel,
                      }
                    );
                    return (
                      <div className="p-3 rounded-xl bg-white dark:bg-[#14171f] border border-[#b8975a]/40 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                            Cálculo dos Honorários (Trabalhista / Cível / Família)
                          </span>
                          <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10px] font-bold">
                            <button
                              type="button"
                              onClick={() => setNewAcordoFeeMode('percentual')}
                              className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                                newAcordoFeeMode === 'percentual'
                                  ? 'bg-[#0f172a] text-[#e2c690]'
                                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                              }`}
                            >
                              Percentual (%)
                            </button>
                            <button
                              type="button"
                              onClick={() => setNewAcordoFeeMode('valor_fixo')}
                              className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                                newAcordoFeeMode === 'valor_fixo'
                                  ? 'bg-[#0f172a] text-[#e2c690]'
                                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                              }`}
                            >
                              Valor Fixo / Tabela OAB (R$)
                            </button>
                          </div>
                        </div>

                        {newAcordoFeeMode === 'percentual' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <div className="sm:col-span-4">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Honorários (%)
                              </label>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                value={newAcordoFeePercent}
                                onChange={(e) => setNewAcordoFeePercent(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs font-extrabold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                              />
                            </div>
                            <div className="sm:col-span-8">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Chave PIX / Conta do Cliente (p/ repasse)
                              </label>
                              <input
                                type="text"
                                value={newAcordoClientPix}
                                onChange={(e) => setNewAcordoClientPix(e.target.value)}
                                placeholder="CPF, celular ou e-mail PIX do cliente (opcional)"
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <div className="sm:col-span-4">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Honorários Fixos (R$)
                              </label>
                              <input
                                type="text"
                                value={newAcordoFixedFee}
                                onChange={(e) => setNewAcordoFixedFee(e.target.value)}
                                placeholder="Ex.: 2.606,88"
                                className="w-full px-2.5 py-1.5 text-xs font-extrabold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Base / Tabela OAB (opc.)
                              </label>
                              <input
                                type="text"
                                value={newAcordoFeeLabel}
                                onChange={(e) => setNewAcordoFeeLabel(e.target.value)}
                                placeholder="Ex.: Tabela OAB/SP 6.10"
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Chave PIX Cliente (opc.)
                              </label>
                              <input
                                type="text"
                                value={newAcordoClientPix}
                                onChange={(e) => setNewAcordoClientPix(e.target.value)}
                                placeholder="PIX p/ repasse"
                                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                              />
                            </div>
                          </div>
                        )}

                        {previewSplit.gross > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                            <span className="font-bold text-slate-500">
                              Prévia (1ª parcela):
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-extrabold">
                              Cliente ({previewSplit.clientPercent}%): {previewSplit.clientNetFormatted}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] font-extrabold">
                              Escritório ({previewSplit.feePercent}%): {previewSplit.officeFeeFormatted}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Leitor IA de Ata / Termo de Acordo (PDF ou Print) */}
                  <div className="p-3 rounded-xl bg-[#0f172a] text-white border border-[#b8975a]/40 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#e2c690]">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Ler Ata de Audiência ou Termo de Acordo com IA (PDF ou Print)</span>
                    </div>
                    <p className="text-[10px] text-slate-300 leading-relaxed">
                      Suba o PDF da ata ou cole um print (<strong>Ctrl+V</strong>) — a IA preenche processo, beneficiário, Pix/conta e <strong>todas as parcelas</strong> automaticamente.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={extractingAcordo}
                        onClick={() => void handlePasteAcordoPrint()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#0f172a] text-[11px] font-extrabold cursor-pointer disabled:opacity-60"
                      >
                        {extractingAcordo ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Camera className="h-3.5 w-3.5" />
                        )}
                        <span>{extractingAcordo ? 'Lendo Ata com IA...' : 'Colar Print da Ata (IA)'}</span>
                      </button>

                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-[11px] font-bold cursor-pointer">
                        <Upload className="h-3.5 w-3.5 text-[#e2c690]" />
                        <span>Subir PDF / Print / DOCX</span>
                        <input
                          type="file"
                          accept=".pdf,.docx,image/*"
                          className="hidden"
                          disabled={extractingAcordo}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void handleExtractAcordoFile(f, f.name);
                          }}
                        />
                      </label>
                    </div>
                    {extractAcordoError && (
                      <p className="text-[11px] text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-lg px-2.5 py-1.5">
                        {extractAcordoError}
                      </p>
                    )}
                    {newAcordoAiSummary && (
                      <p className="text-[11px] text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-lg px-2.5 py-1.5">
                        ✓ {newAcordoAiSummary}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {newAcordoParcelas.length === 0 && (
                      <>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Valor da Parcela *
                          </label>
                          <input
                            type="text"
                            required={newIsAcordo && newAcordoParcelas.length === 0}
                            placeholder="Ex.: R$ 2.000,00"
                            value={newAcordoValor}
                            onChange={(e) => setNewAcordoValor(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-bold rounded-lg bg-white dark:bg-[#14171f] border border-emerald-200 dark:border-emerald-800 text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Parcela (opc.)
                          </label>
                          <input
                            type="text"
                            placeholder="Ex.: 1/5 ou Parcela única"
                            value={newAcordoParcela}
                            onChange={(e) => setNewAcordoParcela(e.target.value)}
                            className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#14171f] border border-emerald-200 dark:border-emerald-800 text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                          />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                        {newAcordoSide === 'reclamante'
                          ? 'Parte Pagadora / Beneficiário *'
                          : 'Beneficiário / Parte Contrária *'}
                      </label>
                      <input
                        type="text"
                        required={newIsAcordo}
                        placeholder="Ex.: Ellen Larissa"
                        value={newAcordoBeneficiario}
                        onChange={(e) => setNewAcordoBeneficiario(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-white dark:bg-[#14171f] border border-emerald-200 dark:border-emerald-800 text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                        Chave Pix / Conta do Acordo
                      </label>
                      <input
                        type="text"
                        placeholder="Chave Pix ou Banco/Ag/Conta"
                        value={newAcordoPix}
                        onChange={(e) => setNewAcordoPix(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#14171f] border border-emerald-200 dark:border-emerald-800 text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Cronograma de Múltiplas Parcelas (extraído pela IA ou adicionado manualmente) */}
                  {newAcordoParcelas.length > 0 ? (
                    <div className="space-y-2 pt-1 border-t border-emerald-200/70 dark:border-emerald-800/70">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                          Cronograma Detectado ({newAcordoParcelas.length} parcelas — todas serão agendadas)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setNewAcordoParcelas((prev) => [
                              ...prev,
                              {
                                id: `inst-${Date.now()}`,
                                label: `${prev.length + 1}/${prev.length + 1}`,
                                due_date: '',
                                amount: prev[prev.length - 1]?.amount || newAcordoValor,
                              },
                            ])
                          }
                          className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
                        >
                          + Parcela
                        </button>
                      </div>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {newAcordoParcelas.map((p, idx) => (
                          <div key={p.id} className="grid grid-cols-12 gap-1.5 items-center">
                            <input
                              type="text"
                              value={p.label}
                              onChange={(e) =>
                                setNewAcordoParcelas((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row))
                                )
                              }
                              placeholder="1/5"
                              className="col-span-3 px-2 py-1.5 text-[11px] font-bold rounded-lg bg-white dark:bg-[#14171f] border border-emerald-200 dark:border-emerald-800 text-slate-900 dark:text-white"
                            />
                            <input
                              type="date"
                              required
                              value={p.due_date}
                              onChange={(e) =>
                                setNewAcordoParcelas((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, due_date: e.target.value } : row))
                                )
                              }
                              className="col-span-4 px-2 py-1.5 text-[11px] rounded-lg bg-white dark:bg-[#14171f] border border-emerald-200 dark:border-emerald-800 text-slate-900 dark:text-white"
                            />
                            <input
                              type="text"
                              value={p.amount}
                              onChange={(e) =>
                                setNewAcordoParcelas((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, amount: e.target.value } : row))
                                )
                              }
                              placeholder="R$ 2.000,00"
                              className="col-span-4 px-2 py-1.5 text-[11px] font-bold rounded-lg bg-white dark:bg-[#14171f] border border-emerald-200 dark:border-emerald-800 text-slate-900 dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setNewAcordoParcelas((prev) => prev.filter((_, i) => i !== idx))
                              }
                              title="Remover parcela"
                              className="col-span-1 p-1 text-slate-400 hover:text-rose-500 cursor-pointer flex justify-center"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setNewAcordoParcelas([
                            {
                              id: `inst-${Date.now()}-1`,
                              label: '1/2',
                              due_date: newDataFatal || '',
                              amount: newAcordoValor || '',
                            },
                            {
                              id: `inst-${Date.now()}-2`,
                              label: '2/2',
                              due_date: '',
                              amount: newAcordoValor || '',
                            },
                          ])
                        }
                        className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
                      >
                        + Lançar várias parcelas de uma vez
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  PROCESSO (selecione na carteira ou digite o nº CNJ)
                </label>
                <div className="space-y-2">
                  <div className="relative">
                    <select
                      value={
                        lawsuitsList.some((ls) => ls.process_number === newProcesso)
                          ? newProcesso
                          : newProcesso
                            ? '__MANUAL__'
                            : ''
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__MANUAL__') {
                          if (lawsuitsList.some((ls) => ls.process_number === newProcesso)) {
                            setNewProcesso('');
                            setNewAutor('');
                            setNewReu('');
                          }
                        } else {
                          setNewProcesso(val);
                          const ls = lawsuitsList.find((item) => item.process_number === val);
                          const nextAutor = cleanPartyNameForDeadline(ls?.active_parties || ls?.client_name || '');
                          const nextReu = cleanPartyNameForDeadline(ls?.passive_parties || '');
                          setNewAutor(nextAutor);
                          setNewReu(nextReu);
                          if (newIsAcordo && val) {
                            const clientFirst = cleanPartyNameForDeadline(ls?.client_name || nextReu || nextAutor).toUpperCase();
                            const otherParty = cleanPartyNameForDeadline(
                              newAcordoBeneficiario.trim() ||
                                (nextAutor.toUpperCase() !== clientFirst ? nextAutor : nextReu)
                            ).toUpperCase();
                            setNewTitulo(
                              [
                                clientFirst,
                                otherParty && otherParty !== clientFirst ? otherParty : '',
                                val,
                                'PAGAMENTO DE ACORDO',
                              ]
                                .filter(Boolean)
                                .join(' - ')
                            );
                          } else {
                            const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === newPresetId);
                            const tipoLabel = preset?.titlePrefix || (newTitulo.trim() ? inferDeadlineTypeLabel(newTitulo, newTipoPrazo) : '');
                            if (val && tipoLabel) {
                              setNewTitulo(
                                buildStandardDeadlineTitle({
                                  autor: nextAutor,
                                  reu: nextReu,
                                  processo: val,
                                  tipoPrazo: tipoLabel,
                                  fallbackTipo: newTipoPrazo,
                                })
                              );
                            }
                          }
                        }
                      }}
                      className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none focus:border-[#b8975a] text-slate-900 dark:text-white appearance-none"
                    >
                      <option value="">Selecione um processo da carteira...</option>
                      {[...lawsuitsList]
                        .sort((a, b) => (a.client_name || '').localeCompare(b.client_name || '', 'pt-BR'))
                        .map((ls) => (
                          <option key={ls.id} value={ls.process_number}>
                            {ls.client_name} — {ls.process_number}
                          </option>
                        ))}
                      <option value="__MANUAL__">✏️ Digitar número CNJ manualmente...</option>
                    </select>
                    <ChevronDown className="h-4 w-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                  </div>

                  <input
                    type="text"
                    required
                    placeholder="Ou digite / cole o nº CNJ (Ex: 0012345-67.2026.8.26.0100)"
                    value={newProcesso}
                    onChange={(e) => {
                      const nextProc = e.target.value;
                      setNewProcesso(nextProc);
                      const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === newPresetId);
                      if (preset) {
                        setNewTitulo(
                          buildStandardDeadlineTitle({
                            autor: newAutor,
                            reu: newReu,
                            processo: nextProc,
                            tipoPrazo: preset.titlePrefix,
                            fallbackTipo: preset.tipo,
                          })
                        );
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs font-mono outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Partes do Processo (Autor e Réu) — compõem o título padrão */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    PARTE AUTORA (AUTOR)
                  </label>
                  <input
                    type="text"
                    placeholder="Nome da Parte Autora"
                    value={newAutor}
                    onChange={(e) => {
                      const nextAutor = e.target.value;
                      setNewAutor(nextAutor);
                      const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === newPresetId);
                      const tipoLabel = preset?.titlePrefix || (newTitulo.trim() ? inferDeadlineTypeLabel(newTitulo, newTipoPrazo) : '');
                      if (tipoLabel) {
                        setNewTitulo(
                          buildStandardDeadlineTitle({
                            autor: nextAutor,
                            reu: newReu,
                            processo: newProcesso,
                            tipoPrazo: tipoLabel,
                            fallbackTipo: newTipoPrazo,
                          })
                        );
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    PARTE RÉ (RÉU)
                  </label>
                  <input
                    type="text"
                    placeholder="Nome do Réu"
                    value={newReu}
                    onChange={(e) => {
                      const nextReu = e.target.value;
                      setNewReu(nextReu);
                      const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === newPresetId);
                      const tipoLabel = preset?.titlePrefix || (newTitulo.trim() ? inferDeadlineTypeLabel(newTitulo, newTipoPrazo) : '');
                      if (tipoLabel) {
                        setNewTitulo(
                          buildStandardDeadlineTitle({
                            autor: newAutor,
                            reu: nextReu,
                            processo: newProcesso,
                            tipoPrazo: tipoLabel,
                            fallbackTipo: newTipoPrazo,
                          })
                        );
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {newTipoPrazo === 'AUDIENCIA' ? 'NOMENCLATURA DA AUDIÊNCIA' : 'NOMENCLATURA / TÍTULO DO PRAZO'}
                  </label>
                  <span className="text-[10px] text-slate-400">
                    {newIsAcordo
                      ? 'Cliente - Beneficiário - Processo - Pagamento de Acordo'
                      : 'Autor - Réu - Processo - Tipo'}
                  </span>
                </div>
                <textarea 
                  required
                  rows={2}
                  placeholder="Ex: CARLOS EDUARDO PEREIRA COSTA - IGOR DO NASCIMENTO - 1001063-79.2025.8.26.0127 - MANIFESTAÇÃO"
                  value={newTitulo}
                  onChange={(e) => setNewTitulo(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                />
              </div>

              {/* Tipo de Ato / Prazo Processual (cálculo automático CPC — oculto no modo Pagamento de Acordo) */}
              {!newIsAcordo && (
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-[#b8975a]/40 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                    Tipo de Prazo / Ato (calcula dias úteis)
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={considerRecesso}
                      onChange={(e) => {
                        const nextRec = e.target.checked;
                        setConsiderRecesso(nextRec);
                        const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === newPresetId);
                        if (preset && preset.days !== null) {
                          const calc = calculateLegalDeadlineDate({
                            baseDateIso: newBaseIntimacaoDate,
                            days: preset.days,
                            fromDisponibilizacao: true,
                            considerRecesso: nextRec,
                          });
                          setNewDataFatal(calc.fatalDateKey);
                          setNewCalcSummary(calc.summary);
                        }
                      }}
                      className="accent-[#b8975a]"
                    />
                    <span>Recesso Art. 220</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={newPresetId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setNewPresetId(id);
                      const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === id);
                      if (!preset) {
                        setNewCalcSummary('');
                        return;
                      }
                      setNewTipoPrazo(preset.tipo);
                      const effectiveRec = preset.isCriminal ? false : considerRecesso;
                      if (preset.isCriminal) setConsiderRecesso(false);
                      setNewTitulo(
                        buildStandardDeadlineTitle({
                          autor: newAutor,
                          reu: newReu,
                          processo: newProcesso,
                          tipoPrazo: preset.titlePrefix,
                          fallbackTipo: preset.tipo,
                        })
                      );
                      if (preset.days !== null) {
                        const calc = calculateLegalDeadlineDate({
                          baseDateIso: newBaseIntimacaoDate,
                          days: preset.days,
                          fromDisponibilizacao: true,
                          considerRecesso: effectiveRec,
                        });
                        setNewDataFatal(calc.fatalDateKey);
                        setNewCalcSummary(calc.summary);
                      } else {
                        setNewCalcSummary('Informe a data e o horário designados.');
                      }
                    }}
                    className="sm:col-span-2 px-2.5 py-2 text-xs font-bold rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                  >
                    <option value="">Selecione o tipo de prazo / ato...</option>
                    {LEGAL_DEADLINE_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>

                  <div>
                    <input
                      type="date"
                      title="Data da disponibilização/intimação"
                      value={newBaseIntimacaoDate}
                      onChange={(e) => {
                        const nextBase = e.target.value;
                        setNewBaseIntimacaoDate(nextBase);
                        const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === newPresetId);
                        if (preset && preset.days !== null) {
                          const calc = calculateLegalDeadlineDate({
                            baseDateIso: nextBase,
                            days: preset.days,
                            fromDisponibilizacao: true,
                            considerRecesso: considerRecesso,
                          });
                          setNewDataFatal(calc.fatalDateKey);
                          setNewCalcSummary(calc.summary);
                        }
                      }}
                      className="w-full px-2 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                </div>

                {newCalcSummary && (
                  <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    📅 {newCalcSummary}
                  </p>
                )}

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[2, 5, 8, 10, 15, 30].map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => {
                        const calc = calculateLegalDeadlineDate({
                          baseDateIso: newBaseIntimacaoDate,
                          days,
                          fromDisponibilizacao: true,
                          considerRecesso: considerRecesso,
                        });
                        setNewDataFatal(calc.fatalDateKey);
                        setNewCalcSummary(calc.summary);
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                    >
                      +{days} d.ú.
                    </button>
                  ))}
                </div>
              </div>
              )}

              {!(newIsAcordo && newAcordoParcelas.length > 0) && (
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    {newIsAcordo ? 'DATA DE VENCIMENTO' : 'DATA FATAL'}
                  </label>
                  <input 
                    type="date" 
                    required
                    value={newDataFatal}
                    onChange={(e) => setNewDataFatal(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">HORÁRIO</label>
                  <input 
                    type="time" 
                    value={newHorario}
                    onChange={(e) => setNewHorario(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">PRIORIDADE</label>
                  <div className="relative">
                    <select
                      value={newPrioridade}
                      onChange={(e) => setNewPrioridade(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white appearance-none"
                    >
                      <option value="ALTA">Alta</option>
                      <option value="MEDIA">Média</option>
                      <option value="BAIXA">Baixa</option>
                    </select>
                    <ChevronDown className="h-4 w-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">RESPONSÁVEL</label>
                  <div className="relative">
                    <select
                      value={newResponsavel}
                      onChange={(e) => setNewResponsavel(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white appearance-none"
                    >
                      <option value="">Selecione</option>
                      {lawyers.map((l) => (
                        <option key={l.id} value={l.id}>{l.full_name}</option>
                      ))}
                    </select>
                    <ChevronDown className="h-4 w-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSavingDeadline}
                className="w-full py-2.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-sm shadow-lg transition-all cursor-pointer disabled:opacity-50"
              >
                {isSavingDeadline
                  ? 'Salvando...'
                  : newIsAcordo
                    ? newAcordoParcelas.length > 0
                      ? `Cadastrar ${newAcordoParcelas.length} Parcelas do Acordo`
                      : 'Cadastrar Pagamento de Acordo'
                    : newTipoPrazo === 'AUDIENCIA'
                      ? 'Cadastrar Audiência'
                      : 'Cadastrar Prazo Fatal'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Novo Processo */}
      {showAddProcessModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative">
            <button 
              onClick={closeAddProcessModal}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-4">Novo Processo Judicial</h3>
            
            <form onSubmit={handleCreateLawsuit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">NÚMERO DO PROCESSO</label>
                <div className="flex gap-2 bg-transparent">
                  <input 
                    type="text" 
                    required
                    placeholder="Ex: 0012345-67.2024.8.19.0001"
                    value={procNumber}
                    onChange={(e) => setProcNumber(e.target.value)}
                    className="flex-grow px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleSearchCNJ}
                    disabled={isSearchingCNJ}
                    className="px-3 bg-slate-800 hover:bg-slate-700 text-[#b8975a] border border-[#b8975a]/25 rounded-lg text-xs font-bold transition-all disabled:opacity-50 flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {isSearchingCNJ ? 'Carregando...' : 'Autopreencher'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5">
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                    Busca automática via DataJud + DJEN + e-SAJ TJSP (ou cole um print com <kbd className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[9px] font-bold">Ctrl+V</kbd>).
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowEsajPasteBox((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {showEsajPasteBox
                      ? 'Ocultar importador'
                      : 'Importar por Print (IA) ou Texto'}
                  </button>
                </div>

                {showEsajPasteBox && (
                  <div className="mt-2.5 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-[#b8975a]/40 space-y-2.5">
                    {/* Seletor de modo: Print Screen (IA) vs Texto */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex rounded-lg bg-white/80 dark:bg-slate-900/80 p-0.5 border border-[#b8975a]/30">
                        <button
                          type="button"
                          onClick={() => setImportPasteMode('screenshot')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                            importPasteMode === 'screenshot'
                              ? 'bg-slate-900 text-[#e2c690] shadow-sm'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                          }`}
                        >
                          <Camera className="h-3.5 w-3.5" />
                          Print / PDF (IA)
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportPasteMode('text')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                            importPasteMode === 'text'
                              ? 'bg-slate-900 text-[#e2c690] shadow-sm'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                          }`}
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Colar Texto
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowEsajPasteBox(false)}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        Fechar
                      </button>
                    </div>

                    {importPasteMode === 'screenshot' ? (
                      <div className="space-y-2.5">
                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            setIsDraggingScreenshot(true);
                          }}
                          onDragLeave={() => setIsDraggingScreenshot(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setIsDraggingScreenshot(false);
                            const dropped = e.dataTransfer.files?.[0];
                            if (
                              dropped &&
                              (dropped.type.startsWith('image/') ||
                                dropped.type === 'application/pdf' ||
                                dropped.name.toLowerCase().endsWith('.pdf'))
                            ) {
                              void extractLawsuitFromScreenshotFile(dropped);
                            }
                          }}
                          className={`rounded-xl border-2 border-dashed p-3 text-center transition-all ${
                            isDraggingScreenshot
                              ? 'border-[#b8975a] bg-[#b8975a]/10'
                              : 'border-[#b8975a]/45 bg-white/80 dark:bg-slate-900/70'
                          }`}
                        >
                          {isExtractingScreenshot ? (
                            <div className="py-3 flex flex-col items-center gap-2">
                              <Loader2 className="h-6 w-6 animate-spin text-[#b8975a]" />
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                Lendo {screenshotFileName ? 'PDF dos andamentos' : 'print do processo'} com IA...
                              </p>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                Identificando CNJ, Vara, Comarca, Classe, Partes, Segredo de Justiça e TODAS as movimentações
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="flex items-center justify-center gap-1.5 text-slate-700 dark:text-slate-200">
                                <Sparkles className="h-4 w-4 text-[#b8975a]" />
                                <span className="text-xs font-bold">
                                  Anexe o PDF dos andamentos ou cole um print do e-SAJ / eproc / PJe!
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                Ideal para processos em <strong>Segredo de Justiça</strong>: envie o{' '}
                                <strong>PDF salvo do tribunal</strong> (arraste aqui ou selecione abaixo) ou cole um print com{' '}
                                <kbd className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border text-[10px] font-bold">
                                  Ctrl + V
                                </kbd>{' '}
                                — lê <strong>capa, partes e todos os andamentos</strong> automaticamente!
                              </p>

                              {screenshotFileName && (
                                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0f172a] text-[#e2c690] text-[11px] font-bold">
                                  <FileText className="h-3.5 w-3.5" />
                                  <span className="truncate max-w-[260px]">{screenshotFileName}</span>
                                  {procMovements.length > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">
                                      {procMovements.length} andamentos
                                    </span>
                                  )}
                                </div>
                              )}

                              {screenshotPreviewUrl && (
                                <div className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 max-h-32 bg-slate-100 dark:bg-slate-950">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={screenshotPreviewUrl}
                                    alt="Prévia do print do processo"
                                    className="w-full max-h-32 object-contain"
                                  />
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={handleReadScreenshotFromClipboard}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-[11px] font-bold cursor-pointer shadow-sm"
                                >
                                  <Camera className="h-3.5 w-3.5" />
                                  Colar Print (1 clique)
                                </button>
                                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-[11px] font-bold cursor-pointer shadow-sm">
                                  <FileText className="h-3.5 w-3.5" />
                                  Anexar PDF / Print
                                  <input
                                    type="file"
                                    accept="image/*,application/pdf,.pdf"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) void extractLawsuitFromScreenshotFile(f);
                                      e.currentTarget.value = '';
                                    }}
                                  />
                                </label>
                              </div>
                            </div>
                          )}
                        </div>

                        {screenshotFeedback && (
                          <div
                            className={`rounded-lg px-3 py-2 text-[11px] font-medium flex items-start gap-2 ${
                              screenshotFeedback.type === 'success'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            {screenshotFeedback.type === 'success' ? (
                              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                            ) : (
                              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                            )}
                            <span>{screenshotFeedback.message}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-relaxed">
                          <strong>Colagem por texto (eproc / e-SAJ / PJe):</strong> com o processo aberto no tribunal, pressione{' '}
                          <kbd className="px-1 py-0.5 rounded bg-white dark:bg-slate-800 border text-[10px]">Ctrl+A</kbd> e{' '}
                          <kbd className="px-1 py-0.5 rounded bg-white dark:bg-slate-800 border text-[10px]">Ctrl+C</kbd>, depois clique em{' '}
                          <strong>Colar e Extrair Agora</strong>:
                        </p>
                        <textarea
                          rows={4}
                          value={esajPasteText}
                          onChange={(e) => setEsajPasteText(e.target.value)}
                          placeholder="Cole aqui o texto copiado da tela do eproc TJSP, e-SAJ ou PJe..."
                          className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const clipText = await navigator.clipboard.readText();
                                if (!clipText || !clipText.trim()) {
                                  alert('Área de transferência vazia. Copie a tela do eproc/e-SAJ com Ctrl+A → Ctrl+C primeiro.');
                                  return;
                                }
                                const parsed = parseEsajClipboardText(clipText);
                                applyExtractedLawsuitFields(parsed);
                                setShowEsajPasteBox(false);
                                setEsajPasteText('');
                              } catch {
                                alert('Seu navegador pediu colagem manual: clique na caixa acima e pressione Ctrl+V, depois clique em "Extrair e Preencher Campos".');
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-[11px] font-bold cursor-pointer"
                          >
                            Colar e Extrair Agora (1 clique)
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (!esajPasteText.trim()) return;
                              const parsed = parseEsajClipboardText(esajPasteText);
                              applyExtractedLawsuitFields(parsed);
                              setShowEsajPasteBox(false);
                              setEsajPasteText('');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-[11px] font-bold cursor-pointer"
                          >
                            Extrair e Preencher Campos
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">TRIBUNAL / VARA</label>
                <input 
                  type="text" 
                  required
                  placeholder="Ex: 3ª Vara Cível de Madureira"
                  value={procCourt}
                  onChange={(e) => setProcCourt(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">COMARCA / UF</label>
                  <input 
                    type="text" 
                    required
                    placeholder="Ex: Rio de Janeiro / RJ"
                    value={procComarca}
                    onChange={(e) => setProcComarca(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">STATUS</label>
                  <div className="relative">
                    <select
                      value={procStatus}
                      onChange={(e) => setProcStatus(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white appearance-none"
                    >
                      <option value="Ativo">Ativo</option>
                      <option value="Suspenso">Suspenso</option>
                      <option value="Extinto">Extinto</option>
                      <option value="Arquivado">Arquivado</option>
                    </select>
                    <ChevronDown className="h-4 w-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                  </div>
                </div>
              </div>

              {/* Segredo de Justiça + Vínculo opcional a Processo Principal (auto-detectado do PDF/print) */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690] flex items-center gap-1.5">
                    <GitBranch className="h-3.5 w-3.5" />
                    Incidente / Segredo de Justiça
                  </span>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/25 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={procIsSecret}
                      onChange={(e) => setProcIsSecret(e.target.checked)}
                      className="h-3.5 w-3.5 accent-rose-600 cursor-pointer"
                    />
                    <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1">
                      <Lock className="h-3 w-3" />
                      Segredo de Justiça
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={procParentLawsuitId}
                    onChange={(e) => setProcParentLawsuitId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs outline-none text-slate-900 dark:text-white"
                  >
                    <option value="">Processo Principal (Independente)</option>
                    {lawsuitsList.map((l) => (
                      <option key={l.id} value={l.id}>
                        Vincular a: {l.process_number} — {l.lawsuit_class}
                      </option>
                    ))}
                  </select>

                  {procParentLawsuitId && (
                    <select
                      value={procIncidentType}
                      onChange={(e) => setProcIncidentType(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs outline-none text-slate-900 dark:text-white"
                    >
                      {INCIDENT_TYPE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">CLASSE PROCESSUAL</label>
                <input 
                  type="text" 
                  required
                  placeholder="Ex: Procedimento Comum Cível"
                  value={procClass}
                  onChange={(e) => setProcClass(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">VALOR DA CAUSA</label>
                  <input 
                    type="text" 
                    placeholder="Ex: R$ 50.000,00"
                    value={procValueOfCause}
                    onChange={(e) => setProcValueOfCause(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">DATA DE DISTRIBUIÇÃO</label>
                  <input 
                    type="date" 
                    value={procDistributionDate}
                    onChange={(e) => setProcDistributionDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">POLO ATIVO (AUTOR)</label>
                  <input 
                    type="text" 
                    placeholder="Nome do autor"
                    value={procActiveParties}
                    onChange={(e) => setProcActiveParties(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">POLO PASSIVO (RÉU)</label>
                  <input 
                    type="text" 
                    placeholder="Nome do réu"
                    value={procPassiveParties}
                    onChange={(e) => setProcPassiveParties(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">CLIENTE VINCULADO</label>
                <div className="relative">
                  <select
                    value={procClientId}
                    onChange={(e) => setProcClientId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white appearance-none"
                    required
                  >
                    <option value="">Selecione o proprietário do processo</option>
                    <optgroup label="Cadastro Automático (Autor ou Réu)">
                      {procActiveParties
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .map((name, idx) => (
                          <option key={`autor-${idx}`} value={`__AUTO_NAME__:${name}`}>
                            ✨ Cadastrar Autor: {name}
                          </option>
                        ))}
                      {procPassiveParties
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .map((name, idx) => (
                          <option key={`reu-${idx}`} value={`__AUTO_NAME__:${name}`}>
                            ✨ Cadastrar Réu: {name}
                          </option>
                        ))}
                      <option value="__AUTO_CUSTOM__">
                        ✨ Cadastrar novo cliente (digitar nome manualmente)...
                      </option>
                    </optgroup>
                    <optgroup label="Clientes já cadastrados">
                      {clientsList.map((c) => (
                        <option key={c.id} value={c.id}>{c.client_name}</option>
                      ))}
                    </optgroup>
                  </select>
                  <ChevronDown className="h-4 w-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                </div>

                {procClientId === '__AUTO_CUSTOM__' && (
                  <input
                    type="text"
                    required
                    placeholder="Digite o nome completo do cliente (ex: ROSINALDO ...)"
                    value={procCustomClientName}
                    onChange={(e) => setProcCustomClientName(e.target.value)}
                    className="mt-2 w-full px-3 py-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-[#b8975a]/50 text-sm outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                  />
                )}
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-sm shadow-lg transition-all"
              >
                Cadastrar Processo Ativo
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Novo Cliente */}
      {showAddClientModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative">
            <button 
              onClick={() => setShowAddClientModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-4">Novo Cliente do Escritório</h3>
            
            <form onSubmit={handleCreateClient} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">NOME COMPLETO</label>
                <input 
                  type="text" 
                  required
                  placeholder="Ex: Roberto Albuquerque"
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">TIPO DE CLIENTE</label>
                  <div className="relative">
                    <select
                      value={newClientType}
                      onChange={(e) => setNewClientType(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white appearance-none"
                    >
                      <option value="individual">Pessoa Física</option>
                      <option value="corporate">Pessoa Jurídica</option>
                    </select>
                    <ChevronDown className="h-4 w-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">CPF OU CNPJ</label>
                  <input 
                    type="text" 
                    required
                    placeholder="Ex: 000.000.000-00"
                    value={newClientCpfCnpj}
                    onChange={(e) => setNewClientCpfCnpj(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">E-MAIL</label>
                  <input 
                    type="email" 
                    required
                    placeholder="cliente@email.com"
                    value={newClientEmail}
                    onChange={(e) => setNewClientEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">TELEFONE</label>
                  <input 
                    type="text" 
                    placeholder="Ex: (11) 99999-9999"
                    value={newClientPhone}
                    onChange={(e) => setNewClientPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSavingClient}
                className="w-full py-2.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-sm shadow-lg transition-all disabled:opacity-50"
              >
                {isSavingClient ? 'Cadastrando no Supabase...' : 'Cadastrar Cliente'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Executivo: Confirmar Conclusão de Prazo (com fluxo especial Duplo Comprovante + Split 70/30 p/ Acordo Reclamante) */}
      {showCompleteModal && selectedDeadline && (() => {
        const completeDossier = parseDossier(
          selectedDeadline.observacoes,
          selectedDeadline.tipo || 'PRAZO'
        );
        const isClaimantAcordo = isClaimantSettlement(completeDossier);
        const completeSplit = computeSettlementSplit(
          completeDossier.settlementAmount,
          Number(completeFeePercent) || completeDossier.settlementFeePercent || 30,
          {
            feeMode: completeDossier.settlementFeeMode,
            fixedFeeRaw: completeDossier.settlementFixedFeeAmount,
            feeLabel: completeDossier.settlementFeeLabel,
          }
        );
        const existingDepositName = completeDossier.settlementDepositReceiptName || '';
        const existingTransferName = completeDossier.settlementClientTransferReceiptName || '';

        return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-md transition-all duration-300">
          <div className="absolute inset-0 cursor-default" onClick={resetCompleteModal} />

          <div
            className={`relative w-full ${
              isClaimantAcordo ? 'max-w-2xl' : 'max-w-lg'
            } max-h-[92vh] bg-white dark:bg-[#13161e] rounded-3xl shadow-[0_30px_90px_-15px_rgba(15,23,42,0.6)] border border-slate-200/80 dark:border-[#b8975a]/25 flex flex-col overflow-hidden z-10`}
          >
            {/* Header Executivo Escuro + Dourado */}
            <div className="relative px-6 py-5 bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white border-b border-[#b8975a]/30 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] uppercase font-extrabold text-[#e2c690] tracking-[0.14em]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      {isClaimantAcordo
                        ? 'Fechamento de Acordo • Depósito & Repasse'
                        : 'Cumprimento de Prazo'}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      {isClaimantAcordo ? 'Duplo Comprovante' : 'Baixa Rápida'}
                    </span>
                  </div>
                  <h3 className="text-lg font-mono font-bold tracking-tight text-white">
                    {selectedDeadline.processo_numero}
                  </h3>
                  <p className="text-xs text-slate-300 line-clamp-2 leading-snug">
                    {selectedDeadline.titulo}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={resetCompleteModal}
                  aria-label="Fechar"
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white border border-white/10 transition-colors cursor-pointer shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <form
              onSubmit={handleCompleteDeadline}
              className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 bg-slate-50/70 dark:bg-[#0f1218]"
            >
              {completionError && (
                <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{completionError}</span>
                </div>
              )}

              {isClaimantAcordo ? (
                <>
                  {/* Card de Divisão 70% Cliente / 30% Escritório */}
                  <div className="bg-white dark:bg-[#161a24] p-4 rounded-2xl border border-[#b8975a]/40 shadow-xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                        Separação da Parcela {completeDossier.settlementInstallment || ''}
                      </span>
                      <div className="inline-flex items-center gap-1.5 text-xs">
                        <span className="text-slate-400 font-semibold">Honorários:</span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={completeFeePercent}
                          onChange={(e) => setCompleteFeePercent(e.target.value)}
                          className="w-14 px-2 py-1 text-xs font-extrabold text-center rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                        />
                        <span className="font-bold text-[#8c6b39] dark:text-[#e2c690]">%</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
                        <span className="block text-[10px] font-bold uppercase text-slate-400">
                          Depositado (100%)
                        </span>
                        <span className="block text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                          {completeSplit.gross > 0
                            ? completeSplit.grossFormatted
                            : completeDossier.settlementAmount || '—'}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-800/60">
                        <span className="block text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                          Repasse Cliente ({completeSplit.clientPercent}%)
                        </span>
                        <span className="block text-base font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5">
                          {completeSplit.gross > 0 ? completeSplit.clientNetFormatted : '—'}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-[#b8975a]/40">
                        <span className="block text-[10px] font-bold uppercase text-[#8c6b39] dark:text-[#e2c690]">
                          Escritório ({completeSplit.feePercent}%)
                        </span>
                        <span className="block text-base font-extrabold text-[#8c6b39] dark:text-[#e2c690] mt-0.5">
                          {completeSplit.gross > 0 ? completeSplit.officeFeeFormatted : '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Duplo Upload: 1. Comprovante da Reclamada + 2. Comprovante de Repasse ao Cliente */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Upload 1: Depósito pela Reclamada */}
                    <div className="bg-white dark:bg-[#161a24] p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-2.5">
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        1. Comprovante da Reclamada
                      </label>
                      <div
                        className={`border-2 border-dashed rounded-xl p-4 text-center transition-colors ${
                          depositReceiptFile || existingDepositName
                            ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 hover:border-[#b8975a]'
                        }`}
                      >
                        <input
                          type="file"
                          accept="application/pdf,image/png,image/jpeg,image/webp"
                          id="deposit_receipt_file"
                          className="hidden"
                          onChange={(e) =>
                            setDepositReceiptFile(e.target.files ? e.target.files[0] : null)
                          }
                        />
                        {depositReceiptFile ? (
                          <div className="space-y-1">
                            <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto" />
                            <p className="text-[11px] font-bold text-slate-900 dark:text-white break-all">
                              {depositReceiptFile.name}
                            </p>
                            <button
                              type="button"
                              onClick={() => setDepositReceiptFile(null)}
                              className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                            >
                              Remover
                            </button>
                          </div>
                        ) : existingDepositName ? (
                          <div className="space-y-1">
                            <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto" />
                            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 truncate">
                              Já anexado: {existingDepositName}
                            </p>
                            <label
                              htmlFor="deposit_receipt_file"
                              className="text-[11px] font-semibold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                            >
                              Substituir arquivo
                            </label>
                          </div>
                        ) : (
                          <label htmlFor="deposit_receipt_file" className="cursor-pointer space-y-1 block">
                            <Upload className="h-6 w-6 text-[#b8975a] mx-auto" />
                            <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                              Subir depósito da empresa
                            </span>
                            <span className="block text-[10px] text-slate-400">PDF ou Print</span>
                          </label>
                        )}
                      </div>
                    </div>

                    {/* Upload 2: Repasse ao Cliente */}
                    <div className="bg-white dark:bg-[#161a24] p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-2.5">
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        2. Comprovante de Repasse ({completeSplit.clientPercent}%)
                      </label>
                      <div
                        className={`border-2 border-dashed rounded-xl p-4 text-center transition-colors ${
                          transferReceiptFile || existingTransferName
                            ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20'
                            : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/20 dark:bg-emerald-950/10 hover:border-emerald-500'
                        }`}
                      >
                        <input
                          type="file"
                          accept="application/pdf,image/png,image/jpeg,image/webp"
                          id="transfer_receipt_file"
                          className="hidden"
                          onChange={(e) =>
                            setTransferReceiptFile(e.target.files ? e.target.files[0] : null)
                          }
                        />
                        {transferReceiptFile ? (
                          <div className="space-y-1">
                            <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto" />
                            <p className="text-[11px] font-bold text-slate-900 dark:text-white break-all">
                              {transferReceiptFile.name}
                            </p>
                            <button
                              type="button"
                              onClick={() => setTransferReceiptFile(null)}
                              className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                            >
                              Remover
                            </button>
                          </div>
                        ) : existingTransferName ? (
                          <div className="space-y-1">
                            <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto" />
                            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 truncate">
                              Já anexado: {existingTransferName}
                            </p>
                            <label
                              htmlFor="transfer_receipt_file"
                              className="text-[11px] font-semibold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                            >
                              Substituir arquivo
                            </label>
                          </div>
                        ) : (
                          <label htmlFor="transfer_receipt_file" className="cursor-pointer space-y-1 block">
                            <Upload className="h-6 w-6 text-emerald-600 mx-auto" />
                            <span className="block text-xs font-bold text-emerald-800 dark:text-emerald-300">
                              Subir PIX/repasse ao cliente
                            </span>
                            <span className="block text-[10px] text-slate-400">PDF ou Print</span>
                          </label>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Integração automática com Controle de Honorários */}
                  {completeSplit.officeFee > 0 && !completeDossier.settlementFeeLaunched && (
                    <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-white dark:bg-[#161a24] border border-[#b8975a]/40 shadow-xs cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={launchOfficeFeeInFinancials}
                        onChange={(e) => setLaunchOfficeFeeInFinancials(e.target.checked)}
                        className="mt-0.5 accent-[#b8975a] h-4 w-4 shrink-0 cursor-pointer"
                      />
                      <span className="text-slate-700 dark:text-slate-200 leading-snug">
                        <strong className="block text-slate-900 dark:text-white">
                          Lançar honorários do escritório ({completeSplit.officeFeeFormatted}) em Controle de Honorários
                        </strong>
                        Registra automaticamente como <em>Êxito recebido</em> no mês atual para já entrar no Saldo Disponível e na Prestação de Contas (50/50).
                      </span>
                    </label>
                  )}

                  <div className="bg-white dark:bg-[#161a24] p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1.5">
                      Observações do Repasse <span className="font-medium lowercase text-slate-400">(opcional)</span>
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Ex: Depósito conferido no Nubank e repasse enviado via PIX à cliente..."
                      value={completionNotes}
                      onChange={(e) => setCompletionNotes(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                    />
                  </div>
                </>
              ) : (
                <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
                  <div>
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1.5">
                      Número de Protocolo <span className="font-medium lowercase text-slate-400">(opcional)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: PROTOCOLO-123456"
                      value={protocoloNum}
                      onChange={(e) => setProtocoloNum(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-mono outline-none focus:border-[#b8975a] text-slate-900 dark:text-white transition-colors"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1.5">
                      Comprovante de Protocolo <span className="font-medium lowercase text-slate-400">(PDF ou imagem — opcional)</span>
                    </label>
                    <div
                      className={`border-2 border-dashed rounded-2xl p-5 text-center transition-colors ${
                        comprovanteFile
                          ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20'
                          : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 hover:border-[#b8975a]'
                      }`}
                    >
                      <input
                        type="file"
                        accept="application/pdf,image/png,image/jpeg,image/webp"
                        id="pdf_file"
                        className="hidden"
                        onChange={(e) => setComprovanteFile(e.target.files ? e.target.files[0] : null)}
                      />
                      {comprovanteFile ? (
                        <div className="space-y-1.5">
                          <CheckCircle2 className="h-7 w-7 text-emerald-600 mx-auto" />
                          <p className="text-xs font-bold text-slate-900 dark:text-white break-all">
                            {comprovanteFile.name}
                          </p>
                          <div className="flex items-center justify-center gap-3 pt-1">
                            <label
                              htmlFor="pdf_file"
                              className="text-xs font-semibold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                            >
                              Trocar arquivo
                            </label>
                            <button
                              type="button"
                              onClick={() => setComprovanteFile(null)}
                              className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                            >
                              Remover
                            </button>
                          </div>
                        </div>
                      ) : (
                        <label htmlFor="pdf_file" className="cursor-pointer space-y-1.5 block">
                          <Upload className="h-7 w-7 text-[#b8975a] mx-auto" />
                          <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                            Clique para anexar o comprovante de protocolo
                          </span>
                          <span className="block text-[11px] text-slate-400">
                            PDF, PNG, JPG ou WEBP
                          </span>
                        </label>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1.5">
                      Observações do Cumprimento <span className="font-medium lowercase text-slate-400">(opcional)</span>
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Ex: Peça protocolada no PJe com guia de custas anexa..."
                      value={completionNotes}
                      onChange={(e) => setCompletionNotes(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white transition-colors"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={resetCompleteModal}
                  className="px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-semibold rounded-xl text-xs transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCompleting}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl text-xs shadow-sm transition-all disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {isCompleting
                      ? 'Finalizando...'
                      : isClaimantAcordo
                        ? 'Confirmar Depósito & Repasse'
                        : 'Confirmar Cumprimento'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* Modal: Validar & Vincular Documento */}
      {showValidateModal && selectedDoc && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative">
            <button 
              onClick={() => {
                setShowValidateModal(false);
                setSelectedDoc(null);
                setLinkedProcessId('');
              }}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-2">Validar & Vincular</h3>
            <p className="text-xs text-slate-500 mb-4">Cliente: {selectedDoc.cliente_nome}</p>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">VINCULAR AO PROCESSO</label>
                <div className="relative">
                  <select
                    value={linkedProcessId}
                    onChange={(e) => setLinkedProcessId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white appearance-none"
                  >
                    <option value="">Selecione um processo do escritório</option>
                    {lawsuitsList.map((ls) => (
                      <option key={ls.id} value={ls.id}>{ls.process_number}</option>
                    ))}
                  </select>
                  <ChevronDown className="h-4 w-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  onClick={() => handleValidateDoc('REJEITADO')}
                  disabled={isValidating}
                  className="flex-1 py-2 bg-red-650 hover:bg-red-700 text-white font-semibold rounded-lg text-sm transition-all disabled:opacity-50"
                >
                  Rejeitar
                </button>
                <button
                  onClick={() => handleValidateDoc('VALIDADO')}
                  disabled={isValidating}
                  className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg text-sm transition-all disabled:opacity-50"
                >
                  Validar & Vincular
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Importação via OAB (Escavador) */}
      {showImportOabModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative flex flex-col max-h-[85vh]">
            <button 
              onClick={() => {
                setShowImportOabModal(false);
                setOabNumber('');
                setFoundProcessos([]);
                setSelectedProcessos([]);
                setProcessoClients({});
              }}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">Importar Processos via OAB (DJEN CNJ)</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Consulta oficial gratuita no Diário de Justiça Eletrônico Nacional (CNJ) pelas publicações da OAB.
            </p>

            {/* Atalhos rápidos das OABs do escritório */}
            <div className="flex flex-wrap items-center gap-1.5 mb-3">
              <span className="text-[10px] font-bold uppercase text-slate-400">Atalhos T&S:</span>
              <button
                type="button"
                onClick={() => { setOabUf('SP'); setOabNumber('385787'); }}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] hover:bg-[#b8975a]/25 cursor-pointer"
              >
                OAB/SP 385787 (Dr. Márcio)
              </button>
              <button
                type="button"
                onClick={() => { setOabUf('SP'); setOabNumber('432030'); }}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] hover:bg-[#b8975a]/25 cursor-pointer"
              >
                OAB/SP 432030 (Dr. Washington)
              </button>
            </div>

            {/* Busca form */}
            <form onSubmit={handleSearchOab} className="flex gap-3 mb-4 bg-slate-50 dark:bg-slate-900/60 p-3 rounded-lg border border-slate-200/50 dark:border-slate-800/80">
              <div className="w-1/3 bg-transparent">
                <label className="block text-[10px] font-bold text-slate-400 mb-1">ESTADO (UF)</label>
                <div className="relative">
                  <select
                    value={oabUf}
                    onChange={(e) => setOabUf(e.target.value)}
                    className="w-full px-3 py-1.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs outline-none text-slate-900 dark:text-white appearance-none font-semibold"
                  >
                    {['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'].map(uf => (
                      <option key={uf} value={uf}>{uf}</option>
                    ))}
                  </select>
                  <ChevronDown className="h-3.5 w-3.5 absolute right-2 top-2 text-slate-400 pointer-events-none" />
                </div>
              </div>

              <div className="flex-1 bg-transparent">
                <label className="block text-[10px] font-bold text-slate-400 mb-1">NÚMERO DA OAB</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: 123456"
                  value={oabNumber}
                  onChange={(e) => setOabNumber(e.target.value)}
                  className="w-full px-3 py-1.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs outline-none text-slate-900 dark:text-white font-semibold font-mono"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={isSearchingOab}
                  className="px-4 py-1.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs rounded transition-all disabled:opacity-50 h-[32px] cursor-pointer"
                >
                  {isSearchingOab ? 'Buscando...' : 'Buscar'}
                </button>
              </div>
            </form>

            {/* Resultado da busca */}
            <div className="flex-grow overflow-y-auto space-y-3 min-h-[200px] max-h-[42vh] pr-1">
              {isSearchingOab ? (
                <p className="text-center text-xs text-slate-500 py-12">Consultando API Oficial do DJEN / CNJ...</p>
              ) : foundProcessos.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-12">Nenhum processo listado. Selecione um atalho ou insira a OAB acima para buscar.</p>
              ) : (
                foundProcessos.map((proc, idx) => {
                  const alreadyExists = lawsuitsList.some(
                    (l) => l.process_number.replace(/\D/g, '') === String(proc.process_number || '').replace(/\D/g, '')
                  );
                  return (
                  <div key={idx} className="p-3 bg-slate-50 dark:bg-slate-900/40 border border-slate-200/70 dark:border-slate-800/80 rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1 flex-1 bg-transparent min-w-0">
                      <div className="flex flex-wrap items-center gap-2 bg-transparent">
                        <input
                          type="checkbox"
                          id={`chk-${idx}`}
                          disabled={alreadyExists}
                          checked={selectedProcessos.includes(proc.process_number)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedProcessos(prev => [...prev, proc.process_number]);
                            } else {
                              setSelectedProcessos(prev => prev.filter(n => n !== proc.process_number));
                            }
                          }}
                          className="h-3.5 w-3.5 accent-[#b8975a] disabled:opacity-40"
                        />
                        <label htmlFor={`chk-${idx}`} className="font-mono font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                          {proc.process_number}
                        </label>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {proc.comarca}
                        </span>
                        {alreadyExists && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                            Já na carteira
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 font-semibold">{proc.court} • {proc.lawsuit_class}</p>
                      {(proc.active_parties || proc.passive_parties) && (
                        <p className="text-[10px] text-slate-500 truncate">
                          {proc.active_parties || 'Autor'} × {proc.passive_parties || 'Réu'}
                        </p>
                      )}
                      {proc.last_publication_date && (
                        <p className="text-[10px] text-slate-400">
                          Última publicação DJEN: {proc.last_publication_date}
                        </p>
                      )}
                    </div>

                    {/* Vínculo de Cliente */}
                    {selectedProcessos.includes(proc.process_number) && !alreadyExists && (
                      <div className="w-full md:w-52 shrink-0 bg-transparent">
                        <label className="block text-[9px] font-bold text-[#b8975a] mb-0.5">CLIENTE DO PROCESSO</label>
                        <div className="relative">
                          <select
                            value={processoClients[proc.process_number] || '__auto__'}
                            onChange={(e) => setProcessoClients(prev => ({ ...prev, [proc.process_number]: e.target.value }))}
                            className="w-full px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-[10px] outline-none text-slate-900 dark:text-white appearance-none"
                          >
                            <option value="__auto__">✨ Cadastrar automático ({(proc.active_parties || 'Polo Ativo').split(',')[0].slice(0, 18)})</option>
                            {clientsList.map((c) => (
                              <option key={c.id} value={c.id}>{c.client_name}</option>
                            ))}
                          </select>
                          <ChevronDown className="h-3 w-3 absolute right-1.5 top-1.5 text-slate-400 pointer-events-none" />
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })
              )}
            </div>

            {/* Rodapé do Modal */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 mt-4 shrink-0 bg-transparent">
              <button
                type="button"
                onClick={() => {
                  setShowImportOabModal(false);
                  setOabNumber('');
                  setFoundProcessos([]);
                  setSelectedProcessos([]);
                  setProcessoClients({});
                }}
                className="px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 text-slate-700 dark:text-white font-semibold rounded-lg text-xs transition-all"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleImportProcessos}
                disabled={selectedProcessos.length === 0 || isImporting}
                className="px-4 py-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-xs transition-all disabled:opacity-50 flex items-center gap-1.5"
              >
                {isImporting ? 'Importando...' : `Importar ${selectedProcessos.length} Processo(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CENTRAL EXECUTIVO: Detalhes do Processo */}
      {showDetailDrawer && selectedLawsuitForDetail && (() => {
        const cleanProcHeader = selectedLawsuitForDetail.process_number.replace(/\D/g, '');
        const syncedPrazosCount = deadlines.filter(
          (p) =>
            p.processo_numero === selectedLawsuitForDetail.process_number ||
            (cleanProcHeader.length === 20 && p.processo_numero.replace(/\D/g, '') === cleanProcHeader)
        ).length;
        const pendingTasksCount = drawerTasks.filter((t) => t.status !== 'Concluído').length;
        const childIncidentsList = lawsuitsList.filter(
          (l) => l.parent_lawsuit_id === selectedLawsuitForDetail.id
        );
        const parentLawsuitForDetail = selectedLawsuitForDetail.parent_lawsuit_id
          ? lawsuitsList.find((l) => l.id === selectedLawsuitForDetail.parent_lawsuit_id) || null
          : null;
        const detailEffStatus = getEffectiveLawsuitStatus(selectedLawsuitForDetail);
        const detailStatusStyle = getLawsuitStatusBadgeStyle(detailEffStatus);

        const openLinkedLawsuitInModal = (target: ProcessoAtivo) => {
          setSelectedLawsuitForDetail(target);
          setDetailActiveTab('resumo');
          fetchDrawerData(target.id);
        };

        const detailTabs = [
          { id: 'resumo' as const, label: 'Resumo', icon: Scale, count: null as number | null },
          {
            id: 'incidentes' as const,
            label: 'Incidentes',
            icon: GitBranch,
            count: childIncidentsList.length > 0 ? childIncidentsList.length : null,
          },
          { id: 'documentos' as const, label: 'GED / Docs', icon: FolderOpen, count: null as number | null },
          { id: 'calculos' as const, label: 'Cálculos', icon: Calculator, count: null as number | null },
          { id: 'prazos' as const, label: 'Prazos', icon: Calendar, count: syncedPrazosCount > 0 ? syncedPrazosCount : null },
          { id: 'tarefas' as const, label: 'Tarefas', icon: CheckCircle2, count: pendingTasksCount > 0 ? pendingTasksCount : null },
          { id: 'historico' as const, label: 'Andamentos', icon: Clock, count: drawerEvents.length > 0 ? drawerEvents.length : null },
        ];

        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-md transition-all duration-300">
          {/* Overlay para fechar ao clicar fora */}
          <div className="absolute inset-0 cursor-default" onClick={() => setShowDetailDrawer(false)} />

          <div className="relative w-full max-w-4xl max-h-[90vh] bg-white dark:bg-[#13161e] rounded-3xl shadow-[0_30px_90px_-15px_rgba(15,23,42,0.6)] border border-slate-200/80 dark:border-[#b8975a]/25 flex flex-col overflow-hidden z-10">
            {/* Header Executivo Escuro + Dourado */}
            <div className="relative px-6 py-5 bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white border-b border-[#b8975a]/30 shrink-0">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] uppercase font-extrabold text-[#e2c690] tracking-[0.14em]">
                      <Scale className="h-3.5 w-3.5 text-[#b8975a]" />
                      Detalhamento da Causa
                    </span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${detailStatusStyle.darkHeroPill}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${detailStatusStyle.dot}`} />
                      {detailEffStatus}
                    </span>
                    {selectedLawsuitForDetail.is_secret && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-200 border border-rose-400/40">
                        <Lock className="h-3 w-3" />
                        Segredo de Justiça
                      </span>
                    )}
                    {parentLawsuitForDetail && (
                      <button
                        type="button"
                        onClick={() => openLinkedLawsuitInModal(parentLawsuitForDetail)}
                        title="Voltar ao Processo Principal"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#b8975a]/25 hover:bg-[#b8975a]/35 text-[#e2c690] border border-[#b8975a]/45 transition-colors cursor-pointer"
                      >
                        <GitBranch className="h-3 w-3" />
                        <span>
                          ↳ {selectedLawsuitForDetail.incident_type || 'Incidente'} de{' '}
                          {parentLawsuitForDetail.process_number}
                        </span>
                      </button>
                    )}
                    {selectedLawsuitForDetail.court && !parentLawsuitForDetail && (
                      <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/10 text-slate-200 border border-white/10 truncate max-w-[260px]">
                        {selectedLawsuitForDetail.court}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-lg sm:text-xl font-mono font-bold tracking-tight text-white">
                      {selectedLawsuitForDetail.process_number}
                    </h4>
                    <button
                      type="button"
                      onClick={(e) =>
                        handleCopyProcessNumber(e, `drawer-${selectedLawsuitForDetail.id}`, selectedLawsuitForDetail.process_number)
                      }
                      title="Copiar número do processo"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer border ${
                        copiedProcessKey === `drawer-${selectedLawsuitForDetail.id}`
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                          : 'bg-white/10 hover:bg-white/15 text-slate-200 hover:text-[#e2c690] border-white/15'
                      }`}
                    >
                      {copiedProcessKey === `drawer-${selectedLawsuitForDetail.id}` ? (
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
                  </div>

                  <p className="text-xs text-slate-300 truncate max-w-2xl">
                    <span className="font-semibold text-white">
                      {selectedLawsuitForDetail.active_parties || selectedLawsuitForDetail.client_name}
                    </span>
                    {selectedLawsuitForDetail.passive_parties ? (
                      <>
                        <span className="text-[#b8975a] mx-1.5 font-bold">×</span>
                        <span className="text-slate-300">{selectedLawsuitForDetail.passive_parties}</span>
                      </>
                    ) : null}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
                  <button
                    onClick={handleSyncLawsuit}
                    disabled={isSyncingLawsuit}
                    title="Sincronizar com o Tribunal"
                    className="px-3.5 py-2 rounded-xl bg-[#b8975a]/20 hover:bg-[#b8975a]/30 text-[#e2c690] border border-[#b8975a]/45 text-xs font-bold transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isSyncingLawsuit ? 'animate-spin' : ''}`} />
                    <span>{isSyncingLawsuit ? 'Sincronizando...' : 'Sincronizar'}</span>
                  </button>
                  <button
                    onClick={() => setShowDetailDrawer(false)}
                    title="Fechar"
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white border border-white/10 transition-colors cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Menu de Abas Moderno (Segmented Pills) */}
            <div className="px-5 py-3 bg-white dark:bg-[#13161e] border-b border-slate-200/80 dark:border-slate-800 shrink-0 overflow-x-auto">
              <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800 min-w-max">
                {detailTabs.map((tab) => {
                  const IconComp = tab.icon;
                  const active = detailActiveTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDetailActiveTab(tab.id)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <IconComp className={`h-3.5 w-3.5 ${active ? 'text-[#e2c690] dark:text-[#111111]' : 'text-slate-400'}`} />
                      <span>{tab.label}</span>
                      {tab.count !== null && (
                        <span
                          className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
                            active
                              ? 'bg-white/15 dark:bg-black/15 text-[#e2c690] dark:text-[#111111]'
                              : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Conteúdo Principal com Rolagem Suave */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-slate-50/70 dark:bg-[#0f1218] text-slate-800 dark:text-slate-300">
              {isLoadingDrawerData ? (
                <div className="flex flex-col items-center justify-center h-64 space-y-3">
                  <div className="animate-spin rounded-full h-9 w-9 border-2 border-[#b8975a]/30 border-t-[#b8975a]" />
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">Buscando dados processuais...</p>
                </div>
              ) : (
                <>
                  {/* TAB 1: RESUMO DO PROCESSO */}
                  {detailActiveTab === 'resumo' && (
                    <div className="space-y-4">
                      {/* Cards de Destaque Rápido */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Status do Processo
                          </span>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className={`inline-flex items-center gap-1.5 text-sm font-bold ${detailStatusStyle.text}`}>
                              <span className={`h-2 w-2 rounded-full ${detailStatusStyle.dot}`} />
                              {detailEffStatus}
                            </span>
                            {selectedLawsuitForDetail.is_secret && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                                <Lock className="h-2.5 w-2.5" />
                                Segredo
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Valor da Causa
                          </span>
                          <span className="mt-1 block text-sm font-bold text-slate-900 dark:text-white">
                            {selectedLawsuitForDetail.value_of_cause || 'Não informado'}
                          </span>
                        </div>
                        <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Data de Distribuição
                          </span>
                          <span className="mt-1 block text-sm font-bold text-slate-900 dark:text-white">
                            {selectedLawsuitForDetail.distribution_date
                              ? new Date(selectedLawsuitForDetail.distribution_date + 'T12:00:00').toLocaleDateString('pt-BR')
                              : 'Não informada'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5">
                          <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                            <Scale className="h-3.5 w-3.5" />
                            Capa do Processo
                          </h5>
                          <div className="space-y-3 text-xs">
                            <div>
                              <span className="block text-[10px] text-slate-400 uppercase font-bold">Tribunal / Vara</span>
                              <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                                {selectedLawsuitForDetail.court || '—'}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                              <div>
                                <span className="block text-[10px] text-slate-400 uppercase font-bold">Comarca / Região</span>
                                <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                                  {selectedLawsuitForDetail.comarca || '—'}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-400 uppercase font-bold">Classe Processual</span>
                                <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                                  {selectedLawsuitForDetail.lawsuit_class || '—'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5">
                          <h5 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                            <Users className="h-3.5 w-3.5" />
                            Partes e Envolvidos
                          </h5>
                          <div className="space-y-3 text-xs">
                            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                              <div className="min-w-0">
                                <span className="block text-[10px] text-slate-400 uppercase font-bold">Polo Ativo (Autor)</span>
                                <span className="font-bold text-slate-900 dark:text-white mt-0.5 block">
                                  {selectedLawsuitForDetail.active_parties || selectedLawsuitForDetail.client_name}
                                </span>
                              </div>
                              <span className="shrink-0 text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 font-bold">
                                Cliente
                              </span>
                            </div>
                            <div>
                              <span className="block text-[10px] text-slate-400 uppercase font-bold">Polo Passivo (Réu)</span>
                              <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">
                                {selectedLawsuitForDetail.passive_parties || 'Informação não declarada (Disponível nos Autos)'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Resumo Rápido de Vínculo (Principal / Incidentes) */}
                      {(parentLawsuitForDetail || childIncidentsList.length > 0) && (
                        <div className="bg-white dark:bg-[#161a24] p-4 rounded-2xl border border-[#b8975a]/35 shadow-xs space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690] flex items-center gap-1.5">
                              <GitBranch className="h-3.5 w-3.5" />
                              {parentLawsuitForDetail
                                ? 'Processo Principal Vinculado'
                                : `Processos Incidentes & Cumprimentos (${childIncidentsList.length})`}
                            </span>
                            <button
                              type="button"
                              onClick={() => setDetailActiveTab('incidentes')}
                              className="text-[11px] font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                            >
                              Gerenciar Incidentes →
                            </button>
                          </div>

                          {parentLawsuitForDetail && (
                            <button
                              type="button"
                              onClick={() => openLinkedLawsuitInModal(parentLawsuitForDetail)}
                              className="w-full text-left p-3 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-900/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-white block">
                                  {parentLawsuitForDetail.process_number}
                                </span>
                                <span className="text-[11px] text-slate-500 block truncate">
                                  {parentLawsuitForDetail.lawsuit_class} • {parentLawsuitForDetail.court}
                                </span>
                              </div>
                              <span className="shrink-0 text-[11px] font-bold text-[#8c6b39] dark:text-[#e2c690]">
                                Abrir Principal →
                              </span>
                            </button>
                          )}

                          {childIncidentsList.length > 0 && (
                            <div className="space-y-2">
                              {childIncidentsList.map((inc) => {
                                const incSt = getEffectiveLawsuitStatus(inc);
                                const incBadge = getLawsuitStatusBadgeStyle(incSt);
                                return (
                                  <button
                                    key={inc.id}
                                    type="button"
                                    onClick={() => openLinkedLawsuitInModal(inc)}
                                    className="w-full text-left p-3 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-900/70 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                                  >
                                    <div className="min-w-0 flex flex-wrap items-center gap-2">
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#0f172a] text-[#e2c690]">
                                        {inc.incident_type || 'Incidente'}
                                      </span>
                                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                                        {inc.process_number}
                                      </span>
                                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${incBadge.pill}`}>
                                        {incSt}
                                      </span>
                                      {inc.is_secret && (
                                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                                          <Lock className="h-2.5 w-2.5" />
                                          Segredo
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] font-bold text-[#8c6b39] dark:text-[#e2c690]">
                                      Abrir →
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 1A: INCIDENTES & CUMPRIMENTOS DE SENTENÇA */}
                  {detailActiveTab === 'incidentes' && (
                    <LawsuitIncidentsPanel
                      key={selectedLawsuitForDetail.id}
                      lawsuit={selectedLawsuitForDetail}
                      allLawsuits={lawsuitsList}
                      onOpenLawsuit={openLinkedLawsuitInModal}
                      onRelationsUpdated={async (nextRelations, reloadLawsuits) => {
                        setLawsuitRelations(nextRelations);
                        if (reloadLawsuits) {
                          await fetchLawsuits();
                        } else {
                          setLawsuitsList((prev) =>
                            prev.map((l) => mergeLawsuitWithRelation(l, nextRelations))
                          );
                          setSelectedLawsuitForDetail((prev) =>
                            prev ? mergeLawsuitWithRelation(prev, nextRelations) : prev
                          );
                        }
                      }}
                    />
                  )}

                  {/* TAB 1B: GED / DOCUMENTOS DO PROCESSO */}
                  {detailActiveTab === 'documentos' && (
                    <LawsuitDocumentsPanel lawsuit={selectedLawsuitForDetail} />
                  )}

                  {/* TAB 1C: CÁLCULOS TRABALHISTAS (PJe-Calc) */}
                  {detailActiveTab === 'calculos' && (
                    <LawsuitCalculationsPanel lawsuit={selectedLawsuitForDetail} />
                  )}

                  {/* TAB 2: PRAZOS E INTIMAÇÕES (SINCRONIZADA COM PRAZOS & AUDIÊNCIAS) */}
                  {detailActiveTab === 'prazos' && (() => {
                    const cleanProc = selectedLawsuitForDetail.process_number.replace(/\D/g, '');
                    const syncedPrazos = deadlines.filter(
                      (p) =>
                        p.processo_numero === selectedLawsuitForDetail.process_number ||
                        (cleanProc.length === 20 && p.processo_numero.replace(/\D/g, '') === cleanProc)
                    );

                    // Prazos antigos salvos apenas na tabela `deadlines` que ainda não estão em `prazos_fatais`
                    const unsyncedLegacy = drawerDeadlines.filter((dl) => {
                      const dlDate = String(dl.deadline_date || '').slice(0, 10);
                      const dlTitle = String(dl.description || '').trim().toLowerCase();
                      return !syncedPrazos.some((sp) => {
                        const spDate = toDateKey(parseLocalDate(sp.data_fatal));
                        const spTitle = String(sp.titulo || '').trim().toLowerCase();
                        return spTitle === dlTitle && spDate === dlDate;
                      });
                    });

                    return (
                    <div className="space-y-4">
                      {/* Seletor rápido: Prazo / Audiência vs Acordo & Repasse ao Cliente */}
                      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                        <button
                          type="button"
                          onClick={() => setDrawerPrazoMode('prazo')}
                          className={`flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                            drawerPrazoMode === 'prazo'
                              ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Calendar className="h-3.5 w-3.5" />
                          <span>+ Prazo / Audiência</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDrawerPrazoMode('acordo')}
                          className={`flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                            drawerPrazoMode === 'acordo'
                              ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Handshake className="h-3.5 w-3.5" />
                          <span>Acordo, Honorários &amp; Repasse</span>
                        </button>
                      </div>

                      {drawerPrazoMode === 'acordo' ? (
                        <LawsuitSettlementForm
                          key={`settlement-${selectedLawsuitForDetail.id}`}
                          lawsuit={selectedLawsuitForDetail}
                          lawyerName={lawyerName}
                          lawyerEmail={lawyerEmail}
                          onSaved={async () => {
                            if (isSupabaseConfigured) {
                              const { data: freshPrazos } = await supabase
                                .from('prazos_fatais')
                                .select('*')
                                .order('data_fatal', { ascending: true });
                              if (freshPrazos) setDeadlines(freshPrazos as PrazoFatal[]);
                            }
                            await fetchDrawerData(selectedLawsuitForDetail.id);
                          }}
                        />
                      ) : (
                      /* Form de adicionar prazo (já sincroniza com Prazos & Audiências) */
                      <form onSubmit={handleAddDrawerDeadline} className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5 className="text-xs font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wider">Adicionar Novo Prazo</h5>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            ✓ Sincroniza com Prazos &amp; Audiências
                          </span>
                        </div>

                        <div className="space-y-2.5">
                          <select
                            value={newDrawerDeadlinePresetId}
                            onChange={(e) => {
                              const pid = e.target.value;
                              setNewDrawerDeadlinePresetId(pid);
                              const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === pid);
                              if (!preset) return;
                              setNewDrawerDeadlineDesc(
                                buildStandardDeadlineTitle({
                                  autor:
                                    selectedLawsuitForDetail.active_parties ||
                                    selectedLawsuitForDetail.client_name,
                                  reu: selectedLawsuitForDetail.passive_parties,
                                  processo: selectedLawsuitForDetail.process_number,
                                  tipoPrazo: preset.titlePrefix,
                                  fallbackTipo: preset.tipo,
                                })
                              );
                              if (preset.days && newDrawerDeadlineBaseDate) {
                                const calc = calculateLegalDeadlineDate({
                                  baseDateIso: newDrawerDeadlineBaseDate,
                                  days: preset.days,
                                  considerRecesso,
                                });
                                setNewDrawerDeadlineDate(calc.fatalDateKey);
                              }
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white font-medium"
                          >
                            <option value="">Selecionar tipo de prazo padrão (cálculo automático em d.ú.)...</option>
                            {LEGAL_DEADLINE_PRESETS.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.label}
                              </option>
                            ))}
                          </select>

                          {newDrawerDeadlinePresetId && (
                            <div className="flex items-center gap-2 text-[11px] text-slate-500">
                              <span className="shrink-0">Data da intimação:</span>
                              <input
                                type="date"
                                value={newDrawerDeadlineBaseDate}
                                onChange={(e) => {
                                  const nextBase = e.target.value;
                                  setNewDrawerDeadlineBaseDate(nextBase);
                                  const preset = LEGAL_DEADLINE_PRESETS.find((p) => p.id === newDrawerDeadlinePresetId);
                                  if (preset?.days && nextBase) {
                                    const calc = calculateLegalDeadlineDate({
                                      baseDateIso: nextBase,
                                      days: preset.days,
                                      considerRecesso,
                                    });
                                    setNewDrawerDeadlineDate(calc.fatalDateKey);
                                  }
                                }}
                                className="flex-1 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                              />
                            </div>
                          )}

                          <input
                            type="text"
                            required
                            placeholder="Descrição do prazo (ex: RECURSO INOMINADO)"
                            value={newDrawerDeadlineDesc}
                            onChange={e => setNewDrawerDeadlineDesc(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                          />

                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <input
                              type="date"
                              required
                              value={newDrawerDeadlineDate}
                              onChange={e => setNewDrawerDeadlineDate(e.target.value)}
                              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                            />
                            <input
                              type="time"
                              value={newDrawerDeadlineTime}
                              onChange={e => setNewDrawerDeadlineTime(e.target.value)}
                              title="Horário (opcional)"
                              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                            />
                            <select
                              value={newDrawerDeadlinePriority}
                              onChange={e => setNewDrawerDeadlinePriority(e.target.value as any)}
                              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white font-semibold"
                            >
                              <option value="high">Alta Prioridade</option>
                              <option value="medium">Média Prioridade</option>
                              <option value="low">Baixa Prioridade</option>
                            </select>

                            <select
                              value={newDrawerDeadlineLawyer}
                              onChange={e => setNewDrawerDeadlineLawyer(e.target.value)}
                              className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white font-medium"
                            >
                              <option value="">Responsável (opcional)</option>
                              {lawyers.map((l) => (
                                <option key={l.id} value={l.id}>{l.full_name}</option>
                              ))}
                            </select>
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={isSavingDrawerDeadline}
                              className="w-full sm:w-auto px-5 py-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-extrabold rounded-xl text-xs transition-all cursor-pointer disabled:opacity-50"
                            >
                              {isSavingDrawerDeadline ? 'Salvando e sincronizando...' : 'Salvar Prazo na Agenda'}
                            </button>
                          </div>
                        </div>
                      </form>
                      )}

                      {/* Lista unificada de prazos do processo */}
                      <div className="space-y-2.5">
                        <h5 className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          Prazos Agendados ({syncedPrazos.length + unsyncedLegacy.length})
                        </h5>

                        {syncedPrazos.length === 0 && unsyncedLegacy.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/30 p-6 text-center text-xs text-slate-400">
                            Nenhum prazo agendado para este processo.
                          </div>
                        ) : (
                          <>
                            {syncedPrazos.map((pf) => (
                              <div
                                key={pf.id}
                                onClick={() => setSelectedDeadlineForDetail(pf)}
                                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-emerald-200/70 dark:border-emerald-900/50 bg-white dark:bg-[#161a24] hover:border-emerald-400/70 shadow-xs text-xs cursor-pointer transition-all"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <p className="font-bold text-slate-900 dark:text-white">{pf.titulo}</p>
                                    {pf.status === 'CONCLUIDO' && (
                                      <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                                        Cumprido
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500 mt-0.5">
                                    Prazo Fatal: <strong>{parseLocalDate(pf.data_fatal).toLocaleDateString('pt-BR')}</strong>
                                    {pf.horario ? ` às ${pf.horario}` : ''} •{' '}
                                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Na aba Prazos &amp; Audiências</span>
                                  </p>
                                </div>
                                <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                                  pf.prioridade === 'ALTA'
                                    ? 'bg-red-500/10 border-red-500/20 text-red-500'
                                    : pf.prioridade === 'MEDIA'
                                      ? 'bg-amber-500/10 border-amber-500/20 text-amber-500'
                                      : 'bg-slate-500/10 border-slate-500/20 text-slate-400'
                                }`}>
                                  {pf.prioridade === 'ALTA' ? 'Alta' : pf.prioridade === 'MEDIA' ? 'Média' : 'Baixa'}
                                </span>
                              </div>
                            ))}

                            {unsyncedLegacy.map((dl) => (
                              <div key={dl.id} className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/15 text-xs">
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-800 dark:text-slate-100">{dl.description}</p>
                                  <p className="text-[11px] text-slate-500 mt-0.5">
                                    Prazo Fatal: <strong>{parseLocalDate(dl.deadline_date).toLocaleDateString('pt-BR')}</strong> • ainda não está na Agenda geral
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleSyncLegacyDrawerDeadline(dl)}
                                    className="px-2.5 py-1 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-[10px] cursor-pointer transition-colors"
                                  >
                                    Enviar p/ Agenda
                                  </button>
                                  <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${
                                    dl.priority === 'high'
                                      ? 'bg-red-500/10 border-red-500/20 text-red-500'
                                      : dl.priority === 'medium'
                                        ? 'bg-amber-500/10 border-amber-500/20 text-amber-500'
                                        : 'bg-slate-500/10 border-slate-500/20 text-slate-400'
                                  }`}>
                                    {dl.priority === 'high' ? 'Alta' : dl.priority === 'medium' ? 'Média' : 'Baixa'}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </>
                        )}
                      </div>
                    </div>
                    );
                  })()}

                  {/* TAB 3: TAREFAS & PENDÊNCIAS */}
                  {detailActiveTab === 'tarefas' && (
                    <div className="space-y-4">
                      {/* Form de adicionar tarefa */}
                      <form onSubmit={handleAddDrawerTask} className="flex gap-2 bg-white dark:bg-[#161a24] p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
                        <input
                          type="text"
                          required
                          placeholder="Nova tarefa jurídica (ex: Ligar para testemunha)..."
                          value={newDrawerTaskTitle}
                          onChange={e => setNewDrawerTaskTitle(e.target.value)}
                          className="flex-grow px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                        />
                        <button
                          type="submit"
                          className="px-4 py-2 bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0"
                        >
                          Adicionar
                        </button>
                      </form>

                      {/* Lista de tarefas */}
                      <div className="space-y-2.5">
                        <h5 className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Checklist de Tarefas</h5>
                        {drawerTasks.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/30 p-6 text-center text-xs text-slate-400">
                            Nenhuma tarefa pendente para este processo.
                          </div>
                        ) : (
                          drawerTasks.map(t => (
                            <div
                              key={t.id}
                              onClick={() => handleToggleDrawerTask(t.id, t.status)}
                              className="flex items-center gap-3 p-3.5 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 hover:border-[#b8975a]/50 shadow-xs cursor-pointer select-none text-xs transition-all"
                            >
                              <input
                                type="checkbox"
                                checked={t.status === 'Concluído'}
                                onChange={() => {}} // Tratado no onClick do container
                                className="h-4 w-4 accent-[#b8975a] cursor-pointer"
                              />
                              <span className={`font-semibold ${
                                t.status === 'Concluído' ? 'line-through text-slate-400 dark:text-slate-600' : 'text-slate-800 dark:text-slate-100'
                              }`}>
                                {t.title}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 4: HISTÓRICO / LINHA DO TEMPO */}
                  {detailActiveTab === 'historico' && (
                    <div className="space-y-5">
                      {/* Sincronização Inteligente via PDF / Print (para Segredo de Justiça ou quando o tribunal não retorna) */}
                      <div
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const dropped = e.dataTransfer.files?.[0];
                          if (
                            dropped &&
                            (dropped.type === 'application/pdf' ||
                              dropped.name.toLowerCase().endsWith('.pdf') ||
                              dropped.type.startsWith('image/'))
                          ) {
                            void handleSyncDrawerFromDocument(dropped);
                          }
                        }}
                        className="p-4 rounded-2xl bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white border border-[#b8975a]/40 shadow-sm space-y-2.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <span className="p-2 rounded-xl bg-[#b8975a]/20 text-[#e2c690] shrink-0">
                              <Sparkles className="h-4 w-4" />
                            </span>
                            <div>
                              <h5 className="text-xs font-extrabold uppercase tracking-wider text-[#e2c690]">
                                Sincronizar Andamentos via PDF / Print (IA)
                              </h5>
                              <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                                Ideal para processos em <strong>Segredo de Justiça</strong> (e-SAJ, eproc, PJe): anexe ou arraste o PDF dos andamentos que a IA lê e importa toda a linha do tempo sem duplicar!
                              </p>
                            </div>
                          </div>

                          <label
                            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#0f172a] text-xs font-extrabold transition-colors shrink-0 ${
                              isSyncingDrawerPdf ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
                            }`}
                          >
                            {isSyncingDrawerPdf ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            <span>{isSyncingDrawerPdf ? 'Lendo PDF com IA...' : 'Anexar PDF / Print'}</span>
                            <input
                              type="file"
                              accept="application/pdf,.pdf,image/*"
                              className="hidden"
                              disabled={isSyncingDrawerPdf}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.currentTarget.value = '';
                                if (f) void handleSyncDrawerFromDocument(f);
                              }}
                            />
                          </label>
                        </div>

                        {drawerPdfFeedback && (
                          <div
                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[11px] font-semibold border ${
                              drawerPdfFeedback.ok
                                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                                : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                            }`}
                          >
                            <span>{drawerPdfFeedback.text}</span>
                            <button
                              type="button"
                              onClick={() => setDrawerPdfFeedback(null)}
                              className="opacity-70 hover:opacity-100 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Form de adicionar andamento manual */}
                      <form onSubmit={handleAddDrawerEvent} className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
                        <h5 className="text-xs font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wider">Inserir Andamento Manual</h5>
                        <div className="space-y-2.5">
                          <input
                            type="text"
                            required
                            placeholder="Título do andamento (ex: Despacho publicado)"
                            value={newDrawerEventTitle}
                            onChange={e => setNewDrawerEventTitle(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                          />
                          <textarea
                            required
                            rows={2}
                            placeholder="Descrição simples/leiga do andamento para o cliente..."
                            value={newDrawerEventDesc}
                            onChange={e => setNewDrawerEventDesc(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                          />
                          <div className="flex justify-end">
                            <button
                              type="submit"
                              className="w-full sm:w-auto px-5 py-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-extrabold rounded-xl text-xs transition-all cursor-pointer"
                            >
                              Registrar Movimentação
                            </button>
                          </div>
                        </div>
                      </form>

                      {/* Timeline de andamentos */}
                      <div className="space-y-3">
                        <h5 className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          Linha do Tempo ({drawerEvents.length})
                        </h5>
                        {drawerEvents.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/30 p-6 text-center text-xs text-slate-400">
                            Nenhuma movimentação registrada.
                          </div>
                        ) : (
                          <div className="relative pl-5 border-l-2 border-[#b8975a]/30 space-y-3.5 ml-2">
                            {drawerEvents.map(ev => (
                              <div key={ev.id} className="relative">
                                {/* Bolinha da timeline */}
                                <div className="absolute -left-[27px] top-4 h-3 w-3 rounded-full border-2 border-[#b8975a] bg-white dark:bg-[#13161e]" />

                                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs text-xs">
                                  <span className="text-[10px] text-[#b8975a] font-extrabold uppercase tracking-wider block">
                                    {ev.event_date}
                                  </span>
                                  <h6 className="font-bold text-slate-900 dark:text-white mt-0.5">{ev.title}</h6>
                                  <p className="text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">{ev.description_leiga}</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
        );
      })()}
      {/* Modal: Editar Processo */}
      {showEditProcessModal && editingProcess && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onPaste={(e) => {
            if (extractingEditPrint) return;
            const items = Array.from(e.clipboardData?.items || []);
            const imgItem = items.find((it) => it.type.startsWith('image/'));
            if (imgItem) {
              const file = imgItem.getAsFile();
              if (file) {
                e.preventDefault();
                void handleExtractEditPrint(file);
              }
            }
          }}
        >
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative flex flex-col max-h-[90vh] overflow-y-auto">
            <button 
              onClick={() => {
                setShowEditProcessModal(false);
                setEditingProcess(null);
                setEditPrintFeedback(null);
              }}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">Editar Processo</h3>
            <p className="text-xs text-slate-500 mb-3">Atualize as informações gerais ou cole um print do eproc (com &ldquo;Informações Adicionais&rdquo; abertas) para preencher Valor da Causa e Status automaticamente.</p>

            {/* Leitor IA de Print do eproc dentro do Editar Processo */}
            <div className="mb-4 p-3 rounded-xl bg-[#0f172a] text-white border border-[#b8975a]/40 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#e2c690]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Atualizar Capa &amp; Valor da Causa por Print do eproc (Ctrl+V)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={extractingEditPrint}
                  onClick={() => void handlePasteEditPrint()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#0f172a] text-[11px] font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {extractingEditPrint ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  <span>{extractingEditPrint ? 'Lendo print com IA...' : 'Colar Print do eproc (IA)'}</span>
                </button>

                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-[11px] font-bold cursor-pointer">
                  <Upload className="h-3.5 w-3.5 text-[#e2c690]" />
                  <span>Escolher PDF / imagem</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf,.pdf"
                    className="hidden"
                    disabled={extractingEditPrint}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleExtractEditPrint(f);
                    }}
                  />
                </label>
              </div>
              {editPrintFeedback && (
                <p
                  className={`text-[11px] rounded-lg px-2.5 py-1.5 border ${
                    editPrintFeedback.ok
                      ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                      : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
                  }`}
                >
                  {editPrintFeedback.text}
                </p>
              )}
            </div>

            <form onSubmit={handleSaveEditLawsuit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">NÚMERO DO PROCESSO (CNJ)</label>
                <input 
                  type="text" 
                  required
                  value={editNumber}
                  onChange={(e) => setEditNumber(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">TRIBUNAL / VARA</label>
                <input 
                  type="text" 
                  required
                  value={editCourt}
                  onChange={(e) => setEditCourt(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">COMARCA / UF</label>
                  <input 
                    type="text" 
                    required
                    value={editComarca}
                    onChange={(e) => setEditComarca(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">STATUS</label>
                  <div className="relative">
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white appearance-none font-semibold"
                    >
                      <option value="Ativo">Ativo</option>
                      <option value="Suspenso">Suspenso</option>
                      <option value="Extinto">Extinto</option>
                      <option value="Arquivado">Arquivado</option>
                    </select>
                    <ChevronDown className="h-4 w-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690] flex items-center gap-1.5">
                    <GitBranch className="h-3.5 w-3.5" />
                    Vínculo de Incidente &amp; Segredo de Justiça
                  </span>
                  <label className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/25 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editIsSecret}
                      onChange={(e) => setEditIsSecret(e.target.checked)}
                      className="h-3.5 w-3.5 accent-rose-600 cursor-pointer"
                    />
                    <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1">
                      <Lock className="h-3 w-3" />
                      Segredo de Justiça
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-500 dark:text-slate-400 font-bold mb-1">
                      PROCESSO PRINCIPAL (SE FOR INCIDENTE)
                    </label>
                    <select
                      value={editParentLawsuitId}
                      onChange={(e) => setEditParentLawsuitId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs outline-none text-slate-900 dark:text-white"
                    >
                      <option value="">Nenhum (Processo Principal / Independente)</option>
                      {lawsuitsList
                        .filter((l) => l.id !== editingProcess?.id)
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.process_number} — {l.lawsuit_class}
                          </option>
                        ))}
                    </select>
                  </div>

                  {editParentLawsuitId && (
                    <div>
                      <label className="block text-[10px] text-slate-500 dark:text-slate-400 font-bold mb-1">
                        TIPO DE INCIDENTE
                      </label>
                      <select
                        value={editIncidentType}
                        onChange={(e) => setEditIncidentType(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs outline-none text-slate-900 dark:text-white"
                      >
                        {INCIDENT_TYPE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">CLASSE PROCESSUAL</label>
                <input 
                  type="text" 
                  required
                  value={editClass}
                  onChange={(e) => setEditClass(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">VALOR DA CAUSA</label>
                  <input 
                    type="text" 
                    placeholder="Ex: R$ 50.000,00"
                    value={editValueOfCause}
                    onChange={(e) => setEditValueOfCause(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">DATA DE DISTRIBUIÇÃO</label>
                  <input 
                    type="date" 
                    value={editDistributionDate}
                    onChange={(e) => setEditDistributionDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">POLO ATIVO (AUTOR)</label>
                  <input 
                    type="text" 
                    value={editActiveParties}
                    onChange={(e) => setEditActiveParties(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">POLO PASSIVO (RÉU)</label>
                  <input 
                    type="text" 
                    value={editPassiveParties}
                    onChange={(e) => setEditPassiveParties(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-500 dark:text-slate-400 font-bold mb-1">CLIENTE VINCULADO</label>
                <div className="relative">
                  <select
                    value={editClientId}
                    onChange={(e) => setEditClientId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none text-slate-900 dark:text-white appearance-none"
                    required
                  >
                    <option value="">Selecione o proprietário do processo</option>
                    {clientsList.map((c) => (
                      <option key={c.id} value={c.id}>{c.client_name}</option>
                    ))}
                  </select>
                  <ChevronDown className="h-4 w-4 absolute right-3 top-3 text-slate-400 pointer-events-none" />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditProcessModal(false);
                    setEditingProcess(null);
                  }}
                  className="px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 text-slate-700 dark:text-white font-semibold rounded-lg text-sm transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-sm transition-all cursor-pointer"
                >
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Central Executivo: Dossiê Completo do Prazo / Audiência */}
      {selectedDeadlineForDetail && (() => {
        const cleanCnj = selectedDeadlineForDetail.processo_numero.replace(/\D/g, '');
        const matchedLawsuit = lawsuitsList.find(
          (l) => l.process_number.replace(/\D/g, '') === cleanCnj || l.process_number === selectedDeadlineForDetail.processo_numero
        ) || null;
        const matchedClient = matchedLawsuit
          ? clientsList.find((c) => c.id === matchedLawsuit.client_id)
          : clientsList.find(
              (c) =>
                selectedDeadlineForDetail.cliente_nome &&
                c.client_name.toLowerCase() === selectedDeadlineForDetail.cliente_nome.toLowerCase()
            );

        return (
          <PrazoDetailDrawer
            deadline={selectedDeadlineForDetail}
            lawsuit={matchedLawsuit}
            lawyers={lawyers}
            currentLawyerName={lawyerName}
            clientWhatsappHint={matchedClient?.client_phone || ''}
            onClose={() => setSelectedDeadlineForDetail(null)}
            onSave={handleUpdateDeadlineDossier}
            onReopenDeadline={handleReopenDeadline}
            onOpenCompleteModal={(dl) => {
              setSelectedDeadlineForDetail(null);
              openCompleteModalForDeadline(dl);
            }}
            onUploadReceiptFile={async (dlId, file) => {
              const up = await uploadProtocolReceipt(dlId, file);
              return { receiptUrl: up.receiptUrl, fileName: file.name };
            }}
            onNotifyClient={(dl) => {
              setNotifyDeadlineTarget(dl);
            }}
            onOpenLawsuit={(ls) => {
              setSelectedDeadlineForDetail(null);
              setSelectedLawsuitForDetail(ls);
              setDetailActiveTab('resumo');
              setShowDetailDrawer(true);
              fetchDrawerData(ls.id);
            }}
          />
        );
      })()}

      {/* Modal: Avisar Cliente (E-mail Timbrado UOL Host + WhatsApp) */}
      {notifyDeadlineTarget && (() => {
        const cleanCnj = notifyDeadlineTarget.processo_numero.replace(/\D/g, '');
        const matchedLawsuit =
          lawsuitsList.find(
            (l) =>
              l.process_number.replace(/\D/g, '') === cleanCnj ||
              l.process_number === notifyDeadlineTarget.processo_numero
          ) || null;
        const matchedClient = matchedLawsuit
          ? clientsList.find((c) => c.id === matchedLawsuit.client_id)
          : clientsList.find(
              (c) =>
                notifyDeadlineTarget.cliente_nome &&
                c.client_name.toLowerCase() === notifyDeadlineTarget.cliente_nome.toLowerCase()
            );

        const dlTipo: 'PRAZO' | 'AUDIENCIA' =
          notifyDeadlineTarget.tipo === 'AUDIENCIA' ||
          /audi[êe]ncia|concilia[çc][ãa]o|instru[çc][ãa]o|per[íi]cia/i.test(notifyDeadlineTarget.titulo)
            ? 'AUDIENCIA'
            : 'PRAZO';
        const dossier = parseDossier(notifyDeadlineTarget.observacoes, dlTipo);
        const dateBr = parseLocalDate(notifyDeadlineTarget.data_fatal).toLocaleDateString('pt-BR');
        const resolvedClientName =
          matchedClient?.client_name || matchedLawsuit?.client_name || notifyDeadlineTarget.cliente_nome || 'Cliente';

        let category: ClientNotifyModalData['category'] = 'movimentacao';
        let defaultSubject = `Atualização do Processo ${notifyDeadlineTarget.processo_numero} — Torres & Silva Advogados`;
        let defaultMessage = `Informamos que há um andamento/compromisso registrado no seu processo nº ${notifyDeadlineTarget.processo_numero}:\n\n• Evento: ${notifyDeadlineTarget.titulo}\n• Data de referência: ${dateBr}${notifyDeadlineTarget.horario ? ` às ${notifyDeadlineTarget.horario}` : ''}\n\nNossa equipe está acompanhando todas as providências. Qualquer dúvida, estamos à disposição.`;

        if (dossier.isSettlementPayment) {
          category = 'acordo';
          if (isClaimantSettlement(dossier)) {
            const split = computeSettlementSplit(
              dossier.settlementAmount,
              dossier.settlementFeePercent ?? 30,
              {
                feeMode: dossier.settlementFeeMode,
                fixedFeeRaw: dossier.settlementFixedFeeAmount,
                feeLabel: dossier.settlementFeeLabel,
              }
            );
            defaultSubject = `Prestação de Repasse de Acordo (${dossier.settlementInstallment ? `Parcela ${dossier.settlementInstallment}` : dateBr} — ${split.clientNetFormatted}) — Torres & Silva Advogados`;
            defaultMessage = buildClientTransferWhatsAppMessage({
              clientName: resolvedClientName,
              processNumber: notifyDeadlineTarget.processo_numero,
              installmentLabel: dossier.settlementInstallment,
              amountRaw: dossier.settlementAmount,
              feePercent: dossier.settlementFeePercent ?? 30,
            });
          } else {
            defaultSubject = `Lembrete de Pagamento de Acordo (${dateBr}${dossier.settlementAmount ? ` — ${dossier.settlementAmount}` : ''}) — Torres & Silva Advogados`;
            defaultMessage = buildClientAgreementMessage({
              clientName: resolvedClientName,
              processNumber: notifyDeadlineTarget.processo_numero,
              dateBr,
              amountLabel: dossier.settlementAmount,
              beneficiary: dossier.settlementBeneficiary,
              installmentLabel: dossier.settlementInstallment,
              paymentInfo: dossier.settlementPaymentInfo,
            });
          }
        } else if (dlTipo === 'AUDIENCIA') {
          category = 'audiencia';
          defaultSubject = `Lembrete de Audiência (${dateBr}${notifyDeadlineTarget.horario ? ` às ${notifyDeadlineTarget.horario}` : ''}) — Processo ${notifyDeadlineTarget.processo_numero}`;
          defaultMessage = buildClientHearingWhatsAppMessage({
            clientName: resolvedClientName,
            processNumber: notifyDeadlineTarget.processo_numero,
            title: notifyDeadlineTarget.titulo,
            dateIso: notifyDeadlineTarget.data_fatal,
            time: notifyDeadlineTarget.horario,
            dossier,
          });
        }

        const modalData: ClientNotifyModalData = {
          category,
          clientName: resolvedClientName,
          clientEmail: dossier.clientEmail || matchedClient?.client_email || '',
          clientWhatsapp: dossier.clientWhatsapp || matchedClient?.client_phone || '',
          processNumber: notifyDeadlineTarget.processo_numero,
          court: matchedLawsuit?.court || undefined,
          eventDateBr: dateBr,
          eventTime: notifyDeadlineTarget.horario || undefined,
          meetingLink: dossier.meetingLink || undefined,
          amountLabel: dossier.settlementAmount || undefined,
          beneficiary: dossier.settlementBeneficiary || undefined,
          installmentLabel: dossier.settlementInstallment || undefined,
          paymentInfo: dossier.settlementPaymentInfo || undefined,
          defaultSubject,
          defaultMessage,
          existingLogs: dossier.notifications || [],
        };

        const handleLogDeadlineNotification = async (log: ClientNotificationLogItem) => {
          const nextDossier = {
            ...dossier,
            clientEmail: log.channel === 'email' ? log.recipient : dossier.clientEmail,
            clientWhatsapp: log.channel === 'whatsapp' ? log.recipient : dossier.clientWhatsapp,
            notifications: [log, ...(dossier.notifications || [])],
          };
          const serialized = serializeDossier(nextDossier);
          await handleUpdateDeadlineDossier({
            id: notifyDeadlineTarget.id,
            titulo: notifyDeadlineTarget.titulo,
            data_fatal: notifyDeadlineTarget.data_fatal,
            prioridade: notifyDeadlineTarget.prioridade,
            responsavel_id: notifyDeadlineTarget.responsavel_id || null,
            tipo: dlTipo,
            horario: notifyDeadlineTarget.horario || null,
            observacoes: serialized,
          });
          setNotifyDeadlineTarget((prev) =>
            prev ? { ...prev, observacoes: serialized } : null
          );
        };

        return (
          <ClientNotifyModal
            data={modalData}
            onClose={() => setNotifyDeadlineTarget(null)}
            onNotificationLogged={handleLogDeadlineNotification}
          />
        );
      })()}

      {/* Modal: Migração & Importação em Lote de Processos (Excel / CSV + Tribunais) */}
      {showBatchMigrationModal && (
        <BatchLawsuitMigrationModal
          existingLawsuits={lawsuitsList}
          clientsList={clientsList}
          onClose={() => setShowBatchMigrationModal(false)}
          onImportComplete={async () => {
            await Promise.all([fetchClients(), fetchLawsuits()]);
          }}
        />
      )}

    </div>
  );
}
