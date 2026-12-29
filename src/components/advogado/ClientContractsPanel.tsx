'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Upload,
  FileSignature,
  FileText,
  HardDrive,
  ExternalLink,
  Trash2,
  Loader2,
  Download,
  Calendar,
  Plus,
  CheckCircle2,
  Clock,
  RotateCcw,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { parseLocalDate } from '@/lib/businessDays';
import type { ClientFolder, FolderFileItem } from '@/lib/types';

export const CONTRACT_DOC_CATEGORIES = [
  'Contrato de Prestação de Serviços',
  'Contrato de Assessoria / Mensalidade',
  'Termo Aditivo / Renovação',
  'Notificação Extrajudicial',
  'Parecer / Consulta Jurídica',
  'Distrato / Acordo Extrajudicial',
  'Contrato Comercial / Parceiros',
  'Outros Atendimentos',
] as const;

function sanitizeSegment(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDateBr(iso?: string | null): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function getDaysUntil(iso?: string | null): number | null {
  if (!iso) return null;
  const d = parseLocalDate(iso);
  if (!d) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
}

interface ClientContractsPanelProps {
  clientName: string;
  folder: ClientFolder | null;
  driveConnected: boolean;
  onEnsureFolder: () => Promise<ClientFolder | null>;
  onPersistFolder: (updated: ClientFolder) => Promise<void>;
}

export default function ClientContractsPanel({
  clientName,
  folder,
  driveConnected,
  onEnsureFolder,
  onPersistFolder,
}: ClientContractsPanelProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>(CONTRACT_DOC_CATEGORIES[0]);
  const [docDueDate, setDocDueDate] = useState('');
  const [docNotes, setDocNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Novo prazo de contrato / atendimento
  const [deadlineTitle, setDeadlineTitle] = useState('');
  const [deadlineDate, setDeadlineDate] = useState('');
  const [deadlineNotes, setDeadlineNotes] = useState('');
  const [syncWithMainAgenda, setSyncWithMainAgenda] = useState(true);
  const [savingDeadline, setSavingDeadline] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localBlobsRef = useRef<Map<string, File>>(new Map());

  const contractDocs = useMemo(
    () => (folder?.files || []).filter((f) => f.kind === 'contract_advisory'),
    [folder]
  );

  const contractDeadlines = useMemo(
    () =>
      (folder?.files || [])
        .filter((f) => f.kind === 'contract_deadline')
        .sort((a, b) => {
          const aDone = a.contractStatus === 'CONCLUIDO' ? 1 : 0;
          const bDone = b.contractStatus === 'CONCLUIDO' ? 1 : 0;
          if (aDone !== bDone) return aDone - bDone;
          return (a.contractDueDate || '9999-12-31').localeCompare(
            b.contractDueDate || '9999-12-31'
          );
        }),
    [folder]
  );

  const contractsDriveFolderUrl = useMemo(
    () => contractDocs.find((f) => f.driveFolderUrl)?.driveFolderUrl || null,
    [contractDocs]
  );

  const handleUploadContractFiles = async (incomingList: FileList | File[] | null) => {
    const incoming = incomingList ? Array.from(incomingList) : [];
    if (incoming.length === 0) return;

    setUploading(true);
    setFeedback(null);

    try {
      const targetFolder = folder || (await onEnsureFolder());
      if (!targetFolder) return;

      const existingFiles = Array.isArray(targetFolder.files) ? targetFolder.files : [];
      const existingCount = existingFiles.filter((f) => f.kind === 'contract_advisory').length;

      let authToken: string | null = null;
      if (driveConnected) {
        const { data: sess } = await supabase.auth.getSession();
        authToken = sess.session?.access_token || null;
      }

      const added: FolderFileItem[] = [];
      let driveCount = 0;

      for (let i = 0; i < incoming.length; i++) {
        const file = incoming[i];
        const fileId = `ctr-${Date.now()}-${i}`;
        localBlobsRef.current.set(fileId, file);

        const extMatch = file.name.match(/(\.[a-zA-Z0-9]{1,8})$/);
        const ext = extMatch ? extMatch[1].toLowerCase() : '';
        const seq = String(existingCount + i + 1).padStart(2, '0');
        const cleanCat = sanitizeSegment(selectedCategory).slice(0, 34);
        const cleanBase = sanitizeSegment(file.name.replace(/\.[^.]+$/, '')).slice(0, 34);
        const standardName = `${seq} - ${cleanCat}${cleanBase ? ` - ${cleanBase}` : ''}${ext}`;

        let driveMeta: Partial<FolderFileItem> = { storageProvider: 'local' };
        if (driveConnected && authToken) {
          try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('scope', 'client_folder');
            fd.append('folderName', targetFolder.client_name);
            fd.append('subFolderName', 'Contratos e Atendimentos');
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
              driveCount++;
            }
          } catch {
            // fallback local sem perder o registro
          }
        }

        added.push({
          id: fileId,
          originalName: file.name,
          standardName,
          sizeKb: Math.max(1, Math.round(file.size / 1024)),
          checklistItemId: null,
          uploadedAt: new Date().toISOString(),
          kind: 'contract_advisory',
          docTag: selectedCategory,
          contractDueDate: docDueDate || null,
          contractStatus: 'VIGENTE',
          contractNotes: docNotes.trim() || null,
          ...driveMeta,
        });
      }

      await onPersistFolder({
        ...targetFolder,
        files: [...existingFiles, ...added],
      });

      setDocDueDate('');
      setDocNotes('');
      setFeedback(
        driveCount > 0
          ? `${driveCount} contrato/anexo(s) enviado(s) para o Google Drive em "${targetFolder.client_name} / Contratos e Atendimentos"!`
          : `${added.length} contrato/anexo(s) salvo(s) na aba Contratos & Prazos.`
      );
    } catch (err: unknown) {
      alert(
        'Erro ao anexar contrato/documento: ' +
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
        'Este arquivo foi anexado sem Google Drive ativo. Anexe novamente para salvá-lo permanentemente no seu Google Drive.'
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

  const handleChangeDocCategory = async (fileId: string, nextCat: string) => {
    if (!folder) return;
    const nextFiles = (folder.files || []).map((f) =>
      f.id === fileId ? { ...f, docTag: nextCat } : f
    );
    await onPersistFolder({ ...folder, files: nextFiles });
  };

  const handleRemoveItem = async (fileId: string, label: string) => {
    if (!folder) return;
    if (!confirm(`Remover "${label}" de Contratos & Prazos?`)) return;
    localBlobsRef.current.delete(fileId);
    const nextFiles = (folder.files || []).filter((f) => f.id !== fileId);
    await onPersistFolder({ ...folder, files: nextFiles });
  };

  const handleAddContractDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deadlineTitle.trim() || !deadlineDate) return;

    setSavingDeadline(true);
    setFeedback(null);

    try {
      const targetFolder = folder || (await onEnsureFolder());
      if (!targetFolder) return;

      const newDeadline: FolderFileItem = {
        id: `cdl-${Date.now()}`,
        originalName: deadlineTitle.trim(),
        standardName: deadlineTitle.trim(),
        sizeKb: 0,
        checklistItemId: null,
        uploadedAt: new Date().toISOString(),
        kind: 'contract_deadline',
        docTag: 'Prazo Contratual / Consultivo',
        contractDueDate: deadlineDate,
        contractStatus: 'PENDENTE',
        contractNotes: deadlineNotes.trim() || null,
      };

      await onPersistFolder({
        ...targetFolder,
        files: [...(targetFolder.files || []), newDeadline],
      });

      // Opcional: lança também na aba global "Prazos & Audiências"
      if (syncWithMainAgenda && isSupabaseConfigured) {
        try {
          await supabase.from('prazos_fatais').insert([
            {
              processo_numero: `CONTRATO — ${clientName.slice(0, 36)}`,
              titulo: `${clientName.toUpperCase()} — ${deadlineTitle.trim().toUpperCase()}`,
              data_fatal: `${deadlineDate}T18:00:00`,
              prioridade: 'MEDIA',
              status: 'PENDENTE',
              observacoes: deadlineNotes.trim() || 'Prazo contratual / atendimento consultivo',
            },
          ]);
        } catch {
          // não trava se o schema de prazos_fatais recusar algum campo
        }
      }

      setDeadlineTitle('');
      setDeadlineDate('');
      setDeadlineNotes('');
      setFeedback(
        syncWithMainAgenda
          ? 'Prazo contratual cadastrado e sincronizado com Prazos & Audiências!'
          : 'Prazo contratual cadastrado na ficha do cliente!'
      );
    } finally {
      setSavingDeadline(false);
    }
  };

  const handleToggleDeadlineStatus = async (item: FolderFileItem) => {
    if (!folder) return;
    const nextStatus: FolderFileItem['contractStatus'] =
      item.contractStatus === 'CONCLUIDO' ? 'PENDENTE' : 'CONCLUIDO';
    const nextFiles: FolderFileItem[] = (folder.files || []).map((f) =>
      f.id === item.id ? { ...f, contractStatus: nextStatus } : f
    );
    await onPersistFolder({ ...folder, files: nextFiles });
  };

  return (
    <div className="p-4 sm:p-5 space-y-6">
      {/* Banner superior explicativo */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <FileSignature className="h-4 w-4 text-[#b8975a]" />
              <span>Contratos, Atendimentos &amp; Prazos Consultivos</span>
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
            Espaço exclusivo para contratos, aditivos, pareceres, notificações extrajudiciais e prazos que <strong>não são processos judiciais</strong> — separado da Pasta do Cliente.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {contractsDriveFolderUrl && (
            <a
              href={contractsDriveFolderUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-bold px-3 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/25"
            >
              <HardDrive className="h-3.5 w-3.5" />
              <span>Pasta no Drive</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg px-3.5 py-2.5 text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{feedback}</span>
        </div>
      )}

      {/* BLOCO 1: ANEXOS DE CONTRATOS & ATENDIMENTOS */}
      <div className="space-y-3">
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
            if (dropped.length > 0) void handleUploadContractFiles(dropped);
          }}
          className={`rounded-xl border-2 border-dashed p-4 transition-all space-y-3 ${
            isDragOver
              ? 'border-[#b8975a] bg-[#b8975a]/10'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/30'
          }`}
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-4">
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Tipo de Contrato / Atendimento
              </label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-medium rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              >
                {CONTRACT_DOC_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Vigência / Vencimento (opc.)
              </label>
              <input
                type="date"
                value={docDueDate}
                onChange={(e) => setDocDueDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Observação rápida (opc.)
              </label>
              <input
                type="text"
                value={docNotes}
                onChange={(e) => setDocNotes(e.target.value)}
                placeholder="Ex: Vigência 12 meses, renovação..."
                className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>{uploading ? 'Subindo...' : 'Anexar'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  if (picked.length > 0) void handleUploadContractFiles(picked);
                }}
              />
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Clique em <strong>Anexar</strong> ou arraste contratos, aditivos, pareceres e notificações aqui — o sistema envia automaticamente para{' '}
            <strong className="text-slate-700 dark:text-slate-200">
              {clientName} / Contratos e Atendimentos
            </strong>{' '}
            no Google Drive.
          </p>
        </div>

        {/* Lista de Contratos & Documentos Consultivos */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Contratos e Anexos Consultivos ({contractDocs.length})
          </h4>

          {contractDocs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-400">
              Nenhum contrato ou documento consultivo anexado para {clientName} ainda.
            </div>
          ) : (
            <div className="space-y-2">
              {contractDocs.map((item) => {
                const daysLeft = getDaysUntil(item.contractDueDate);
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <FileText className="h-4 w-4 text-[#b8975a] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[320px]">
                            {item.standardName}
                          </span>
                          {item.driveWebViewLink && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/25">
                              <HardDrive className="h-2.5 w-2.5" />
                              Drive
                            </span>
                          )}
                          {item.contractDueDate && (
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                                daysLeft !== null && daysLeft < 0
                                  ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/25'
                                  : daysLeft !== null && daysLeft <= 30
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25'
                                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                              }`}
                            >
                              Vigência: {formatDateBr(item.contractDueDate)}
                            </span>
                          )}
                        </div>
                        <span className="block text-[10px] text-slate-400 truncate mt-0.5">
                          Original: {item.originalName} • {item.sizeKb} KB
                          {item.contractNotes ? ` • ${item.contractNotes}` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <select
                        value={item.docTag || CONTRACT_DOC_CATEGORIES[0]}
                        onChange={(e) => void handleChangeDocCategory(item.id, e.target.value)}
                        className="max-w-[180px] px-2 py-1 text-[10px] font-semibold rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                      >
                        {CONTRACT_DOC_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => handleOpenOrDownload(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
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
                        onClick={() => void handleRemoveItem(item.id, item.standardName)}
                        title="Remover anexo"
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
      </div>

      {/* BLOCO 2: PRAZOS DE CONTRATOS, RENOVAÇÕES & ATENDIMENTOS */}
      <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-[#b8975a]" />
            <span>Prazos de Contratos &amp; Atendimentos ({contractDeadlines.length})</span>
          </h4>
          <Link
            href="/dashboard/advogado"
            className="text-xs font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline inline-flex items-center gap-1"
          >
            <span>Abrir Agenda Geral</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>

        <form
          onSubmit={handleAddContractDeadline}
          className="rounded-xl bg-slate-50/80 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-5">
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Descrição do Prazo / Renovação *
              </label>
              <input
                type="text"
                required
                value={deadlineTitle}
                onChange={(e) => setDeadlineTitle(e.target.value)}
                placeholder="Ex: Renovação contrato anual, Entrega de parecer..."
                className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Data Limite *
              </label>
              <input
                type="date"
                required
                value={deadlineDate}
                onChange={(e) => setDeadlineDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Obs. (opc.)
              </label>
              <input
                type="text"
                value={deadlineNotes}
                onChange={(e) => setDeadlineNotes(e.target.value)}
                placeholder="Detalhes..."
                className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={savingDeadline}
                className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{savingDeadline ? 'Salvando...' : 'Agendar'}</span>
              </button>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={syncWithMainAgenda}
              onChange={(e) => setSyncWithMainAgenda(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#b8975a] cursor-pointer"
            />
            <span>Lançar também na aba principal Prazos &amp; Audiências</span>
          </label>
        </form>

        {contractDeadlines.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-5 text-center text-xs text-slate-400">
            Nenhum prazo contratual ou atendimento agendado ainda.
          </div>
        ) : (
          <div className="space-y-2">
            {contractDeadlines.map((dl) => {
              const isDone = dl.contractStatus === 'CONCLUIDO';
              const daysLeft = getDaysUntil(dl.contractDueDate);
              return (
                <div
                  key={dl.id}
                  className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    isDone
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/15 border-emerald-200/70 dark:border-emerald-900/40'
                      : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-xs font-bold ${
                          isDone
                            ? 'line-through text-slate-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {dl.standardName}
                      </span>
                      {dl.contractDueDate && (
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isDone
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : daysLeft !== null && daysLeft < 0
                                ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                : daysLeft !== null && daysLeft <= 7
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Clock className="h-2.5 w-2.5" />
                          {formatDateBr(dl.contractDueDate)}
                          {!isDone && daysLeft !== null && (
                            <span>
                              {daysLeft < 0
                                ? ` (${Math.abs(daysLeft)}d atraso)`
                                : daysLeft === 0
                                  ? ' (Hoje)'
                                  : ` (em ${daysLeft}d)`}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    {dl.contractNotes && (
                      <p className="text-[11px] text-slate-500 mt-0.5">{dl.contractNotes}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleDeadlineStatus(dl)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        isDone
                          ? 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {isDone ? (
                        <>
                          <RotateCcw className="h-3 w-3" />
                          <span>Reabrir</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Concluir</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleRemoveItem(dl.id, dl.standardName)}
                      className="p-1.5 rounded-lg hover:bg-red-500/10 text-slate-400 hover:text-red-500 cursor-pointer"
                      title="Excluir prazo"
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
    </div>
  );
}
