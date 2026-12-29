'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Upload,
  FileText,
  HardDrive,
  ExternalLink,
  Trash2,
  Loader2,
  FolderOpen,
  Sparkles,
  Download,
  CheckCircle2,
  Link2,
  BookOpen,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { normalizeClientName } from '@/lib/unifiedClientDirectory';
import type { ClientFolder, FolderFileItem, ProcessoAtivo } from '@/lib/types';

export const LAWSUIT_DOC_TAGS = [
  'Título Executivo / Contrato',
  'Comprovante / Boleto / Fatura',
  'Procuração / Docs Pessoais',
  'Planilha / Cálculo',
  'Petição / Peça Processual',
  'Sentença / Decisão / Acórdão',
  'Prova / Anexo Geral',
] as const;

const FOLDERS_LOCAL_KEY = 'ts_advbox_client_folders_v1';

function sanitizeSegment(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildProcessSubfolderName(lawsuit: ProcessoAtivo): string {
  const cnj = (lawsuit.process_number || 'Processo').trim();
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

function buildStandardProcessFileName(
  seq: number,
  tag: string,
  lawsuitNumber: string,
  originalName: string
): string {
  const extMatch = originalName.match(/(\.[a-zA-Z0-9]{1,8})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const num = String(seq).padStart(2, '0');
  const cleanTag = sanitizeSegment(tag).slice(0, 32) || 'Documento';
  const shortCnj = (lawsuitNumber || '').replace(/[^0-9-]/g, '').slice(0, 14);
  const baseName = sanitizeSegment(originalName.replace(/\.[^.]+$/, '')).slice(0, 32);
  return `${num} - ${cleanTag}${shortCnj ? ` - ${shortCnj}` : ''}${baseName ? ` - ${baseName}` : ''}${ext}`;
}

interface LawsuitDocumentsPanelProps {
  lawsuit: ProcessoAtivo;
  compact?: boolean;
  onFolderSynced?: (folder: ClientFolder) => void;
}

export default function LawsuitDocumentsPanel({
  lawsuit,
  compact = false,
  onFolderSynced,
}: LawsuitDocumentsPanelProps) {
  const [folder, setFolder] = useState<ClientFolder | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string>(LAWSUIT_DOC_TAGS[0]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [driveConnected, setDriveConnected] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localBlobsRef = useRef<Map<string, File>>(new Map());

  const clientName = (lawsuit.client_name || lawsuit.active_parties || 'Cliente Geral')
    .split(',')[0]
    .trim();
  const targetClientNorm = normalizeClientName(clientName);

  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      try {
        // 1. Verifica status do Google Drive
        const { data: sessData } = await supabase.auth.getSession();
        const token = sessData.session?.access_token;
        if (token) {
          fetch('/api/connectors/status', {
            headers: { Authorization: `Bearer ${token}` },
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
              if (!cancelled && j?.googleDrive) {
                setDriveConnected(
                  Boolean(j.googleDrive.connected && j.googleDrive.autoSyncClientFolders)
                );
              }
            })
            .catch(() => {});
        }

        // 2. Localiza pasta do cliente no Supabase (mesma fonte de Clientes & Pastas)
        if (isSupabaseConfigured) {
          const { data: dbFolders, error } = await supabase
            .from('client_folders')
            .select('*')
            .order('updated_at', { ascending: false });

          if (!error && Array.isArray(dbFolders) && !cancelled) {
            const matched = dbFolders.find(
              (f) => normalizeClientName(String(f.client_name || '')) === targetClientNorm
            );
            setFolder((matched as ClientFolder) || null);
            setLoading(false);
            return;
          }
        }

        // Fallback localStorage
        if (typeof window !== 'undefined' && !cancelled) {
          const raw = localStorage.getItem(FOLDERS_LOCAL_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as ClientFolder[];
            const matched = parsed.find(
              (f) => normalizeClientName(f.client_name || '') === targetClientNorm
            );
            setFolder(matched || null);
          }
        }
      } catch {
        // segue sem travar
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadData();
    return () => {
      cancelled = true;
    };
  }, [lawsuit.id, targetClientNorm]);

  const ensureClientFolder = async (): Promise<ClientFolder> => {
    if (folder) return folder;

    const now = new Date().toISOString();
    const draft: ClientFolder = {
      id: `folder-${Date.now()}`,
      client_name: clientName,
      client_whatsapp: '',
      case_type: lawsuit.lawsuit_class || 'Cível Geral',
      checklist: [
        { id: 'c-1', label: 'RG e CPF (ou Contrato Social)', required: true, checked: false },
        { id: 'c-2', label: 'Procuração assinada', required: true, checked: false },
        { id: 'c-3', label: 'Contrato de honorários assinado', required: true, checked: false },
        { id: 'c-4', label: 'Título / Contrato / Documentos da ação', required: true, checked: false },
      ],
      files: [],
      notes: '',
      created_at: now,
      updated_at: now,
    };

    if (isSupabaseConfigured) {
      const { data: inserted, error } = await supabase
        .from('client_folders')
        .insert([
          {
            client_name: draft.client_name,
            client_whatsapp: draft.client_whatsapp,
            case_type: draft.case_type,
            checklist: draft.checklist,
            files: draft.files,
            notes: draft.notes,
          },
        ])
        .select('*')
        .single();

      if (!error && inserted) {
        const created = inserted as ClientFolder;
        setFolder(created);
        onFolderSynced?.(created);
        return created;
      }
    }

    setFolder(draft);
    onFolderSynced?.(draft);
    return draft;
  };

  const persistFolderFiles = async (baseFolder: ClientFolder, nextFiles: FolderFileItem[]) => {
    const updated: ClientFolder = {
      ...baseFolder,
      files: nextFiles,
      updated_at: new Date().toISOString(),
    };
    setFolder(updated);
    onFolderSynced?.(updated);

    if (isSupabaseConfigured && !updated.id.startsWith('folder-')) {
      const { error } = await supabase
        .from('client_folders')
        .update({
          files: updated.files,
          updated_at: updated.updated_at,
        })
        .eq('id', updated.id);

      if (error) {
        console.error('Erro ao salvar anexos do processo em client_folders:', error);
      }
    } else if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(FOLDERS_LOCAL_KEY);
        const list = raw ? (JSON.parse(raw) as ClientFolder[]) : [];
        const exists = list.some((f) => f.id === updated.id);
        const nextList = exists
          ? list.map((f) => (f.id === updated.id ? updated : f))
          : [updated, ...list];
        localStorage.setItem(FOLDERS_LOCAL_KEY, JSON.stringify(nextList));
      } catch {
        // ignora
      }
    }
  };

  const handleUploadFiles = async (incomingList: FileList | File[] | null) => {
    const incoming = incomingList ? Array.from(incomingList) : [];
    if (incoming.length === 0) return;

    setUploading(true);
    setStatusFeedback(null);

    try {
      const targetFolder = await ensureClientFolder();
      const existingFiles = Array.isArray(targetFolder.files) ? targetFolder.files : [];
      const currentProcCount = existingFiles.filter(
        (f) =>
          f.kind !== 'clt_calculation' &&
          (f.lawsuitId === lawsuit.id || f.lawsuitNumber === lawsuit.process_number)
      ).length;

      let authToken: string | null = null;
      if (driveConnected) {
        const { data: sess } = await supabase.auth.getSession();
        authToken = sess.session?.access_token || null;
      }

      const subFolderName = buildProcessSubfolderName(lawsuit);
      const added: FolderFileItem[] = [];
      let uploadedDriveCount = 0;

      for (let i = 0; i < incoming.length; i++) {
        const file = incoming[i];
        const fileId = `pdoc-${Date.now()}-${i}`;
        localBlobsRef.current.set(fileId, file);

        const standardName = buildStandardProcessFileName(
          currentProcCount + i + 1,
          selectedTag,
          lawsuit.process_number,
          file.name
        );

        let driveMeta: Partial<FolderFileItem> = { storageProvider: 'local' };
        if (driveConnected && authToken) {
          try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('scope', 'client_folder');
            fd.append('folderName', targetFolder.client_name);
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
              uploadedDriveCount++;
            }
          } catch {
            // fallback local sem perder o anexo
          }
        }

        added.push({
          id: fileId,
          originalName: file.name,
          standardName,
          sizeKb: Math.max(1, Math.round(file.size / 1024)),
          checklistItemId: null,
          uploadedAt: new Date().toISOString(),
          kind: 'document',
          lawsuitId: lawsuit.id,
          lawsuitNumber: lawsuit.process_number,
          docTag: selectedTag,
          ...driveMeta,
        });
      }

      await persistFolderFiles(targetFolder, [...existingFiles, ...added]);

      setStatusFeedback(
        uploadedDriveCount > 0
          ? `${uploadedDriveCount} arquivo(s) enviado(s) para o Google Drive em "${targetFolder.client_name} / ${subFolderName}" e sincronizado(s) com Clientes & Pastas!`
          : `${added.length} arquivo(s) registrado(s) na pasta deste processo.`
      );
    } catch (err: unknown) {
      alert(
        'Erro ao anexar documentos ao processo: ' +
          (err instanceof Error ? err.message : String(err))
      );
    } finally {
      setUploading(false);
    }
  };

  const handleOpenOrDownload = (item: FolderFileItem) => {
    if (item.driveWebViewLink) {
      window.open(item.driveWebViewLink, '_blank', 'noopener,noreferrer');
      return;
    }
    const blob = localBlobsRef.current.get(item.id);
    if (!blob) {
      alert(
        'Este arquivo foi anexado antes da conexão com o Google Drive. Anexe novamente para salvá-lo permanentemente no seu Google Drive.'
      );
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.standardName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleChangeDocTag = async (fileId: string, nextTag: string) => {
    if (!folder) return;
    const nextFiles = (folder.files || []).map((f) =>
      f.id === fileId ? { ...f, docTag: nextTag } : f
    );
    await persistFolderFiles(folder, nextFiles);
  };

  const handleLinkGeneralFileToLawsuit = async (item: FolderFileItem) => {
    if (!folder) return;
    const nextFiles = (folder.files || []).map((f) =>
      f.id === item.id
        ? { ...f, lawsuitId: lawsuit.id, lawsuitNumber: lawsuit.process_number }
        : f
    );
    await persistFolderFiles(folder, nextFiles);
    setStatusFeedback(`"${item.standardName}" vinculado ao processo ${lawsuit.process_number}.`);
  };

  const handleRemoveFile = async (fileId: string) => {
    if (!folder) return;
    if (!confirm('Remover este documento da pasta do processo?')) return;
    localBlobsRef.current.delete(fileId);
    const nextFiles = (folder.files || []).filter((f) => f.id !== fileId);
    await persistFolderFiles(folder, nextFiles);
  };

  const allDocs = useMemo(
    () => (folder?.files || []).filter((f) => !f.kind || f.kind === 'document'),
    [folder]
  );

  const processFiles = useMemo(
    () =>
      allDocs.filter(
        (f) => f.lawsuitId === lawsuit.id || f.lawsuitNumber === lawsuit.process_number
      ),
    [allDocs, lawsuit.id, lawsuit.process_number]
  );

  const generalClientFiles = useMemo(
    () => allDocs.filter((f) => !f.lawsuitId && !f.lawsuitNumber),
    [allDocs]
  );

  const processDriveFolderUrl = useMemo(
    () => processFiles.find((f) => f.driveFolderUrl)?.driveFolderUrl || null,
    [processFiles]
  );

  if (loading) {
    return (
      <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin text-[#b8975a]" />
        <span className="text-xs font-medium">Carregando GED do processo...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Cabeçalho interligado GED + Google Drive */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <FolderOpen className="h-4 w-4 text-[#b8975a]" />
            <span>GED do Processo</span>
          </span>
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

        <div className="flex items-center gap-1.5">
          {processDriveFolderUrl && (
            <a
              href={processDriveFolderUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/25"
            >
              <HardDrive className="h-3 w-3" />
              <span>Pasta no Drive</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          <Link
            href="/dashboard/advogado/ged"
            className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
          >
            <BookOpen className="h-3 w-3 text-[#b8975a]" />
            <span>Modelos GED</span>
          </Link>
        </div>
      </div>

      {/* Área de Upload (Categoria + Clique + Arrastar e Soltar) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          const dropped = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
          if (dropped.length > 0) void handleUploadFiles(dropped);
        }}
        className={`rounded-xl border-2 border-dashed p-3.5 transition-all space-y-2.5 ${
          isDragOver
            ? 'border-[#b8975a] bg-[#b8975a]/10'
            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex-1">
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
              Tipo / Categoria do Documento (para organização e leitura IA)
            </label>
            <select
              value={selectedTag}
              onChange={(e) => setSelectedTag(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
            >
              {LAWSUIT_DOC_TAGS.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:pt-4">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>{uploading ? 'Enviando...' : 'Anexar Documentos'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files ? Array.from(e.target.files) : [];
                e.target.value = '';
                if (picked.length > 0) void handleUploadFiles(picked);
              }}
            />
          </div>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Arraste PDFs, contratos, boletos, procurações ou planilhas aqui — salvamos direto na subpasta{' '}
          <strong className="text-slate-700 dark:text-slate-200">
            {clientName} / {buildProcessSubfolderName(lawsuit)}
          </strong>{' '}
          no seu Google Drive e espelhamos em <strong>Clientes &amp; Pastas</strong>.
        </p>
      </div>

      {statusFeedback && (
        <div className="rounded-lg px-3 py-2 text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span>{statusFeedback}</span>
        </div>
      )}

      {/* Lista 1: Documentos vinculados a ESTE processo */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h6 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Documentos deste Processo ({processFiles.length})
          </h6>
          {processFiles.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#8c6b39] dark:text-[#e2c690]">
              <Sparkles className="h-3 w-3" />
              Prontos para leitura IA
            </span>
          )}
        </div>

        {processFiles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-5 text-center text-xs text-slate-400">
            Nenhum documento anexado especificamente a este processo ainda. Envie acima o contrato, título executivo, comprovantes ou procuração.
          </div>
        ) : (
          <div className="space-y-2">
            {processFiles.map((item) => (
              <div
                key={item.id}
                className={`p-3 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex ${
                  compact ? 'flex-col sm:flex-row sm:items-center' : 'flex-col gap-2'
                } justify-between gap-2`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <FileText className="h-4 w-4 text-[#b8975a] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[260px]" title={item.standardName}>
                        {item.standardName}
                      </span>
                      {item.driveWebViewLink && (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/25">
                          <HardDrive className="h-2.5 w-2.5" />
                          Drive
                        </span>
                      )}
                    </div>
                    <span className="block text-[10px] text-slate-400 truncate mt-0.5">
                      Original: {item.originalName} • {item.sizeKb} KB
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <select
                    value={item.docTag || LAWSUIT_DOC_TAGS[6]}
                    onChange={(e) => void handleChangeDocTag(item.id, e.target.value)}
                    className="max-w-[165px] px-2 py-1 text-[10px] font-semibold rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  >
                    {LAWSUIT_DOC_TAGS.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleOpenOrDownload(item)}
                    title={item.driveWebViewLink ? 'Abrir no Google Drive' : 'Baixar arquivo'}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {item.driveWebViewLink ? (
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
                    onClick={() => void handleRemoveFile(item.id)}
                    title="Remover anexo"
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

      {/* Lista 2: Documentos Gerais da Pasta do Cliente (reutilizáveis em todos os processos) */}
      {generalClientFiles.length > 0 && (
        <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <h6 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Documentos Gerais do Cliente ({generalClientFiles.length})
            </h6>
            <span className="text-[10px] text-slate-400">Reaproveitados automaticamente</span>
          </div>
          <div className="space-y-1.5">
            {generalClientFiles.map((item) => (
              <div
                key={item.id}
                className="px-3 py-2 rounded-lg bg-slate-50/80 dark:bg-slate-900/40 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                    {item.standardName}
                  </span>
                  {item.driveWebViewLink && (
                    <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400">
                      Drive
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleLinkGeneralFileToLawsuit(item)}
                    title="Vincular diretamente a este processo"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold bg-[#b8975a]/15 hover:bg-[#b8975a]/25 text-[#8c6b39] dark:text-[#e2c690] cursor-pointer"
                  >
                    <Link2 className="h-3 w-3" />
                    <span>Vincular</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenOrDownload(item)}
                    className="p-1 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                    title="Abrir documento"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Rodapé pronto para Automação de Petição + Cálculo com IA */}
      <div className="rounded-xl bg-gradient-to-r from-slate-900 to-slate-800 text-white p-3.5 border border-[#b8975a]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#e2c690]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Base pronta para Petição + Cálculo Automático com IA</span>
          </div>
          <p className="text-[11px] text-slate-300 leading-relaxed">
            Todos os anexos deste processo ({processFiles.length}) e documentos cadastrais de{' '}
            <strong>{clientName}</strong> ({generalClientFiles.length}) ficam indexados no Google Drive prontos para gerar peças de execução e cálculos.
          </p>
        </div>
        <Link
          href="/dashboard/advogado/pastas"
          className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-[11px] font-bold"
        >
          <span>Pasta 360º</span>
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>
    </div>
  );
}
