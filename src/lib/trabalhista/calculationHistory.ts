import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import {
  createEmptyProfile,
  serializeFolderProfile,
} from '@/lib/clientFolderProfile';
import {
  normalizeClientName,
  type UnifiedClientLawsuit,
  type UnifiedClientRecord,
} from '@/lib/unifiedClientDirectory';
import type { ClientFolder, FolderChecklistItem, FolderFileItem } from '@/lib/types';
import type {
  DadosProcessuais,
  ExtractionAuditLog,
  TrabalhistaFormValues,
} from './schema';
import type { TrabalhistaLiquidationResult } from './calculatorEngine';
import { buildPjeCalcSummaryData } from './pjeCalcReport';

const FOLDERS_LOCAL_KEY = 'ts_advbox_client_folders_v1';
const CALC_HISTORY_LOCAL_KEY = 'ts_advbox_clt_calc_history_v1';
const PENDING_OPEN_CALC_KEY = 'ts_advbox_clt_pending_open_calc_v1';

const TRABALHISTA_DEFAULT_CHECKLIST_LABELS = [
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
];

export interface SavedTrabalhistaCalculationSummary {
  brutoReclamanteCents: number;
  liquidoReclamanteCents: number;
  totalGeralLiquidadoCents: number;
  totalDevidoReclamadoCents: number;
  verbasRescisoriasBrutoCents: number;
  dataLiquidacao: string;
  avos13Detalhe: string;
}

export interface SavedTrabalhistaCalculation {
  id: string;
  savedAt: string;
  title: string;
  clientName: string;
  folderId: string | null;
  clientId: string | null;
  dadosProcessuais: DadosProcessuais;
  form: TrabalhistaFormValues;
  auditLog: ExtractionAuditLog | null;
  summary: SavedTrabalhistaCalculationSummary;
}

function readLocalFolders(): ClientFolder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(FOLDERS_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ClientFolder[]) : [];
  } catch {
    return [];
  }
}

function writeLocalFolders(folders: ClientFolder[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(FOLDERS_LOCAL_KEY, JSON.stringify(folders));
  } catch {
    // ignora quota
  }
}

function readLocalCalcHistory(): SavedTrabalhistaCalculation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CALC_HISTORY_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedTrabalhistaCalculation[]) : [];
  } catch {
    return [];
  }
}

function writeLocalCalcHistory(items: SavedTrabalhistaCalculation[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CALC_HISTORY_LOCAL_KEY, JSON.stringify(items.slice(0, 60)));
  } catch {
    // ignora quota
  }
}

function makeDefaultTrabalhistaChecklist(): FolderChecklistItem[] {
  return TRABALHISTA_DEFAULT_CHECKLIST_LABELS.map((label, idx) => ({
    id: `chk-${idx + 1}-${Date.now()}`,
    label,
    required: true,
    checked: false,
  }));
}

