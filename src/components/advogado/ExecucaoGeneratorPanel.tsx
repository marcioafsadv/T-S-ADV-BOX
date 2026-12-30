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
  HardDrive,
  Scale,
  RefreshCw,
  Upload,
  X,
  ShieldCheck,
  CloudUpload,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Search,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { readOfficeConfigLocal } from '@/lib/officeConfig';
import type {
  ClientFolder,
  FolderFileItem,
  PreLawsuitAttachment,
  PreLawsuitCaseData,
} from '@/lib/types';
import type { CivelIndexMode, CivelInterestRegime } from '@/lib/civel/schema';
import {
  computeTextSha256,
  formatCentsBRL,
  formatIsoDateBr,
  isTaxaLegalRegime,
  resolveInterestRegime,
} from '@/lib/civel/calculatorEngine';
import { openCivelPdfReport } from '@/lib/civel/civelPdfReport';
import {
  parseInlineMarkdown,
  type PetitionDocBlock,
} from '@/lib/peticoes/documentAst';
import { openExecucaoPetitionPdfReport } from '@/lib/peticoes/execucaoPdfReport';
import {
  buildDefaultExecucaoFormState,
  buildExecucaoPetitionDocument,
  computeExecucaoCalculation,
  mergeExtractionIntoExecucaoForm,
  type ExecucaoExtractionPayload,
  type ExecucaoPetitionFormState,
} from '@/lib/peticoes/execucaoExtrajudicial';

const CLIENT_FOLDERS_STORAGE_KEY = 'ts_advbox_client_folders_v1';

interface PreLawsuitEntry {
  folderId: string;
  clientName: string;
  itemId: string;
  caseData: PreLawsuitCaseData;
  uploadedAt: string;
}

interface AnalyzedFileHash {
  fileName: string;
  sha256: string;
  sizeBytes: number;
  source: 'google_drive' | 'upload_local';
}

const SLOT_LABELS: Record<string, string> = {
  ata_sentenca: 'Ata / Sentença',
  contrato_honorarios: 'Contrato de Honorários',
  procuracao: 'Procuração',
  peticao_inicial_origem: 'Inicial Origem (TRT)',
  conversas_whatsapp: 'WhatsApp',
  notificacao_cobranca: 'Notificação',
  calculo_planilha: 'Cálculo',
  peticao_gerada: 'Petição Gerada',
  outros: 'Outro',
};

