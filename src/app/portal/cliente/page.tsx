'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Scale,
  FolderOpen,
  Wallet,
  LogOut,
  ShieldCheck,
  Loader2,
  Copy,
  Check,
  Clock,
  CheckCircle2,
  Upload,
  FileText,
  ExternalLink,
  Video,
  MapPin,
  Calendar,
  MessageCircle,
  Receipt,
  Printer,
  AlertCircle,
  ArrowLeft,
  CheckSquare,
  Landmark,
  Search,
  RefreshCw,
  Calculator,
  X,
  GitBranch,
  Lock,
  ChevronDown,
  ChevronUp,
  Eye,
  Download,
  Handshake,
} from 'lucide-react';
import Logo from '@/components/Logo';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { formatWhatsAppUrl, parseLocalDate, toDateKey } from '@/lib/businessDays';
import { getLawsuitStatusBadgeStyle } from '@/lib/lawsuitIncidents';
import { openDanfsePrintWindow } from '@/lib/nfse/danfseReport';
import type { IssuedNfseRecord } from '@/lib/nfse/types';
import type { SavedTrabalhistaCalculation } from '@/lib/trabalhista/calculationHistory';
import {
  calculateTrabalhistaLiquidation,
  formatCentsBRL,
} from '@/lib/trabalhista/calculatorEngine';
import { buildPjeCalcPrintableHtml } from '@/lib/trabalhista/pjeCalcReport';

interface PortalSettlementItem {
  id: string;
  titulo: string;
  data_fatal: string;
  status: string;
  installment: string;
  payerName: string;
  grossFormatted: string;
  officeFeeFormatted: string;
  clientNetFormatted: string;
  feeMode: 'percentual' | 'valor_fixo';
  feePercent: number;
  clientPercent: number;
  feeLabel: string;
  depositReceived: boolean;
  depositReceiptUrl: string | null;
  depositReceiptName: string;
  depositDriveFileId: string | null;
  clientTransferred: boolean;
  transferReceiptUrl: string | null;
  transferReceiptName: string;
  transferDriveFileId: string | null;
  notes: string;
}

interface PortalLawsuit {
  id: string;
  process_number: string;
  court: string;
  comarca: string;
  lawsuit_class: string;
  status: string;
  value_of_cause: string | null;
  distribution_date: string | null;
  active_parties: string | null;
  passive_parties: string | null;
  parent_lawsuit_id?: string | null;
  incident_type?: string | null;
  is_secret?: boolean;
  incident_notes?: string | null;
  documents?: PortalSharedFile[];
  settlements?: PortalSettlementItem[];
  timeline: Array<{
    id: string;
    title: string;
    description_leiga: string;
    event_date: string;
    status: string;
  }>;
  hearings: Array<{
    id: string;
    titulo: string;
    data_fatal: string;
    horario: string | null;
    modality: 'telepresencial' | 'presencial';
    meetingLink: string;
    meetingId: string;
    meetingPassword: string;
    locationAddress: string;
  }>;
}

interface PortalSharedFile {
  id: string;
  standardName: string;
  originalName: string;
  sizeKb: number;
  checklistItemId: string | null;
  uploadedAt: string;
  kind: string;
  lawsuitNumber: string | null;
  docTag: string | null;
  downloadUrl: string | null;
  hasDriveFile?: boolean;
  canOpen?: boolean;
  nfseSnapshot: IssuedNfseRecord | null;
}

interface PortalChecklistItem {
  id: string;
  label: string;
  required: boolean;
  checked: boolean;
}

interface PortalUploadItem {
  id: string;
  documento_tipo: string;
  arquivo_url: string;
  tamanho_kb: number;
  status_validacao: string;
  created_at: string;
}

interface PortalFinancialItem {
  id: string;
  description: string;
  process_number: string;
  entry_type: string;
  amount: number;
  due_date: string;
  paid_at: string | null;
  status: 'pago' | 'pendente';
  installment_label: string;
  nfse: IssuedNfseRecord | null;
}

interface PortalPayload {
  role: string;
  client: {
    userId: string;
    clientId: string | null;
    fullName: string;
    email: string;
    phone: string;
    cpfCnpj: string;
    clientType: 'individual' | 'corporate';
    lgpdConsent: boolean;
  };
  office: {
    office_name: string;
    phone: string;
    email: string;
    website: string;
    logo_url: string;
    pix_key: string;
    bank_name: string;
    bank_agency: string;
    bank_account: string;
    cnpj: string;
  };
  lawsuits: PortalLawsuit[];
  folder: {
    id: string | null;
    case_type: string;
    checklist: PortalChecklistItem[];
    sharedFiles: PortalSharedFile[];
  };
  clientUploads: PortalUploadItem[];
  calculations?: SavedTrabalhistaCalculation[];
  financials: PortalFinancialItem[];
}

type PortalTab = 'processos' | 'pasta' | 'honorarios';

const FEE_TYPE_LABELS: Record<string, string> = {
  entrada: 'Entrada',
  parcela: 'Parcela',
  exito: 'Êxito',
  alvara: 'Alvará (MLE)',
};

