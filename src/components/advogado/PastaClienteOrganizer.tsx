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
  Sparkles,
  Camera,
  Save,
  FileSignature,
  UserRound,
  Building2,
  ChevronDown,
  ChevronUp,
  Calculator,
  Printer,
  ExternalLink,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { formatWhatsAppUrl } from '@/lib/businessDays';
import {
  compressClientAvatar,
  countFilledProfileFields,
  detectIsCorporate,
  parseFolderProfile,
  serializeFolderProfile,
  type ClientFolderProfile,
} from '@/lib/clientFolderProfile';
import {
  deleteSavedCalculation,
  extractCalculationsFromFolder,
  setPendingCalculationToOpen,
  type SavedTrabalhistaCalculation,
} from '@/lib/trabalhista/calculationHistory';
import { calculateTrabalhistaLiquidation, formatCentsBRL } from '@/lib/trabalhista/calculatorEngine';
import { buildPjeCalcPrintableHtml } from '@/lib/trabalhista/pjeCalcReport';
import type { ClientFolder, ClienteCadastrado, FolderChecklistItem, FolderFileItem } from '@/lib/types';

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

export default function PastaClienteOrganizer() {
  const router = useRouter();
  const [folders, setFolders] = useState<ClientFolder[]>([]);
  const [clients, setClients] = useState<ClienteCadastrado[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [pjePreviewHtml, setPjePreviewHtml] = useState<string | null>(null);
  const [calcRefreshTick, setCalcRefreshTick] = useState(0);

  // Guardamos objetos File reais em memória durante a sessão para permitir download renomeado!
  const fileBlobsRef = useRef<Map<string, File>>(new Map());
  const clientUserIdsRef = useRef<Map<string, string>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [newItemLabel, setNewItemLabel] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [copiedNames, setCopiedNames] = useState(false);

  // Ficha Cadastral Completa do Cliente (por pasta)
  const [profileDrafts, setProfileDrafts] = useState<Record<string, ClientFolderProfile>>({});
  const [showDossierFields, setShowDossierFields] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedProfileFeedback, setSavedProfileFeedback] = useState(false);
  const [deletingFolderId, setDeletingFolderId] = useState<string | null>(null);

  // Modal Nova Pasta
  const [showNewModal, setShowNewModal] = useState(false);
  const [newClientType, setNewClientType] = useState<'individual' | 'corporate'>('individual');
  const [newClientName, setNewClientName] = useState('');
  const [newClientWa, setNewClientWa] = useState('');
  const [newCaseType, setNewCaseType] = useState('Trabalhista');
  const [newLinkedClientId, setNewLinkedClientId] = useState('');

  const saveLocal = (next: ClientFolder[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignora
    }
  };

  useEffect(() => {
    const loadAll = async () => {
      setLoading(true);
      if (isSupabaseConfigured) {
        try {
          const { data: dbClients } = await supabase
            .from('clients')
            .select('id, user_id, cpf_cnpj, address, client_type, created_at, users(id, full_name, email, phone, lgpd_consent)');
          if (dbClients) {
            const uidMap = new Map<string, string>();
            setClients(
              dbClients.map((c: Record<string, unknown>) => {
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
              })
            );
            clientUserIdsRef.current = uidMap;
          }
        } catch {
          // ignora
        }

        try {
          const { data, error } = await supabase
            .from('client_folders')
            .select('*')
            .order('updated_at', { ascending: false });
          if (error) throw error;
          setStorageMode('supabase');
          const mapped = (data || []) as ClientFolder[];
          setFolders(mapped);
          if (mapped[0]) setSelectedId(mapped[0].id);
          setLoading(false);
          return;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('Tabela client_folders indisponível, usando modo local:', msg);
        }
      }

      setStorageMode('local');
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed: ClientFolder[] = JSON.parse(raw);
          setFolders(parsed);
          if (parsed[0]) setSelectedId(parsed[0].id);
        }
      } catch {
        setFolders([]);
      }
      setLoading(false);
    };

    loadAll();
  }, []);

  const selectedFolder = useMemo(
    () => folders.find((f) => f.id === selectedId) || folders[0] || null,
    [folders, selectedId]
  );

  // Encontra cliente correspondente na base para pré-preencher a ficha caso ainda esteja vazia
  const findMatchingClient = (folder: ClientFolder): ClienteCadastrado | null => {
    const target = folder.client_name.trim().toLowerCase();
    return (
      clients.find((c) => c.client_name.trim().toLowerCase() === target) ||
      clients.find((c) => {
        const cn = c.client_name.trim().toLowerCase();
        return cn.includes(target) || target.includes(cn);
      }) ||
      null
    );
  };

  const activeProfile: ClientFolderProfile | null = useMemo(() => {
    if (!selectedFolder) return null;
    if (profileDrafts[selectedFolder.id]) return profileDrafts[selectedFolder.id];
    const matched = clients.find(
      (c) => c.client_name.trim().toLowerCase() === selectedFolder.client_name.trim().toLowerCase()
    );
    return parseFolderProfile(selectedFolder, matched || null);
  }, [selectedFolder, profileDrafts, clients]);

  const updateActiveProfileField = (patch: Partial<ClientFolderProfile>) => {
    if (!selectedFolder || !activeProfile) return;
    const nextProfile: ClientFolderProfile = { ...activeProfile, ...patch };
    setProfileDrafts((prev) => ({ ...prev, [selectedFolder.id]: nextProfile }));
  };

  const handleSaveClientProfile = async (overrideProfile?: ClientFolderProfile) => {
    if (!selectedFolder) return;
    const prof = overrideProfile || activeProfile;
    if (!prof) return;
    setSavingProfile(true);
    try {
      const updatedFolder: ClientFolder = {
        ...selectedFolder,
        client_name: prof.fullName.trim() || selectedFolder.client_name,
        client_whatsapp: prof.phone.trim(),
        notes: serializeFolderProfile(prof),
      };
      await persistFolderUpdate(updatedFolder);

      // Também espelha endereço/CPF/tipo em public.clients e telefone/e-mail em public.users
      const matched = findMatchingClient(updatedFolder);
      if (isSupabaseConfigured && matched?.id) {
        const clientPatch: Record<string, string> = {
          client_type: prof.clientType,
        };
        if (prof.address.trim()) clientPatch.address = prof.address.trim();
        if (prof.cpfCnpj.trim() && (!matched.cpf_cnpj || matched.cpf_cnpj.startsWith('PEND-'))) {
          clientPatch.cpf_cnpj = prof.cpfCnpj.trim().slice(0, 20);
        }
        await supabase.from('clients').update(clientPatch).eq('id', matched.id);

        const linkedUserId = clientUserIdsRef.current.get(matched.id);
        if (linkedUserId) {
          const userPatch: Record<string, string> = {};
          if (prof.phone.trim()) userPatch.phone = prof.phone.trim();
          if (prof.email.trim() && !prof.email.endsWith('.local')) {
            userPatch.email = prof.email.trim();
          }
          if (Object.keys(userPatch).length > 0) {
            await supabase.from('users').update(userPatch).eq('id', linkedUserId);
          }
        }
      }

      setProfileDrafts((prev) => {
        const next = { ...prev };
        delete next[selectedFolder.id];
        return next;
      });
      setSavedProfileFeedback(true);
      setTimeout(() => setSavedProfileFeedback(false), 2500);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarUpload = async (file: File | null) => {
    if (!file || !selectedFolder || !activeProfile) return;
    try {
      const dataUrl = await compressClientAvatar(file);
      const nextProf: ClientFolderProfile = { ...activeProfile, avatarUrl: dataUrl };
      updateActiveProfileField({ avatarUrl: dataUrl });
      await handleSaveClientProfile(nextProf);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao carregar foto do cliente.');
    }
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

  // KPIs
  const kpis = useMemo(() => {
    const total = folders.length;
    let completas = 0;
    let faltando = 0;
    let sumPct = 0;

    folders.forEach((f) => {
      const totalItems = f.checklist.length;
      const doneItems = f.checklist.filter((c) => c.checked).length;
      const missing = Math.max(0, totalItems - doneItems);
      faltando += missing;
      const pct = totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0;
      sumPct += pct;
      if (totalItems > 0 && missing === 0) completas += 1;
    });

    const mediaPct = total > 0 ? Math.round(sumPct / total) : 0;
    return { total, completas, faltando, mediaPct };
  }, [folders]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim()) return;

    const nowIso = new Date().toISOString();
    const checklist = makeChecklist(newCaseType);
    const linkedClient = newLinkedClientId
      ? clients.find((c) => c.id === newLinkedClientId) || null
      : null;
    const resolvedCpf =
      linkedClient?.cpf_cnpj && !linkedClient.cpf_cnpj.startsWith('PEND-')
        ? linkedClient.cpf_cnpj
        : '';
    const resolvedType: 'individual' | 'corporate' =
      newClientType === 'corporate' ||
      detectIsCorporate(newClientName.trim(), resolvedCpf, linkedClient?.client_type)
        ? 'corporate'
        : 'individual';

    const initialNotes = serializeFolderProfile({
      clientType: resolvedType,
      fullName: newClientName.trim(),
      rg: '',
      cpfCnpj: resolvedCpf,
      nationality: 'brasileiro(a)',
      maritalStatus: 'casado(a)',
      profession: '',
      email:
        linkedClient?.client_email && !linkedClient.client_email.endsWith('.local')
          ? linkedClient.client_email
          : '',
      phone: newClientWa.trim() || linkedClient?.client_phone || '',
      address: linkedClient?.address || '',
      opposingParty: '',
      avatarUrl: '',
      legalRepName: '',
      legalRepRole: 'sócio(a) administrador(a)',
      legalRepCpf: '',
      legalRepRg: '',
      stateRegistration: '',
      linkedClientId: linkedClient?.id || '',
      freeNotes: '',
    });

    const payload = {
      client_name: newClientName.trim(),
      client_whatsapp: newClientWa.trim(),
      case_type: newCaseType,
      checklist,
      files: [] as FolderFileItem[],
      notes: initialNotes,
    };

    try {
      if (storageMode === 'supabase') {
        const { data, error } = await supabase
          .from('client_folders')
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        const created = data as ClientFolder;
        setFolders((prev) => [created, ...prev]);
        setSelectedId(created.id);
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
        setSelectedId(created.id);
      }

      setNewClientType('individual');
      setNewClientName('');
      setNewClientWa('');
      setNewLinkedClientId('');
      setShowNewModal(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao criar pasta: ' + msg);
    }
  };

  const handleDeleteFolder = async (folder: ClientFolder) => {
    const ok = confirm(
      `Deseja excluir permanentemente a pasta de "${folder.client_name}"?\n\nOs dados da ficha e o checklist desta pasta serão removidos (processos e clientes cadastrados no portal permanecem intactos).`
    );
    if (!ok) return;

    setDeletingFolderId(folder.id);
    try {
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
            throw new Error(resData.error || 'Sem permissão para excluir a pasta no banco de dados.');
          }
        }
      }

      const next = folders.filter((f) => f.id !== folder.id);
      setFolders(next);
      setProfileDrafts((prev) => {
        if (!prev[folder.id]) return prev;
        const copy = { ...prev };
        delete copy[folder.id];
        return copy;
      });
      if (selectedId === folder.id) setSelectedId(next[0]?.id || null);

      // Mantém localStorage sincronizado mesmo em modo supabase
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
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao excluir pasta: ' + msg);
    } finally {
      setDeletingFolderId(null);
    }
  };

  const handleChangeCaseType = (nextType: string) => {
    if (!selectedFolder) return;
    if (
      selectedFolder.checklist.some((c) => c.checked) &&
      !confirm('Trocar o tipo de caso vai substituir o checklist atual pelos documentos padrão do novo tipo. Continuar?')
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

  const handleFilesAdded = (fileList: FileList | null) => {
    if (!selectedFolder || !fileList || fileList.length === 0) return;

    const updatedChecklist = [...selectedFolder.checklist];
    const newFiles: FolderFileItem[] = [];

    Array.from(fileList).forEach((file, idx) => {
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

      const seq = selectedFolder.files.length + idx + 1;
      newFiles.push({
        id: fileId,
        originalName: file.name,
        standardName: computeStandardName(seq, docLabel, selectedFolder.client_name, file.name),
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        checklistItemId,
        uploadedAt: new Date().toISOString(),
      });
    });

    persistFolderUpdate({
      ...selectedFolder,
      checklist: updatedChecklist,
      files: [...selectedFolder.files, ...newFiles],
    });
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

  const handleDownloadRenamed = (fileItem: FolderFileItem) => {
    const blob = fileBlobsRef.current.get(fileItem.id);
    if (!blob) {
      alert('Este arquivo foi registrado em uma sessão anterior. Anexe novamente para baixar o arquivo renomeado.');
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
    return (selectedFolder.files || []).filter((f) => f.kind !== 'clt_calculation');
  }, [selectedFolder]);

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
    router.push('/advogado/calculadoras');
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

  const handleLoadSampleFolder = () => {
    const nowIso = new Date().toISOString();
    const chk = makeChecklist('Trabalhista').map((item, i) => ({
      ...item,
      checked: i < 4,
    }));
    const sample: ClientFolder = {
      id: `folder-sample-${Date.now()}`,
      client_name: 'Maria Souza Andrade',
      client_whatsapp: '(11) 98877-1020',
      case_type: 'Trabalhista',
      checklist: chk,
      files: [
        {
          id: 'sf-1',
          originalName: 'RG_frente_e_verso.jpg',
          standardName: '01 - RG e CPF (ou CNH) - Maria Souza Andrade.jpg',
          sizeKb: 793,
          checklistItemId: chk[0].id,
          uploadedAt: nowIso,
        },
        {
          id: 'sf-2',
          originalName: 'conta_luz_novembro.pdf',
          standardName: '02 - Comprovante de residencia - Maria Souza Andrade.pdf',
          sizeKb: 239,
          checklistItemId: chk[1].id,
          uploadedAt: nowIso,
        },
      ],
      created_at: nowIso,
      updated_at: nowIso,
    };
    const next = [sample, ...folders];
    setFolders(next);
    setSelectedId(sample.id);
    if (storageMode === 'local') saveLocal(next);
  };

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Organizador da Pasta do Cliente
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Checklist por tipo de ação, padronização automática de nomes de arquivos e mensagem no WhatsApp pedindo só o que falta.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {storageMode === 'local' && folders.length === 0 && (
            <button
              onClick={handleLoadSampleFolder}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>Carregar pasta exemplo</span>
            </button>
          )}
          <button
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-sm px-4 py-2.5 rounded-xl shadow-md cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Nova Pasta de Cliente</span>
          </button>
        </div>
      </div>

      {storageMode === 'local' && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Modo local ativo:</strong> execute <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">src/lib/fase2_schema.sql</code> no Supabase para sincronizar as pastas na nuvem.
          </div>
        </div>
      )}

      {/* 4 KPIs */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Clientes</span>
          <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : kpis.total}
          </span>
          <span className="text-xs text-slate-400">pastas em montagem</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Pastas Completas</span>
          <span className="block text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {loading ? '...' : kpis.completas}
          </span>
          <span className="text-xs text-slate-400">prontas para a inicial</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Documentos Faltando</span>
          <span className="block text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {loading ? '...' : kpis.faltando}
          </span>
          <span className="text-xs text-slate-400">somando todos os clientes</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Média de Completude</span>
          <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : `${kpis.mediaPct}%`}
          </span>
          <span className="text-xs text-slate-400">das pastas abertas</span>
        </div>
      </div>

      {/* Área Principal em 3 painéis */}
      {folders.length === 0 ? (
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center space-y-3">
          <FolderCheck className="h-10 w-10 text-[#b8975a] mx-auto" />
          <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white">
            Nenhuma pasta de cliente criada ainda
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Crie a primeira pasta escolhendo o tipo de ação para gerar automaticamente o checklist de documentos e a cobrança no WhatsApp.
          </p>
          <button
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Criar primeira pasta</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Painel 1: Lista de Clientes/Pastas */}
          <div className="xl:col-span-3 bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">Pastas</h2>
              <span className="text-[11px] text-slate-400">{folders.length} na lista</span>
            </div>

            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {folders.map((folder) => {
                const total = folder.checklist.length;
                const done = folder.checklist.filter((c) => c.checked).length;
                const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                const active = selectedFolder?.id === folder.id;
                const matchedForCard =
                  clients.find(
                    (c) => c.client_name.trim().toLowerCase() === folder.client_name.trim().toLowerCase()
                  ) || null;
                const folderProfile = parseFolderProfile(folder, matchedForCard);
                const isCardPj = folderProfile.clientType === 'corporate';
                const profStats = countFilledProfileFields(folderProfile);
                const initials = folder.client_name
                  .split(' ')
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join('')
                  .toUpperCase();

                return (
                  <div
                    key={folder.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(folder.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(folder.id);
                      }
                    }}
                    className={`group w-full text-left p-3 rounded-xl border transition-all cursor-pointer space-y-2 ${
                      active
                        ? 'border-[#b8975a] bg-[#b8975a]/10 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      {folderProfile.avatarUrl ? (
                        <img
                          src={folderProfile.avatarUrl}
                          alt={folder.client_name}
                          className="h-9 w-9 rounded-full object-cover border border-[#b8975a]/40 shrink-0"
                        />
                      ) : (
                        <div className="h-9 w-9 rounded-full bg-[#111111] text-[#e2c690] border border-[#b8975a]/30 flex items-center justify-center text-[11px] font-bold shrink-0">
                          {isCardPj ? <Building2 className="h-4 w-4" /> : initials || 'CL'}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {folder.client_name}
                          </span>
                          <span
                            className={`shrink-0 text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded ${
                              isCardPj
                                ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30'
                                : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {isCardPj ? 'PJ' : 'PF'}
                          </span>
                        </div>
                        <span className="block text-[11px] text-slate-500 truncate">
                          {folder.case_type} • Ficha {profStats.filled}/{profStats.total}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={deletingFolderId === folder.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteFolder(folder);
                        }}
                        title={`Excluir pasta de ${folder.client_name}`}
                        aria-label={`Excluir pasta de ${folder.client_name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-500/10 opacity-70 group-hover:opacity-100 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full rounded-full transition-all ${
                          pct === 100 ? 'bg-emerald-500' : 'bg-[#b8975a]'
                        }`}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-semibold">
                      <span className="text-slate-500">
                        {done} de {total} documentos
                      </span>
                      <span className={pct === 100 ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#8c6b39] dark:text-[#e2c690]'}>
                        {pct}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Painel 2 + 3: Detalhes da Pasta Selecionada */}
          {selectedFolder && (
            <div className="xl:col-span-9 space-y-5">
              {/* Ficha Cadastral Completa do Cliente + Foto de Perfil + Atalho para Contratos */}
              {activeProfile && (
                <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                  {/* Cabeçalho da Ficha */}
                  <div className="p-4 sm:p-5 bg-slate-50/70 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {/* Foto de Perfil do Cliente */}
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

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base sm:text-lg font-serif font-bold text-slate-900 dark:text-white truncate">
                            {activeProfile.fullName || selectedFolder.client_name}
                          </h2>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              activeProfile.clientType === 'corporate'
                                ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                                : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {activeProfile.clientType === 'corporate' ? 'Pessoa Jurídica (PJ)' : 'Pessoa Física (PF)'}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30">
                            Ficha {countFilledProfileFields(activeProfile).filled}/{countFilledProfileFields(activeProfile).total}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Preencha os dados abaixo uma única vez — eles são importados automaticamente para <strong>Contrato, Procuração e Hipossuficiência</strong>.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Link
                        href={`/dashboard/advogado/documentos?folderId=${encodeURIComponent(selectedFolder.id)}`}
                        className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-xs transition-all"
                      >
                        <FileSignature className="h-3.5 w-3.5" />
                        <span>Gerar Contrato / Proc. / Hipossuf.</span>
                      </Link>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/30 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Anexar arquivos</span>
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          handleFilesAdded(e.target.files);
                          e.target.value = '';
                        }}
                      />

                      <button
                        type="button"
                        disabled={deletingFolderId === selectedFolder.id}
                        onClick={() => handleDeleteFolder(selectedFolder)}
                        title="Excluir pasta deste cliente"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 hover:border-red-300 dark:hover:border-red-800 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{deletingFolderId === selectedFolder.id ? 'Excluindo...' : 'Excluir Pasta'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowDossierFields((v) => !v)}
                        className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        title={showDossierFields ? 'Recolher ficha cadastral' : 'Expandir ficha cadastral'}
                      >
                        {showDossierFields ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Campos da Ficha Cadastral */}
                  {showDossierFields && (
                    <div className="p-4 sm:p-5 space-y-3.5">
                      {/* Seletor Pessoa Física / Pessoa Jurídica */}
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
                          {activeProfile.clientType === 'corporate'
                            ? 'Qualificação empresarial (Razão Social, CNPJ e Representante Legal) aplicada aos contratos e procurações.'
                            : 'Qualificação de pessoa natural (RG, CPF, profissão e estado civil) aplicada aos documentos.'}
                        </span>
                      </div>

                      {activeProfile.clientType === 'corporate' ? (
                        <>
                          {/* Linha 1 PJ: Razão Social, CNPJ, Inscrição Estadual / Registro */}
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

                          {/* Bloco Representante Legal */}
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

                          {/* Linha 3 PJ: Contato, E-mail Corporativo, Endereço da Sede */}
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

                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Tipo de Caso (Checklist)
                              </label>
                              <select
                                value={selectedFolder.case_type}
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
                                value={selectedFolder.case_type}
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

                      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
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
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Checklist */}
                <div className="lg:col-span-5 bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                      Checklist — {selectedFolder.case_type}
                    </h3>
                    <span className="text-xs font-bold text-[#8c6b39] dark:text-[#e2c690]">
                      {selectedFolder.checklist.length > 0
                        ? `${Math.round((selectedFolder.checklist.filter((c) => c.checked).length / selectedFolder.checklist.length) * 100)}%`
                        : '0%'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {selectedFolder.checklist.map((item) => {
                      const filesCount = selectedFolder.files.filter((f) => f.checklistItemId === item.id).length;
                      return (
                        <label
                          key={item.id}
                          className={`flex items-start justify-between gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                            item.checked
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/40'
                              : 'bg-slate-50/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/40'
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

                  {/* Adicionar item extra */}
                  <form onSubmit={handleAddChecklistItem} className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <input
                      type="text"
                      value={newItemLabel}
                      onChange={(e) => setNewItemLabel(e.target.value)}
                      placeholder="Adicionar documento extra..."
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-bold rounded-lg bg-[#b8975a] text-[#111111] cursor-pointer"
                    >
                      +
                    </button>
                  </form>

                  <div className="pt-2 flex justify-between items-center text-[11px] text-slate-400">
                    <span>Marque para confirmar itens recebidos fora do sistema.</span>
                    <button
                      type="button"
                      disabled={deletingFolderId === selectedFolder.id}
                      onClick={() => handleDeleteFolder(selectedFolder)}
                      className="text-red-500 hover:underline font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {deletingFolderId === selectedFolder.id ? 'Excluindo...' : 'Excluir pasta'}
                    </button>
                  </div>
                </div>

                {/* Direita: Arquivos Recebidos & Nome Padrão + Mensagem WhatsApp */}
                <div className="lg:col-span-7 space-y-5">
                  {/* Arquivos Recebidos */}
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
                    className={`bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border-2 transition-colors shadow-sm space-y-4 ${
                      isDragOver
                        ? 'border-[#b8975a] bg-[#b8975a]/5'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                        Arquivos recebidos e nome padrão
                      </h3>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            const txt = selectedFolder.files.map((f) => f.standardName).join('\n');
                            if (!txt) return;
                            navigator.clipboard?.writeText(txt);
                            setCopiedNames(true);
                            setTimeout(() => setCopiedNames(false), 2000);
                          }}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-[#b8975a] cursor-pointer"
                        >
                          {copiedNames ? '✓ Copiado' : 'Copiar nomes'}
                        </button>
                        <button
                          onClick={() => {
                            const txt = selectedFolder.files
                              .map((f) => `${f.standardName}  (original: ${f.originalName})`)
                              .join('\n');
                            const blob = new Blob([txt || 'Nenhum arquivo anexado.'], { type: 'text/plain;charset=utf-8' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `indice-pasta-${sanitizeFileSegment(selectedFolder.client_name)}.txt`;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-[#b8975a] cursor-pointer"
                        >
                          Baixar lista .txt
                        </button>
                      </div>
                    </div>

                    {folderDocumentFiles.length === 0 ? (
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        className="p-8 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-center cursor-pointer hover:border-[#b8975a] transition-colors"
                      >
                        <Upload className="h-6 w-6 text-slate-400 mx-auto mb-2" />
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Arraste aqui os arquivos enviados pelo cliente ou clique para selecionar
                        </p>
                        <p className="text-[11px] text-slate-400 mt-1">
                          O sistema identifica o tipo de documento e padroniza o nome automaticamente (ex: 01 - RG e CPF - Nome.pdf).
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {folderDocumentFiles.map((fileItem) => (
                          <div
                            key={fileItem.id}
                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <FileText className="h-4 w-4 text-[#b8975a] shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <span className="block text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {fileItem.standardName}
                                </span>
                                <span className="block text-[10px] text-slate-400 truncate">
                                  Original: {fileItem.originalName} • {fileItem.sizeKb} KB
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <select
                                value={fileItem.checklistItemId || ''}
                                onChange={(e) => handleMapFileToChecklist(fileItem.id, e.target.value)}
                                className="max-w-[160px] px-2 py-1 text-[11px] rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                              >
                                <option value="">— classificar —</option>
                                {selectedFolder.checklist.map((c) => (
                                  <option key={c.id} value={c.id}>{c.label}</option>
                                ))}
                              </select>
                              <button
                                onClick={() => handleDownloadRenamed(fileItem)}
                                title="Baixar com nome padronizado"
                                className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 hover:text-[#b8975a] cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => handleRemoveFile(fileItem.id)}
                                title="Remover arquivo"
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

                  {/* Histórico de Cálculos Trabalhistas (PJe-Calc) salvos nesta Pasta */}
                  <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Calculator className="h-4 w-4 text-[#b8975a]" />
                        <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                          Histórico de Cálculos Trabalhistas (PJe-Calc)
                        </h3>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          {folderSavedCalculations.length} salvo(s)
                        </span>
                      </div>
                      <Link
                        href="/advogado/calculadoras"
                        className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-900 text-[#e2c690] hover:bg-slate-800"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Novo Cálculo CLT</span>
                      </Link>
                    </div>

                    {folderSavedCalculations.length === 0 ? (
                      <div className="p-5 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                        Nenhum cálculo salvo na pasta deste cliente ainda. Ao salvar na <strong>Calculadora Trabalhista</strong>, o histórico e a Planilha PJe-Calc aparecem aqui automaticamente.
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
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                                {calc.dadosProcessuais?.reclamada && (
                                  <span>
                                    <strong>Reclamada:</strong> {calc.dadosProcessuais.reclamada}
                                  </span>
                                )}
                                {calc.dadosProcessuais?.vara && (
                                  <span>
                                    <strong>Vara:</strong> {calc.dadosProcessuais.vara}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-3 text-[11px] pt-0.5">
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

                  {/* Mensagem Automática para o WhatsApp */}
                  <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                        Mensagem para o WhatsApp ({missingItems.length === 0 ? 'Pasta Completa!' : `${missingItems.length} faltando`})
                      </h3>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(whatsAppMessage);
                            setCopiedWa(true);
                            setTimeout(() => setCopiedWa(false), 2000);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] cursor-pointer"
                        >
                          {copiedWa ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedWa ? 'Copiado!' : 'Copiar'}</span>
                        </button>
                        {formatWhatsAppUrl(selectedFolder.client_whatsapp, whatsAppMessage) && (
                          <a
                            href={formatWhatsAppUrl(selectedFolder.client_whatsapp, whatsAppMessage) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            <span>Abrir WhatsApp</span>
                          </a>
                        )}
                      </div>
                    </div>

                    <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 leading-relaxed">
                      {whatsAppMessage}
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Nova Pasta */}
      {showNewModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative">
            <button
              onClick={() => setShowNewModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-4">
              Nova Pasta do Cliente
            </h3>

            <form onSubmit={handleCreateFolder} className="space-y-3.5">
              {/* Toggle PF / PJ na criação */}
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

              {clients.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Importar cliente cadastrado (opcional)
                  </label>
                  <select
                    value={newLinkedClientId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setNewLinkedClientId(cid);
                      const found = clients.find((c) => c.id === cid);
                      if (found) {
                        setNewClientName(found.client_name);
                        setNewClientWa(found.client_phone || '');
                        const isCorp = detectIsCorporate(found.client_name, found.cpf_cnpj, found.client_type);
                        setNewClientType(isCorp ? 'corporate' : 'individual');
                        if (isCorp) setNewCaseType('Empresarial / Pessoa Jurídica');
                      }
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="">Selecione um cliente...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.client_name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  {newClientType === 'corporate' ? 'Razão Social / Nome da Empresa *' : 'Nome do Cliente *'}
                </label>
                <input
                  type="text"
                  required
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  placeholder={newClientType === 'corporate' ? 'Ex: Costa & Fonseca Serviços Ltda.' : 'Ex: Carlos Eduardo Lima'}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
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
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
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
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-lg text-sm shadow-md cursor-pointer"
              >
                Criar Pasta com Checklist
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Visualização & Impressão da Planilha PJe-Calc salva na Pasta */}
      {pjePreviewHtml && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl w-full max-w-6xl h-[90vh] border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Printer className="h-4 w-4 text-[#b8975a]" />
                <span>Planilha de Cálculo PJe-Calc — Pasta de {selectedFolder?.client_name}</span>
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
