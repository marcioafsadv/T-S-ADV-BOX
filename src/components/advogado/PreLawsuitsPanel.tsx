'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  Upload,
  FileText,
  HardDrive,
  ExternalLink,
  Trash2,
  Loader2,
  Download,
  CheckCircle2,
  FolderPlus,
  ChevronDown,
  ChevronUp,
  Save,
  Sparkles,
  Scale,
  Camera,
  Send,
  X,
  Mail,
  Pencil,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { useEmailSync } from '@/components/advogado/EmailSyncContext';
import type {
  ClientFolder,
  FolderFileItem,
  PreLawsuitAttachment,
  PreLawsuitCaseData,
  PreLawsuitDocSlot,
  ProcessoAtivo,
} from '@/lib/types';

export const PRE_LAWSUIT_SLOTS: Array<{
  id: PreLawsuitDocSlot;
  label: string;
  shortLabel: string;
  essential: boolean;
}> = [
  {
    id: 'ata_sentenca',
    label: 'Ata de Audiência / Sentença de Arquivamento',
    shortLabel: 'Ata / Sentença',
    essential: true,
  },
  {
    id: 'contrato_honorarios',
    label: 'Contrato de Honorários (Multa / Cláusulas)',
    shortLabel: 'Contrato Honorários',
    essential: true,
  },
  {
    id: 'procuracao',
    label: 'Procuração Outorgada',
    shortLabel: 'Procuração',
    essential: true,
  },
  {
    id: 'peticao_inicial_origem',
    label: 'Petição Inicial (Processo de Origem / TRT)',
    shortLabel: 'Inicial Origem',
    essential: true,
  },
  {
    id: 'conversas_whatsapp',
    label: 'Conversas WhatsApp (Comprovação de Aviso)',
    shortLabel: 'WhatsApp',
    essential: true,
  },
  {
    id: 'notificacao_cobranca',
    label: 'Notificação / Cobrança Extrajudicial',
    shortLabel: 'Notificação',
    essential: false,
  },
  {
    id: 'calculo_planilha',
    label: 'Planilha / Memória de Cálculo',
    shortLabel: 'Cálculo',
    essential: false,
  },
  {
    id: 'peticao_gerada',
    label: 'Petição Inicial de Execução (Gerada)',
    shortLabel: 'Petição Gerada',
    essential: false,
  },
  {
    id: 'outros',
    label: 'Outros Documentos / Provas',
    shortLabel: 'Outros',
    essential: false,
  },
];

const ACTION_TYPE_OPTIONS = [
  'Execução de Título Extrajudicial — Honorários',
  'Ação de Cobrança de Honorários',
  'Cumprimento de Sentença',
  'Procedimento Comum Cível',
  'Ação Trabalhista',
  'Ação Indenizatória / Consumidor',
  'Outro Tipo de Ação',
];

function getSlotLabel(slot: PreLawsuitDocSlot): string {
  return PRE_LAWSUIT_SLOTS.find((s) => s.id === slot)?.label || 'Documento';
}

function guessSlotFromFileName(fileName: string, fallback: PreLawsuitDocSlot): PreLawsuitDocSlot {
  const norm = fileName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/contrato|honorar/.test(norm)) return 'contrato_honorarios';
  if (/procurac|substab/.test(norm)) return 'procuracao';
  if (/conversa|whats|print|mensagem|chat/.test(norm)) return 'conversas_whatsapp';
  if (/ata|sentenc|arquiv|extinc|audienc/.test(norm)) return 'ata_sentenca';
  if (/inicial|petic|reclamat|trt/.test(norm)) return 'peticao_inicial_origem';
  if (/notific|cobran/.test(norm)) return 'notificacao_cobranca';
  if (/calcul|planilh|memori/.test(norm)) return 'calculo_planilha';
  return fallback;
}

