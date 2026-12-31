'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import {
  Mail,
  X,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Paperclip,
  HardDrive,
  Sparkles,
  CloudDownload,
  ExternalLink,
  FolderOpen,
  Settings,
  Minimize2,
  Maximize2,
  Square,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import {
  DEFAULT_COSTA_FONSECA_SENDERS,
  EMAIL_INTAKE_SENDERS_STORAGE_KEY,
} from '@/lib/preLawsuitEmailIntake';
import type { ClientFolder } from '@/lib/types';

export interface ScannedEmailItem {
  uid: number;
  messageId: string;
  dateIso: string;
  fromName: string;
  fromEmail: string;
  matchedSenderEmail: string | null;
  viaForward: boolean;
  subject: string;
  attachmentCount: number;
  attachmentNames: string[];
  guessedOpposingParty: string;
  guessedOriginProcess: string | null;
  guessedCpf: string | null;
  guessedValue: string | null;
  alreadyImported: boolean;
  willMergeWithCase: string | null;
}

interface RowImportState {
  status: 'pending' | 'importing' | 'created' | 'merged' | 'skipped_duplicate' | 'error';
  message?: string;
  folderUrl?: string | null;
}

interface PreLawsuitEmailSyncModalProps {
  clientName: string;
  folder: ClientFolder | null;
  onClose: () => void;
  onEnsureFolder: () => Promise<ClientFolder | null>;
  onFolderUpdated: (updated: ClientFolder) => Promise<void>;
}

function loadSavedSenders(): string[] {
  const defaults = DEFAULT_COSTA_FONSECA_SENDERS.map((s) => s.email);
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(EMAIL_INTAKE_SENDERS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((e) => String(e).trim().toLowerCase()).filter(Boolean);
    }
  } catch {
    // fallback defaults
  }
  return defaults;
}

function saveSenders(list: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EMAIL_INTAKE_SENDERS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignora
  }
}