function sanitizeDriveSegment(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PRIORITY_SLOTS = new Set([
  'ata_sentenca',
  'contrato_honorarios',
  'peticao_inicial_origem',
]);

function parseMoneyBr(raw?: string | null): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return 0;
  const normalized =
    cleaned.includes(',') && cleaned.includes('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.includes(',')
        ? cleaned.replace(',', '.')
        : cleaned;
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function parsePctBr(raw?: string | null): number {
  if (!raw) return 15;
  const cleaned = raw.replace(/[^\d.,]/g, '').replace(',', '.');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 15;
}

function isEntryCompleted(entry: PreLawsuitEntry): boolean {
  return entry.caseData.status === 'DISTRIBUIDO' || Boolean(entry.caseData.generatorCompletedAt);
}

export default function ExecucaoGeneratorPanel() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [queueFilter, setQueueFilter] = useState<'pending' | 'completed'>('pending');
  const [caseSearch, setCaseSearch] = useState('');
  const [loadingCases, setLoadingCases] = useState(true);
  const [preLawsuits, setPreLawsuits] = useState<PreLawsuitEntry[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedAttachmentIds, setSelectedAttachmentIds] = useState<string[]>([]);
  const [localExtraFiles, setLocalExtraFiles] = useState<File[]>([]);
  const [extraInstruction, setExtraInstruction] = useState('');

  const [form, setForm] = useState<ExecucaoPetitionFormState>(() => buildDefaultExecucaoFormState());
  const [aiFilledFields, setAiFilledFields] = useState<Set<string>>(new Set());
  const [extraction, setExtraction] = useState<ExecucaoExtractionPayload | null>(null);
  const [extractionModel, setExtractionModel] = useState<string | null>(null);
  const [analyzedHashes, setAnalyzedHashes] = useState<AnalyzedFileHash[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  // Índices oficiais BCB
  const [bcbRates, setBcbRates] = useState<Record<string, number>>({});
  const [taxaLegalRates, setTaxaLegalRates] = useState<Record<string, number>>({});
  const [loadingBcb, setLoadingBcb] = useState(false);
  const [bcbStatus, setBcbStatus] = useState<string | null>(null);

  // Ações de exportação
  const [exportingDocx, setExportingDocx] = useState(false);
  const [savingToDrive, setSavingToDrive] = useState(false);
  const [driveSavedInfo, setDriveSavedInfo] = useState<{
    executadoName?: string;
    petitionUrl?: string;
    calcUrl?: string;
    folderUrl?: string;
    pathLabel: string;
    petitionFileName: string;
    calcFileName: string;
  } | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [auditHash, setAuditHash] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const office = useMemo(() => readOfficeConfigLocal(), []);

  const fetchPreLawsuitEntries = async (): Promise<PreLawsuitEntry[]> => {
    let folders: ClientFolder[] = [];
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('client_folders')
        .select('*')
        .order('updated_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        folders = data as ClientFolder[];
      }
    }
    if (folders.length === 0) {
      try {
        const raw = localStorage.getItem(CLIENT_FOLDERS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) folders = parsed as ClientFolder[];
        }
      } catch {
        // ignora
      }
    }

    const entries: PreLawsuitEntry[] = [];
    for (const folder of folders) {
      const files = Array.isArray(folder.files) ? folder.files : [];
      for (const f of files as FolderFileItem[]) {
        if (f.kind === 'pre_lawsuit_case' && f.preLawsuitData) {
          entries.push({
            folderId: folder.id,
            clientName: folder.client_name,
            itemId: f.id,
            caseData: f.preLawsuitData,
            uploadedAt: f.uploadedAt || folder.updated_at || '',
          });
        }
      }
    }
    entries.sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
    return entries;
  };

  // Carrega todos os dossiês de "Processos a Distribuir" das Pastas dos Clientes (Supabase + localStorage)
  const loadPreLawsuits = async () => {
    setLoadingCases(true);
    try {
      const entries = await fetchPreLawsuitEntries();
      setPreLawsuits(entries);
    } finally {
      setLoadingCases(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const entries = await fetchPreLawsuitEntries();
        if (!cancelled) setPreLawsuits(entries);
      } finally {
        if (!cancelled) setLoadingCases(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const pendingPreLawsuits = useMemo(
    () => preLawsuits.filter((e) => !isEntryCompleted(e)),
    [preLawsuits]
  );

  const completedPreLawsuits = useMemo(
    () => preLawsuits.filter((e) => isEntryCompleted(e)),
    [preLawsuits]
  );

  const completedPreLawsuitsCount = completedPreLawsuits.length;
  const activeQueueList = queueFilter === 'pending' ? pendingPreLawsuits : completedPreLawsuits;

  const filteredQueuePreLawsuits = useMemo(() => {
    const q = caseSearch.trim().toLowerCase();
    if (!q) return activeQueueList;
    return activeQueueList.filter((e) => {
      const hay = [
        e.clientName,
        e.caseData.opposingPartyName,
        e.caseData.originProcessNumber || '',
        e.caseData.opposingPartyCpfCnpj || '',
        e.caseData.actionType || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [activeQueueList, caseSearch]);

  const selectedEntry = useMemo(
    () => activeQueueList.find((e) => `${e.folderId}::${e.itemId}` === selectedKey) || null,
    [activeQueueList, selectedKey]
  );

  const handleSelectCase = (entry: PreLawsuitEntry) => {
    const key = `${entry.folderId}::${entry.itemId}`;
    if (selectedKey === key) {
      setSelectedKey(null);
      return;
    }
    setSelectedKey(key);
    setAnalyzeError(null);
    setExtraction(null);
    setAnalyzedHashes([]);
    setDriveSavedInfo(null);
    setAuditHash(null);

    // Pré-seleciona automaticamente Ata/Sentença, Contrato de Honorários e Inicial Origem (ou todos com Drive ID se não houver match)
    const attachments = entry.caseData.attachments || [];
    const preferred = attachments
      .filter((a) => PRIORITY_SLOTS.has(a.slot) && Boolean(a.driveFileId))
      .map((a) => a.id);
    const fallback = attachments.filter((a) => Boolean(a.driveFileId)).slice(0, 5).map((a) => a.id);
    setSelectedAttachmentIds(preferred.length > 0 ? preferred : fallback);

    // Pré-carrega os metadados já existentes na pasta de Processos a Distribuir
    const base = buildDefaultExecucaoFormState();
    const estValue = parseMoneyBr(entry.caseData.estimatedValue);
    const finePct = parsePctBr(entry.caseData.finePercent);

    setForm({
      ...base,
      executadoNome: entry.caseData.opposingPartyName || '',
      executadoCpf: entry.caseData.opposingPartyCpfCnpj || '',
      numeroProcessoOrigem: entry.caseData.originProcessNumber || '',
      valorCausaOriginal: estValue,
      percentualMultaContratual: finePct,
    });
    setAiFilledFields(new Set());
  };

  const toggleAttachment = (attId: string) => {
    setSelectedAttachmentIds((prev) =>
      prev.includes(attId) ? prev.filter((id) => id !== attId) : [...prev, attId]
    );
  };

  const fetchBcbSeries = async (
    mode: CivelIndexMode,
    startIso: string,
    endIso: string,
    regimeOverride?: CivelInterestRegime
  ) => {
    const effRegime = regimeOverride ?? resolveInterestRegime(form);
    const wantsTaxaLegal =
      effRegime === 'taxa_legal_tema_1368' || effRegime === 'taxa_legal_transicao';
    if ((mode === 'manual' && !wantsTaxaLegal) || !startIso || !endIso) return;
    setLoadingBcb(true);
    setBcbStatus(null);
    try {
      if (wantsTaxaLegal && mode === 'IPCA') {
        const res = await fetch(
          `/api/bcb/indices?index=TAXA_LEGAL&start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`
        );
        const json = (await res.json()) as {
          rates?: Record<string, number>;
          ipcaRates?: Record<string, number>;
          error?: string;
        };
        if (res.ok && json.rates) {
          setTaxaLegalRates(json.rates);
          if (json.ipcaRates) setBcbRates(json.ipcaRates);
          setBcbStatus(
            `IPCA + Taxa Legal (SELIC − IPCA) BCB sincronizados (${Object.keys(json.rates).length} competências)`
          );
        } else {
          setBcbStatus(json.error || 'Série Taxa Legal BCB indisponível para o período.');
        }
        return;
      }

      if (mode !== 'manual') {
        const res = await fetch(
          `/api/bcb/indices?index=${encodeURIComponent(mode)}&start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`
        );
        const json = (await res.json()) as {
          rates?: Record<string, number>;
          count?: number;
          error?: string;
        };
        if (res.ok && json.rates) {
          setBcbRates(json.rates);
          setBcbStatus(
            `${mode} BCB sincronizado (${Object.keys(json.rates).length} competência${Object.keys(json.rates).length === 1 ? '' : 's'})`
          );
        } else {
          setBcbStatus(json.error || `Série ${mode} ainda sem divulgação para o período selecionado.`);
        }
      }

      if (wantsTaxaLegal) {
        const tlRes = await fetch(
          `/api/bcb/indices?index=TAXA_LEGAL&start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`
        );
        const tlJson = (await tlRes.json().catch(() => ({}))) as {
          rates?: Record<string, number>;
        };
        if (tlRes.ok && tlJson.rates) {
          setTaxaLegalRates(tlJson.rates);
          setBcbStatus(
            `Taxa Legal BCB (SELIC − IPCA) sincronizada (${Object.keys(tlJson.rates).length} competências)`
          );
        }
      }
    } catch {
      setBcbStatus('Não foi possível consultar a série oficial do BCB agora.');
    } finally {
      setLoadingBcb(false);
    }
  };

  // Cálculo determinístico em tempo real
  const { civelState, calcResult, usedMinimumWageFloor } = useMemo(
    () => computeExecucaoCalculation(form, bcbRates, taxaLegalRates),
    [form, bcbRates, taxaLegalRates]
  );

  // Petição estruturada (AST único que alimenta Prévia, DOCX OOXML e Impressão/PDF)
  const petitionDoc = useMemo(
    () =>
      buildExecucaoPetitionDocument({
        form,
        calcResult,
        usedMinimumWageFloor,
        office,
        auditHash,
      }),
    [form, calcResult, usedMinimumWageFloor, office, auditHash]
  );
  const fullText = petitionDoc.plainText;
  const pendingPlaceholders = petitionDoc.pendingPlaceholders;

  // Analisa os anexos selecionados (direto do Google Drive + eventuais locais) via Gemini
  const handleAnalyzeWithAi = async () => {
    setAnalyzeError(null);
    const chosenAttachments: PreLawsuitAttachment[] = (selectedEntry?.caseData.attachments || []).filter(
      (a) => selectedAttachmentIds.includes(a.id) && Boolean(a.driveFileId)
    );

    if (chosenAttachments.length === 0 && localExtraFiles.length === 0) {
      setAnalyzeError(
        'Selecione ao menos um arquivo sincronizado no Google Drive da pasta acima (ou anexe PDFs locais).'
      );
      return;
    }

    setAnalyzing(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) {
        setAnalyzeError('Sessão expirada. Faça login novamente no painel.');
        return;
      }

      const fd = new FormData();
      fd.append(
        'driveAttachments',
        JSON.stringify(
          chosenAttachments.map((a) => ({
            driveFileId: a.driveFileId,
            fileName: a.originalName || a.standardName,
            slot: a.slot,
          }))
        )
      );
      if (selectedEntry) {
        fd.append(
          'caseContext',
          JSON.stringify({
            clienteExequente: selectedEntry.clientName,
            executado: selectedEntry.caseData.opposingPartyName,
            cpfCnpj: selectedEntry.caseData.opposingPartyCpfCnpj,
            qualificacaoAnotada: selectedEntry.caseData.opposingPartyQualification,
            processoOrigem: selectedEntry.caseData.originProcessNumber,
            valorEstimado: selectedEntry.caseData.estimatedValue,
            percentualMulta: selectedEntry.caseData.finePercent,
            notasEmail: selectedEntry.caseData.emailNotes,
          })
        );
      }
      if (extraInstruction.trim()) {
        fd.append('extraInstruction', extraInstruction.trim());
      }
      for (const f of localExtraFiles) {
        fd.append('localFiles', f);
      }

      const res = await fetch('/api/peticoes/execucao-extrajudicial', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });

      const json = (await res.json()) as {
        success?: boolean;
        model?: string;
        fileHashes?: AnalyzedFileHash[];
        extracted?: ExecucaoExtractionPayload;
        error?: string;
      };

      if (!res.ok || !json.success || !json.extracted) {
        setAnalyzeError(json.error || 'Não foi possível extrair os dados dos documentos.');
        return;
      }

      const { nextState, aiFilledFields: filled } = mergeExtractionIntoExecucaoForm(
        form,
        json.extracted
      );
      setForm(nextState);
      setAiFilledFields(new Set(filled));
      setExtraction(json.extracted);
      setExtractionModel(json.model || null);
      setAnalyzedHashes(json.fileHashes || []);

      // Gera hash SHA-256 de auditoria do conjunto
      const hashPayload = JSON.stringify({
        state: nextState,
        files: (json.fileHashes || []).map((f) => f.sha256),
      });
      const digest = await computeTextSha256(hashPayload);
      setAuditHash(digest);

      // Se a IA extraiu data da audiência e o índice é oficial BCB, já busca os índices do Banco Central
      if (nextState.dataEventoIso && nextState.indexMode !== 'manual') {
        void fetchBcbSeries(
          nextState.indexMode,
          nextState.dataEventoIso,
          nextState.dataLiquidacaoIso
        );
      }
    } catch (err: unknown) {
      setAnalyzeError(
        err instanceof Error ? err.message : 'Erro inesperado ao consultar a IA.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const generateDocxBlob = async (): Promise<{ blob: Blob; fileName: string }> => {
    const cleanExec = (form.executadoNome || 'EXECUTADO')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase()
      .slice(0, 48);
    const title = `EXECUCAO_TITULO_EXTRAJUDICIAL_${cleanExec}`;

    const res = await fetch('/api/ged/export-docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        blocks: petitionDoc.blocks,
        content: fullText,
        includePetitionClosing: true,
      }),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || 'Erro ao gerar arquivo Word timbrado.');
    }
    const blob = await res.blob();
    return { blob, fileName: `${title}.docx` };
  };

  const handleDownloadDocx = async () => {
    setExportingDocx(true);
    try {
      const { blob, fileName } = await generateDocxBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Falha ao baixar .docx');
    } finally {
      setExportingDocx(false);
    }
  };

  const generateCalcPdfBlob = async (
    resolvedHash: string
  ): Promise<{ blob: Blob; fileName: string; mimeType: string }> => {
    const cleanExec = (form.executadoNome || 'EXECUTADO')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase()
      .slice(0, 48);
    const title = `DEMONSTRATIVO_CALCULO_${cleanExec}`;

    const res = await fetch('/api/civel/export-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        state: civelState,
        result: calcResult,
        bcbRates,
        taxaLegalRates,
        office,
        assumptions: [
          `Cláusula penal contratual de ${form.percentualMultaContratual}% sobre o valor da causa originária (${formatCentsBRL(Math.round(form.valorCausaOriginal * 100))}) nos termos do contrato de honorários.`,
          usedMinimumWageFloor
            ? `Aplicado piso contratual mínimo de 01 salário-mínimo (${formatCentsBRL(Math.round(form.salarioMinimoReferencia * 100))}).`
            : '',
          form.numeroProcessoOrigem
            ? `Processo trabalhista originário: ${form.numeroProcessoOrigem}.`
            : '',
        ].filter(Boolean),
        attachmentHashes: analyzedHashes.map((h) => ({ fileName: h.fileName, sha256: h.sha256 })),
        auditHash: resolvedHash,
        auditTimestamp: new Date().toLocaleString('pt-BR'),
      }),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || 'Erro ao gerar PDF do Demonstrativo de Cálculo.');
    }
    const blob = await res.blob();
    return { blob, fileName: `${title}.pdf`, mimeType: 'application/pdf' };
  };

  const handleSaveDocxToDrive = async () => {
    if (!selectedEntry) {
      alert('Selecione primeiro uma pasta em "Processos a Distribuir" para salvar na pasta do cliente.');
      return;
    }
    setSavingToDrive(true);
    setDriveSavedInfo(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) {
        alert('Sessão expirada. Faça login novamente.');
        return;
      }

      const resolvedHash =
        auditHash ||
        (await computeTextSha256(
          JSON.stringify({ form, totalDueCents: calcResult.totalDueCents })
        ));
      if (!auditHash) setAuditHash(resolvedHash);

      // Gera em paralelo a Petição (.docx timbrado 2027) + o Demonstrativo de Cálculo (.pdf igual ao da Calculadora Cível!)
      const [petitionDocx, calcPdf] = await Promise.all([
        generateDocxBlob(),
        generateCalcPdfBlob(resolvedHash),
      ]);

      // Usa exatamente a mesma hierarquia de PreLawsuitsPanel:
      // T&S ADV BOX / Clientes / <NOME DO CLIENTE> / A Distribuir - <NOME DO EXECUTADO>
      const clientFolderName = selectedEntry.clientName.trim() || 'COSTA & FONSECA';
      const cleanOpp =
        sanitizeDriveSegment(
          selectedEntry.caseData.opposingPartyName || form.executadoNome || 'Caso'
        ).slice(0, 48) || 'Novo Caso';
      const subFolderName = `A Distribuir - ${cleanOpp}`;

      const uploadOne = async (blob: Blob, fileName: string, mimeType: string) => {
        const file = new File([blob], fileName, { type: mimeType });
        const fd = new FormData();
        fd.append('file', file);
        fd.append('scope', 'client_folder');
        fd.append('folderName', clientFolderName);
        fd.append('subFolderName', subFolderName);
        fd.append('standardFileName', fileName);

        const uploadRes = await fetch('/api/connectors/google/drive/upload', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: fd,
        });
        const uploadJson = (await uploadRes.json()) as {
          success?: boolean;
          fileId?: string;
          name?: string;
          webViewLink?: string;
          folderUrl?: string;
          sizeBytes?: number;
          error?: string;
        };
        if (!uploadRes.ok || !uploadJson.success) {
          throw new Error(uploadJson.error || `Falha ao salvar ${fileName} no Google Drive.`);
        }
        return uploadJson;
      };

      // Envia a Petição (.docx) e o Cálculo (.pdf) para a mesma pasta do executado no Google Drive
      const petUpload = await uploadOne(
        petitionDocx.blob,
        petitionDocx.fileName,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      const calcUpload = await uploadOne(calcPdf.blob, calcPdf.fileName, calcPdf.mimeType);

      const nowIso = new Date().toISOString();
      const folderUrlFinal = calcUpload.folderUrl || petUpload.folderUrl;

      const petAttachment: PreLawsuitAttachment = {
        id: `patt-pet-${Date.now()}`,
        slot: 'peticao_gerada',
        originalName: petitionDocx.fileName,
        standardName: petUpload.name || petitionDocx.fileName,
        sizeKb: Math.max(1, Math.round((petUpload.sizeBytes || petitionDocx.blob.size) / 1024)),
        uploadedAt: nowIso,
        driveFileId: petUpload.fileId,
        driveWebViewLink: petUpload.webViewLink,
        driveFolderUrl: folderUrlFinal,
        storageProvider: 'google_drive',
      };

      const calcAttachment: PreLawsuitAttachment = {
        id: `patt-calc-${Date.now() + 1}`,
        slot: 'calculo_planilha',
        originalName: calcPdf.fileName,
        standardName: calcUpload.name || calcPdf.fileName,
        sizeKb: Math.max(1, Math.round((calcUpload.sizeBytes || calcPdf.blob.size) / 1024)),
        uploadedAt: nowIso,
        driveFileId: calcUpload.fileId,
        driveWebViewLink: calcUpload.webViewLink,
        driveFolderUrl: folderUrlFinal,
        storageProvider: 'google_drive',
      };

      const isReplacingOldGenerated = (a: PreLawsuitAttachment) =>
        a.standardName === petAttachment.standardName ||
        a.standardName === calcAttachment.standardName ||
        a.standardName === calcPdf.fileName.replace(/\.pdf$/i, '.docx');

      const appendAttachmentsToFolderFiles = (files: FolderFileItem[]): FolderFileItem[] =>
        files.map((item) => {
          if (item.id !== selectedEntry.itemId || !item.preLawsuitData) return item;
          const existingAtts = item.preLawsuitData.attachments || [];
          const filtered = existingAtts.filter((a) => !isReplacingOldGenerated(a));
          return {
            ...item,
            preLawsuitData: {
              ...item.preLawsuitData,
              generatorCompletedAt: nowIso,
              driveFolderUrl: folderUrlFinal || item.preLawsuitData.driveFolderUrl,
              attachments: [...filtered, petAttachment, calcAttachment],
            },
          };
        });

      if (isSupabaseConfigured) {
        const { data: currentFolderRow } = await supabase
          .from('client_folders')
          .select('id, files')
          .eq('id', selectedEntry.folderId)
          .maybeSingle();

        if (currentFolderRow && Array.isArray(currentFolderRow.files)) {
          const updatedFiles = appendAttachmentsToFolderFiles(
            currentFolderRow.files as FolderFileItem[]
          );
          await supabase
            .from('client_folders')
            .update({
              files: updatedFiles,
              updated_at: nowIso,
            })
            .eq('id', selectedEntry.folderId);
        }
      }

      try {
        const rawLocal = localStorage.getItem(CLIENT_FOLDERS_STORAGE_KEY);
        if (rawLocal) {
          const parsedLocal = JSON.parse(rawLocal) as ClientFolder[];
          if (Array.isArray(parsedLocal)) {
            const nextLocal = parsedLocal.map((cf) =>
              cf.id === selectedEntry.folderId
                ? {
                    ...cf,
                    files: appendAttachmentsToFolderFiles(cf.files || []),
                    updated_at: nowIso,
                  }
                : cf
            );
            localStorage.setItem(CLIENT_FOLDERS_STORAGE_KEY, JSON.stringify(nextLocal));
          }
        }
      } catch {
        // ignora erro de quota do localStorage
      }

      setPreLawsuits((prev) =>
        prev.map((entry) => {
          if (entry.folderId !== selectedEntry.folderId || entry.itemId !== selectedEntry.itemId) {
            return entry;
          }
          const existingAtts = entry.caseData.attachments || [];
          const filtered = existingAtts.filter((a) => !isReplacingOldGenerated(a));
          return {
            ...entry,
            caseData: {
              ...entry.caseData,
              generatorCompletedAt: nowIso,
              driveFolderUrl: folderUrlFinal || entry.caseData.driveFolderUrl,
              attachments: [...filtered, petAttachment, calcAttachment],
            },
          };
        })
      );

      setDriveSavedInfo({
        executadoName: selectedEntry.caseData.opposingPartyName,
        petitionUrl: petUpload.webViewLink,
        calcUrl: calcUpload.webViewLink,
        folderUrl: folderUrlFinal,
        pathLabel: `Clientes / ${clientFolderName} / ${subFolderName}`,
        petitionFileName: petUpload.name || petitionDocx.fileName,
        calcFileName: calcUpload.name || calcPdf.fileName,
      });

      // Remove o card da fila pendente e recolhe o formulário/prévia para o próximo processo
      setSelectedKey(null);
      setExtraction(null);
      setAnalyzeError(null);
      setLocalExtraFiles([]);
    } catch (err: unknown) {
      alert(
        err instanceof Error ? err.message : 'Erro ao enviar petição e cálculo para o Google Drive.'
      );
    } finally {
      setSavingToDrive(false);
    }
  };

  const handleOpenCalcPdf = async () => {
    const hash =
      auditHash ||
      (await computeTextSha256(
        JSON.stringify({ form, totalDueCents: calcResult.totalDueCents })
      ));
    setAuditHash(hash);
    openCivelPdfReport({
      state: civelState,
      result: calcResult,
      office,
      assumptions: [
        `Cláusula penal contratual de ${form.percentualMultaContratual}% sobre o valor da causa originária (${formatCentsBRL(Math.round(form.valorCausaOriginal * 100))}) nos termos do contrato de honorários.`,
        usedMinimumWageFloor
          ? `Aplicado piso contratual mínimo de 01 salário-mínimo (${formatCentsBRL(Math.round(form.salarioMinimoReferencia * 100))}).`
          : '',
        form.numeroProcessoOrigem
          ? `Processo trabalhista originário: ${form.numeroProcessoOrigem}.`
          : '',
      ].filter(Boolean),
      attachmentHashes: analyzedHashes.map((h) => ({ fileName: h.fileName, sha256: h.sha256 })),
      auditHash: hash,
      auditTimestamp: new Date().toLocaleString('pt-BR'),
      includeClientStatementDefault: false,
    });
  };

  const updateField = <K extends keyof ExecucaoPetitionFormState>(
    key: K,
    value: ExecucaoPetitionFormState[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const fieldBadge = (key: keyof ExecucaoPetitionFormState, val: string | number) => {
    const empty = typeof val === 'number' ? val <= 0 : !String(val || '').trim();
    if (empty) {
      return (
        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
          Preencher
        </span>
      );
    }
    if (aiFilledFields.has(String(key))) {
      return (
        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">
          IA
        </span>
      );
    }
    return null;
  };

  // Renderiza inline runs (negrito **...**, sublinhado __...__ e marca-texto em [PREENCHER: ...])
  const renderInlineRunsReact = (
    markdown: string,
    defaults?: { bold?: boolean; italic?: boolean; underline?: boolean }
  ) => {
    const runs = parseInlineMarkdown(markdown, defaults);
    return runs.map((run, idx) => {
      let node: React.ReactNode = run.text;
      if (run.underline) node = <u key={`u-${idx}`}>{node}</u>;
      if (run.italic) node = <em key={`i-${idx}`}>{node}</em>;
      if (run.bold) node = <strong key={`b-${idx}`} className="font-bold text-slate-950 dark:text-white">{node}</strong>;
      if (run.isPlaceholder) {
        return (
          <mark
            key={idx}
            className="bg-amber-200 dark:bg-amber-500/40 text-amber-950 dark:text-amber-100 px-1 py-0.5 rounded font-bold"
          >
            {node}
          </mark>
        );
      }
      return <span key={idx}>{node}</span>;
    });
  };

  // Renderiza cada bloco do AST em paridade fiel com o DOCX e o PDF
  const renderAstBlockPreview = (block: PetitionDocBlock, idx: number) => {
    switch (block.type) {
      case 'addressing':
        return (
          <p
            key={idx}
            className="font-bold uppercase text-justify leading-relaxed text-slate-950 dark:text-white mb-12"
          >
            {renderInlineRunsReact(block.text.toUpperCase(), { bold: true })}
          </p>
        );
      case 'meta_line':
        return (
          <p
            key={idx}
            className={`text-left leading-relaxed text-slate-950 dark:text-white ${
              block.bold ?? true ? 'font-bold' : ''
            } ${block.uppercase ? 'uppercase' : ''}`}
            style={{ marginBottom: `${Math.max(4, block.spaceAfterPt ?? 6)}px` }}
          >
            {renderInlineRunsReact(block.uppercase ? block.text.toUpperCase() : block.text, {
              bold: block.bold ?? true,
            })}
          </p>
        );
      case 'action_title':
      case 'section_heading':
        return (
          <div
            key={idx}
            className="my-6 px-4 py-2.5 border-[3px] border-double border-[#B8860B] bg-[#fdfbf7] dark:bg-[#b8975a]/10 text-center"
          >
            <h4 className="font-bold uppercase text-slate-950 dark:text-white tracking-wide leading-snug">
              {renderInlineRunsReact(block.text.toUpperCase(), { bold: true })}
            </h4>
          </div>
        );
      case 'paragraph':
        return (
          <p
            key={idx}
            className={`text-justify leading-relaxed text-slate-900 dark:text-slate-100 mb-4 ${
              block.noFirstLineIndent ? '' : 'indent-12'
            }`}
          >
            {renderInlineRunsReact(block.markdown)}
          </p>
        );
      case 'quote':
        return (
          <div
            key={idx}
            className={`ml-14 sm:ml-20 my-4 pl-3 border-l-2 border-[#b8975a]/50 space-y-2.5 text-[11.5px] leading-snug text-justify text-slate-800 dark:text-slate-200 ${
              block.italic ? 'italic' : ''
            }`}
          >
            {block.paragraphs.map((p, pIdx) => (
              <p key={pIdx}>{renderInlineRunsReact(p, { italic: Boolean(block.italic) })}</p>
            ))}
          </div>
        );
      case 'calc_table':
        return (
          <div
            key={idx}
            className="my-4 rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 border-l-4 border-l-[#b8975a] text-[11px] font-sans"
          >
            <div className="bg-[#0f172a] text-[#e2c690] font-bold text-center py-1.5 px-3 uppercase tracking-wide">
              {block.title}
            </div>
            <div className="bg-slate-50 dark:bg-slate-900/80 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 space-y-0.5 text-[10.5px] text-slate-700 dark:text-slate-300">
              {block.subtitleLines.map((l, lIdx) => (
                <div key={lIdx}>{renderInlineRunsReact(l)}</div>
              ))}
            </div>
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-[10px] uppercase">
                  <th className="text-left px-2.5 py-1.5">Rubrica / Fórmula</th>
                  <th className="text-center px-2 py-1.5">Marco</th>
                  <th className="text-right px-2 py-1.5">Base</th>
                  <th className="text-right px-2.5 py-1.5">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {block.rows.map((r, rIdx) => (
                  <tr
                    key={rIdx}
                    className={`border-t border-slate-200 dark:border-slate-800 ${
                      r.isDeduction
                        ? 'bg-rose-50/70 dark:bg-rose-950/30'
                        : rIdx % 2 === 1
                          ? 'bg-slate-50/70 dark:bg-slate-900/40'
                          : 'bg-white dark:bg-slate-950/30'
                    }`}
                  >
                    <td className="px-2.5 py-1.5">
                      <div className="font-bold text-slate-900 dark:text-white">{r.rubrica}</div>
                      {r.formula && (
                        <div className="text-[10px] font-mono text-slate-500">{r.formula}</div>
                      )}
                    </td>
                    <td className="text-center font-mono text-[10px] px-2 py-1.5 whitespace-nowrap">
                      {r.marco}
                    </td>
                    <td className="text-right font-mono text-[10px] px-2 py-1.5 whitespace-nowrap">
                      {r.base}
                    </td>
                    <td
                      className={`text-right font-mono font-bold px-2.5 py-1.5 whitespace-nowrap ${
                        r.isDeduction ? 'text-rose-600' : 'text-slate-900 dark:text-white'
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
                  <td className="text-right font-mono text-[#e2c690] px-2.5 py-2 whitespace-nowrap">
                    {block.totalValue}
                  </td>
                </tr>
              </tfoot>
            </table>
            {block.auditFooter && (
              <div className="bg-slate-50 dark:bg-slate-900 px-3 py-1 text-[9.5px] font-mono text-slate-500 border-t border-slate-200 dark:border-slate-800">
                {block.auditFooter}
              </div>
            )}
          </div>
        );
      case 'pedido_item':
        return (
          <p
            key={idx}
            className="ml-6 text-justify leading-relaxed text-slate-900 dark:text-slate-100 mb-3.5"
          >
            {renderInlineRunsReact(block.markdown)}
          </p>
        );
      case 'closing_line':
        return (
          <p
            key={idx}
            className="text-center text-slate-900 dark:text-slate-100 leading-relaxed"
            style={{
              marginTop: `${block.spaceBeforePt ?? 0}px`,
              marginBottom: `${block.spaceAfterPt ?? 6}px`,
            }}
          >
            {block.text}
          </p>
        );
      case 'signatures':
        return (
          <div key={idx} className="flex flex-wrap justify-center gap-10 mt-8 pt-2">
            {block.signers.map((s, sIdx) => (
              <div key={sIdx} className="text-center min-w-[180px]">
                <div className="border-t border-slate-800 dark:border-slate-400 mb-1.5" />
                <div className="font-bold uppercase text-xs text-slate-950 dark:text-white">
                  {s.name}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">{s.oab}</div>
              </div>
            ))}
          </div>
        );
    }
  };

  return (
    <div className="space-y-5">
      {/* Banner do Template Oficial Ativo (Recolhível) */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0f172a] via-[#131f33] to-[#1e293b] text-white p-5 border border-[#b8975a]/40 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#b8975a]/20 text-[#e2c690] border border-[#b8975a]/40">
              <Sparkles className="h-3 w-3" />
              Template Inteligente Ativo
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
              Google Drive + IA + Cálculo Cível + DOCX 2027
            </span>
            {!loadingCases && (
              <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/10 text-slate-200 border border-white/15">
                {pendingPreLawsuits.length} pendente{pendingPreLawsuits.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <h2 className="text-lg font-serif font-bold text-white">
            TORRES &amp; SILVA — Execução de Título Extrajudicial (Costa &amp; Fonseca · 2027)
          </h2>
          <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
            Selecione abaixo uma pasta de <strong>Processos a Distribuir</strong>, escolha os anexos (Ata/Sentença, Contrato de Honorários e Inicial Trabalhista) e gere a petição inicial de execução já preenchida, com cálculo cível atualizado e pronta em <strong>Word (.docx) Timbrado 2027</strong> + <strong>Demonstrativo Pericial PDF</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isExpanded && (
            <button
              type="button"
              onClick={() => void loadPreLawsuits()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white cursor-pointer transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingCases ? 'animate-spin' : ''}`} />
              <span>Atualizar Pastas</span>
            </button>
          )}

          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${
              isExpanded
                ? 'bg-white/10 hover:bg-white/20 border border-white/20 text-white'
                : 'bg-[#b8975a] hover:bg-[#d4b475] text-[#0f172a] shadow-sm'
            }`}
          >
            {isExpanded ? (
              <>
                <ChevronUp className="h-4 w-4" />
                <span>Recolher</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" />
                <span>Abrir Template</span>
              </>
            )}
          </button>
        </div>
      </div>

      {isExpanded && (
        <>
          {/* Aviso de confirmação quando Petição + Cálculo foram salvos e o card saiu da fila */}
          {driveSavedInfo && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-3 shadow-sm">
              <div className="flex items-start gap-2 min-w-0">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-bold">
                    Petição + Cálculo salvos na pasta do cliente
                    {driveSavedInfo.executadoName ? ` (${driveSavedInfo.executadoName})` : ''} e removidos desta fila!
                  </div>
                  <div className="text-[11px] opacity-90 truncate">
                    Drive: <strong>{driveSavedInfo.pathLabel}</strong> · {driveSavedInfo.petitionFileName} +{' '}
                    {driveSavedInfo.calcFileName}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                {driveSavedInfo.petitionUrl && (
                  <a
                    href={driveSavedInfo.petitionUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline font-bold"
                  >
                    Petição <ChevronRight className="h-3.5 w-3.5" />
                  </a>
                )}
                {driveSavedInfo.calcUrl && (
                  <a
                    href={driveSavedInfo.calcUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline font-bold"
                  >
                    Cálculo <ChevronRight className="h-3.5 w-3.5" />
                  </a>
                )}
                {driveSavedInfo.folderUrl && (
                  <a
                    href={driveSavedInfo.folderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline font-bold"
                  >
                    Abrir pasta <ChevronRight className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setDriveSavedInfo(null)}
                  className="p-1 rounded-lg hover:bg-emerald-200/60 dark:hover:bg-emerald-800/50 cursor-pointer"
                  title="Fechar aviso"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* PASSO 1: SOMENTE OS CARDS DE PROCESSOS PENDENTES (RECOLHIDO ATÉ CLICAR NO CARD) */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-[#0f172a] text-[#e2c690] font-bold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Selecionar Pasta em &ldquo;Processos a Distribuir&rdquo;
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Clique em um card pendente abaixo para abrir a análise por IA, o formulário e a prévia da petição. Ao salvar Petição + Cálculo, o card sai desta fila e fica na pasta do cliente.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setQueueFilter('pending');
                    setSelectedKey(null);
                  }}
                  className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    queueFilter === 'pending'
                      ? 'bg-[#0f172a] text-[#e2c690] shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  A Distribuir ({pendingPreLawsuits.length})
                </button>
                {completedPreLawsuitsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setQueueFilter('completed');
                      setSelectedKey(null);
                    }}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                      queueFilter === 'completed'
                        ? 'bg-[#0f172a] text-[#e2c690] shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    Concluídos ({completedPreLawsuitsCount})
                  </button>
                )}
              </div>
            </div>

            {activeQueueList.length > 0 && (
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={caseSearch}
                  onChange={(e) => setCaseSearch(e.target.value)}
                  placeholder="Buscar por executado, cliente, CPF ou nº do processo de origem..."
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                />
                {caseSearch && (
                  <button
                    type="button"
                    onClick={() => setCaseSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            {loadingCases ? (
              <div className="py-8 flex items-center justify-center gap-2 text-slate-500 text-xs">
                <Loader2 className="h-4 w-4 animate-spin text-[#b8975a]" />
                <span>Buscando dossiês de Processos a Distribuir...</span>
              </div>
            ) : activeQueueList.length === 0 ? (
              <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-1.5">
                <CheckCircle2 className="h-7 w-7 text-emerald-500 mx-auto" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {queueFilter === 'pending'
                    ? 'Nenhum processo pendente para gerar petição!'
                    : 'Nenhum dossiê concluído/distribuído ainda.'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {queueFilter === 'pending'
                    ? completedPreLawsuitsCount > 0
                      ? `Todos os ${completedPreLawsuitsCount} dossiê(s) já foram salvos ou distribuídos e permanecem na pasta do cliente em Clientes & Pastas.`
                      : 'Cadastre uma nova pasta em Clientes & Pastas → Processos a Distribuir para ela aparecer aqui.'
                    : 'Quando você clicar em Salvar Petição + Cálculo ou distribuir uma ação, ela aparecerá aqui e na pasta do cliente.'}
                </p>
              </div>
            ) : filteredQueuePreLawsuits.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                Nenhum dossiê encontrado para &ldquo;{caseSearch}&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-[300px] overflow-y-auto pr-1">
                {filteredQueuePreLawsuits.map((entry) => {
                  const key = `${entry.folderId}::${entry.itemId}`;
                  const isSelected = selectedKey === key;
                  const driveCount = (entry.caseData.attachments || []).filter((a) => a.driveFileId).length;
                  const totalCount = (entry.caseData.attachments || []).length;
                  const isDistributed = entry.caseData.status === 'DISTRIBUIDO';

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleSelectCase(entry)}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#b8975a] ring-2 ring-[#b8975a]/35 bg-[#b8975a]/10 dark:bg-[#b8975a]/15 shadow-sm'
                          : 'border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/60 bg-slate-50/70 dark:bg-slate-900/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                          {entry.clientName}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isSelected
                              ? 'bg-[#0f172a] text-[#e2c690]'
                              : isDistributed
                                ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                : 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {isSelected
                            ? 'Aberto ▲'
                            : isDistributed
                              ? 'Distribuído'
                              : `${totalCount} anexo(s)`}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 line-clamp-1">
                        {entry.caseData.opposingPartyName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                        {entry.caseData.originProcessNumber
                          ? `Origem: ${entry.caseData.originProcessNumber}`
                          : entry.caseData.actionType}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 mt-2 text-[10px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {entry.caseData.estimatedValue && (
                            <span className="px-2 py-0.5 rounded bg-slate-900 text-[#e2c690] font-bold">
                              {entry.caseData.estimatedValue}{' '}
                              {entry.caseData.finePercent ? `(${entry.caseData.finePercent})` : ''}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold">
                            <HardDrive className="h-3 w-3" />
                            {driveCount} no Drive
                          </span>
                        </div>
                        <span className="text-[10px] font-semibold text-slate-400">
                          {isSelected ? 'Recolher' : 'Abrir →'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* ABRE SOMENTE QUANDO UM CARD DE PROCESSO FOR CLICADO */}
          {selectedEntry && (
            <>
              {/* QUADRO SEPARADO: PREENCHIMENTO COM IA & DOCUMENTOS DO DOSSIÊ */}
              <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-[#b8975a]/45 p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-[#b8975a]/20 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/40 font-bold text-xs flex items-center justify-center shrink-0">
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Preenchimento com IA — {selectedEntry.caseData.opposingPartyName}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Selecione os documentos do Google Drive deste dossiê e clique em analisar para preencher os Passos 2 e 3 automaticamente.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedAttachmentIds(
                          (selectedEntry.caseData.attachments || [])
                            .filter((a) => Boolean(a.driveFileId))
                            .map((a) => a.id)
                        )
                      }
                      className="text-[#8c6b39] dark:text-[#e2c690] font-semibold hover:underline cursor-pointer"
                    >
                      Marcar todos
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedAttachmentIds(
                          (selectedEntry.caseData.attachments || [])
                            .filter((a) => PRIORITY_SLOTS.has(a.slot) && Boolean(a.driveFileId))
                            .map((a) => a.id)
                        )
                      }
                      className="text-slate-600 dark:text-slate-300 font-semibold hover:underline cursor-pointer"
                    >
                      Apenas 3 essenciais
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedKey(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                      <span>Recolher dossiê</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {(selectedEntry.caseData.attachments || []).map((att) => {
                  const hasDrive = Boolean(att.driveFileId);
                  const checked = selectedAttachmentIds.includes(att.id);
                  return (
                    <label
                      key={att.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs transition-all ${
                        !hasDrive
                          ? 'opacity-60 border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/30 cursor-not-allowed'
                          : checked
                            ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 cursor-pointer'
                            : 'border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!hasDrive}
                        checked={checked}
                        onChange={() => toggleAttachment(att.id)}
                        className="mt-0.5 accent-emerald-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 text-[#e2c690]">
                            {SLOT_LABELS[att.slot] || att.slot}
                          </span>
                          {!hasDrive && (
                            <span className="text-[9px] text-amber-600 font-semibold">
                              Só local
                            </span>
                          )}
                        </div>
                        <p className="font-semibold text-slate-800 dark:text-slate-100 truncate mt-1">
                          {att.originalName || att.standardName}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

          {/* Upload local opcional + instrução complementar + Botão Analisar */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3 pt-1">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,image/*"
              className="hidden"
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                e.target.value = '';
                if (picked.length > 0) {
                  setLocalExtraFiles((prev) => [...prev, ...picked].slice(0, 8));
                }
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#b8975a] text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
            >
              <Upload className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>Anexar PDF extra (opcional)</span>
            </button>

            <input
              type="text"
              value={extraInstruction}
              onChange={(e) => setExtraInstruction(e.target.value)}
              placeholder="Instrução opcional para a IA (ex.: usar índice INPC ou destacar notificação de 04/12/2026)..."
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
            />

            <button
              type="button"
              disabled={analyzing}
              onClick={() => void handleAnalyzeWithAi()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#b8975a] to-[#d4b475] hover:brightness-105 text-[#0f172a] font-extrabold text-xs shadow-md cursor-pointer disabled:opacity-60 shrink-0"
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Lendo PDFs no Drive &amp; Calculando...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Analisar Documentos com IA &amp; Montar Execução</span>
                </>
              )}
            </button>
          </div>

          {localExtraFiles.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {localExtraFiles.map((f, idx) => (
                <span
                  key={`${f.name}-${idx}`}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <FileText className="h-3 w-3 text-[#b8975a]" />
                  <span>{f.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setLocalExtraFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {analyzeError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{analyzeError}</span>
            </div>
          )}

          {extraction && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>
                    Análise concluída ({extractionModel || 'Gemini'}) · {analyzedHashes.length} documento(s) lido(s)
                  </span>
                </div>
                {auditHash && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-200/60 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200">
                    SHA-256: {auditHash.slice(0, 14)}…
                  </span>
                )}
              </div>
              <p className="text-xs text-emerald-900 dark:text-emerald-100 leading-relaxed">
                {extraction.assistantSummary}
              </p>
              {extraction.citations.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 pt-1">
                  {extraction.citations.slice(0, 6).map((c, idx) => (
                    <div
                      key={idx}
                      className="text-[10px] p-2 rounded-lg bg-white/80 dark:bg-slate-900/60 border border-emerald-200/70 dark:border-emerald-800/60"
                    >
                      <div className="flex items-center justify-between font-bold text-slate-700 dark:text-slate-200">
                        <span>
                          {c.fileName} {c.page ? `· ${c.page}` : ''}
                        </span>
                        <span className="text-emerald-600">
                          {Math.round((c.confidence || 0.85) * 100)}%
                        </span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400 italic mt-0.5 line-clamp-2">
                        &ldquo;{c.quote}&rdquo;
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* PASSO 2 + PASSO 3: FORMULÁRIO DE REVISÃO / CÁLCULO + PRÉVIA DA PETIÇÃO */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* COLUNA ESQUERDA: CAMPOS EM AMARELO + CÁLCULO CÍVEL */}
        <div className="xl:col-span-5 space-y-4">
          {/* Bloco A: Foro & Qualificação do Executado */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-[#0f172a] text-[#e2c690] font-bold text-[11px] flex items-center justify-center">
                2
              </span>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                Campos da Petição (Foro, Executado &amp; Origem)
              </h3>
            </div>

            <div className="grid grid-cols-12 gap-2.5">
              <div className="col-span-7">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Comarca (Foro do Réu)</span>
                  {fieldBadge('comarcaForo', form.comarcaForo)}
                </label>
                <input
                  type="text"
                  value={form.comarcaForo}
                  onChange={(e) => updateField('comarcaForo', e.target.value)}
                  placeholder="Ex.: Buritis"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  UF
                </label>
                <input
                  type="text"
                  maxLength={2}
                  value={form.ufForo}
                  onChange={(e) => updateField('ufForo', e.target.value.toUpperCase())}
                  className="w-full px-2 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 uppercase text-center font-bold outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-3">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Vara (opc.)
                </label>
                <input
                  type="text"
                  value={form.varaNumero}
                  onChange={(e) => updateField('varaNumero', e.target.value)}
                  placeholder="___ª"
                  className="w-full px-2 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="col-span-9">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Nome Completo do Executado</span>
                  {fieldBadge('executadoNome', form.executadoNome)}
                </label>
                <input
                  type="text"
                  value={form.executadoNome}
                  onChange={(e) => updateField('executadoNome', e.target.value)}
                  placeholder="Nome completo"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-3">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Gênero
                </label>
                <select
                  value={form.executadoGenero}
                  onChange={(e) => updateField('executadoGenero', e.target.value as 'M' | 'F')}
                  className="w-full px-2 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                >
                  <option value="M">Masc.</option>
                  <option value="F">Fem.</option>
                </select>
              </div>

              <div className="col-span-6">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Estado Civil</span>
                  {fieldBadge('executadoEstadoCivil', form.executadoEstadoCivil)}
                </label>
                <input
                  type="text"
                  value={form.executadoEstadoCivil}
                  onChange={(e) => updateField('executadoEstadoCivil', e.target.value)}
                  placeholder="solteiro / casado..."
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-6">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Data de Nascimento</span>
                  {fieldBadge('executadoDataNascimento', form.executadoDataNascimento)}
                </label>
                <input
                  type="text"
                  value={form.executadoDataNascimento}
                  onChange={(e) => updateField('executadoDataNascimento', e.target.value)}
                  placeholder="DD/MM/AAAA"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="col-span-6">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>CPF</span>
                  {fieldBadge('executadoCpf', form.executadoCpf)}
                </label>
                <input
                  type="text"
                  value={form.executadoCpf}
                  onChange={(e) => updateField('executadoCpf', e.target.value)}
                  placeholder="000.000.000-00"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-6">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  RG (opcional se constar)
                </label>
                <input
                  type="text"
                  value={form.executadoRg}
                  onChange={(e) => updateField('executadoRg', e.target.value)}
                  placeholder="RG + Órgão"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="col-span-6">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Profissão
                </label>
                <input
                  type="text"
                  value={form.executadoProfissao}
                  onChange={(e) => updateField('executadoProfissao', e.target.value)}
                  placeholder="Ex.: trabalhador rural"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-6">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Filiação (opcional)
                </label>
                <input
                  type="text"
                  value={form.executadoFiliacao}
                  onChange={(e) => updateField('executadoFiliacao', e.target.value)}
                  placeholder="Nome da mãe / pai"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="col-span-12">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Endereço Completo do Executado</span>
                  {fieldBadge('executadoEndereco', form.executadoEndereco)}
                </label>
                <input
                  type="text"
                  value={form.executadoEndereco}
                  onChange={(e) => updateField('executadoEndereco', e.target.value)}
                  placeholder="Rua, nº, bairro, cidade/UF, CEP"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-12 gap-2.5">
              <div className="col-span-5">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Data do Contrato</span>
                  {fieldBadge('dataAssinaturaContrato', form.dataAssinaturaContrato)}
                </label>
                <input
                  type="text"
                  value={form.dataAssinaturaContrato}
                  onChange={(e) => updateField('dataAssinaturaContrato', e.target.value)}
                  placeholder="DD/MM/AAAA"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-7">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Nº Processo Trabalhista (Origem)</span>
                  {fieldBadge('numeroProcessoOrigem', form.numeroProcessoOrigem)}
                </label>
                <input
                  type="text"
                  value={form.numeroProcessoOrigem}
                  onChange={(e) => updateField('numeroProcessoOrigem', e.target.value)}
                  placeholder="0000000-00.2026.5.00.0000"
                  className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="col-span-6">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Vara do Trabalho Origem</span>
                  {fieldBadge('varaTrabalhoOrigem', form.varaTrabalhoOrigem)}
                </label>
                <input
                  type="text"
                  value={form.varaTrabalhoOrigem}
                  onChange={(e) => updateField('varaTrabalhoOrigem', e.target.value)}
                  placeholder="Ex.: Vara do Trabalho de Unaí/MG"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-6">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Reclamada na Ação Origem</span>
                  {fieldBadge('nomeReclamadaOrigem', form.nomeReclamadaOrigem)}
                </label>
                <input
                  type="text"
                  value={form.nomeReclamadaOrigem}
                  onChange={(e) => updateField('nomeReclamadaOrigem', e.target.value)}
                  placeholder="Nome da empresa / empregador"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="col-span-8">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Motivo do Descumprimento Contratual
                </label>
                <select
                  value={form.motivoInadimplemento}
                  onChange={(e) => {
                    const m = e.target.value as ExecucaoPetitionFormState['motivoInadimplemento'];
                    setForm((prev) => ({
                      ...prev,
                      motivoInadimplemento: m,
                      percentualMultaContratual: m === 'destituicao' ? 30 : 15,
                    }));
                  }}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                >
                  <option value="ausencia_audiencia">Ausência em Audiência / Arquivamento Art. 844 CLT (15%)</option>
                  <option value="desistencia">Desistência da Ação Após Propositura (15%)</option>
                  <option value="destituicao">Destituição / Revogação de Poderes — Cláusula 4.1 (30%)</option>
                  <option value="outro">Outro Descumprimento Contratual</option>
                </select>
              </div>
              <div className="col-span-4 flex items-end pb-1">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.incluirJusticaGratuita}
                    onChange={(e) => updateField('incluirJusticaGratuita', e.target.checked)}
                    className="accent-[#b8975a]"
                  />
                  <span>Justiça Gratuita</span>
                </label>
              </div>
            </div>
          </div>

          {/* Bloco B: Motor de Cálculo Cível Integrado */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-[#b8975a]" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  Cálculo Cível Determinístico (Embutido na Peça)
                </h3>
              </div>
              <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                {formatCentsBRL(calcResult.totalDueCents)}
              </span>
            </div>

            <div className="grid grid-cols-12 gap-2.5">
              <div className="col-span-6">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Valor da Causa Origem (R$)</span>
                  {fieldBadge('valorCausaOriginal', form.valorCausaOriginal)}
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={form.valorCausaOriginal || ''}
                  onChange={(e) =>
                    updateField('valorCausaOriginal', Number.parseFloat(e.target.value) || 0)
                  }
                  placeholder="59769.54"
                  className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-3">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Multa (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={form.percentualMultaContratual}
                  onChange={(e) =>
                    updateField('percentualMultaContratual', Number.parseFloat(e.target.value) || 0)
                  }
                  className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-3">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Juros (% a.m.)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={form.interestRatePct}
                  onChange={(e) =>
                    updateField('interestRatePct', Number.parseFloat(e.target.value) || 0)
                  }
                  className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="col-span-6">
                <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                  <span>Marco Inicial (Audiência)</span>
                  {fieldBadge('dataEventoIso', form.dataEventoIso)}
                </label>
                <input
                  type="date"
                  value={form.dataEventoIso}
                  onChange={(e) => updateField('dataEventoIso', e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="col-span-6">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Data-Base Liquidação
                </label>
                <input
                  type="date"
                  value={form.dataLiquidacaoIso}
                  onChange={(e) => updateField('dataLiquidacaoIso', e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="col-span-7">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Índice de Correção (BCB)
                </label>
                <select
                  value={form.indexMode}
                  onChange={(e) => {
                    const nextIdx = e.target.value as CivelIndexMode;
                    updateField('indexMode', nextIdx);
                    if (nextIdx !== 'manual' && form.dataEventoIso) {
                      void fetchBcbSeries(nextIdx, form.dataEventoIso, form.dataLiquidacaoIso);
                    }
                  }}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                >
                  <option value="IPCA">IPCA (IBGE / BCB 433 — Lei 14.905/24)</option>
                  <option value="IPCA-E">IPCA-E (Oficial BCB)</option>
                  <option value="INPC">INPC (Oficial BCB)</option>
                  <option value="IGP-M">IGP-M (Oficial BCB)</option>
                  <option value="SELIC">SELIC (Oficial BCB)</option>
                  <option value="manual">Manual (% fixa a.m.)</option>
                </select>
              </div>
              <div className="col-span-5 flex items-end">
                <button
                  type="button"
                  disabled={
                    loadingBcb ||
                    (form.indexMode === 'manual' && !isTaxaLegalRegime(form)) ||
                    !form.dataEventoIso
                  }
                  onClick={() =>
                    void fetchBcbSeries(form.indexMode, form.dataEventoIso, form.dataLiquidacaoIso)
                  }
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-[11px] font-bold cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingBcb ? 'animate-spin' : ''}`} />
                  <span>Puxar BCB</span>
                </button>
              </div>

              <div className="col-span-12">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Tipo dos Juros Moratórios (Lei 14.905/24 · STJ Tema 1368)
                </label>
                <select
                  value={resolveInterestRegime(form)}
                  onChange={(e) => {
                    const nextReg = e.target.value as CivelInterestRegime;
                    const isTl =
                      nextReg === 'taxa_legal_tema_1368' || nextReg === 'taxa_legal_transicao';
                    const nextIdx: CivelIndexMode =
                      isTl && (form.indexMode === 'SELIC' || form.indexMode === 'manual')
                        ? 'IPCA'
                        : form.indexMode;
                    setForm((prev) => ({
                      ...prev,
                      interestRegime: nextReg,
                      capitalization: nextReg === 'composta' ? 'composta' : 'simples',
                      indexMode: nextIdx,
                    }));
                    if (isTl && form.dataEventoIso) {
                      void fetchBcbSeries(nextIdx, form.dataEventoIso, form.dataLiquidacaoIso, nextReg);
                    }
                  }}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                >
                  <option value="taxa_legal_tema_1368">
                    Taxa Legal — Art. 406/Lei 14.905/24 + STJ Tema 1368 (SELIC − IPCA)
                  </option>
                  <option value="taxa_legal_transicao">
                    Taxa Legal/Art. 406 CC: desde 30/08/24; antes 12% ou 6% a.a.
                  </option>
                  <option value="simples">Capitalização simples ({form.interestRatePct}% a.m.)</option>
                  <option value="composta">Capitalização composta ({form.interestRatePct}% a.m.)</option>
                </select>
              </div>
            </div>

            {bcbStatus && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{bcbStatus}</p>
            )}

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">
                  Multa Base ({form.percentualMultaContratual}%):
                </span>
                <strong className="font-mono text-slate-800 dark:text-slate-100">
                  {formatCentsBRL(calcResult.effectivePrincipalCents)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Correção Monetária:</span>
                <strong className="font-mono text-slate-800 dark:text-slate-100">
                  {formatCentsBRL(calcResult.correctionAmountCents)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">
                  Juros de Mora ({calcResult.interestPct.toFixed(2).replace('.', ',')}%):
                </span>
                <strong className="font-mono text-amber-700 dark:text-amber-300">
                  {formatCentsBRL(calcResult.interestAmountCents)}
                </strong>
              </div>
              <div className="flex justify-between pt-1.5 mt-1 border-t border-slate-200 dark:border-slate-700 text-xs">
                <span className="font-bold text-slate-900 dark:text-white">
                  TOTAL ATUALIZADO ({formatIsoDateBr(form.dataLiquidacaoIso)}):
                </span>
                <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                  {formatCentsBRL(calcResult.totalDueCents)}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* COLUNA DIREITA: PRÉVIA DA PETIÇÃO + EXPORTAÇÃO */}
        <div className="xl:col-span-7 bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-[#0f172a] text-[#e2c690] font-bold text-[11px] flex items-center justify-center">
                3
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Petição de Execução Pronta (Timbrado Oficial 2027)
                </h3>
                <p className="text-[11px] text-slate-500">
                  {pendingPlaceholders.length === 0 ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Todos os campos obrigatórios preenchidos!
                    </span>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-300 font-semibold inline-flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {pendingPlaceholders.length} campo(s) pendente(s) destacado(s) em amarelo
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(fullText);
                  setCopiedText(true);
                  setTimeout(() => setCopiedText(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {copiedText ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedText ? 'Copiado!' : 'Copiar'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  openExecucaoPetitionPdfReport({
                    doc: petitionDoc,
                    office,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#b8975a]/50 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-[#e2c690]" />
                <span>PDF Petição</span>
              </button>

              <button
                type="button"
                onClick={() => void handleOpenCalcPdf()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-[#e2c690] text-xs font-bold cursor-pointer"
              >
                <Scale className="h-3.5 w-3.5" />
                <span>Cálculo PDF</span>
              </button>

              {selectedEntry && (
                <button
                  type="button"
                  disabled={savingToDrive}
                  onClick={() => void handleSaveDocxToDrive()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingToDrive ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="h-3.5 w-3.5" />
                  )}
                  <span>{savingToDrive ? 'Salvando Petição + Cálculo...' : 'Salvar Petição + Cálculo'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={exportingDocx}
                onClick={() => void handleDownloadDocx()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#0f172a] text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-50"
              >
                {exportingDocx ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>Baixar Word (.docx)</span>
              </button>
            </div>
          </div>

          {driveSavedInfo && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <span className="inline-flex items-center gap-1.5 font-bold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  Petição + Cálculo salvos no Google Drive e vinculados à pasta em Processos a Distribuir!
                </span>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-mono">
                  {driveSavedInfo.pathLabel} → {driveSavedInfo.petitionFileName} + {driveSavedInfo.calcFileName}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                {driveSavedInfo.petitionUrl && (
                  <a
                    href={driveSavedInfo.petitionUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline font-bold"
                  >
                    Petição <ChevronRight className="h-3.5 w-3.5" />
                  </a>
                )}
                {driveSavedInfo.calcUrl && (
                  <a
                    href={driveSavedInfo.calcUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline font-bold"
                  >
                    Cálculo <ChevronRight className="h-3.5 w-3.5" />
                  </a>
                )}
                {driveSavedInfo.folderUrl && (
                  <a
                    href={driveSavedInfo.folderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline font-bold"
                  >
                    Abrir pasta <ChevronRight className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Prévia em folha A4 simulada (paridade 1:1 com DOCX e PDF) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/70 p-6 sm:p-9 max-h-[780px] overflow-y-auto shadow-inner">
            <div className="font-serif text-[13px] text-slate-900 dark:text-slate-100">
              {petitionDoc.blocks.map((blk, i) => renderAstBlockPreview(blk, i))}
            </div>
          </div>
        </div>
      </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