function sanitizeSegment(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface PreLawsuitsPanelProps {
  clientId: string | null;
  clientName: string;
  folder: ClientFolder | null;
  driveConnected: boolean;
  onEnsureFolder: () => Promise<ClientFolder | null>;
  onPersistFolder: (updated: ClientFolder) => Promise<void>;
  onLawsuitDistributed?: (created: ProcessoAtivo) => void;
}

export default function PreLawsuitsPanel({
  clientId,
  clientName,
  folder,
  driveConnected,
  onEnsureFolder,
  onPersistFolder,
  onLawsuitDistributed,
}: PreLawsuitsPanelProps) {
  const { openEmailSync } = useEmailSync();
  const [statusFilter, setStatusFilter] = useState<'pending' | 'distributed' | 'all'>('pending');
  const [showNewForm, setShowNewForm] = useState(false);
  const [expandedCaseId, setExpandedCaseId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Novo caso a distribuir
  const [newOpposingName, setNewOpposingName] = useState('');
  const [newOpposingCpf, setNewOpposingCpf] = useState('');
  const [newActionType, setNewActionType] = useState(ACTION_TYPE_OPTIONS[0]);
  const [newOriginProc, setNewOriginProc] = useState('');
  const [newEstimatedVal, setNewEstimatedVal] = useState('');
  const [newFinePct, setNewFinePct] = useState('15%');
  const [newQualification, setNewQualification] = useState('');
  const [newEmailNotes, setNewEmailNotes] = useState('');
  const [creatingCase, setCreatingCase] = useState(false);

  // Upload por pasta
  const [uploadSlotByCase, setUploadSlotByCase] = useState<Record<string, PreLawsuitDocSlot>>({});
  const [uploadingCaseId, setUploadingCaseId] = useState<string | null>(null);
  const [dragOverCaseId, setDragOverCaseId] = useState<string | null>(null);

  // Rascunhos de edição inline da qualificação/notas
  const [editDrafts, setEditDrafts] = useState<
    Record<
      string,
      {
        opposingPartyCpfCnpj: string;
        originProcessNumber: string;
        estimatedValue: string;
        opposingPartyQualification: string;
        emailNotes: string;
      }
    >
  >({});

  // Modal / painel inline de Distribuição (importar nº eproc e converter em Processo Ativo)
  const [distributingCaseId, setDistributingCaseId] = useState<string | null>(null);
  const [distCnj, setDistCnj] = useState('');
  const [distCourt, setDistCourt] = useState('');
  const [distComarca, setDistComarca] = useState('');
  const [distClass, setDistClass] = useState('EXECUÇÃO DE TÍTULO EXTRAJUDICIAL');
  const [distValue, setDistValue] = useState('');
  const [distDate, setDistDate] = useState('');
  const [distActiveParties, setDistActiveParties] = useState('');
  const [distPassiveParties, setDistPassiveParties] = useState('');
  const [extractingPrint, setExtractingPrint] = useState(false);
  const [savingDistribution, setSavingDistribution] = useState(false);

  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const localBlobsRef = useRef<Map<string, File>>(new Map());

  const preLawsuitItems = useMemo(() => {
    return (folder?.files || [])
      .filter((f): f is FolderFileItem & { preLawsuitData: PreLawsuitCaseData } =>
        Boolean(f.kind === 'pre_lawsuit_case' && f.preLawsuitData)
      )
      .sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
  }, [folder]);

  const filteredCases = useMemo(() => {
    if (statusFilter === 'all') return preLawsuitItems;
    if (statusFilter === 'distributed') {
      return preLawsuitItems.filter((i) => i.preLawsuitData.status === 'DISTRIBUIDO');
    }
    return preLawsuitItems.filter((i) => i.preLawsuitData.status !== 'DISTRIBUIDO');
  }, [preLawsuitItems, statusFilter]);

  const pendingCount = useMemo(
    () => preLawsuitItems.filter((i) => i.preLawsuitData.status !== 'DISTRIBUIDO').length,
    [preLawsuitItems]
  );
  const distributedCount = useMemo(
    () => preLawsuitItems.filter((i) => i.preLawsuitData.status === 'DISTRIBUIDO').length,
    [preLawsuitItems]
  );

  const updateCaseItem = async (
    caseId: string,
    updater: (cur: PreLawsuitCaseData) => PreLawsuitCaseData,
    extraFilesToAppend: FolderFileItem[] = []
  ) => {
    if (!folder) return;
    const nextFiles = (folder.files || []).map((f) => {
      if (f.id !== caseId || !f.preLawsuitData) return f;
      const nextData = updater(f.preLawsuitData);
      return {
        ...f,
        standardName: nextData.opposingPartyName,
        preLawsuitData: nextData,
      };
    });
    await onPersistFolder({
      ...folder,
      files: [...nextFiles, ...extraFilesToAppend],
    });
  };

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOpposingName.trim()) return;
    setCreatingCase(true);
    setFeedback(null);

    try {
      const targetFolder = folder || (await onEnsureFolder());
      if (!targetFolder) return;

      const caseId = `pre-${Date.now()}`;
      const caseData: PreLawsuitCaseData = {
        opposingPartyName: newOpposingName.trim().toUpperCase(),
        opposingPartyCpfCnpj: newOpposingCpf.trim() || null,
        opposingPartyQualification: newQualification.trim() || null,
        actionType: newActionType,
        originProcessNumber: newOriginProc.trim() || null,
        estimatedValue: newEstimatedVal.trim() || null,
        finePercent: newFinePct.trim() || null,
        emailNotes: newEmailNotes.trim() || null,
        status: 'A_DISTRIBUIR',
        attachments: [],
      };

      const newItem: FolderFileItem = {
        id: caseId,
        originalName: caseData.opposingPartyName,
        standardName: caseData.opposingPartyName,
        sizeKb: 0,
        checklistItemId: null,
        uploadedAt: new Date().toISOString(),
        kind: 'pre_lawsuit_case',
        docTag: caseData.actionType,
        preLawsuitData: caseData,
      };

      await onPersistFolder({
        ...targetFolder,
        files: [newItem, ...(targetFolder.files || [])],
      });

      setNewOpposingName('');
      setNewOpposingCpf('');
      setNewOriginProc('');
      setNewEstimatedVal('');
      setNewQualification('');
      setNewEmailNotes('');
      setShowNewForm(false);
      setExpandedCaseId(caseId);
      setStatusFilter('pending');
      setFeedback(
        `Pasta "${caseData.opposingPartyName}" criada! Agora anexe os 5 documentos do e-mail logo abaixo.`
      );
    } finally {
      setCreatingCase(false);
    }
  };

  const handleUploadAttachments = async (
    caseItem: FolderFileItem & { preLawsuitData: PreLawsuitCaseData },
    incomingList: FileList | File[] | null
  ) => {
    const incoming = incomingList ? Array.from(incomingList) : [];
    if (incoming.length === 0 || !folder) return;

    setUploadingCaseId(caseItem.id);
    setFeedback(null);

    try {
      const data = caseItem.preLawsuitData;
      const defaultSlot = uploadSlotByCase[caseItem.id] || 'ata_sentenca';
      const cleanOpp = sanitizeSegment(data.opposingPartyName).slice(0, 48) || 'Novo Caso';
      const subFolderName = `A Distribuir - ${cleanOpp}`;

      let authToken: string | null = null;
      if (driveConnected) {
        const { data: sess } = await supabase.auth.getSession();
        authToken = sess.session?.access_token || null;
      }

      const added: PreLawsuitAttachment[] = [];
      let driveCount = 0;
      let folderUrlFound: string | null = data.driveFolderUrl || null;

      for (let i = 0; i < incoming.length; i++) {
        const file = incoming[i];
        const attId = `patt-${Date.now()}-${i}`;
        localBlobsRef.current.set(attId, file);

        // Se o advogado selecionou múltiplos arquivos de uma vez, tenta classificar cada um pelo nome!
        const resolvedSlot: PreLawsuitDocSlot =
          incoming.length > 1 ? guessSlotFromFileName(file.name, defaultSlot) : defaultSlot;

        const extMatch = file.name.match(/(\.[a-zA-Z0-9]{1,8})$/);
        const ext = extMatch ? extMatch[1].toLowerCase() : '';
        const seq = String(data.attachments.length + i + 1).padStart(2, '0');
        const shortSlot =
          PRE_LAWSUIT_SLOTS.find((s) => s.id === resolvedSlot)?.shortLabel || 'Doc';
        const standardName = `${seq} - ${sanitizeSegment(shortSlot)} - ${cleanOpp}${ext}`;

        let driveMeta: Partial<PreLawsuitAttachment> = { storageProvider: 'local' };
        if (driveConnected && authToken) {
          try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('scope', 'client_folder');
            fd.append('folderName', folder.client_name);
            fd.append('subFolderName', subFolderName);
            fd.append('standardFileName', standardName);

            const res = await fetch('/api/connectors/google/drive/upload', {
              method: 'POST',
              headers: { Authorization: `Bearer ${authToken}` },
              body: fd,
            });
            const json = await res.json();
            if (res.ok && json?.success && json.webViewLink) {
              driveMeta = {
                driveFileId: json.fileId,
                driveWebViewLink: json.webViewLink,
                driveFolderUrl: json.folderUrl,
                storageProvider: 'google_drive',
              };
              if (json.folderUrl) folderUrlFound = json.folderUrl;
              driveCount++;
            }
          } catch {
            // fallback local sem perder anexo
          }
        }

        added.push({
          id: attId,
          slot: resolvedSlot,
          originalName: file.name,
          standardName,
          sizeKb: Math.max(1, Math.round(file.size / 1024)),
          uploadedAt: new Date().toISOString(),
          ...driveMeta,
        });
      }

      await updateCaseItem(caseItem.id, (cur) => {
        const nextAttachments = [...cur.attachments, ...added];
        const essentialSlots = PRE_LAWSUIT_SLOTS.filter((s) => s.essential).map((s) => s.id);
        const allEssentialPresent = essentialSlots.every((slotId) =>
          nextAttachments.some((a) => a.slot === slotId)
        );
        return {
          ...cur,
          driveFolderUrl: folderUrlFound || cur.driveFolderUrl || null,
          status:
            cur.status === 'DISTRIBUIDO'
              ? 'DISTRIBUIDO'
              : allEssentialPresent
                ? 'PRONTO_PROTOCOLO'
                : 'A_DISTRIBUIR',
          attachments: nextAttachments,
        };
      });

      setFeedback(
        driveCount > 0
          ? `${driveCount} arquivo(s) enviado(s) para o Google Drive em "${folder.client_name} / ${subFolderName}"!`
          : `${added.length} arquivo(s) anexado(s) à pasta de ${data.opposingPartyName}.`
      );
    } finally {
      setUploadingCaseId(null);
    }
  };

  const handleOpenAttachment = (att: PreLawsuitAttachment) => {
    if (att.driveWebViewLink) {
      window.open(att.driveWebViewLink, '_blank', 'noopener,noreferrer');
      return;
    }
    const blob = localBlobsRef.current.get(att.id);
    if (!blob) {
      alert('Este anexo não foi salvo no Google Drive. Anexe novamente para abrir pelo Drive.');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = att.standardName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRemoveAttachment = async (caseId: string, attId: string) => {
    if (!confirm('Remover este anexo da pasta a distribuir?')) return;
    localBlobsRef.current.delete(attId);
    await updateCaseItem(caseId, (cur) => ({
      ...cur,
      attachments: cur.attachments.filter((a) => a.id !== attId),
    }));
  };

  const handleChangeAttachmentSlot = async (
    caseId: string,
    attId: string,
    nextSlot: PreLawsuitDocSlot
  ) => {
    await updateCaseItem(caseId, (cur) => ({
      ...cur,
      attachments: cur.attachments.map((a) => (a.id === attId ? { ...a, slot: nextSlot } : a)),
    }));
  };

  const handleDeleteCase = async (caseId: string, name: string) => {
    if (!folder) return;
    if (!confirm(`Excluir a pasta a distribuir de "${name}"?`)) return;
    const nextFiles = (folder.files || []).filter((f) => f.id !== caseId);
    await onPersistFolder({ ...folder, files: nextFiles });
    if (expandedCaseId === caseId) setExpandedCaseId(null);
  };

  const openDistributePanel = (item: FolderFileItem & { preLawsuitData: PreLawsuitCaseData }) => {
    const d = item.preLawsuitData;
    setDistributingCaseId(item.id);
    setDistCnj('');
    setDistCourt('');
    setDistComarca('TJSP');
    setDistClass(
      d.actionType.toLowerCase().includes('execu')
        ? 'EXECUÇÃO DE TÍTULO EXTRAJUDICIAL'
        : d.actionType.toUpperCase()
    );
    setDistValue(d.estimatedValue || '');
    setDistDate(new Date().toISOString().slice(0, 10));
    setDistActiveParties(clientName);
    setDistPassiveParties(d.opposingPartyName);
  };

  const handleExtractPrintForDistribution = async (file: File | Blob) => {
    setExtractingPrint(true);
    try {
      const fd = new FormData();
      const uploadFile =
        file instanceof File
          ? file
          : new File([file], 'print-eproc.png', { type: file.type || 'image/png' });
      fd.append('image', uploadFile);

      const res = await fetch('/api/lawsuits/extract-from-screenshot', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        alert(json?.error || 'Não foi possível ler os dados deste print do eproc.');
        return;
      }
      const d = json.data;
      if (d.process_number) setDistCnj(d.process_number);
      if (d.court) setDistCourt(d.court);
      if (d.comarca) setDistComarca(d.comarca);
      if (d.lawsuit_class) setDistClass(d.lawsuit_class);
      if (d.value_of_cause) setDistValue(d.value_of_cause);
      if (d.distribution_date) setDistDate(d.distribution_date);
      if (d.active_parties) setDistActiveParties(d.active_parties);
      if (d.passive_parties) setDistPassiveParties(d.passive_parties);
    } finally {
      setExtractingPrint(false);
    }
  };

  const handlePastePrintForDistribution = async () => {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
        alert('Use o botão "Escolher print" ou tire o print com Win + Shift + S e cole o arquivo.');
        return;
      }
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const imgType = it.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await it.getType(imgType);
          await handleExtractPrintForDistribution(blob);
          return;
        }
      }
      alert('Nenhuma imagem na área de transferência. Tire o print do eproc (Win + Shift + S) e clique novamente.');
    } catch {
      alert('O navegador bloqueou a leitura automática do botão. Use "Escolher imagem do print" logo ao lado.');
    }
  };

  const handleConfirmDistribution = async (
    item: FolderFileItem & { preLawsuitData: PreLawsuitCaseData }
  ) => {
    if (!distCnj.trim() || !distCourt.trim()) {
      alert('Informe pelo menos o Número CNJ (eproc) e a Vara/Tribunal (ou cole um print do eproc).');
      return;
    }

    setSavingDistribution(true);
    try {
      let createdLawsuitId = `ls-${Date.now()}`;
      let createdLawsuit: ProcessoAtivo = {
        id: createdLawsuitId,
        process_number: distCnj.trim(),
        court: distCourt.trim(),
        comarca: distComarca.trim() || 'TJSP',
        lawsuit_class: distClass.trim() || 'EXECUÇÃO DE TÍTULO EXTRAJUDICIAL',
        status: 'Ativo',
        client_id: clientId || '',
        client_name: clientName,
        value_of_cause: distValue.trim() || null,
        distribution_date: distDate || null,
        active_parties: distActiveParties.trim() || clientName,
        passive_parties: distPassiveParties.trim() || item.preLawsuitData.opposingPartyName,
      };

      if (isSupabaseConfigured && clientId) {
        const { data: inserted, error } = await supabase
          .from('lawsuits')
          .insert([
            {
              process_number: createdLawsuit.process_number,
              court: createdLawsuit.court,
              comarca: createdLawsuit.comarca,
              lawsuit_class: createdLawsuit.lawsuit_class,
              status: 'Ativo',
              client_id: clientId,
              value_of_cause: createdLawsuit.value_of_cause,
              distribution_date: createdLawsuit.distribution_date,
              active_parties: createdLawsuit.active_parties,
              passive_parties: createdLawsuit.passive_parties,
            },
          ])
          .select('id')
          .single();

        if (error) {
          alert('Erro ao criar processo ativo no banco: ' + error.message);
          return;
        }
        if (inserted?.id) {
          createdLawsuitId = String(inserted.id);
          createdLawsuit = { ...createdLawsuit, id: createdLawsuitId };
        }
      }

      // Espelha todos os anexos dessa pasta pré-processual no GED do novo Processo Ativo!
      const migratedGedDocs: FolderFileItem[] = item.preLawsuitData.attachments.map((att, idx) => ({
        id: `ged-mig-${Date.now()}-${idx}`,
        originalName: att.originalName,
        standardName: att.standardName,
        sizeKb: att.sizeKb,
        checklistItemId: null,
        uploadedAt: att.uploadedAt,
        kind: 'document',
        driveFileId: att.driveFileId,
        driveWebViewLink: att.driveWebViewLink,
        driveFolderUrl: att.driveFolderUrl,
        storageProvider: att.storageProvider,
        lawsuitId: createdLawsuitId,
        lawsuitNumber: createdLawsuit.process_number,
        docTag: getSlotLabel(att.slot),
      }));

      await updateCaseItem(
        item.id,
        (cur) => ({
          ...cur,
          status: 'DISTRIBUIDO',
          distributedLawsuitId: createdLawsuitId,
          distributedProcessNumber: createdLawsuit.process_number,
          distributedAt: new Date().toISOString(),
        }),
        migratedGedDocs
      );

      onLawsuitDistributed?.(createdLawsuit);
      setDistributingCaseId(null);
      setFeedback(
        `Processo ${createdLawsuit.process_number} cadastrado em Processos Ativos com todos os ${migratedGedDocs.length} anexo(s) já vinculados no GED do processo!`
      );
    } finally {
      setSavingDistribution(false);
    }
  };

  return (
    <div className="p-4 sm:p-5 space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <FolderPlus className="h-4 w-4 text-[#b8975a]" />
              <span>Processos a Distribuir — Pastas de Pré-Protocolo</span>
            </h3>
            {driveConnected ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                <HardDrive className="h-3 w-3" />
                Google Drive ativo
              </span>
            ) : (
              <Link
                href="/dashboard/advogado/configuracoes?tab=conectores"
                className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/35"
              >
                <HardDrive className="h-3 w-3" />
                Conectar Google Drive
              </Link>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Armazene os dossiês recebidos por e-mail (Ata/Sentença, Contrato de Honorários, Procuração, Inicial de Origem e Conversas WhatsApp) organizados por executado. Quando distribuir no eproc, importe o print em 1 clique!
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={async () => {
              const target = folder || (await onEnsureFolder());
              openEmailSync({ clientName, folder: target });
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/45 text-xs font-bold shadow-sm cursor-pointer shrink-0 transition-all"
          >
            <Mail className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Sincronizar E-mails</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNewForm((prev) => !prev)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold shadow-sm cursor-pointer shrink-0"
          >
            {showNewForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            <span>{showNewForm ? 'Fechar formulário' : 'Nova Pasta a Distribuir'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg px-3.5 py-2.5 text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Formulário: Nova Pasta a Distribuir */}
      {showNewForm && (
        <form
          onSubmit={handleCreateCase}
          className="rounded-2xl bg-amber-50/60 dark:bg-amber-950/15 border border-[#b8975a]/40 p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
            <Sparkles className="h-4 w-4 text-[#b8975a]" />
            <span>Nova Pasta de Processo a Distribuir — {clientName}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Nome do Executado / Parte Contrária *
              </label>
              <input
                type="text"
                required
                value={newOpposingName}
                onChange={(e) => setNewOpposingName(e.target.value)}
                placeholder="Ex: GILSON DOS SANTOS ROCHA"
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Tipo de Ação
              </label>
              <select
                value={newActionType}
                onChange={(e) => setNewActionType(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              >
                {ACTION_TYPE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                CPF / CNPJ Executado
              </label>
              <input
                type="text"
                value={newOpposingCpf}
                onChange={(e) => setNewOpposingCpf(e.target.value)}
                placeholder="000.000.000-00"
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-5">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Nº Processo de Origem (TRT / TJ — opc.)
              </label>
              <input
                type="text"
                value={newOriginProc}
                onChange={(e) => setNewOriginProc(e.target.value)}
                placeholder="Ex: 0011275-32.2026.5.03.0096"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Valor Estimado / Execução (opc.)
              </label>
              <input
                type="text"
                value={newEstimatedVal}
                onChange={(e) => setNewEstimatedVal(e.target.value)}
                placeholder="Ex: R$ 8.965,43"
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Multa Contratual
              </label>
              <input
                type="text"
                value={newFinePct}
                onChange={(e) => setNewFinePct(e.target.value)}
                placeholder="Ex: 15%"
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-12">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Qualificação Completa do Executado (cole direto do e-mail)
              </label>
              <textarea
                rows={2}
                value={newQualification}
                onChange={(e) => setNewQualification(e.target.value)}
                placeholder="Ex: GILSON DOS SANTOS ROCHA, brasileiro, solteiro, trabalhador rural, inscrito no CPF nº 182.469.966-22, nascido em 15/05/2002, residente e domiciliado à Rua Barriguda, nº 07..."
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-12">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Resumo / Notas do E-mail do Cliente (opc.)
              </label>
              <textarea
                rows={2}
                value={newEmailNotes}
                onChange={(e) => setNewEmailNotes(e.target.value)}
                placeholder="Ex: Cliente não compareceu na audiência de 02/12/2026 no TRT3 (Unaí), arquivado art. 844 CLT, notificado em 04/12/2026 sem justificativa..."
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={creatingCase}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>{creatingCase ? 'Criando...' : 'Criar Pasta a Distribuir'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Filtro rápido */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-bold">
          {(
            [
              { id: 'pending', label: `Pendentes (${pendingCount})` },
              { id: 'distributed', label: `Distribuídos (${distributedCount})` },
              { id: 'all', label: `Todos (${preLawsuitItems.length})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-[#b8975a] text-[#111111]'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <span className="text-[11px] text-slate-400">
          Dossiês prontos para futura geração automática de Inicial + Cálculo com IA
        </span>
      </div>

      {/* Lista de Pastas a Distribuir */}
      {filteredCases.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
          <FolderPlus className="h-8 w-8 text-slate-300 dark:text-slate-700 mx-auto" />
          <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
            {statusFilter === 'distributed'
              ? 'Nenhuma pasta marcada como distribuída ainda.'
              : `Nenhuma pasta a distribuir cadastrada para ${clientName}.`}
          </p>
          <p className="text-[11px] text-slate-400 max-w-md mx-auto">
            Clique em <strong>Nova Pasta a Distribuir</strong> para criar uma pasta por executado (ex.: <em>GILSON DOS SANTOS ROCHA</em>) e guardar os 5 PDFs recebidos por e-mail organizados no seu Google Drive.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredCases.map((item) => {
            const d = item.preLawsuitData;
            const isExpanded = expandedCaseId === item.id;
            const isDistributing = distributingCaseId === item.id;
            const essentialSlots = PRE_LAWSUIT_SLOTS.filter((s) => s.essential);
            const filledEssentials = essentialSlots.filter((s) =>
              d.attachments.some((a) => a.slot === s.id)
            ).length;
            const isDistributed = d.status === 'DISTRIBUIDO';

            const draft = editDrafts[item.id] || {
              opposingPartyCpfCnpj: d.opposingPartyCpfCnpj || '',
              originProcessNumber: d.originProcessNumber || '',
              estimatedValue: d.estimatedValue || '',
              opposingPartyQualification: d.opposingPartyQualification || '',
              emailNotes: d.emailNotes || '',
            };

            return (
              <div
                key={item.id}
                className={`rounded-xl border overflow-hidden transition-all ${
                  isDistributed
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/15 border-emerald-200 dark:border-emerald-900/50'
                    : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Topo da Pasta */}
                <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div
                    onClick={() => setExpandedCaseId((prev) => (prev === item.id ? null : item.id))}
                    className="space-y-1.5 min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {d.opposingPartyName}
                      </span>
                      <button
                        type="button"
                        title="Renomear pasta do executado"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const nextName = window.prompt(
                            'Novo nome do Executado para esta pasta:',
                            d.opposingPartyName
                          );
                          if (!nextName || !nextName.trim()) return;
                          const cleanName = nextName.trim().toUpperCase();
                          await updateCaseItem(item.id, (cur) => ({
                            ...cur,
                            opposingPartyName: cleanName,
                          }));
                          setFeedback(`Pasta renomeada para "${cleanName}".`);
                        }}
                        className="p-1 rounded-md text-slate-400 hover:text-[#b8975a] hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          isDistributed
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                            : filledEssentials === essentialSlots.length
                              ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {isDistributed
                          ? `Distribuído · ${d.distributedProcessNumber || ''}`
                          : filledEssentials === essentialSlots.length
                            ? 'Pronto p/ Protocolo (5/5)'
                            : `A Distribuir (${filledEssentials}/${essentialSlots.length} docs)`}
                      </span>
                      {d.estimatedValue && (
                        <span className="text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-md bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                          {d.estimatedValue}
                          {d.finePercent ? ` (${d.finePercent})` : ''}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      <strong>{d.actionType}</strong>
                      {d.originProcessNumber ? ` • Origem: ${d.originProcessNumber}` : ''}
                      {d.opposingPartyCpfCnpj ? ` • Doc: ${d.opposingPartyCpfCnpj}` : ''}
                    </p>

                    {/* Mini checklist visual dos 5 documentos essenciais */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {essentialSlots.map((slot) => {
                        const has = d.attachments.some((a) => a.slot === slot.id);
                        return (
                          <span
                            key={slot.id}
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
                              has
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-400 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {has ? '✓ ' : '○ '}
                            {slot.shortLabel}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Ações do card */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {d.driveFolderUrl && (
                      <a
                        href={d.driveFolderUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-blue-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 text-[11px] font-bold"
                      >
                        <HardDrive className="h-3.5 w-3.5" />
                        <span>Drive</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}

                    {!isDistributed && (
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedCaseId(item.id);
                          openDistributePanel(item);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 text-[11px] font-bold cursor-pointer"
                      >
                        <Send className="h-3 w-3" />
                        <span>Distribuir (eproc)</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCaseId((prev) => (prev === item.id ? null : item.id))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                    >
                      <span>{isExpanded ? 'Recolher' : `Pasta (${d.attachments.length})`}</span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDeleteCase(item.id, d.opposingPartyName)}
                      title="Excluir pasta"
                      className="p-1.5 rounded-lg hover:bg-red-500/10 text-slate-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Conteúdo Expandido da Pasta */}
                {isExpanded && (
                  <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141414] space-y-4">
                    {/* Painel inline: Converter em Processo Ativo (Importar Print eproc) */}
                    {isDistributing && !isDistributed && (
                      <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border-2 border-[#b8975a]/50 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                            <Scale className="h-4 w-4 text-[#b8975a]" />
                            <span>
                              Importar Processo Distribuído no eproc TJSP → Mover para Processos Ativos
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setDistributingCaseId(null)}
                            className="text-xs font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={extractingPrint}
                            onClick={handlePastePrintForDistribution}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {extractingPrint ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Camera className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {extractingPrint
                                ? 'Lendo print do eproc com IA...'
                                : 'Colar Print do eproc (IA)'}
                            </span>
                          </button>

                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-[11px] font-bold cursor-pointer">
                            <Upload className="h-3.5 w-3.5" />
                            <span>Escolher imagem do print</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) void handleExtractPrintForDistribution(f);
                              }}
                            />
                          </label>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                          <div className="md:col-span-4">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Nº CNJ (eproc) *
                            </label>
                            <input
                              type="text"
                              value={distCnj}
                              onChange={(e) => setDistCnj(e.target.value)}
                              placeholder="4000000-00.2026.8.26.0000"
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                          <div className="md:col-span-5">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Tribunal / Vara *
                            </label>
                            <input
                              type="text"
                              value={distCourt}
                              onChange={(e) => setDistCourt(e.target.value)}
                              placeholder="Ex: 2ª Vara do Juizado Especial Cível..."
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                          <div className="md:col-span-3">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Comarca / UF
                            </label>
                            <input
                              type="text"
                              value={distComarca}
                              onChange={(e) => setDistComarca(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                          <div className="md:col-span-5">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Classe Processual
                            </label>
                            <input
                              type="text"
                              value={distClass}
                              onChange={(e) => setDistClass(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                          <div className="md:col-span-3">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Valor da Causa
                            </label>
                            <input
                              type="text"
                              value={distValue}
                              onChange={(e) => setDistValue(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                          <div className="md:col-span-4">
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Data de Distribuição
                            </label>
                            <input
                              type="date"
                              value={distDate}
                              onChange={(e) => setDistDate(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-slate-600 dark:text-slate-300">
                            Os <strong>{d.attachments.length} anexo(s)</strong> desta pasta serão migrados automaticamente para o <strong>GED do novo Processo Ativo</strong>!
                          </span>
                          <button
                            type="button"
                            disabled={savingDistribution}
                            onClick={() => void handleConfirmDistribution(item)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              {savingDistribution
                                ? 'Cadastrando...'
                                : 'Confirmar Distribuição e Criar Processo'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Dados & Qualificação colada do e-mail */}
                    <div className="rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Dados do Executado &amp; Notas do E-mail
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateCaseItem(item.id, (cur) => ({
                              ...cur,
                              opposingPartyCpfCnpj: draft.opposingPartyCpfCnpj.trim() || null,
                              originProcessNumber: draft.originProcessNumber.trim() || null,
                              estimatedValue: draft.estimatedValue.trim() || null,
                              opposingPartyQualification:
                                draft.opposingPartyQualification.trim() || null,
                              emailNotes: draft.emailNotes.trim() || null,
                            }));
                            setFeedback(`Dados da pasta "${d.opposingPartyName}" salvos!`);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-[11px] font-bold cursor-pointer"
                        >
                          <Save className="h-3 w-3" />
                          <span>Salvar Dados</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={draft.opposingPartyCpfCnpj}
                          onChange={(e) =>
                            setEditDrafts((prev) => ({
                              ...prev,
                              [item.id]: { ...draft, opposingPartyCpfCnpj: e.target.value },
                            }))
                          }
                          placeholder="CPF / CNPJ do Executado"
                          className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                        <input
                          type="text"
                          value={draft.originProcessNumber}
                          onChange={(e) =>
                            setEditDrafts((prev) => ({
                              ...prev,
                              [item.id]: { ...draft, originProcessNumber: e.target.value },
                            }))
                          }
                          placeholder="Nº Processo Origem (TRT/TJ)"
                          className="px-2.5 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                        <input
                          type="text"
                          value={draft.estimatedValue}
                          onChange={(e) =>
                            setEditDrafts((prev) => ({
                              ...prev,
                              [item.id]: { ...draft, estimatedValue: e.target.value },
                            }))
                          }
                          placeholder="Valor Estimado (ex: R$ 8.965,43)"
                          className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                        />
                      </div>

                      <textarea
                        rows={2}
                        value={draft.opposingPartyQualification}
                        onChange={(e) =>
                          setEditDrafts((prev) => ({
                            ...prev,
                            [item.id]: { ...draft, opposingPartyQualification: e.target.value },
                          }))
                        }
                        placeholder="Qualificação completa do executado (nome, estado civil, profissão, CPF, nascimento, endereço completo)..."
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                      />

                      <textarea
                        rows={2}
                        value={draft.emailNotes}
                        onChange={(e) =>
                          setEditDrafts((prev) => ({
                            ...prev,
                            [item.id]: { ...draft, emailNotes: e.target.value },
                          }))
                        }
                        placeholder="Resumo do e-mail / fatos do arquivamento / observações para a inicial..."
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                      />
                    </div>

                    {/* Área de Upload dos 5 Documentos do E-mail (Google Drive automático) */}
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverCaseId(item.id);
                      }}
                      onDragLeave={() => setDragOverCaseId(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverCaseId(null);
                        const dropped = e.dataTransfer.files
                          ? Array.from(e.dataTransfer.files)
                          : [];
                        if (dropped.length > 0) void handleUploadAttachments(item, dropped);
                      }}
                      className={`rounded-xl border-2 border-dashed p-3.5 transition-all space-y-2.5 ${
                        dragOverCaseId === item.id
                          ? 'border-[#b8975a] bg-[#b8975a]/10'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                        <div className="flex-1">
                          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                            Tipo do Documento (ao enviar vários juntos, classificamos automaticamente pelo nome!)
                          </label>
                          <select
                            value={uploadSlotByCase[item.id] || 'ata_sentenca'}
                            onChange={(e) =>
                              setUploadSlotByCase((prev) => ({
                                ...prev,
                                [item.id]: e.target.value as PreLawsuitDocSlot,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                          >
                            {PRE_LAWSUIT_SLOTS.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <button
                            type="button"
                            disabled={uploadingCaseId === item.id}
                            onClick={() => fileInputsRef.current[item.id]?.click()}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            {uploadingCaseId === item.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {uploadingCaseId === item.id ? 'Subindo p/ Drive...' : 'Anexar Arquivos'}
                            </span>
                          </button>
                          <input
                            ref={(el) => {
                              fileInputsRef.current[item.id] = el;
                            }}
                            type="file"
                            multiple
                            className="hidden"
                            onChange={(e) => {
                              const picked = e.target.files ? Array.from(e.target.files) : [];
                              e.target.value = '';
                              if (picked.length > 0) void handleUploadAttachments(item, picked);
                            }}
                          />
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-400">
                        Salva direto no Google Drive em{' '}
                        <strong className="text-slate-600 dark:text-slate-300">
                          {clientName} / A Distribuir - {sanitizeSegment(d.opposingPartyName).slice(0, 48)}
                        </strong>
                        .
                      </p>
                    </div>

                    {/* Lista de anexos desta pasta */}
                    {d.attachments.length > 0 && (
                      <div className="space-y-2">
                        {d.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="p-2.5 rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <FileText className="h-4 w-4 text-[#b8975a] shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[280px]">
                                    {att.standardName}
                                  </span>
                                  {att.driveWebViewLink && (
                                    <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/25">
                                      <HardDrive className="h-2.5 w-2.5" />
                                      Drive
                                    </span>
                                  )}
                                </div>
                                <span className="block text-[10px] text-slate-400 truncate">
                                  Original: {att.originalName} • {att.sizeKb} KB
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <select
                                value={att.slot}
                                onChange={(e) =>
                                  void handleChangeAttachmentSlot(
                                    item.id,
                                    att.id,
                                    e.target.value as PreLawsuitDocSlot
                                  )
                                }
                                className="max-w-[185px] px-2 py-1 text-[10px] font-semibold rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                              >
                                {PRE_LAWSUIT_SLOTS.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.shortLabel}
                                  </option>
                                ))}
                              </select>

                              <button
                                type="button"
                                onClick={() => handleOpenAttachment(att)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                {att.driveWebViewLink ? (
                                  <>
                                    <ExternalLink className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                                    <span>Abrir</span>
                                  </>
                                ) : (
                                  <>
                                    <Download className="h-3 w-3" />
                                    <span>Baixar</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleRemoveAttachment(item.id, att.id)}
                                className="p-1.5 rounded-lg hover:bg-red-500/10 text-slate-400 hover:text-red-500 cursor-pointer"
                                title="Remover anexo"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