function formatCurrency(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function ClientPortalPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [portal, setPortal] = useState<PortalPayload | null>(null);
  const [activeTab, setActiveTab] = useState<PortalTab>('processos');
  const [selectedLawsuitId, setSelectedLawsuitId] = useState<string>('');
  const [timelineSearch, setTimelineSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pjePreview, setPjePreview] = useState<{ title: string; html: string } | null>(null);

  // Upload de documento pelo cliente
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [pendingUploadTarget, setPendingUploadTarget] = useState<{
    checklistItemId: string | null;
    docLabel: string;
  }>({ checklistItemId: null, docLabel: '' });
  const checklistFileInputRef = useRef<HTMLInputElement | null>(null);
  const generalFileInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = useMemo(() => toDateKey(new Date()), []);

  const fetchPortalData = useCallback(async (showSpinner = true) => {
    if (!isSupabaseConfigured) {
      setErrorMsg('O portal do cliente requer conexão ativa com o servidor.');
      setLoading(false);
      return;
    }

    if (showSpinner) {
      setLoading(true);
      setErrorMsg('');
    }
    try {
      const { data: sessionRes } = await supabase.auth.getSession();
      const token = sessionRes.session?.access_token;
      if (!token) {
        router.replace('/');
        return;
      }

      const res = await fetch('/api/portal/cliente', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await res.json();
      if (res.status === 401) {
        router.replace('/');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível carregar os dados do seu portal.');
      }

      const payload = data as PortalPayload;
      setPortal(payload);
      if (payload.lawsuits.length > 0) {
        setSelectedLawsuitId((prev) =>
          payload.lawsuits.some((l) => l.id === prev) ? prev : payload.lawsuits[0].id
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchPortalData(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchPortalData]);

  const copyText = (key: string, value: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSignOut = async () => {
    if (isSupabaseConfigured) {
      await supabase.auth.signOut().catch(() => {});
    }
    router.push('/');
  };

  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [docPreview, setDocPreview] = useState<{
    title: string;
    previewUrl: string;
    openUrl: string;
    downloadUrl: string;
    isImage: boolean;
    downloadName: string;
  } | null>(null);

  const closeDocPreview = () => {
    setDocPreview(null);
  };

  const handleOpenDirectReceiptUrl = (title: string, rawUrl: string) => {
    const driveMatch = rawUrl.match(/drive\.google\.com\/file\/d\/([^/]+)/i);
    if (driveMatch?.[1]) {
      const fid = driveMatch[1];
      setDocPreview({
        title,
        previewUrl: `https://drive.google.com/file/d/${fid}/preview`,
        openUrl: `https://drive.google.com/file/d/${fid}/view`,
        downloadUrl: `https://drive.google.com/uc?export=download&id=${fid}`,
        isImage: false,
        downloadName: title,
      });
      return;
    }
    const isImageFile = /\.(png|jpe?g|webp|gif)(\?|$)/i.test(rawUrl) || /\.(png|jpe?g|webp|gif)$/i.test(title);
    setDocPreview({
      title,
      previewUrl: rawUrl,
      openUrl: rawUrl,
      downloadUrl: rawUrl,
      isImage: isImageFile,
      downloadName: title,
    });
  };

  const handleOpenPortalDocument = async (doc: PortalSharedFile) => {
    const fileLabel = doc.standardName || doc.originalName || 'Documento.pdf';
    const isImageFile = /\.(png|jpe?g|webp|gif)$/i.test(fileLabel);

    // Se o arquivo estiver no Google Drive, garante permissão de leitura por link no servidor
    // e obtém URLs diretas de preview/download (funciona até para PDFs de 17 MB+ sem limite da Vercel!)
    if (doc.hasDriveFile) {
      setOpeningDocId(doc.id);
      try {
        const { data: sessionRes } = await supabase.auth.getSession();
        const token = sessionRes.session?.access_token;
        if (!token) {
          router.replace('/');
          return;
        }
        const res = await fetch(
          `/api/portal/cliente/document?fileId=${encodeURIComponent(doc.id)}&mode=json`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const json = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          error?: string;
          previewUrl?: string;
          openUrl?: string;
          downloadUrl?: string;
        };
        if (!res.ok || !json.previewUrl) {
          throw new Error(json.error || 'Não foi possível abrir este documento.');
        }
        setDocPreview({
          title: fileLabel,
          previewUrl: json.previewUrl,
          openUrl: json.openUrl || json.previewUrl,
          downloadUrl: json.downloadUrl || json.openUrl || json.previewUrl,
          // Google Drive /preview renderiza tanto PDFs quanto imagens nativamente em iframe
          isImage: false,
          downloadName: fileLabel,
        });
      } catch (err: unknown) {
        alert(err instanceof Error ? err.message : 'Erro ao abrir documento.');
      } finally {
        setOpeningDocId(null);
      }
      return;
    }

    if (doc.downloadUrl) {
      setDocPreview({
        title: fileLabel,
        previewUrl: doc.downloadUrl,
        openUrl: doc.downloadUrl,
        downloadUrl: doc.downloadUrl,
        isImage: isImageFile,
        downloadName: fileLabel,
      });
    }
  };

  const handleOpenCalcPreview = (calc: SavedTrabalhistaCalculation) => {
    if (!calc?.form) return;
    const res = calculateTrabalhistaLiquidation(calc.form);
    const html = buildPjeCalcPrintableHtml(calc.form, res, calc.auditLog);
    setPjePreview({ title: calc.title || 'Planilha PJe-Calc', html });
  };

  const handlePrintPjeHtml = (html: string) => {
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
          if (document.body.contains(iframe)) document.body.removeChild(iframe);
        }, 2000);
      }
    }, 350);
  };

  const handleUploadFile = async (
    file: File | null,
    opts?: { checklistItemId?: string | null; docLabel?: string }
  ) => {
    if (!file) return;
    setUploading(true);
    setUploadNotice('');
    setUploadError('');

    try {
      const { data: sessionRes } = await supabase.auth.getSession();
      const token = sessionRes.session?.access_token;
      if (!token) {
        router.replace('/');
        return;
      }

      const fd = new FormData();
      fd.append('file', file);
      if (opts?.checklistItemId) fd.append('checklistItemId', opts.checklistItemId);
      if (opts?.docLabel) fd.append('docLabel', opts.docLabel);
      if (selectedLawsuitId) fd.append('lawsuitId', selectedLawsuitId);

      const res = await fetch('/api/portal/cliente', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao enviar arquivo.');

      setUploadNotice(
        `Documento "${file.name}" enviado com sucesso para o escritório!`
      );
      await fetchPortalData();
      setTimeout(() => setUploadNotice(''), 5000);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const [expandedIncidentIds, setExpandedIncidentIds] = useState<Record<string, boolean>>({});

  const { primaryLawsuits, incidentsByParent } = useMemo(() => {
    const all = portal?.lawsuits || [];
    const byId = new Map(all.map((l) => [l.id, l]));
    const map = new Map<string, PortalLawsuit[]>();
    const primaries: PortalLawsuit[] = [];

    for (const ls of all) {
      if (ls.parent_lawsuit_id && byId.has(ls.parent_lawsuit_id)) {
        const list = map.get(ls.parent_lawsuit_id) || [];
        list.push(ls);
        map.set(ls.parent_lawsuit_id, list);
      } else {
        primaries.push(ls);
      }
    }
    return { primaryLawsuits: primaries, incidentsByParent: map };
  }, [portal]);

  const selectedLawsuit = useMemo(
    () =>
      primaryLawsuits.find((l) => l.id === selectedLawsuitId) ||
      portal?.lawsuits.find((l) => l.id === selectedLawsuitId) ||
      primaryLawsuits[0] ||
      portal?.lawsuits[0] ||
      null,
    [portal, primaryLawsuits, selectedLawsuitId]
  );

  const selectedIncidents = useMemo(
    () => (selectedLawsuit ? incidentsByParent.get(selectedLawsuit.id) || [] : []),
    [selectedLawsuit, incidentsByParent]
  );

  const checklistStats = useMemo(() => {
    const list = portal?.folder.checklist || [];
    const total = list.length;
    const done = list.filter((c) => c.checked).length;
    const pending = total - done;
    const pct = total > 0 ? Math.round((done / total) * 100) : 100;
    return { list, total, done, pending, pct };
  }, [portal]);

  const financialStats = useMemo(() => {
    const list = portal?.financials || [];
    const paid = list.filter((f) => f.status === 'pago');
    const overdue = list.filter((f) => f.status === 'pendente' && f.due_date < todayKey);
    const upcoming = list.filter((f) => f.status === 'pendente' && f.due_date >= todayKey);
    const totalPaid = paid.reduce((s, f) => s + f.amount, 0);
    const totalOpen = [...overdue, ...upcoming].reduce((s, f) => s + f.amount, 0);
    const totalOverdue = overdue.reduce((s, f) => s + f.amount, 0);
    const nextDue = upcoming[0] || overdue[0] || null;
    return {
      list,
      paidCount: paid.length,
      openCount: overdue.length + upcoming.length,
      overdueCount: overdue.length,
      totalPaid,
      totalOpen,
      totalOverdue,
      nextDue,
    };
  }, [portal, todayKey]);

  const officeWaUrl = useMemo(() => {
    if (!portal?.office.phone) return null;
    const msg = `Olá, equipe ${portal.office.office_name}! Sou ${portal.client.fullName} e estou entrando em contato pela Área do Cliente.`;
    return formatWhatsAppUrl(portal.office.phone, msg);
  }, [portal]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#dce2ea] dark:bg-[#070c14] flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="h-9 w-9 text-[#b8975a] animate-spin" />
        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
          Carregando sua Área Exclusiva...
        </p>
      </div>
    );
  }

  if (errorMsg || !portal) {
    return (
      <div className="min-h-screen bg-[#dce2ea] dark:bg-[#070c14] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white dark:bg-[#13161e] rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-xl text-center space-y-4">
          <AlertCircle className="h-10 w-10 text-red-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Não foi possível abrir o Portal do Cliente
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {errorMsg || 'Sua sessão pode ter expirado. Faça login novamente.'}
          </p>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => void fetchPortalData(true)}
              className="px-4 py-2 rounded-xl bg-[#b8975a] text-[#111111] text-xs font-bold cursor-pointer"
            >
              Tentar novamente
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
            >
              Voltar ao Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  const tabs: Array<{
    id: PortalTab;
    label: string;
    icon: typeof Scale;
    count: number | null;
  }> = [
    {
      id: 'processos',
      label: 'Meus Processos',
      icon: Scale,
      count: portal.lawsuits.length,
    },
    {
      id: 'pasta',
      label: 'Minha Pasta & Documentos',
      icon: FolderOpen,
      count: checklistStats.pending > 0 ? checklistStats.pending : portal.folder.sharedFiles.length || null,
    },
    {
      id: 'honorarios',
      label: 'Meus Honorários',
      icon: Wallet,
      count: financialStats.openCount > 0 ? financialStats.openCount : null,
    },
  ];

  return (
    <div className="min-h-screen bg-[#e8edf3] dark:bg-[#070c14] text-slate-800 dark:text-slate-100 font-sans flex flex-col">
      {/* Header Executivo Fixo */}
      <header className="bg-[#0b1120] text-white border-b border-[#b8975a]/30 sticky top-0 z-40 shadow-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Logo className="h-10 w-10 shrink-0" showText={false} />
            <div className="min-w-0">
              <span className="block text-sm sm:text-base font-serif font-bold tracking-[0.16em] text-[#e2c690] uppercase truncate">
                {portal.office.office_name || 'Torres & Silva'}
              </span>
              <span className="block text-[10px] tracking-widest text-slate-400 uppercase font-semibold">
                Área Exclusiva do Cliente
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {officeWaUrl && (
              <a
                href={officeWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Falar com o Escritório</span>
              </a>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 border border-white/10 rounded-xl transition-all cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Aviso caso um advogado abra a Área do Cliente */}
        {portal.role !== 'client' && (
          <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <span>
              Você está conectado com perfil de <strong>Advogado / Equipe</strong> visualizando o Portal do Cliente.
            </span>
            <Link
              href="/dashboard/advogado"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0f172a] text-[#e2c690] font-bold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar ao Painel do Advogado</span>
            </Link>
          </div>
        )}

        {/* Cartão Hero Executivo */}
        <section className="rounded-3xl bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white border border-[#b8975a]/30 shadow-xl p-6 sm:p-7">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] uppercase font-extrabold text-[#e2c690] tracking-[0.14em]">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Acesso Privado • LGPD
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-slate-200 border border-white/10">
                  {portal.client.clientType === 'corporate' ? 'Pessoa Jurídica' : 'Pessoa Física'}
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-serif font-bold text-white tracking-tight">
                Olá, {portal.client.fullName}
              </h1>

              <p className="text-xs text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {portal.client.cpfCnpj && (
                  <span className="font-mono">Doc.: {portal.client.cpfCnpj}</span>
                )}
                {portal.client.email && (
                  <>
                    {portal.client.cpfCnpj && <span className="text-[#b8975a]">•</span>}
                    <span>{portal.client.email}</span>
                  </>
                )}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('processos')}
                className="text-left p-3.5 rounded-2xl bg-white/8 hover:bg-white/12 border border-white/10 transition-colors cursor-pointer"
              >
                <span className="block text-[10px] uppercase font-bold text-slate-400">Processos</span>
                <span className="block text-xl font-extrabold text-white mt-0.5">
                  {portal.lawsuits.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('pasta')}
                className="text-left p-3.5 rounded-2xl bg-white/8 hover:bg-white/12 border border-white/10 transition-colors cursor-pointer"
              >
                <span className="block text-[10px] uppercase font-bold text-slate-400">Documentos</span>
                <span className="block text-sm sm:text-base font-extrabold text-[#e2c690] mt-1">
                  {checklistStats.pending > 0
                    ? `${checklistStats.pending} pendente(s)`
                    : 'Em dia'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('honorarios')}
                className="text-left p-3.5 rounded-2xl bg-white/8 hover:bg-white/12 border border-white/10 transition-colors cursor-pointer"
              >
                <span className="block text-[10px] uppercase font-bold text-slate-400">Honorários</span>
                <span
                  className={`block text-sm sm:text-base font-extrabold mt-1 ${
                    financialStats.overdueCount > 0 ? 'text-red-300' : 'text-emerald-300'
                  }`}
                >
                  {financialStats.openCount > 0
                    ? `${financialStats.openCount} em aberto`
                    : 'Em dia'}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Barra de Abas (Segmented Pills - mesmo padrão executivo do escritório) */}
        <div className="bg-white dark:bg-[#13161e] p-2 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-x-auto">
          <div className="flex items-center gap-1.5 min-w-max">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0f172a] dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${
                      active ? 'text-[#e2c690] dark:text-[#111111]' : 'text-slate-400'
                    }`}
                  />
                  <span>{tab.label}</span>
                  {tab.count !== null && (
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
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

        {/* ============================================================== */}
        {/* ABA 1: MEUS PROCESSOS                                          */}
        {/* ============================================================== */}
        {activeTab === 'processos' && (
          <div className="space-y-5">
            {portal.lawsuits.length === 0 ? (
              <div className="bg-white dark:bg-[#161a24] rounded-3xl p-10 border border-slate-200/80 dark:border-slate-800 text-center space-y-2 shadow-xs">
                <Scale className="h-10 w-10 text-slate-300 dark:text-slate-700 mx-auto" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Nenhum processo ativo vinculado ainda
                </h2>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Assim que sua ação for distribuída ou vinculada pelo escritório, todos os dados e andamentos aparecerão automaticamente aqui.
                </p>
              </div>
            ) : (
              <div
                className={`grid grid-cols-1 ${
                  primaryLawsuits.length > 1 ? 'lg:grid-cols-12' : ''
                } gap-5 items-start`}
              >
                {/* Seletor lateral quando o cliente possui mais de 1 processo principal */}
                {primaryLawsuits.length > 1 && (
                  <div className="lg:col-span-4 space-y-2.5">
                    <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 px-1">
                      Seus Processos ({primaryLawsuits.length})
                    </h2>
                    {primaryLawsuits.map((ls) => {
                      const active = selectedLawsuit?.id === ls.id;
                      const stBadge = getLawsuitStatusBadgeStyle(ls.status);
                      const childCount = (incidentsByParent.get(ls.id) || []).length;
                      return (
                        <button
                          key={ls.id}
                          type="button"
                          onClick={() => setSelectedLawsuitId(ls.id)}
                          className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                            active
                              ? 'bg-[#0f172a] text-white border-[#b8975a]/60 shadow-md'
                              : 'bg-white dark:bg-[#161a24] border-slate-200/80 dark:border-slate-800 hover:border-[#b8975a]/60 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs font-mono font-bold truncate ${
                                active ? 'text-[#e2c690]' : 'text-slate-900 dark:text-white'
                              }`}
                            >
                              {ls.process_number}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 border ${
                                active ? stBadge.darkHeroPill : stBadge.pill
                              }`}
                            >
                              {ls.status}
                            </span>
                          </div>
                          <span
                            className={`block text-[11px] mt-1 truncate ${
                              active ? 'text-slate-300' : 'text-slate-500'
                            }`}
                          >
                            {ls.lawsuit_class || ls.court}
                          </span>
                          <span
                            className={`block text-[10px] mt-0.5 truncate ${
                              active ? 'text-slate-400' : 'text-slate-400'
                            }`}
                          >
                            {ls.court} {ls.comarca ? `• ${ls.comarca}` : ''}
                          </span>
                          {(childCount > 0 || ls.is_secret) && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-2">
                              {childCount > 0 && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold ${
                                    active
                                      ? 'bg-[#b8975a]/25 text-[#e2c690]'
                                      : 'bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]'
                                  }`}
                                >
                                  <GitBranch className="h-2.5 w-2.5" />
                                  <span>
                                    +{childCount} {childCount === 1 ? 'incidente / cumprimento' : 'incidentes'}
                                  </span>
                                </span>
                              )}
                              {ls.is_secret && (
                                <span
                                  className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-bold ${
                                    active
                                      ? 'bg-rose-500/20 text-rose-200'
                                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  <Lock className="h-2.5 w-2.5" />
                                  <span>Segredo</span>
                                </span>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Detalhamento do Processo Selecionado */}
                {selectedLawsuit && (() => {
                  const selStatusBadge = getLawsuitStatusBadgeStyle(selectedLawsuit.status);
                  return (
                  <div
                    className={`${
                      primaryLawsuits.length > 1 ? 'lg:col-span-8' : ''
                    } space-y-4`}
                  >
                    {/* 3 KPIs do Processo */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                        <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Status do Processo
                        </span>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span className={`inline-flex items-center gap-1.5 text-sm font-bold ${selStatusBadge.text}`}>
                            <span className={`h-2 w-2 rounded-full ${selStatusBadge.dot}`} />
                            {selectedLawsuit.status}
                          </span>
                          {selectedLawsuit.is_secret && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                              <Lock className="h-2.5 w-2.5" />
                              Segredo de Justiça
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                        <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Valor da Causa
                        </span>
                        <span className="mt-1 block text-sm font-bold text-slate-900 dark:text-white">
                          {selectedLawsuit.value_of_cause || 'Conforme autos'}
                        </span>
                      </div>

                      <div className="p-4 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                        <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Data de Distribuição
                        </span>
                        <span className="mt-1 block text-sm font-bold text-slate-900 dark:text-white">
                          {selectedLawsuit.distribution_date
                            ? parseLocalDate(selectedLawsuit.distribution_date).toLocaleDateString('pt-BR')
                            : 'Em andamento'}
                        </span>
                      </div>
                    </div>

                    {/* Capa & Partes */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                            <Scale className="h-3.5 w-3.5" />
                            Capa do Processo
                          </h3>
                          <button
                            type="button"
                            onClick={() => copyText('cnj', selectedLawsuit.process_number)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:text-[#8c6b39] cursor-pointer"
                          >
                            {copiedKey === 'cnj' ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-500" />
                                <span>Copiado</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copiar CNJ</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="space-y-2.5 text-xs">
                          <div>
                            <span className="block text-[10px] text-slate-400 uppercase font-bold">
                              Número CNJ
                            </span>
                            <span className="font-mono font-bold text-sm text-slate-900 dark:text-white mt-0.5 block">
                              {selectedLawsuit.process_number}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-slate-400 uppercase font-bold">
                              Tribunal / Vara
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                              {selectedLawsuit.court || '—'}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <div>
                              <span className="block text-[10px] text-slate-400 uppercase font-bold">
                                Comarca / Região
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                                {selectedLawsuit.comarca || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[10px] text-slate-400 uppercase font-bold">
                                Classe Processual
                              </span>
                              <span className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5 block">
                                {selectedLawsuit.lawsuit_class || '—'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
                        <h3 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider">
                          Partes Envolvidas
                        </h3>
                        <div className="space-y-3 text-xs">
                          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                            <span className="block text-[10px] text-slate-400 uppercase font-bold">
                              Polo Ativo (Autor)
                            </span>
                            <span className="font-bold text-slate-900 dark:text-white mt-0.5 block">
                              {selectedLawsuit.active_parties || portal.client.fullName}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-slate-400 uppercase font-bold">
                              Polo Passivo (Réu)
                            </span>
                            <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">
                              {selectedLawsuit.passive_parties || 'Conforme autos do processo'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Processos Incidentes / Cumprimentos de Sentença vinculados a este processo */}
                    {selectedIncidents.length > 0 && (
                      <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-[#b8975a]/40 shadow-xs space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690] flex items-center gap-1.5">
                            <GitBranch className="h-3.5 w-3.5" />
                            <span>
                              Processos Vinculados &amp; Cumprimentos ({selectedIncidents.length})
                            </span>
                          </h3>
                          <span className="text-[10px] text-slate-400">
                            Fases derivadas desta ação principal
                          </span>
                        </div>

                        <div className="space-y-3">
                          {selectedIncidents.map((inc) => {
                            const incBadge = getLawsuitStatusBadgeStyle(inc.status);
                            const isExpanded = Boolean(expandedIncidentIds[inc.id]);
                            const incDistDate = inc.distribution_date
                              ? parseLocalDate(inc.distribution_date).toLocaleDateString('pt-BR')
                              : null;

                            return (
                              <div
                                key={inc.id}
                                className="rounded-2xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                  <div className="min-w-0 space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#0f172a] text-[#e2c690]">
                                        <GitBranch className="h-3 w-3" />
                                        {inc.incident_type || 'Incidente Processual'}
                                      </span>
                                      <span
                                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${incBadge.pill}`}
                                      >
                                        <span className={`h-1.5 w-1.5 rounded-full ${incBadge.dot}`} />
                                        {inc.status}
                                      </span>
                                      {inc.is_secret && (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                                          <Lock className="h-3 w-3" />
                                          Segredo de Justiça
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono text-sm font-extrabold text-slate-900 dark:text-white">
                                        {inc.process_number}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => copyText(`inc-${inc.id}`, inc.process_number)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:text-[#8c6b39] cursor-pointer"
                                      >
                                        {copiedKey === `inc-${inc.id}` ? (
                                          <>
                                            <Check className="h-3 w-3 text-emerald-500" />
                                            <span>Copiado</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="h-3 w-3" />
                                            <span>Copiar CNJ</span>
                                          </>
                                        )}
                                      </button>
                                    </div>

                                    <p className="text-xs text-slate-600 dark:text-slate-300">
                                      <span className="font-semibold">{inc.lawsuit_class}</span>
                                      {inc.court ? ` • ${inc.court}` : ''}
                                      {inc.comarca ? ` (${inc.comarca})` : ''}
                                      {incDistDate ? ` • Dist.: ${incDistDate}` : ''}
                                      {inc.value_of_cause ? ` • ${inc.value_of_cause}` : ''}
                                    </p>

                                    {inc.incident_notes && (
                                      <p className="text-[11px] italic text-slate-500 dark:text-slate-400">
                                        {inc.incident_notes}
                                      </p>
                                    )}

                                    {/* Acordos & Prestação de Contas vinculados a este incidente */}
                                    {Array.isArray(inc.settlements) && inc.settlements.length > 0 && (
                                      <div className="pt-2 space-y-2">
                                        <span className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                          Acordos &amp; Prestação de Contas ({inc.settlements.length})
                                        </span>
                                        {inc.settlements.map((st) => (
                                          <div
                                            key={st.id}
                                            className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/50 space-y-2"
                                          >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                                {st.titulo}
                                              </span>
                                              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                                {parseLocalDate(st.data_fatal).toLocaleDateString('pt-BR')}
                                              </span>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                                              <div className="p-2 rounded-lg bg-white dark:bg-[#161a24] border border-slate-200/70 dark:border-slate-800">
                                                <span className="block text-[9px] uppercase font-bold text-slate-400">
                                                  Valor Recebido
                                                </span>
                                                <span className="font-extrabold text-slate-900 dark:text-white">
                                                  {st.grossFormatted}
                                                </span>
                                              </div>
                                              <div className="p-2 rounded-lg bg-white dark:bg-[#161a24] border border-emerald-500/30">
                                                <span className="block text-[9px] uppercase font-bold text-emerald-600 dark:text-emerald-400">
                                                  Repasse ao Cliente
                                                </span>
                                                <span className="font-extrabold text-emerald-700 dark:text-emerald-300">
                                                  {st.clientNetFormatted}
                                                </span>
                                              </div>
                                              <div className="p-2 rounded-lg bg-white dark:bg-[#161a24] border border-[#b8975a]/35">
                                                <span className="block text-[9px] uppercase font-bold text-[#8c6b39] dark:text-[#e2c690] truncate" title={st.feeLabel}>
                                                  {st.feeLabel}
                                                </span>
                                                <span className="font-extrabold text-[#8c6b39] dark:text-[#e2c690]">
                                                  {st.officeFeeFormatted}
                                                </span>
                                              </div>
                                            </div>
                                            {(st.depositReceiptUrl || st.transferReceiptUrl) && (
                                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                                {st.depositReceiptUrl && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      handleOpenDirectReceiptUrl(
                                                        st.depositReceiptName,
                                                        st.depositReceiptUrl!
                                                      )
                                                    }
                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                                  >
                                                    <Eye className="h-3 w-3 text-[#b8975a]" />
                                                    <span>Comprovante Depósito</span>
                                                  </button>
                                                )}
                                                {st.transferReceiptUrl && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      handleOpenDirectReceiptUrl(
                                                        st.transferReceiptName,
                                                        st.transferReceiptUrl!
                                                      )
                                                    }
                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-[10px] font-bold cursor-pointer"
                                                  >
                                                    <Eye className="h-3 w-3" />
                                                    <span>Comprovante Repasse</span>
                                                  </button>
                                                )}
                                              </div>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {/* Documentos do GED vinculados a este incidente */}
                                    {Array.isArray(inc.documents) && inc.documents.length > 0 && (
                                      <div className="pt-2 space-y-1.5">
                                        <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                          Documentos anexados ao incidente ({inc.documents.length})
                                        </span>
                                        {inc.documents.map((doc) => (
                                          <div
                                            key={doc.id}
                                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800"
                                          >
                                            <div className="min-w-0 flex items-center gap-2">
                                              <FileText className="h-3.5 w-3.5 text-[#b8975a] shrink-0" />
                                              <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <span className="text-xs font-bold text-slate-800 dark:text-white truncate max-w-[260px]">
                                                    {doc.standardName}
                                                  </span>
                                                  {doc.docTag && (
                                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                      {doc.docTag}
                                                    </span>
                                                  )}
                                                </div>
                                                <span className="block text-[10px] text-slate-400">
                                                  {doc.sizeKb >= 1024
                                                    ? `${(doc.sizeKb / 1024).toFixed(1)} MB`
                                                    : `${doc.sizeKb} KB`}
                                                  {doc.uploadedAt
                                                    ? ` • ${new Date(doc.uploadedAt).toLocaleDateString('pt-BR')}`
                                                    : ''}
                                                </span>
                                              </div>
                                            </div>
                                            {doc.canOpen || doc.downloadUrl ? (
                                              <button
                                                type="button"
                                                disabled={openingDocId === doc.id}
                                                onClick={() => void handleOpenPortalDocument(doc)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-[10px] font-bold shrink-0 cursor-pointer disabled:opacity-50"
                                              >
                                                {openingDocId === doc.id ? (
                                                  <Loader2 className="h-3 w-3 animate-spin" />
                                                ) : (
                                                  <Eye className="h-3 w-3" />
                                                )}
                                                <span>{openingDocId === doc.id ? 'Abrindo...' : 'Visualizar'}</span>
                                              </button>
                                            ) : (
                                              <span className="text-[10px] text-slate-400 shrink-0">
                                                Registrado na pasta
                                              </span>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedIncidentIds((prev) => ({
                                        ...prev,
                                        [inc.id]: !prev[inc.id],
                                      }))
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                                  >
                                    <Clock className="h-3.5 w-3.5 text-[#b8975a]" />
                                    <span>Andamentos ({inc.timeline.length})</span>
                                    {isExpanded ? (
                                      <ChevronUp className="h-3.5 w-3.5" />
                                    ) : (
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </div>

                                {isExpanded && (
                                  <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
                                    {inc.timeline.length === 0 ? (
                                      <p className="text-xs text-slate-400 italic">
                                        Nenhuma movimentação registrada para este incidente ainda.
                                      </p>
                                    ) : (
                                      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                                        {inc.timeline.map((ev) => (
                                          <div
                                            key={ev.id}
                                            className="p-3 rounded-xl bg-white dark:bg-[#161a24] border border-slate-200/70 dark:border-slate-800 text-xs"
                                          >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                              <span className="font-bold text-slate-800 dark:text-white">
                                                {ev.title}
                                              </span>
                                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">
                                                {ev.event_date}
                                              </span>
                                            </div>
                                            {ev.description_leiga &&
                                              ev.description_leiga !== ev.title && (
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                                  {ev.description_leiga}
                                                </p>
                                              )}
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
                      </div>
                    )}

                    {/* Acordos & Prestação de Contas vinculados diretamente a esta ação */}
                    {Array.isArray(selectedLawsuit.settlements) && selectedLawsuit.settlements.length > 0 && (
                      <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-emerald-500/35 shadow-xs space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Handshake className="h-3.5 w-3.5" />
                            <span>
                              Acordos &amp; Prestação de Contas ({selectedLawsuit.settlements.length})
                            </span>
                          </h3>
                          <span className="text-[10px] text-slate-400">
                            Transparência de recebimentos, honorários e repasses
                          </span>
                        </div>

                        <div className="space-y-3">
                          {selectedLawsuit.settlements.map((st) => (
                            <div
                              key={st.id}
                              className="p-4 rounded-2xl bg-emerald-50/50 dark:bg-emerald-950/15 border border-emerald-200/80 dark:border-emerald-900/50 space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <span className="text-xs font-extrabold text-slate-900 dark:text-white block">
                                    {st.titulo}
                                  </span>
                                  {st.payerName && (
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                      Origem: {st.payerName}
                                      {st.installment ? ` • ${st.installment}` : ''}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                                      st.status === 'CONCLUIDO'
                                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300'
                                    }`}
                                  >
                                    {st.status === 'CONCLUIDO' ? 'Repasse Concluído' : 'Previsto / Em Acompanhamento'}
                                  </span>
                                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                    {parseLocalDate(st.data_fatal).toLocaleDateString('pt-BR')}
                                  </span>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <div className="p-3 rounded-xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800">
                                  <span className="block text-[9px] font-extrabold uppercase tracking-wider text-slate-400">
                                    Valor Recebido (Acordo)
                                  </span>
                                  <span className="block text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
                                    {st.grossFormatted}
                                  </span>
                                </div>
                                <div className="p-3 rounded-xl bg-white dark:bg-[#161a24] border border-emerald-500/30">
                                  <span className="block text-[9px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                    Repasse Líquido ao Cliente
                                  </span>
                                  <span className="block text-sm font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5">
                                    {st.clientNetFormatted}
                                  </span>
                                </div>
                                <div className="p-3 rounded-xl bg-white dark:bg-[#161a24] border border-[#b8975a]/35">
                                  <span
                                    className="block text-[9px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690] truncate"
                                    title={st.feeLabel}
                                  >
                                    {st.feeLabel}
                                  </span>
                                  <span className="block text-sm font-extrabold text-[#8c6b39] dark:text-[#e2c690] mt-0.5">
                                    {st.officeFeeFormatted}
                                  </span>
                                </div>
                              </div>

                              {(st.depositReceiptUrl || st.transferReceiptUrl) && (
                                <div className="flex flex-wrap items-center gap-2">
                                  {st.depositReceiptUrl && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenDirectReceiptUrl(
                                          st.depositReceiptName,
                                          st.depositReceiptUrl!
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                    >
                                      <Eye className="h-3.5 w-3.5 text-[#b8975a]" />
                                      <span>Comprovante Depósito</span>
                                    </button>
                                  )}
                                  {st.transferReceiptUrl && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenDirectReceiptUrl(
                                          st.transferReceiptName,
                                          st.transferReceiptUrl!
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                      <span>Comprovante Repasse</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Documentos do Processo (GED) vinculados a esta ação */}
                    {Array.isArray(selectedLawsuit.documents) && selectedLawsuit.documents.length > 0 && (
                      <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                            <FolderOpen className="h-3.5 w-3.5" />
                            <span>
                              Documentos do Processo ({selectedLawsuit.documents.length})
                            </span>
                          </h3>
                          <span className="text-[10px] text-slate-400">
                            Cópia integral, petições, decisões e anexos desta ação
                          </span>
                        </div>

                        <div className="space-y-2">
                          {selectedLawsuit.documents.map((doc) => (
                            <div
                              key={doc.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800"
                            >
                              <div className="min-w-0 flex items-start gap-2.5">
                                <div className="h-8 w-8 rounded-lg bg-[#b8975a]/15 border border-[#b8975a]/30 flex items-center justify-center shrink-0 mt-0.5">
                                  <FileText className="h-4 w-4 text-[#b8975a]" />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-bold text-slate-900 dark:text-white break-all">
                                      {doc.standardName}
                                    </span>
                                    {doc.docTag && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#0f172a] text-[#e2c690]">
                                        {doc.docTag}
                                      </span>
                                    )}
                                  </div>
                                  <span className="block text-[10px] text-slate-500 mt-0.5">
                                    {doc.sizeKb >= 1024
                                      ? `${(doc.sizeKb / 1024).toFixed(1)} MB`
                                      : `${doc.sizeKb} KB`}
                                    {doc.uploadedAt
                                      ? ` • Anexado em ${new Date(doc.uploadedAt).toLocaleDateString('pt-BR')}`
                                      : ''}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {doc.canOpen || doc.downloadUrl ? (
                                  <button
                                    type="button"
                                    disabled={openingDocId === doc.id}
                                    onClick={() => void handleOpenPortalDocument(doc)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 dark:bg-[#b8975a] dark:hover:bg-[#e2c690] text-[#e2c690] dark:text-[#111111] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    {openingDocId === doc.id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5" />
                                    )}
                                    <span>{openingDocId === doc.id ? 'Carregando...' : 'Visualizar Documento'}</span>
                                  </button>
                                ) : (
                                  <span className="text-[10px] font-semibold px-2.5 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                    Registrado na pasta
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Próximas Audiências (quando agendadas) */}
                    {selectedLawsuit.hearings.length > 0 && (
                      <div className="bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white p-5 rounded-2xl border border-[#b8975a]/40 shadow-md space-y-3">
                        <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#e2c690] flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5" />
                          Próximas Audiências Agendadas ({selectedLawsuit.hearings.length})
                        </h3>

                        <div className="space-y-3">
                          {selectedLawsuit.hearings.map((h) => (
                            <div
                              key={h.id}
                              className="p-4 rounded-xl bg-white/8 border border-white/10 space-y-2.5"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div>
                                  <span className="text-xs font-bold text-white block">
                                    {h.titulo}
                                  </span>
                                  <span className="text-xs text-[#e2c690] font-mono font-bold">
                                    {parseLocalDate(h.data_fatal).toLocaleDateString('pt-BR')}
                                    {h.horario ? ` às ${h.horario}` : ''}
                                  </span>
                                </div>

                                {h.modality === 'telepresencial' && h.meetingLink && (
                                  <a
                                    href={h.meetingLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#07140d] text-xs font-extrabold shrink-0"
                                  >
                                    <Video className="h-4 w-4" />
                                    <span>Entrar na Audiência</span>
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                )}
                              </div>

                              {h.modality === 'telepresencial' ? (
                                (h.meetingId || h.meetingPassword) && (
                                  <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                                    {h.meetingId && (
                                      <button
                                        type="button"
                                        onClick={() => copyText(`mid-${h.id}`, h.meetingId)}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer"
                                      >
                                        <span>ID:</span>
                                        <strong className="font-mono">{h.meetingId}</strong>
                                        {copiedKey === `mid-${h.id}` ? (
                                          <Check className="h-3 w-3 text-emerald-400" />
                                        ) : (
                                          <Copy className="h-3 w-3 text-slate-400" />
                                        )}
                                      </button>
                                    )}
                                    {h.meetingPassword && (
                                      <button
                                        type="button"
                                        onClick={() => copyText(`mpw-${h.id}`, h.meetingPassword)}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer"
                                      >
                                        <span>Senha:</span>
                                        <strong className="font-mono">{h.meetingPassword}</strong>
                                        {copiedKey === `mpw-${h.id}` ? (
                                          <Check className="h-3 w-3 text-emerald-400" />
                                        ) : (
                                          <Copy className="h-3 w-3 text-slate-400" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                )
                              ) : (
                                h.locationAddress && (
                                  <p className="text-xs text-slate-300 flex items-center gap-1.5">
                                    <MapPin className="h-3.5 w-3.5 text-[#e2c690] shrink-0" />
                                    <span>{h.locationAddress}</span>
                                  </p>
                                )
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Cálculos Trabalhistas (PJe-Calc) vinculados ao processo */}
                    {(() => {
                      const allCalcs = portal.calculations || [];
                      if (allCalcs.length === 0) return null;
                      const procDigits = (selectedLawsuit.process_number || '').replace(/\D/g, '');
                      const matchedCalcs =
                        portal.lawsuits.length === 1
                          ? allCalcs
                          : allCalcs.filter((c) => {
                              const cDigits = (
                                c.dadosProcessuais?.numeroProcesso ||
                                c.title ||
                                ''
                              ).replace(/\D/g, '');
                              return (
                                !cDigits ||
                                (procDigits.length >= 15 && cDigits.includes(procDigits))
                              );
                            });
                      if (matchedCalcs.length === 0) return null;

                      return (
                        <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-[#b8975a]/40 shadow-xs space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                              <Calculator className="h-3.5 w-3.5" />
                              Cálculos Trabalhistas — Planilha PJe-Calc ({matchedCalcs.length})
                            </h3>
                          </div>

                          <div className="space-y-2.5">
                            {matchedCalcs.map((calc) => (
                              <div
                                key={calc.id}
                                className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="space-y-1 min-w-0">
                                  <span className="block text-xs font-bold text-slate-900 dark:text-white break-words">
                                    {calc.title}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                                    <span className="text-slate-600 dark:text-slate-300">
                                      Bruto:{' '}
                                      <strong>
                                        {formatCentsBRL(calc.summary.brutoReclamanteCents)}
                                      </strong>
                                    </span>
                                    <span className="text-emerald-700 dark:text-emerald-400">
                                      Líquido:{' '}
                                      <strong>
                                        {formatCentsBRL(calc.summary.liquidoReclamanteCents)}
                                      </strong>
                                    </span>
                                    <span className="text-slate-900 dark:text-white">
                                      Total Reclamado:{' '}
                                      <strong>
                                        {formatCentsBRL(calc.summary.totalDevidoReclamadoCents)}
                                      </strong>
                                    </span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenCalcPreview(calc)}
                                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-xs font-bold shrink-0 cursor-pointer"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                  <span>Ver Planilha PJe-Calc</span>
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Linha do Tempo / Andamentos */}
                    <div className="bg-white dark:bg-[#161a24] p-5 sm:p-6 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                        <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <Clock className="h-4 w-4 text-[#b8975a]" />
                          <span>Andamentos do Processo</span>
                          <span className="text-[10px] font-sans font-extrabold px-2 py-0.5 rounded-full bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                            {selectedLawsuit.timeline.length}
                          </span>
                        </h3>

                        <div className="flex items-center gap-2">
                          {selectedLawsuit.timeline.length > 5 && (
                            <div className="relative flex-1 sm:w-56">
                              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                              <input
                                type="text"
                                value={timelineSearch}
                                onChange={(e) => setTimelineSearch(e.target.value)}
                                placeholder="Buscar andamento..."
                                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                              />
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => void fetchPortalData(false)}
                            title="Atualizar andamentos"
                            className="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:text-[#b8975a] text-slate-500 cursor-pointer shrink-0"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {(() => {
                        const q = timelineSearch.trim().toLowerCase();
                        const filteredTimeline = q
                          ? selectedLawsuit.timeline.filter((ev) =>
                              `${ev.title} ${ev.description_leiga} ${ev.event_date}`
                                .toLowerCase()
                                .includes(q)
                            )
                          : selectedLawsuit.timeline;

                        if (filteredTimeline.length === 0) {
                          return (
                            <p className="text-xs text-slate-400 py-4 text-center">
                              {q
                                ? 'Nenhum andamento encontrado para este filtro.'
                                : 'Os andamentos do tribunal aparecerão aqui assim que forem sincronizados.'}
                            </p>
                          );
                        }

                        return (
                          <div className="relative border-l-2 border-slate-200 dark:border-slate-800 ml-3 pl-5 space-y-5 max-h-[580px] overflow-y-auto pr-2">
                            {filteredTimeline.map((ev, idx) => (
                              <div key={ev.id} className="relative">
                                <span
                                  className={`absolute -left-[29px] top-1 flex items-center justify-center rounded-full border-4 border-white dark:border-[#161a24] h-4 w-4 ${
                                    idx === 0 ? 'bg-[#b8975a]' : 'bg-emerald-500'
                                  }`}
                                />
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                                      {ev.title}
                                    </h4>
                                    {ev.event_date && (
                                      <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                        {ev.event_date}
                                      </span>
                                    )}
                                  </div>
                                  {ev.description_leiga && (
                                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                                      {ev.description_leiga}
                                    </p>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* ABA 2: MINHA PASTA & DOCUMENTOS                                */}
        {/* ============================================================== */}
        {activeTab === 'pasta' && (
          <div className="space-y-5">
            {uploadNotice && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{uploadNotice}</span>
              </div>
            )}

            {uploadError && (
              <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{uploadError}</span>
              </div>
            )}

            <input
              ref={checklistFileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                e.target.value = '';
                if (f) {
                  void handleUploadFile(f, pendingUploadTarget);
                }
              }}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Coluna Esquerda: Checklist de Documentos Solicitados + Envio Rápido */}
              <div className="lg:col-span-5 space-y-4">
                <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                        <CheckSquare className="h-3.5 w-3.5" />
                        Documentos Solicitados
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {checklistStats.total > 0
                          ? `${checklistStats.done} de ${checklistStats.total} entregue(s)`
                          : 'Nenhum item pendente no momento'}
                      </p>
                    </div>
                    {checklistStats.total > 0 && (
                      <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                        {checklistStats.pct}%
                      </span>
                    )}
                  </div>

                  {checklistStats.total > 0 && (
                    <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${checklistStats.pct}%` }}
                        className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                      />
                    </div>
                  )}

                  {checklistStats.list.length > 0 && (
                    <div className="space-y-2">
                      {checklistStats.list.map((item) => (
                        <div
                          key={item.id}
                          className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                            item.checked
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300'
                              : 'bg-slate-50/80 dark:bg-slate-900/60 border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {item.checked ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                            ) : (
                              <Clock className="h-4 w-4 text-amber-500 shrink-0" />
                            )}
                            <span className={`font-medium ${item.checked ? 'line-through opacity-75' : ''}`}>
                              {item.label}
                            </span>
                          </div>

                          {!item.checked ? (
                            <button
                              type="button"
                              disabled={uploading}
                              onClick={() => {
                                setPendingUploadTarget({
                                  checklistItemId: item.id,
                                  docLabel: item.label,
                                });
                                checklistFileInputRef.current?.click();
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
                            >
                              <Upload className="h-3 w-3" />
                              <span>Enviar</span>
                            </button>
                          ) : (
                            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                              Recebido
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Envio livre de arquivo */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Enviar outro documento ao escritório
                    </span>
                    <input
                      ref={generalFileInputRef}
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        e.target.value = '';
                        if (f) {
                          void handleUploadFile(f, { checklistItemId: null, docLabel: '' });
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => generalFileInputRef.current?.click()}
                      className="w-full py-4 px-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#b8975a] bg-slate-50/50 dark:bg-slate-900/40 text-center space-y-1.5 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      {uploading ? (
                        <Loader2 className="h-6 w-6 text-[#b8975a] animate-spin mx-auto" />
                      ) : (
                        <Upload className="h-6 w-6 text-[#b8975a] mx-auto" />
                      )}
                      <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        {uploading ? 'Enviando documento...' : 'Clique para anexar PDF, foto ou comprovante'}
                      </span>
                      <span className="block text-[10px] text-slate-400">
                        PDF, JPG, PNG ou DOCX (até 12 MB)
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Coluna Direita: Documentos Disponibilizados pelo Escritório (clientVisible) + Envios do Cliente */}
              <div className="lg:col-span-7 space-y-4">
                <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                      <FolderOpen className="h-3.5 w-3.5" />
                      Documentos da Sua Pasta ({portal.folder.sharedFiles.length})
                    </h3>
                    <span className="text-[10px] text-slate-400">
                      Notas Fiscais, contratos e arquivos compartilhados
                    </span>
                  </div>

                  {portal.folder.sharedFiles.length === 0 ? (
                    <div className="p-8 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                      Nenhum documento compartilhado pelo escritório na sua pasta ainda.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {portal.folder.sharedFiles.map((file) => {
                        const isNfse = file.kind === 'nfse_invoice' && file.nfseSnapshot;
                        return (
                          <div
                            key={file.id}
                            className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              isNfse
                                ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200/80 dark:border-emerald-800/60'
                                : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              {isNfse ? (
                                <Receipt className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                              ) : (
                                <FileText className="h-4 w-4 text-[#b8975a] shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white break-words">
                                    {file.standardName}
                                  </span>
                                  {isNfse && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                                      NFS-e Oficial
                                    </span>
                                  )}
                                  {file.docTag && !isNfse && (
                                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                      {file.docTag}
                                    </span>
                                  )}
                                </div>
                                <span className="block text-[10px] text-slate-400 mt-0.5">
                                  {file.sizeKb > 0 ? `${file.sizeKb} KB • ` : ''}
                                  {file.uploadedAt
                                    ? new Date(file.uploadedAt).toLocaleDateString('pt-BR')
                                    : ''}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isNfse && file.nfseSnapshot ? (
                                <button
                                  type="button"
                                  onClick={() => openDanfsePrintWindow(file.nfseSnapshot!)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                  <span>Ver DANFSe</span>
                                </button>
                              ) : file.canOpen || file.downloadUrl ? (
                                <button
                                  type="button"
                                  disabled={openingDocId === file.id}
                                  onClick={() => void handleOpenPortalDocument(file)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                                >
                                  {openingDocId === file.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b8975a]" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5 text-[#b8975a]" />
                                  )}
                                  <span>{openingDocId === file.id ? 'Abrindo...' : 'Visualizar'}</span>
                                </button>
                              ) : (
                                <span className="text-[10px] font-semibold text-slate-400">
                                  Registrado na pasta
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Cálculos Trabalhistas (PJe-Calc) na Pasta do Cliente */}
                {(portal.calculations || []).length > 0 && (
                  <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-[#b8975a]/40 shadow-xs space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[11px] font-extrabold text-[#8c6b39] dark:text-[#e2c690] uppercase tracking-wider flex items-center gap-1.5">
                        <Calculator className="h-3.5 w-3.5" />
                        Cálculos &amp; Planilhas PJe-Calc ({(portal.calculations || []).length})
                      </h3>
                    </div>

                    <div className="space-y-2.5">
                      {(portal.calculations || []).map((calc) => (
                        <div
                          key={calc.id}
                          className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <span className="block text-xs font-bold text-slate-900 dark:text-white break-words">
                              {calc.title}
                            </span>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                              <span className="text-slate-600 dark:text-slate-300">
                                Bruto:{' '}
                                <strong>{formatCentsBRL(calc.summary.brutoReclamanteCents)}</strong>
                              </span>
                              <span className="text-emerald-700 dark:text-emerald-400">
                                Líquido:{' '}
                                <strong>{formatCentsBRL(calc.summary.liquidoReclamanteCents)}</strong>
                              </span>
                              <span className="text-slate-900 dark:text-white">
                                Total Reclamado:{' '}
                                <strong>
                                  {formatCentsBRL(calc.summary.totalDevidoReclamadoCents)}
                                </strong>
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleOpenCalcPreview(calc)}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-xs font-bold shrink-0 cursor-pointer"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Ver Planilha</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Envios realizados pelo cliente via Portal */}
                {portal.clientUploads.length > 0 && (
                  <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
                    <h3 className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
                      Documentos Enviados por Você ({portal.clientUploads.length})
                    </h3>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {portal.clientUploads.map((up) => (
                        <div
                          key={up.id}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-800 dark:text-slate-100 block truncate">
                              {up.documento_tipo}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {up.tamanho_kb} KB •{' '}
                              {up.created_at
                                ? new Date(up.created_at).toLocaleDateString('pt-BR')
                                : ''}
                            </span>
                          </div>
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                              up.status_validacao === 'VALIDADO'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                : up.status_validacao === 'REJEITADO'
                                  ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {up.status_validacao === 'VALIDADO'
                              ? 'Validado ✓'
                              : up.status_validacao === 'REJEITADO'
                                ? 'Reenviar'
                                : 'Em análise'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* ABA 3: MEUS HONORÁRIOS & PARCELAS                              */}
        {/* ============================================================== */}
        {activeTab === 'honorarios' && (
          <div className="space-y-5">
            {/* 3 KPIs Financeiros do Cliente */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-5 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Total Pago
                </span>
                <span className="mt-1 block text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(financialStats.totalPaid)}
                </span>
                <span className="text-xs text-slate-400">
                  {financialStats.paidCount} parcela(s) quitada(s)
                </span>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Em Aberto
                </span>
                <span className="mt-1 block text-2xl font-bold text-slate-900 dark:text-white">
                  {formatCurrency(financialStats.totalOpen)}
                </span>
                <span className="text-xs text-slate-400">
                  {financialStats.openCount} lançamento(s) pendente(s)
                </span>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 shadow-xs">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  {financialStats.overdueCount > 0 ? 'Em Atraso' : 'Próximo Vencimento'}
                </span>
                {financialStats.overdueCount > 0 ? (
                  <>
                    <span className="mt-1 block text-2xl font-bold text-red-600 dark:text-red-400">
                      {formatCurrency(financialStats.totalOverdue)}
                    </span>
                    <span className="text-xs text-red-500">
                      {financialStats.overdueCount} parcela(s) vencida(s)
                    </span>
                  </>
                ) : financialStats.nextDue ? (
                  <>
                    <span className="mt-1 block text-2xl font-bold text-[#8c6b39] dark:text-[#e2c690]">
                      {formatCurrency(financialStats.nextDue.amount)}
                    </span>
                    <span className="text-xs text-slate-400">
                      Vence em{' '}
                      {parseLocalDate(financialStats.nextDue.due_date).toLocaleDateString('pt-BR')}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="mt-1 block text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                      Em dia
                    </span>
                    <span className="text-xs text-slate-400">Nenhum vencimento pendente</span>
                  </>
                )}
              </div>
            </div>

            {/* Dados PIX do Escritório */}
            {portal.office.pix_key && (
              <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-[#b8975a]/40 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="p-2.5 rounded-xl bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] shrink-0">
                    <Landmark className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                      Dados PIX para Pagamento de Honorários
                    </span>
                    <span className="block text-sm font-mono font-bold text-slate-900 dark:text-white mt-0.5 break-all">
                      Chave PIX: {portal.office.pix_key}
                    </span>
                    {portal.office.bank_name && (
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        {portal.office.office_name} • {portal.office.bank_name}
                        {portal.office.bank_agency ? ` • Ag. ${portal.office.bank_agency}` : ''}
                        {portal.office.bank_account ? ` • Conta ${portal.office.bank_account}` : ''}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => copyText('pix', portal.office.pix_key)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-xs font-bold shrink-0 cursor-pointer"
                >
                  {copiedKey === 'pix' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Chave PIX Copiada!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar Chave PIX</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Tabela de Parcelas & Notas Fiscais */}
            <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Wallet className="h-4 w-4 text-[#b8975a]" />
                <span>Histórico de Honorários &amp; Notas Fiscais</span>
              </h3>

              {financialStats.list.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Nenhum lançamento financeiro vinculado ao seu cadastro no momento.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 pr-3">Vencimento</th>
                        <th className="py-2.5 pr-3">Descrição</th>
                        <th className="py-2.5 pr-3">Tipo</th>
                        <th className="py-2.5 pr-3 text-right">Valor</th>
                        <th className="py-2.5 pr-3">Situação</th>
                        <th className="py-2.5 text-right">Nota Fiscal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {financialStats.list.map((item) => {
                        const isPaid = item.status === 'pago';
                        const isOverdue = !isPaid && item.due_date < todayKey;
                        return (
                          <tr
                            key={item.id}
                            className={isOverdue ? 'bg-red-50/50 dark:bg-red-950/15' : ''}
                          >
                            <td className="py-3 pr-3 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                              {parseLocalDate(item.due_date).toLocaleDateString('pt-BR')}
                            </td>
                            <td className="py-3 pr-3 min-w-[180px]">
                              <span className="font-bold text-slate-900 dark:text-white block">
                                {item.description}
                              </span>
                              {item.process_number && (
                                <span className="text-[10px] font-mono text-slate-400">
                                  Proc. {item.process_number}
                                </span>
                              )}
                            </td>
                            <td className="py-3 pr-3 whitespace-nowrap">
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                                {FEE_TYPE_LABELS[item.entry_type] || item.installment_label || 'Honorários'}
                              </span>
                            </td>
                            <td className="py-3 pr-3 text-right font-bold whitespace-nowrap text-slate-900 dark:text-white">
                              {formatCurrency(item.amount)}
                            </td>
                            <td className="py-3 pr-3 whitespace-nowrap">
                              {isPaid ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Pago
                                </span>
                              ) : isOverdue ? (
                                <span className="text-[11px] font-bold text-red-600 dark:text-red-400">
                                  • Vencido
                                </span>
                              ) : (
                                <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                                  A vencer
                                </span>
                              )}
                            </td>
                            <td className="py-3 text-right whitespace-nowrap">
                              {item.nfse ? (
                                <button
                                  type="button"
                                  onClick={() => openDanfsePrintWindow(item.nfse!)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[11px] font-bold cursor-pointer"
                                >
                                  <Receipt className="h-3 w-3" />
                                  <span>NF #{item.nfse.numeroNfse}</span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="py-5 text-center text-[11px] text-slate-400 border-t border-slate-200/70 dark:border-slate-800/80">
        {portal.office.office_name} • Portal do Cliente protegido pela LGPD
      </footer>

      {/* Modal: Visualizador Seguro de Documentos (PDF / Imagem) */}
      {docPreview && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs z-[85] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white dark:bg-[#13161e] rounded-2xl w-full max-w-6xl h-[90vh] border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate">
                <FileText className="h-4 w-4 text-[#b8975a] shrink-0" />
                <span className="truncate">{docPreview.title}</span>
              </h3>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={docPreview.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={docPreview.downloadName}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar</span>
                </a>
                <a
                  href={docPreview.openUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold shadow-sm"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Abrir em Nova Aba</span>
                </a>
                <button
                  type="button"
                  onClick={closeDocPreview}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-200 dark:bg-slate-950 p-3 overflow-auto flex items-center justify-center">
              {docPreview.isImage ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={docPreview.previewUrl}
                  alt={docPreview.title}
                  className="max-w-full max-h-full rounded-xl shadow-lg object-contain bg-white"
                />
              ) : (
                <iframe
                  title={docPreview.title}
                  src={docPreview.previewUrl}
                  className="w-full h-full rounded-xl bg-white shadow-lg border border-slate-300"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Visualização & Impressão da Planilha PJe-Calc */}
      {pjePreview && (
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs z-[80] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white dark:bg-[#13161e] rounded-2xl w-full max-w-6xl h-[90vh] border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate">
                <Printer className="h-4 w-4 text-[#b8975a] shrink-0" />
                <span className="truncate">{pjePreview.title}</span>
              </h3>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handlePrintPjeHtml(pjePreview.html)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold shadow-sm cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir / Salvar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPjePreview(null)}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-200 dark:bg-slate-950 p-3 overflow-hidden">
              <iframe
                title="Planilha PJe-Calc"
                srcDoc={pjePreview.html}
                className="w-full h-full rounded-xl bg-white shadow-lg border border-slate-300"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
