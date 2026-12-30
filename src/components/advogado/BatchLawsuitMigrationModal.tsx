'use client';

import { useMemo, useRef, useState } from 'react';
import {
  X,
  Upload,
  FileSpreadsheet,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Scale,
  Download,
  RefreshCw,
  PauseCircle,
  Check,
  Users,
  Search,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { normalizeClientName } from '@/lib/unifiedClientDirectory';
import { createEmptyProfile, serializeFolderProfile } from '@/lib/clientFolderProfile';
import type { ClienteCadastrado, ProcessoAtivo } from '@/lib/types';
import type { ParsedMigrationRow } from '@/lib/spreadsheetLawsuitParser';

interface EnrichedMigrationRow extends ParsedMigrationRow {
  alreadyExists: boolean;
  selected: boolean;
  lookupStatus: 'idle' | 'loading' | 'enriched' | 'spreadsheet_only' | 'error';
  lookupSource?: string;
  movements: Array<{
    title: string;
    description_leiga: string;
    event_date: string;
  }>;
}

interface BatchLawsuitMigrationModalProps {
  existingLawsuits: ProcessoAtivo[];
  clientsList: ClienteCadastrado[];
  onClose: () => void;
  onImportComplete: () => Promise<void> | void;
}

export default function BatchLawsuitMigrationModal({
  existingLawsuits,
  clientsList,
  onClose,
  onImportComplete,
}: BatchLawsuitMigrationModalProps) {
  const [step, setStep] = useState<'upload' | 'review' | 'done'>('upload');
  const [pastedText, setPastedText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [sourceFileName, setSourceFileName] = useState('');
  const [duplicateInFileCount, setDuplicateInFileCount] = useState(0);
  const [invalidCnjCount, setInvalidCnjCount] = useState(0);

  const [rows, setRows] = useState<EnrichedMigrationRow[]>([]);
  const [clientMapByRawName, setClientMapByRawName] = useState<Record<string, string>>({});
  const [tableFilter, setTableFilter] = useState<'all' | 'new' | 'enriched' | 'existing'>('new');
  const [searchTerm, setSearchTerm] = useState('');

  // Enriquecimento nos Tribunais
  const [enriching, setEnriching] = useState(false);
  const [enrichProgress, setEnrichProgress] = useState({ done: 0, total: 0, enriched: 0 });
  const stopEnrichRef = useRef(false);

  // Importação final
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState({ done: 0, total: 0 });
  const [importReport, setImportReport] = useState<{
    importedLawsuits: number;
    importedMovements: number;
    createdClients: number;
    ensuredFolders: number;
    errors: string[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const existingDigitsSet = useMemo(() => {
    const s = new Set<string>();
    existingLawsuits.forEach((l) => {
      const d = String(l.process_number || '').replace(/\D/g, '');
      if (d) s.add(d);
    });
    return s;
  }, [existingLawsuits]);

  const matchExistingClient = (rawClientName: string): string => {
    const norm = normalizeClientName(rawClientName);
    if (!norm) return '__CREATE__';
    const exact = clientsList.find((c) => normalizeClientName(c.client_name) === norm);
    if (exact) return exact.id;
    const partial = clientsList.find((c) => {
      const cn = normalizeClientName(c.client_name);
      return cn.length >= 4 && (cn.includes(norm) || norm.includes(cn));
    });
    return partial ? partial.id : '__CREATE__';
  };

  const applyParsedRows = (
    parsedRows: ParsedMigrationRow[],
    fileName: string,
    dupCount: number,
    invCount: number
  ) => {
    const enrichedRows: EnrichedMigrationRow[] = parsedRows.map((r) => {
      const alreadyExists = existingDigitsSet.has(r.cleanDigits);
      return {
        ...r,
        alreadyExists,
        selected: !alreadyExists,
        lookupStatus: 'idle',
        movements: [],
      };
    });

    const initialMap: Record<string, string> = {};
    for (const r of enrichedRows) {
      const key = r.clientName.trim() || 'Cliente a Vincular';
      if (!(key in initialMap)) {
        initialMap[key] = matchExistingClient(key);
      }
    }

    setRows(enrichedRows);
    setClientMapByRawName(initialMap);
    setSourceFileName(fileName);
    setDuplicateInFileCount(dupCount);
    setInvalidCnjCount(invCount);
    setTableFilter(enrichedRows.some((r) => !r.alreadyExists) ? 'new' : 'all');
    setStep('review');
  };

  const handleUploadFile = async (file: File) => {
    setParsing(true);
    setParseError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/lawsuits/parse-spreadsheet', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        fileName?: string;
        rows?: ParsedMigrationRow[];
        duplicateInFileCount?: number;
        invalidCnjCount?: number;
      };
      if (!res.ok || !json.success || !Array.isArray(json.rows)) {
        setParseError(json.error || 'Não foi possível ler esta planilha.');
        return;
      }
      if (json.rows.length === 0) {
        setParseError(
          'Nenhum número de processo CNJ válido (20 dígitos) foi encontrado nesta planilha. Verifique se a coluna de processos está preenchida.'
        );
        return;
      }
      applyParsedRows(
        json.rows,
        json.fileName || file.name,
        json.duplicateInFileCount || 0,
        json.invalidCnjCount || 0
      );
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Erro ao ler planilha.');
    } finally {
      setParsing(false);
    }
  };

  const handleParsePasted = async () => {
    if (!pastedText.trim()) return;
    setParsing(true);
    setParseError(null);
    try {
      const res = await fetch('/api/lawsuits/parse-spreadsheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: pastedText }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        fileName?: string;
        rows?: ParsedMigrationRow[];
        duplicateInFileCount?: number;
        invalidCnjCount?: number;
      };
      if (!res.ok || !json.success || !Array.isArray(json.rows)) {
        setParseError(json.error || 'Não foi possível interpretar os dados colados.');
        return;
      }
      if (json.rows.length === 0) {
        setParseError('Nenhum número CNJ válido (20 dígitos) foi encontrado no texto colado.');
        return;
      }
      applyParsedRows(
        json.rows,
        json.fileName || 'Planilha colada',
        json.duplicateInFileCount || 0,
        json.invalidCnjCount || 0
      );
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Erro ao processar texto colado.');
    } finally {
      setParsing(false);
    }
  };

  const handleDownloadTemplateCsv = () => {
    const csv =
      '\uFEFFNº,Nome da Parte,Número do Processo,CLIENTE\n' +
      '1,EXEMPLO EXECUTADO DA SILVA,4000000-00.2026.8.26.0602,COSTA & FONSECA\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo-migracao-processos-ts-advbox.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  // Enriquecimento nos Tribunais (DataJud + DJEN + e-SAJ) em lotes paralelos controlados (4 por vez)
  const handleEnrichFromTribunals = async () => {
    const targets = rows.filter((r) => r.selected && !r.alreadyExists && r.lookupStatus !== 'enriched');
    if (targets.length === 0) return;

    stopEnrichRef.current = false;
    setEnriching(true);
    setEnrichProgress({ done: 0, total: targets.length, enriched: 0 });

    let doneCount = 0;
    let enrichedCount = 0;
    const concurrency = 4;
    let cursor = 0;

    const worker = async () => {
      while (!stopEnrichRef.current) {
        const idx = cursor++;
        if (idx >= targets.length) break;
        const row = targets[idx];

        setRows((prev) =>
          prev.map((item) =>
            item.cleanDigits === row.cleanDigits ? { ...item, lookupStatus: 'loading' } : item
          )
        );

        try {
          const res = await fetch('/api/lawsuits/import-by-cnj', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ processNumber: row.processNumber }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            success?: boolean;
            source?: string;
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
            enrichedCount++;
            setRows((prev) =>
              prev.map((item) =>
                item.cleanDigits === row.cleanDigits
                  ? {
                      ...item,
                      court: d.court || item.court,
                      comarca: d.comarca || item.comarca,
                      lawsuitClass: d.lawsuit_class || item.lawsuitClass,
                      valueOfCause: d.value_of_cause || item.valueOfCause,
                      distributionDate: d.distribution_date || item.distributionDate,
                      activeParty: d.active_parties || item.activeParty,
                      passiveParty: d.passive_parties || item.passiveParty,
                      movements: Array.isArray(d.movements) ? d.movements : [],
                      lookupStatus: 'enriched',
                      lookupSource: json.source || 'Tribunal',
                    }
                  : item
              )
            );
          } else {
            setRows((prev) =>
              prev.map((item) =>
                item.cleanDigits === row.cleanDigits
                  ? {
                      ...item,
                      lookupStatus: 'spreadsheet_only',
                      lookupSource: item.detectedSystem === 'eproc' ? 'Foro TJSP (eproc)' : 'Planilha',
                    }
                  : item
              )
            );
          }
        } catch {
          setRows((prev) =>
            prev.map((item) =>
              item.cleanDigits === row.cleanDigits
                ? {
                    ...item,
                    lookupStatus: 'spreadsheet_only',
                    lookupSource: 'Planilha',
                  }
                : item
            )
          );
        } finally {
          doneCount++;
          setEnrichProgress({ done: doneCount, total: targets.length, enriched: enrichedCount });
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
    setEnriching(false);
  };

  // Importação em lote para Processos Ativos + Pasta do Cliente
  const handleBatchImport = async () => {
    const selectedRows = rows.filter((r) => r.selected && !r.alreadyExists);
    if (selectedRows.length === 0) return;

    setImporting(true);
    setImportProgress({ done: 0, total: selectedRows.length });

    const errors: string[] = [];
    let createdClients = 0;
    let ensuredFolders = 0;
    let importedLawsuits = 0;
    let importedMovements = 0;

    try {
      // 1. Resolve ou cria os clientes necessários
      const resolvedClientIds: Record<string, { id: string; name: string }> = {};
      const uniqueClientRawNames = Array.from(
        new Set(selectedRows.map((r) => r.clientName.trim() || 'Cliente a Vincular'))
      );

      for (const rawName of uniqueClientRawNames) {
        const mapped = clientMapByRawName[rawName] || '__CREATE__';
        if (mapped !== '__CREATE__') {
          const found = clientsList.find((c) => c.id === mapped);
          if (found) {
            resolvedClientIds[rawName] = { id: found.id, name: found.client_name };
            continue;
          }
        }

        // Cria cliente automaticamente via API admin
        try {
          const isCorp =
            /\b(ltda|s\/a|eireli|mei|sociedade|advogados|bar|restaurante|instituto|empresa)\b|&/i.test(
              rawName
            );
          const slug = rawName
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '.')
            .replace(/^\.+|\.+$/g, '')
            .slice(0, 28);
          const res = await fetch('/api/admin/create-client', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              full_name: rawName,
              email: `${slug || 'cliente'}.${Date.now().toString().slice(-4)}@pendente.local`,
              phone: '',
              cpf_cnpj: '',
              client_type: isCorp ? 'corporate' : 'individual',
            }),
          });
          const json = (await res.json().catch(() => ({}))) as {
            success?: boolean;
            clientId?: string;
            error?: string;
          };
          if (res.ok && json.success && json.clientId) {
            resolvedClientIds[rawName] = { id: json.clientId, name: rawName };
            createdClients++;
          } else {
            errors.push(`Cliente "${rawName}": ${json.error || 'não foi possível criar automaticamente.'}`);
          }
        } catch (err: unknown) {
          errors.push(
            `Cliente "${rawName}": ${err instanceof Error ? err.message : 'erro ao criar cliente.'}`
          );
        }
      }

      // 2. Garante que cada cliente importado possua Pasta do Cliente ativa (Clientes & Pastas)
      if (isSupabaseConfigured) {
        const { data: existingFolders } = await supabase
          .from('client_folders')
          .select('id, client_name');
        const folderNamesNorm = new Set(
          ((existingFolders || []) as Array<{ client_name?: string }>).map((f) =>
            normalizeClientName(f.client_name || '')
          )
        );

        const uniqueResolvedClients = Array.from(
          new Map(Object.values(resolvedClientIds).map((c) => [c.id, c])).values()
        );

        for (const cli of uniqueResolvedClients) {
          if (!folderNamesNorm.has(normalizeClientName(cli.name))) {
            const profile = createEmptyProfile({ client_name: cli.name });
            profile.linkedClientId = cli.id;
            const { error: fErr } = await supabase.from('client_folders').insert({
              client_name: cli.name,
              client_whatsapp: '',
              case_type: 'Cível Geral',
              checklist: [],
              files: [],
              notes: serializeFolderProfile(profile),
            });
            if (!fErr) {
              ensuredFolders++;
              folderNamesNorm.add(normalizeClientName(cli.name));
            }
          }
        }
      }

      // 3. Insere os processos em lotes de 20 no Supabase
      const chunkSize = 20;
      for (let i = 0; i < selectedRows.length; i += chunkSize) {
        const chunk = selectedRows.slice(i, i + chunkSize);
        const payloads = chunk
          .map((r) => {
            const cli = resolvedClientIds[r.clientName.trim() || 'Cliente a Vincular'];
            if (!cli) return null;
            return {
              row: r,
              dbRow: {
                process_number: r.processNumber,
                court: r.court || `${r.tribunalSigla} — Juízo Cível`,
                comarca: r.comarca || r.tribunalSigla || 'TJSP',
                lawsuit_class: r.lawsuitClass || 'EXECUÇÃO DE TÍTULO EXTRAJUDICIAL',
                status: 'Ativo' as const,
                client_id: cli.id,
                value_of_cause: r.valueOfCause || null,
                distribution_date: r.distributionDate || null,
                active_parties: r.activeParty || cli.name,
                passive_parties: r.passiveParty || r.opposingParty || null,
              },
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x));

        if (payloads.length === 0) continue;

        if (isSupabaseConfigured) {
          const { data: inserted, error } = await supabase
            .from('lawsuits')
            .insert(payloads.map((p) => p.dbRow))
            .select('id, process_number');

          if (error) {
            // Fallback linha por linha caso 1 processo dê conflito de duplicidade no banco
            for (const item of payloads) {
              const { data: singleIns, error: singleErr } = await supabase
                .from('lawsuits')
                .insert(item.dbRow)
                .select('id, process_number')
                .single();

              if (singleErr) {
                errors.push(`${item.row.processNumber}: ${singleErr.message}`);
              } else if (singleIns?.id) {
                importedLawsuits++;
                if (item.row.movements.length > 0) {
                  const movs = item.row.movements.slice(0, 15).map((m) => ({
                    lawsuit_id: singleIns.id,
                    title: m.title,
                    description_leiga: m.description_leiga,
                    event_date: m.event_date,
                    status: 'done',
                  }));
                  const { error: mErr } = await supabase.from('timeline_events').insert(movs);
                  if (!mErr) importedMovements += movs.length;
                }
              }
            }
          } else if (Array.isArray(inserted)) {
            importedLawsuits += inserted.length;
            const idByProc = new Map<string, string>();
            inserted.forEach((ins: { id: string; process_number: string }) => {
              idByProc.set(ins.process_number, String(ins.id));
            });

            const allMovs: Array<{
              lawsuit_id: string;
              title: string;
              description_leiga: string;
              event_date: string;
              status: string;
            }> = [];
            for (const item of payloads) {
              const lsId = idByProc.get(item.row.processNumber);
              if (lsId && item.row.movements.length > 0) {
                item.row.movements.slice(0, 15).forEach((m) => {
                  allMovs.push({
                    lawsuit_id: lsId,
                    title: m.title,
                    description_leiga: m.description_leiga,
                    event_date: m.event_date,
                    status: 'done',
                  });
                });
              }
            }
            if (allMovs.length > 0) {
              const { error: movErr } = await supabase.from('timeline_events').insert(allMovs);
              if (!movErr) importedMovements += allMovs.length;
            }
          }
        } else {
          importedLawsuits += payloads.length;
        }

        setImportProgress({
          done: Math.min(i + chunk.length, selectedRows.length),
          total: selectedRows.length,
        });
      }

      setImportReport({
        importedLawsuits,
        importedMovements,
        createdClients,
        ensuredFolders,
        errors,
      });
      setStep('done');
      await onImportComplete();
    } finally {
      setImporting(false);
    }
  };

  const stats = useMemo(() => {
    const total = rows.length;
    const existing = rows.filter((r) => r.alreadyExists).length;
    const newRows = rows.filter((r) => !r.alreadyExists).length;
    const selected = rows.filter((r) => r.selected && !r.alreadyExists).length;
    const enriched = rows.filter((r) => r.lookupStatus === 'enriched').length;
    return { total, existing, newRows, selected, enriched };
  }, [rows]);

  const uniqueClientGroups = useMemo(() => {
    const counts = new Map<string, number>();
    rows
      .filter((r) => !r.alreadyExists)
      .forEach((r) => {
        const key = r.clientName.trim() || 'Cliente a Vincular';
        counts.set(key, (counts.get(key) || 0) + 1);
      });
    return Array.from(counts.entries());
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rows.filter((r) => {
      if (tableFilter === 'new' && r.alreadyExists) return false;
      if (tableFilter === 'existing' && !r.alreadyExists) return false;
      if (tableFilter === 'enriched' && r.lookupStatus !== 'enriched') return false;
      if (q) {
        const hay = `${r.processNumber} ${r.clientName} ${r.opposingParty} ${r.activeParty} ${r.passiveParty} ${r.comarca} ${r.court} ${r.lawsuitClass}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, tableFilter, searchTerm]);

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[60] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-6xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Cabeçalho */}
        <div className="bg-[#0f172a] text-white px-5 py-4 border-b border-[#b8975a]/40 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#b8975a]/20 border border-[#b8975a]/40 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="h-5 w-5 text-[#e2c690]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-serif font-bold">
                  Migração &amp; Importação em Lote de Processos (Excel / CSV + Tribunais)
                </h3>
                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  e-SAJ · DataJud · DJEN · eproc
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Suba sua planilha do Trello/Excel ou cole os dados — o sistema deduplica, consulta os tribunais e cadastra em <strong>Processos Ativos</strong> + <strong>Pasta do Cliente</strong>.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Corpo */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {step === 'upload' && (
            <div className="space-y-5">
              {/* Upload de Arquivo .xlsx / .csv */}
              <div className="rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#b8975a] bg-slate-50/70 dark:bg-slate-900/50 p-6 text-center space-y-3 transition-colors">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleUploadFile(f);
                  }}
                />
                <FileSpreadsheet className="h-10 w-10 text-[#b8975a] mx-auto" />
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Selecione sua planilha Excel (.xlsx) ou CSV (.csv)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Aceita colunas no padrão Trello/Gemini (<code>Nº, Nome da Parte, Número do Processo, CLIENTE</code>) ou qualquer planilha com números CNJ.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={parsing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs shadow-md cursor-pointer disabled:opacity-60"
                  >
                    {parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    <span>{parsing ? 'Lendo planilha...' : 'Escolher Arquivo Excel (.xlsx / .csv)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadTemplateCsv}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#14171f] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#b8975a] text-xs font-semibold cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#b8975a]" />
                    <span>Baixar Modelo (.csv)</span>
                  </button>
                </div>
              </div>

              {/* Ou colar direto do Excel / Trello / CSV */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Ou cole diretamente as linhas do Excel / CSV / Trello abaixo
                  </label>
                  <span className="text-[11px] text-slate-400">
                    Suporta 100+ processos de uma só vez
                  </span>
                </div>
                <textarea
                  rows={7}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder={`Nº,Nome da Parte,Número do Processo,CLIENTE\n1,BRENO ANDRADE SILVA,4037508-58.2026.8.26.0564,COSTA & FONSECA\n2,VITORIA SANTOS DO NASCIMENTO,4026472-02.2026.8.26.0020,COSTA & FONSECA`}
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={parsing || !pastedText.trim()}
                    onClick={() => void handleParsePasted()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/50 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {parsing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    <span>Ler Dados Colados</span>
                  </button>
                </div>
              </div>

              {parseError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{parseError}</span>
                </div>
              )}
            </div>
          )}

          {step === 'review' && (
            <div className="space-y-4">
              {/* KPIs da Planilha */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Arquivo</span>
                  <strong className="text-xs text-slate-900 dark:text-white truncate block mt-0.5" title={sourceFileName}>
                    {sourceFileName}
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400 block">
                    Novos p/ Importar
                  </span>
                  <strong className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
                    {stats.newRows}
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800">
                  <span className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-400 block">
                    Enriquecidos (Tribunal)
                  </span>
                  <strong className="text-lg font-extrabold text-sky-700 dark:text-sky-300">
                    {stats.enriched}
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                  <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400 block">
                    Já na Carteira
                  </span>
                  <strong className="text-lg font-extrabold text-amber-700 dark:text-amber-300">
                    {stats.existing}
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Duplicados Removidos
                  </span>
                  <strong className="text-lg font-extrabold text-slate-700 dark:text-slate-200">
                    {duplicateInFileCount}
                    {invalidCnjCount > 0 && (
                      <span className="text-[10px] font-normal text-slate-400 ml-1">
                        (+{invalidCnjCount} inv.)
                      </span>
                    )}
                  </strong>
                </div>
              </div>

              {/* Vinculação Automática de Clientes (Processos Ativos + Pasta do Cliente) */}
              {uniqueClientGroups.length > 0 && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                    <Users className="h-4 w-4 text-[#b8975a]" />
                    <span>Vínculo Automático com Clientes &amp; Pastas</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {uniqueClientGroups.map(([rawClient, count]) => (
                      <div
                        key={rawClient}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-[#14171f] border border-slate-200 dark:border-slate-700"
                      >
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                            {rawClient}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {count} processo{count === 1 ? '' : 's'} novo{count === 1 ? '' : 's'}
                          </span>
                        </div>
                        <select
                          value={clientMapByRawName[rawClient] || '__CREATE__'}
                          onChange={(e) =>
                            setClientMapByRawName((prev) => ({ ...prev, [rawClient]: e.target.value }))
                          }
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 max-w-[260px]"
                        >
                          <option value="__CREATE__">+ Criar novo cliente &amp; pasta automaticamente</option>
                          {[...clientsList]
                            .sort((a, b) => a.client_name.localeCompare(b.client_name, 'pt-BR'))
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                Vincular a: {c.client_name}
                              </option>
                            ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Barra de Enriquecimento nos Tribunais (e-SAJ, DataJud, DJEN) */}
              <div className="p-4 rounded-xl bg-gradient-to-r from-[#0f172a] via-[#131f33] to-[#1e293b] text-white border border-[#b8975a]/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#e2c690]">
                    <Scale className="h-4 w-4" />
                    <span>Buscar Dados Oficiais nos Tribunais (e-SAJ TJSP · DataJud CNJ · DJEN PJe)</span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Preenche automaticamente <strong>Vara, Comarca, Classe, Valor da Causa, Data de Distribuição, Partes e Movimentações</strong>. Para processos eproc muito recentes ainda não indexados, o sistema usa automaticamente os dados da planilha + o Foro oficial TJSP.
                  </p>
                  {enrichProgress.total > 0 && (
                    <div className="pt-1.5 space-y-1">
                      <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#b8975a] to-emerald-400 transition-all duration-300"
                          style={{
                            width: `${Math.round((enrichProgress.done / Math.max(1, enrichProgress.total)) * 100)}%`,
                          }}
                        />
                      </div>
                      <p className="text-[10px] text-slate-300">
                        Consultados: <strong>{enrichProgress.done} / {enrichProgress.total}</strong> ·{' '}
                        <span className="text-emerald-300 font-bold">
                          {enrichProgress.enriched} enriquecido(s) no tribunal
                        </span>
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {enriching ? (
                    <button
                      type="button"
                      onClick={() => {
                        stopEnrichRef.current = true;
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <PauseCircle className="h-4 w-4" />
                      <span>Pausar Consulta</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={stats.selected === 0 || importing}
                      onClick={() => void handleEnrichFromTribunals()}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#0f172a] text-xs font-extrabold shadow-md cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Consultar Tribunais ({stats.selected})</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Filtros e Tabela de Prévia */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'new', label: `Novos (${stats.newRows})` },
                      { id: 'enriched', label: `Enriquecidos (${stats.enriched})` },
                      { id: 'existing', label: `Já cadastrados (${stats.existing})` },
                      { id: 'all', label: `Todos (${stats.total})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTableFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        tableFilter === f.id
                          ? 'bg-[#0f172a] text-[#e2c690]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Filtrar CNJ, parte, comarca..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="max-h-[340px] overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900 text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="px-3 py-2.5 w-8">
                          <input
                            type="checkbox"
                            checked={stats.newRows > 0 && stats.selected === stats.newRows}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setRows((prev) =>
                                prev.map((r) => (r.alreadyExists ? r : { ...r, selected: checked }))
                              );
                            }}
                            className="accent-[#b8975a]"
                          />
                        </th>
                        <th className="px-3 py-2.5">Processo CNJ</th>
                        <th className="px-3 py-2.5">Partes (Autor × Réu)</th>
                        <th className="px-3 py-2.5">Classe</th>
                        <th className="px-3 py-2.5">Juízo / Comarca</th>
                        <th className="px-3 py-2.5">Valor</th>
                        <th className="px-3 py-2.5">Status / Fonte</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                      {filteredRows.map((r) => (
                        <tr
                          key={r.cleanDigits}
                          className={
                            r.alreadyExists
                              ? 'opacity-55 bg-slate-50/70 dark:bg-slate-900/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                          }
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              disabled={r.alreadyExists}
                              checked={r.selected}
                              onChange={() =>
                                setRows((prev) =>
                                  prev.map((item) =>
                                    item.cleanDigits === r.cleanDigits
                                      ? { ...item, selected: !item.selected }
                                      : item
                                  )
                                )
                              }
                              className="accent-[#b8975a]"
                            />
                          </td>
                          <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {r.processNumber}
                            {r.distributionDate && (
                              <span className="block font-sans text-[10px] font-normal text-slate-400">
                                Dist.: {r.distributionDate.split('-').reverse().join('/')}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 max-w-[220px]">
                            <span className="block font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {r.activeParty || r.clientName}
                            </span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              × {r.passiveParty || r.opposingParty || '—'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300 max-w-[160px] truncate">
                            {r.lawsuitClass}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300 max-w-[200px]">
                            <span className="block truncate">{r.court}</span>
                            <span className="block text-[10px] text-slate-400 truncate">{r.comarca}</span>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap font-bold text-[#8c6b39] dark:text-[#e2c690]">
                            {r.valueOfCause || '—'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {r.alreadyExists ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                                Já cadastrado
                              </span>
                            ) : r.lookupStatus === 'loading' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-600 dark:text-sky-400">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Consultando...
                              </span>
                            ) : r.lookupStatus === 'enriched' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                                <Check className="h-3 w-3" />
                                {r.lookupSource || 'Tribunal'}
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {r.lookupSource || (r.detectedSystem === 'eproc' ? 'eproc · Foro TJSP' : 'Planilha')}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {step === 'done' && importReport && (
            <div className="py-6 text-center space-y-4">
              <CheckCircle2 className="h-14 w-14 text-emerald-500 mx-auto" />
              <div>
                <h4 className="text-xl font-serif font-bold text-slate-900 dark:text-white">
                  Migração Concluída com Sucesso!
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Os processos já estão ativos na carteira e vinculados dentro de <strong>Clientes &amp; Pastas</strong>.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-2xl mx-auto">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400 block">
                    Processos Cadastrados
                  </span>
                  <strong className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">
                    {importReport.importedLawsuits}
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800">
                  <span className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-400 block">
                    Movimentações Salvas
                  </span>
                  <strong className="text-2xl font-extrabold text-sky-700 dark:text-sky-300">
                    {importReport.importedMovements}
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                  <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400 block">
                    Clientes Criados
                  </span>
                  <strong className="text-2xl font-extrabold text-amber-700 dark:text-amber-300">
                    {importReport.createdClients}
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Pastas Sincronizadas
                  </span>
                  <strong className="text-2xl font-extrabold text-slate-800 dark:text-slate-100">
                    {importReport.ensuredFolders}
                  </strong>
                </div>
              </div>
              {importReport.errors.length > 0 && (
                <div className="max-w-2xl mx-auto text-left p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 space-y-1 max-h-32 overflow-y-auto">
                  <strong className="block">Avisos ({importReport.errors.length}):</strong>
                  {importReport.errors.map((e, idx) => (
                    <p key={idx}>• {e}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-900/70 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {step === 'review' ? (
            <>
              <button
                type="button"
                disabled={enriching || importing}
                onClick={() => setStep('upload')}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
              >
                ← Trocar Planilha
              </button>
              <div className="flex items-center gap-2">
                {importing && (
                  <span className="text-xs font-semibold text-slate-500">
                    Salvando {importProgress.done}/{importProgress.total}...
                  </span>
                )}
                <button
                  type="button"
                  disabled={enriching || importing || stats.selected === 0}
                  onClick={() => void handleBatchImport()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-md cursor-pointer disabled:opacity-50"
                >
                  {importing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  <span>
                    {importing
                      ? `Importando ${importProgress.done}/${importProgress.total}...`
                      : `Cadastrar ${stats.selected} Processo${stats.selected === 1 ? '' : 's'} em Processos Ativos + Pasta`}
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div className="w-full flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer"
              >
                {step === 'done' ? 'Concluir e Ver Carteira' : 'Fechar'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