export default function PreLawsuitEmailSyncModal({
  clientName,
  folder,
  onClose,
  onEnsureFolder,
  onFolderUpdated,
}: PreLawsuitEmailSyncModalProps) {
  const [senders, setSenders] = useState<string[]>(() => loadSavedSenders());
  const [newSenderInput, setNewSenderInput] = useState('');
  const [mailbox, setMailbox] = useState('INBOX');
  const [mailboxes, setMailboxes] = useState<string[]>(['INBOX']);
  const [includeForwarded, setIncludeForwarded] = useState(true);
  const [onlyWithAttachments, setOnlyWithAttachments] = useState(true);
  const [useAi, setUseAi] = useState(true);
  const [scanLimit, setScanLimit] = useState(150);

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [accountMeta, setAccountMeta] = useState<{
    accountEmail: string;
    imapHost: string;
    totalInMailbox: number;
    scannedCount: number;
  } | null>(null);

  const [items, setItems] = useState<ScannedEmailItem[]>([]);
  const [selectedUids, setSelectedUids] = useState<number[]>([]);
  const [nameOverrides, setNameOverrides] = useState<Record<number, string>>({});
  const [manuallyEditedUids, setManuallyEditedUids] = useState<Set<number>>(new Set());

  const [minimized, setMinimized] = useState(false);
  const [importing, setImporting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopRequestedRef = useRef(false);
  const [progress, setProgress] = useState<{ current: number; total: number; label: string } | null>(
    null
  );
  const [rowStates, setRowStates] = useState<Record<number, RowImportState>>({});
  const [summaryBanner, setSummaryBanner] = useState<string | null>(null);

  const handleAddSender = () => {
    const clean = newSenderInput.trim().toLowerCase();
    if (!clean || !clean.includes('@')) return;
    if (senders.includes(clean)) {
      setNewSenderInput('');
      return;
    }
    const next = [...senders, clean];
    setSenders(next);
    saveSenders(next);
    setNewSenderInput('');
  };

  const handleRemoveSender = (email: string) => {
    const next = senders.filter((s) => s !== email);
    setSenders(next);
    saveSenders(next);
  };

  const handleRestoreDefaultSenders = () => {
    const defaults = DEFAULT_COSTA_FONSECA_SENDERS.map((s) => s.email);
    setSenders(defaults);
    saveSenders(defaults);
  };

  const handleScanInbox = async () => {
    setScanning(true);
    setScanError(null);
    setSummaryBanner(null);
    setRowStates({});
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) {
        throw new Error('Sessão expirada. Faça login novamente.');
      }

      const res = await fetch('/api/pre-lawsuits/email-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'scan',
          folderId: folder?.id || null,
          clientName,
          mailbox,
          senders,
          includeForwarded,
          onlyWithAttachments,
          scanLimit,
        }),
      });

      const json = (await res.json()) as {
        success?: boolean;
        accountEmail?: string;
        imapHost?: string;
        mailbox?: string;
        mailboxes?: string[];
        totalInMailbox?: number;
        scannedCount?: number;
        items?: ScannedEmailItem[];
        error?: string;
      };

      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Erro ao varrer a caixa de e-mail.');
      }

      const found = json.items || [];
      setItems(found);
      if (json.mailboxes && json.mailboxes.length > 0) {
        setMailboxes(json.mailboxes);
      }
      setAccountMeta({
        accountEmail: json.accountEmail || 'contato@torresesilvaadvocacia.com.br',
        imapHost: json.imapHost || 'imap.uhserver.com',
        totalInMailbox: json.totalInMailbox || 0,
        scannedCount: json.scannedCount || 0,
      });

      // Pré-seleciona automaticamente apenas os novos (ainda não importados)
      setSelectedUids(found.filter((i) => !i.alreadyImported).map((i) => i.uid));
      const initialNames: Record<number, string> = {};
      for (const item of found) {
        initialNames[item.uid] = item.guessedOpposingParty;
      }
      setNameOverrides(initialNames);
      setManuallyEditedUids(new Set());
    } catch (err: unknown) {
      setScanError(err instanceof Error ? err.message : 'Erro ao consultar caixa de e-mail.');
    } finally {
      setScanning(false);
    }
  };

  const handleImportSelected = async () => {
    const queue = items.filter((item) => selectedUids.includes(item.uid));
    if (queue.length === 0 || importing) return;

    stopRequestedRef.current = false;
    setStopping(false);
    setImporting(true);
    setScanError(null);
    setSummaryBanner(null);

    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) {
        throw new Error('Sessão expirada. Faça login novamente.');
      }

      let activeFolder = folder || (await onEnsureFolder());
      let createdCount = 0;
      let mergedCount = 0;
      let skippedCount = 0;
      let errorCount = 0;
      let totalFilesUploaded = 0;
      let wasStopped = false;
      const completedUids = new Set<number>();

      for (let i = 0; i < queue.length; i++) {
        if (stopRequestedRef.current) {
          wasStopped = true;
          break;
        }
        const item = queue[i];
        const userEditedName = manuallyEditedUids.has(item.uid)
          ? (nameOverrides[item.uid] || '').trim()
          : '';
        const displayLabel = userEditedName || item.guessedOpposingParty || item.subject;

        setProgress({
          current: i + 1,
          total: queue.length,
          label: displayLabel,
        });
        setRowStates((prev) => ({
          ...prev,
          [item.uid]: { status: 'importing', message: 'Baixando anexos e subindo no Drive...' },
        }));

        try {
          const res = await fetch('/api/pre-lawsuits/email-sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: 'import_one',
              folderId: activeFolder?.id || null,
              clientName,
              mailbox,
              uid: item.uid,
              overrideOpposingName: userEditedName || undefined,
              useAi,
            }),
          });

          const json = (await res.json()) as {
            success?: boolean;
            status?: 'created' | 'merged' | 'skipped_duplicate';
            caseName?: string;
            uploadedCount?: number;
            driveCount?: number;
            folderUrl?: string | null;
            updatedFolder?: ClientFolder;
            error?: string;
          };

          if (!res.ok || !json.success) {
            throw new Error(json.error || 'Falha ao importar este e-mail.');
          }

          if (json.updatedFolder) {
            activeFolder = json.updatedFolder;
            await onFolderUpdated(json.updatedFolder);
          }

          if (json.status === 'skipped_duplicate') {
            skippedCount++;
            completedUids.add(item.uid);
            setRowStates((prev) => ({
              ...prev,
              [item.uid]: { status: 'skipped_duplicate', message: 'Já estava importado' },
            }));
          } else if (json.status === 'merged') {
            mergedCount++;
            completedUids.add(item.uid);
            totalFilesUploaded += json.uploadedCount || 0;
            setRowStates((prev) => ({
              ...prev,
              [item.uid]: {
                status: 'merged',
                message: `Mesclado em ${json.caseName} (+${json.uploadedCount || 0} arq. · ${json.driveCount || 0} no Drive)`,
                folderUrl: json.folderUrl,
              },
            }));
          } else {
            createdCount++;
            completedUids.add(item.uid);
            totalFilesUploaded += json.uploadedCount || 0;
            setRowStates((prev) => ({
              ...prev,
              [item.uid]: {
                status: 'created',
                message: `Pasta criada: ${json.caseName} (${json.uploadedCount || 0} arq. · ${json.driveCount || 0} no Drive)`,
                folderUrl: json.folderUrl,
              },
            }));
          }
        } catch (rowErr: unknown) {
          errorCount++;
          setRowStates((prev) => ({
            ...prev,
            [item.uid]: {
              status: 'error',
              message: rowErr instanceof Error ? rowErr.message : 'Erro ao importar e-mail.',
            },
          }));
        }
      }

      // Desmarca os já importados com sucesso (mantém marcados os pausados ou com erro)
      setSelectedUids((prev) => prev.filter((uid) => !completedUids.has(uid)));

      setSummaryBanner(
        `${wasStopped ? 'Importação pausada com segurança' : 'Sincronização concluída'}: ${createdCount} pasta(s) nova(s), ${mergedCount} mesclada(s), ${totalFilesUploaded} anexo(s) salvo(s)${
          skippedCount > 0 ? `, ${skippedCount} já importado(s)` : ''
        }${errorCount > 0 ? `, ${errorCount} erro(s)` : ''}. Todas as pastas já salvas estão disponíveis em "Processos a Distribuir"!`
      );
    } catch (err: unknown) {
      setScanError(err instanceof Error ? err.message : 'Erro durante a importação em lote.');
    } finally {
      setImporting(false);
      setStopping(false);
      setProgress(null);
    }
  };

  const newUnimportedCount = items.filter((i) => !i.alreadyImported).length;

  // Modo minimizado flutuante no canto inferior direito — permite continuar usando a tela normalmente!
  if (minimized) {
    const pct = progress ? Math.round((progress.current / progress.total) * 100) : 100;
    return (
      <div className="fixed bottom-4 right-4 z-50 w-80 sm:w-96 rounded-2xl bg-[#0f172a] text-white border border-[#b8975a]/60 shadow-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {importing ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#e2c690] shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            )}
            <span className="text-xs font-extrabold text-[#e2c690] truncate">
              {importing && progress
                ? `Importando ${progress.current} de ${progress.total} (${pct}%)`
                : 'Sincronização de E-mails'}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMinimized(false)}
              title="Expandir janela"
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            {!importing && (
              <button
                type="button"
                onClick={onClose}
                title="Fechar"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        {importing && progress ? (
          <>
            <p className="text-[11px] text-slate-300 truncate">{progress.label}</p>
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#b8975a] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span>Continuando em segundo plano...</span>
              <button
                type="button"
                disabled={stopping}
                onClick={() => {
                  stopRequestedRef.current = true;
                  setStopping(true);
                }}
                className="text-rose-300 hover:text-rose-200 font-bold cursor-pointer disabled:opacity-50"
              >
                {stopping ? 'Pausando...' : 'Pausar'}
              </button>
            </div>
          </>
        ) : (
          <p className="text-[11px] text-emerald-300 line-clamp-2">
            {summaryBanner || 'Clique em expandir para revisar os resultados.'}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-[#14171f] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header Executivo */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#0f172a] via-[#131d31] to-[#1a2438] text-white border-b border-[#b8975a]/40 flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#b8975a]/20 text-[#e2c690] border border-[#b8975a]/40">
                <Mail className="h-3 w-3" />
                IMAP SSL · Somente Leitura
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                <HardDrive className="h-3 w-3" />
                Upload Automático Google Drive
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-serif font-bold">
              Sincronizar E-mails → Processos a Distribuir ({clientName})
            </h3>
            <p className="text-xs text-slate-300">
              Lê a caixa{' '}
              <strong className="text-[#e2c690]">
                {accountMeta?.accountEmail || 'contato@torresesilvaadvocacia.com.br'}
              </strong>{' '}
              sem apagar nada, identifica os e-mails das remetentes autorizadas (originais ou encaminhados), classifica os anexos (inclusive <code>.zip</code>) e cria cada pasta pronta para o Gerador de Petições.
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#e2c690] text-[11px] font-bold cursor-pointer"
              title="Minimizar para o canto da tela e continuar trabalhando enquanto importa"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Minimizar</span>
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-40"
              aria-label="Fechar"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Corpo */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Configuração de Remetentes e Filtros */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Remetentes Autorizados ({senders.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRestoreDefaultSenders}
                  className="text-[11px] font-semibold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                >
                  Restaurar 4 padrões Costa &amp; Fonseca
                </button>
                <Link
                  href="/dashboard/advogado/configuracoes?tab=conectores"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white"
                >
                  <Settings className="h-3 w-3" />
                  <span>Conectores</span>
                </Link>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {senders.map((email) => {
                const preset = DEFAULT_COSTA_FONSECA_SENDERS.find(
                  (p) => p.email.toLowerCase() === email.toLowerCase()
                );
                return (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                  >
                    <Mail className="h-3 w-3 text-[#b8975a]" />
                    <span>{preset ? `${preset.name} (${email})` : email}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveSender(email)}
                      className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      title="Remover remetente"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-5 flex gap-1.5">
                <input
                  type="email"
                  value={newSenderInput}
                  onChange={(e) => setNewSenderInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSender();
                    }
                  }}
                  placeholder="Adicionar outro e-mail (ex.: nome@gmail.com)"
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                />
                <button
                  type="button"
                  onClick={handleAddSender}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-[#e2c690] text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>

              <div className="sm:col-span-3">
                <select
                  value={mailbox}
                  onChange={(e) => setMailbox(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                  title="Pasta IMAP da caixa de e-mail"
                >
                  {mailboxes.map((mb) => (
                    <option key={mb} value={mb}>
                      Pasta: {mb}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <select
                  value={scanLimit}
                  onChange={(e) => setScanLimit(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                  title="Quantidade de e-mails recentes a verificar"
                >
                  <option value={50}>Últimos 50</option>
                  <option value={150}>Últimos 150</option>
                  <option value={250}>Últimos 250</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <button
                  type="button"
                  disabled={scanning || importing}
                  onClick={() => void handleScanInbox()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {scanning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>{scanning ? 'Buscando...' : '1. Buscar E-mails'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeForwarded}
                  onChange={(e) => setIncludeForwarded(e.target.checked)}
                  className="accent-[#b8975a]"
                />
                <span>Incluir e-mails encaminhados (Fwd / ENC)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWithAttachments}
                  onChange={(e) => setOnlyWithAttachments(e.target.checked)}
                  className="accent-[#b8975a]"
                />
                <span>Somente e-mails com anexos</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAi}
                  onChange={(e) => setUseAi(e.target.checked)}
                  className="accent-[#b8975a]"
                />
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-[#b8975a]" />
                  Classificar nomes e anexos com IA (Gemini)
                </span>
              </label>
            </div>
          </div>

          {scanError && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-500" />
              <span>{scanError}</span>
            </div>
          )}

          {summaryBanner && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{summaryBanner}</span>
            </div>
          )}

          {progress && (
            <div className="p-3.5 rounded-xl bg-[#0f172a] text-white border border-[#b8975a]/40 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold inline-flex items-center gap-2 text-[#e2c690]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Importando {progress.current} de {progress.total}: {progress.label}
                </span>
                <span className="font-mono text-[11px] text-slate-300">
                  {Math.round((progress.current / progress.total) * 100)}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#b8975a] transition-all duration-300"
                  style={{ width: `${Math.round((progress.current / progress.total) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Lista de E-mails Encontrados */}
          {accountMeta && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Conectado em <strong>{accountMeta.imapHost}</strong> ·{' '}
                  <strong>{items.length}</strong> e-mail(s) encontrado(s) das remetentes (de{' '}
                  {accountMeta.scannedCount} verificados em {mailbox}) ·{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {newUnimportedCount} novo(s)
                  </strong>
                </div>

                {items.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() =>
                        setSelectedUids(items.filter((i) => !i.alreadyImported).map((i) => i.uid))
                      }
                      className="text-[11px] font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                    >
                      Marcar novos ({newUnimportedCount})
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => setSelectedUids([])}
                      className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      Desmarcar todos
                    </button>
                  </div>
                )}
              </div>

              {items.length === 0 ? (
                <div className="py-10 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 space-y-1">
                  <FolderOpen className="h-7 w-7 mx-auto text-slate-400 mb-1" />
                  <p className="font-bold text-slate-700 dark:text-slate-300">
                    Nenhum e-mail dessas remetentes encontrado em &ldquo;{mailbox}&rdquo;.
                  </p>
                  <p>
                    Se você moveu os e-mails para outra subpasta no Outlook/UOL Host, selecione-a no campo <strong>Pasta</strong> acima e clique em <strong>Buscar E-mails</strong> novamente.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  {items.map((item) => {
                    const checked = selectedUids.includes(item.uid);
                    const rowSt = rowStates[item.uid];
                    const dateBr = new Date(item.dateIso).toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      year: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    return (
                      <div
                        key={item.uid}
                        className={`p-3 rounded-xl border text-xs transition-all space-y-2 ${
                          rowSt?.status === 'created' || rowSt?.status === 'merged'
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-400/60'
                            : rowSt?.status === 'error'
                              ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-400/60'
                              : checked
                                ? 'bg-amber-50/40 dark:bg-[#b8975a]/10 border-[#b8975a]/60'
                                : 'bg-white dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-80'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            disabled={importing || item.alreadyImported}
                            checked={checked}
                            onChange={(e) => {
                              setSelectedUids((prev) =>
                                e.target.checked
                                  ? [...prev, item.uid]
                                  : prev.filter((id) => id !== item.uid)
                              );
                            }}
                            className="mt-1 accent-[#b8975a]"
                          />

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <span className="font-bold text-slate-900 dark:text-white truncate">
                                  {item.subject}
                                </span>
                                {item.alreadyImported && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                    Já importado
                                  </span>
                                )}
                                {item.viaForward && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-400/30">
                                    Encaminhado ({item.matchedSenderEmail})
                                  </span>
                                )}
                                {item.willMergeWithCase && !item.alreadyImported && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-400/30">
                                    Mescla em: {item.willMergeWithCase}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                {dateBr}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>
                                De: <strong>{item.fromName || item.fromEmail}</strong> (
                                {item.fromEmail})
                              </span>
                              {item.guessedOriginProcess && (
                                <span className="font-mono text-slate-700 dark:text-slate-300">
                                  · Proc: {item.guessedOriginProcess}
                                </span>
                              )}
                              {item.guessedValue && (
                                <span className="font-mono text-emerald-700 dark:text-emerald-400 font-bold">
                                  · {item.guessedValue}
                                </span>
                              )}
                            </div>

                            {/* Nome do Executado editável antes da importação */}
                            {!item.alreadyImported && (
                              <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
                                <span className="text-[10px] font-bold uppercase text-slate-500 shrink-0">
                                  Pasta do Executado:
                                </span>
                                <input
                                  type="text"
                                  disabled={importing}
                                  value={nameOverrides[item.uid] ?? item.guessedOpposingParty}
                                  onChange={(e) => {
                                    setNameOverrides((prev) => ({
                                      ...prev,
                                      [item.uid]: e.target.value,
                                    }));
                                    setManuallyEditedUids((prev) => new Set(prev).add(item.uid));
                                  }}
                                  className="flex-1 px-2.5 py-1 text-xs font-bold uppercase rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                                />
                              </div>
                            )}

                            {/* Anexos encontrados */}
                            {item.attachmentNames.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {item.attachmentNames.map((fn, idx) => (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                                  >
                                    <Paperclip className="h-2.5 w-2.5 text-[#b8975a]" />
                                    <span className="max-w-[200px] truncate">{fn}</span>
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Status em tempo real da linha */}
                            {rowSt && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-bold">
                                <span
                                  className={
                                    rowSt.status === 'error'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : rowSt.status === 'importing'
                                        ? 'text-amber-600 dark:text-amber-400 inline-flex items-center gap-1'
                                        : 'text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1'
                                  }
                                >
                                  {rowSt.status === 'importing' && (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  )}
                                  {(rowSt.status === 'created' || rowSt.status === 'merged') && (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  )}
                                  <span>{rowSt.message}</span>
                                </span>
                                {rowSt.folderUrl && (
                                  <a
                                    href={rowSt.folderUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                                  >
                                    <span>Ver no Drive</span>
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-500">
            Os e-mails permanecem intactos na sua caixa <strong>contato@torresesilvaadvocacia.com.br</strong>.
          </span>
          <div className="flex items-center gap-2">
            {importing ? (
              <>
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 text-xs font-bold cursor-pointer"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>Minimizar (2º plano)</span>
                </button>
                <button
                  type="button"
                  disabled={stopping}
                  onClick={() => {
                    stopRequestedRef.current = true;
                    setStopping(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Square className="h-3 w-3" />
                  <span>{stopping ? 'Pausando...' : 'Pausar'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Fechar
              </button>
            )}
            <button
              type="button"
              disabled={importing || selectedUids.length === 0}
              onClick={() => void handleImportSelected()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-40"
            >
              {importing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CloudDownload className="h-3.5 w-3.5" />
              )}
              <span>
                {importing
                  ? 'Importando...'
                  : `2. Importar Selecionados (${selectedUids.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