function sanitizeSegment(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Busca automaticamente se um cliente ou processo (CNJ ou nome do reclamante)
 * já existe no Diretório Unificado (Clientes Cadastrados, Pastas ou Processos Ativos).
 */
export function findMatchingUnifiedClient(
  directory: UnifiedClientRecord[],
  query: { reclamante?: string; numeroProcesso?: string }
): { client: UnifiedClientRecord; lawsuit: UnifiedClientLawsuit | null } | null {
  const cleanCnj = String(query.numeroProcesso || '').trim();
  if (cleanCnj) {
    for (const client of directory) {
      const ls = client.lawsuits.find((l) => l.process_number.trim() === cleanCnj);
      if (ls) return { client, lawsuit: ls };
    }
  }

  const normName = normalizeClientName(query.reclamante || '');
  if (normName.length >= 4) {
    const exact = directory.find((c) => normalizeClientName(c.fullName) === normName);
    if (exact) return { client: exact, lawsuit: exact.lawsuits[0] || null };

    if (normName.length >= 6) {
      const partial = directory.find((c) => {
        const cn = normalizeClientName(c.fullName);
        return cn.length >= 6 && (cn.includes(normName) || normName.includes(cn));
      });
      if (partial) return { client: partial, lawsuit: partial.lawsuits[0] || null };
    }
  }

  return null;
}

/**
 * Extrai todos os cálculos trabalhistas salvos dentro de uma Pasta do Cliente.
 */
export function extractCalculationsFromFolder(
  folder: ClientFolder
): SavedTrabalhistaCalculation[] {
  const fromFiles: SavedTrabalhistaCalculation[] = [];
  for (const f of folder.files || []) {
    if (f.kind === 'clt_calculation' && f.calculationSnapshot) {
      const snap = f.calculationSnapshot as unknown as SavedTrabalhistaCalculation;
      if (snap && snap.id && snap.form) {
        fromFiles.push({
          ...snap,
          folderId: snap.folderId || folder.id,
        });
      }
    }
  }

  // Mescla também registros locais vinculados a esta pasta ou mesmo nome normalizado
  const localAll = readLocalCalcHistory();
  const folderNorm = normalizeClientName(folder.client_name);
  const seen = new Set(fromFiles.map((c) => c.id));
  for (const loc of localAll) {
    if (seen.has(loc.id)) continue;
    const matchById = loc.folderId && loc.folderId === folder.id;
    const matchByName =
      folderNorm.length >= 4 && normalizeClientName(loc.clientName) === folderNorm;
    if (matchById || matchByName) {
      fromFiles.push({ ...loc, folderId: folder.id });
      seen.add(loc.id);
    }
  }

  return fromFiles.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
}

/**
 * Carrega o histórico consolidado de todos os cálculos trabalhistas (Supabase + local).
 */
export async function loadAllSavedCalculations(): Promise<SavedTrabalhistaCalculation[]> {
  const merged = new Map<string, SavedTrabalhistaCalculation>();

  for (const loc of readLocalCalcHistory()) {
    if (loc?.id) merged.set(loc.id, loc);
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from('client_folders')
        .select('id, client_name, files')
        .order('updated_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        for (const row of data as Array<{ id: string; client_name: string; files?: FolderFileItem[] }>) {
          for (const f of row.files || []) {
            if (f.kind === 'clt_calculation' && f.calculationSnapshot) {
              const snap = f.calculationSnapshot as unknown as SavedTrabalhistaCalculation;
              if (snap?.id && snap?.form) {
                merged.set(snap.id, {
                  ...snap,
                  folderId: row.id,
                  clientName: snap.clientName || row.client_name,
                });
              }
            }
          }
        }
      }
    } catch {
      // fallback local já carregado
    }
  }

  return Array.from(merged.values()).sort((a, b) =>
    (b.savedAt || '').localeCompare(a.savedAt || '')
  );
}

/**
 * Salva o cálculo trabalhista dentro da Pasta do Cliente (Supabase `client_folders.files` + espelho local).
 * Se o cliente ainda não tiver Pasta, cria automaticamente uma Pasta Trabalhista com a ficha pré-preenchida.
 */
export async function saveCalculationToClientFolder(params: {
  form: TrabalhistaFormValues;
  result: TrabalhistaLiquidationResult;
  auditLog: ExtractionAuditLog | null;
  existingCalcId?: string | null;
}): Promise<{
  saved: SavedTrabalhistaCalculation;
  folderId: string;
  folderCreated: boolean;
  storageMode: 'supabase' | 'local';
}> {
  const { form, result, auditLog, existingCalcId } = params;
  const dp = form.dadosProcessuais;
  const pje = buildPjeCalcSummaryData(form, result);
  const clientName =
    dp.reclamante.trim() ||
    (pje.reclamante !== 'RECLAMANTE (NÃO INFORMADO)' ? pje.reclamante : '') ||
    'Cliente Trabalhista';

  const nowIso = new Date().toISOString();
  const calcId = existingCalcId || `calc-${Date.now()}`;
  const procShort = dp.numeroProcesso.trim() || pje.numeroProcesso;
  const title =
    procShort && procShort !== '—'
      ? `Planilha PJe-Calc — ${clientName} (${procShort})`
      : `Planilha PJe-Calc — ${clientName}`;

  const baseSnapshot: SavedTrabalhistaCalculation = {
    id: calcId,
    savedAt: nowIso,
    title,
    clientName,
    folderId: dp.linkedFolderId || null,
    clientId: dp.linkedClientId || null,
    dadosProcessuais: { ...dp },
    form: JSON.parse(JSON.stringify(form)) as TrabalhistaFormValues,
    auditLog: auditLog ? (JSON.parse(JSON.stringify(auditLog)) as ExtractionAuditLog) : null,
    summary: {
      brutoReclamanteCents: pje.brutoDevidoReclamanteCents,
      liquidoReclamanteCents: pje.liquidoDevidoReclamanteCents,
      totalGeralLiquidadoCents: result.totalGeralLiquidadoCents,
      totalDevidoReclamadoCents: pje.totalDevidoReclamadoCents,
      verbasRescisoriasBrutoCents: result.verbasRescisoriasBrutoCents,
      dataLiquidacao: form.liquidacaoHonorarios.dataBaseLiquidacao,
      avos13Detalhe: result.avos13Detalhe,
    },
  };

  const makeFileEntry = (folderId: string): FolderFileItem => {
    const snapWithFolder: SavedTrabalhistaCalculation = {
      ...baseSnapshot,
      folderId,
      form: {
        ...baseSnapshot.form,
        dadosProcessuais: {
          ...baseSnapshot.form.dadosProcessuais,
          linkedFolderId: folderId,
        },
      },
    };
    const dateBr = nowIso.slice(0, 10).split('-').reverse().join('-');
    const stdName = `Planilha PJe-Calc - ${sanitizeSegment(clientName)}${procShort && procShort !== '—' ? ` - ${sanitizeSegment(procShort)}` : ''} (${dateBr}).pdf`;
    return {
      id: `clt-calc-${calcId}`,
      originalName: stdName,
      standardName: stdName,
      sizeKb: Math.max(12, Math.round(JSON.stringify(snapWithFolder).length / 1024)),
      checklistItemId: null,
      uploadedAt: nowIso,
      kind: 'clt_calculation',
      calculationSnapshot: snapWithFolder as unknown as Record<string, unknown>,
    };
  };

  let targetFolderId = dp.linkedFolderId || '';
  let folderCreated = false;
  let storageMode: 'supabase' | 'local' = 'local';

  // 1. Tenta salvar no Supabase (`client_folders`)
  if (isSupabaseConfigured) {
    try {
      let matchedFolder: ClientFolder | null = null;

      if (targetFolderId) {
        const { data } = await supabase
          .from('client_folders')
          .select('*')
          .eq('id', targetFolderId)
          .maybeSingle();
        if (data) matchedFolder = data as ClientFolder;
      }

      if (!matchedFolder) {
        const { data: allDbFolders } = await supabase
          .from('client_folders')
          .select('*')
          .order('updated_at', { ascending: false });
        if (Array.isArray(allDbFolders)) {
          const normClient = normalizeClientName(clientName);
          matchedFolder =
            (allDbFolders as ClientFolder[]).find(
              (f) => normalizeClientName(f.client_name) === normClient
            ) || null;
        }
      }

      if (matchedFolder) {
        targetFolderId = matchedFolder.id;
        const entry = makeFileEntry(targetFolderId);
        const existingFiles = Array.isArray(matchedFolder.files) ? matchedFolder.files : [];
        const nextFiles = [
          entry,
          ...existingFiles.filter((f) => f.id !== entry.id),
        ];
        const { error } = await supabase
          .from('client_folders')
          .update({ files: nextFiles, updated_at: nowIso })
          .eq('id', targetFolderId);
        if (!error) {
          storageMode = 'supabase';
        }
      } else {
        // Cria Pasta Trabalhista automaticamente para o cliente!
        const profile = createEmptyProfile({ client_name: clientName });
        profile.fullName = clientName;
        profile.opposingParty = dp.reclamada.trim();
        profile.linkedClientId = dp.linkedClientId || '';

        const tempId = `folder-clt-${Date.now()}`;
        const entry = makeFileEntry(tempId);
        const { data: inserted, error } = await supabase
          .from('client_folders')
          .insert({
            client_name: clientName,
            client_whatsapp: '',
            case_type: 'Trabalhista',
            checklist: makeDefaultTrabalhistaChecklist(),
            files: [entry],
            notes: serializeFolderProfile(profile),
            created_at: nowIso,
            updated_at: nowIso,
          })
          .select('id')
          .single();

        if (!error && inserted?.id) {
          targetFolderId = String(inserted.id);
          folderCreated = true;
          storageMode = 'supabase';
          // Atualiza o folderId definitivo dentro do snapshot salvo
          const finalEntry = makeFileEntry(targetFolderId);
          await supabase
            .from('client_folders')
            .update({ files: [finalEntry], updated_at: nowIso })
            .eq('id', targetFolderId);
        }
      }
    } catch {
      // Fallback para armazenamento local abaixo
    }
  }

  // 2. Sincroniza também com localStorage (`client_folders` + histórico CLT)
  const localFolders = readLocalFolders();
  if (!targetFolderId) {
    const normClient = normalizeClientName(clientName);
    const localMatch = localFolders.find(
      (f) => normalizeClientName(f.client_name) === normClient
    );
    if (localMatch) {
      targetFolderId = localMatch.id;
    } else {
      targetFolderId = `folder-local-${Date.now()}`;
      folderCreated = true;
      const profile = createEmptyProfile({ client_name: clientName });
      profile.fullName = clientName;
      profile.opposingParty = dp.reclamada.trim();
      profile.linkedClientId = dp.linkedClientId || '';
      localFolders.unshift({
        id: targetFolderId,
        client_name: clientName,
        client_whatsapp: '',
        case_type: 'Trabalhista',
        checklist: makeDefaultTrabalhistaChecklist(),
        files: [],
        notes: serializeFolderProfile(profile),
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
  }

  const finalEntry = makeFileEntry(targetFolderId);
  const finalSaved = finalEntry.calculationSnapshot as unknown as SavedTrabalhistaCalculation;

  const updatedLocalFolders = localFolders.map((f) =>
    f.id === targetFolderId
      ? {
          ...f,
          files: [finalEntry, ...(f.files || []).filter((it) => it.id !== finalEntry.id)],
          updated_at: nowIso,
        }
      : f
  );
  writeLocalFolders(updatedLocalFolders);

  const localHist = readLocalCalcHistory();
  writeLocalCalcHistory([finalSaved, ...localHist.filter((c) => c.id !== finalSaved.id)]);

  return {
    saved: finalSaved,
    folderId: targetFolderId,
    folderCreated,
    storageMode,
  };
}

/**
 * Exclui um cálculo salvo do histórico e da Pasta do Cliente.
 */
export async function deleteSavedCalculation(
  calcId: string,
  folderId?: string | null
): Promise<void> {
  const fileEntryId = `clt-calc-${calcId}`;

  writeLocalCalcHistory(readLocalCalcHistory().filter((c) => c.id !== calcId));

  const localFolders = readLocalFolders().map((f) => ({
    ...f,
    files: (f.files || []).filter((it) => it.id !== fileEntryId),
  }));
  writeLocalFolders(localFolders);

  if (isSupabaseConfigured && folderId) {
    try {
      const { data } = await supabase
        .from('client_folders')
        .select('files')
        .eq('id', folderId)
        .maybeSingle();
      if (data && Array.isArray(data.files)) {
        const nextFiles = (data.files as FolderFileItem[]).filter((f) => f.id !== fileEntryId);
        await supabase
          .from('client_folders')
          .update({ files: nextFiles, updated_at: new Date().toISOString() })
          .eq('id', folderId);
      }
    } catch {
      // ignora
    }
  }
}

/** Marca um cálculo salvo para ser reaberto automaticamente ao navegar para a Calculadora */
export function setPendingCalculationToOpen(calc: SavedTrabalhistaCalculation): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(PENDING_OPEN_CALC_KEY, JSON.stringify(calc));
  } catch {
    // ignora
  }
}

export function consumePendingCalculationToOpen(): SavedTrabalhistaCalculation | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(PENDING_OPEN_CALC_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_OPEN_CALC_KEY);
    return JSON.parse(raw) as SavedTrabalhistaCalculation;
  } catch {
    return null;
  }
}
