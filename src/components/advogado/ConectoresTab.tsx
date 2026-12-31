'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  HardDrive,
  Sparkles,
  Calendar,
  CreditCard,
  MessageCircle,
  Scale,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  Copy,
  Check,
  Loader2,
  Unlink,
  Save,
  ShieldCheck,
  KeyRound,
  FolderOpen,
  Plug,
  ChevronDown,
  ChevronUp,
  Mail,
  Send,
  Clock,
  Play,
  Eye,
  Receipt,
  Upload,
  Trash2,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';

interface ConnectorStatusResponse {
  success: boolean;
  updatedAt: string;
  googleDrive: {
    configuredOnServer: boolean;
    redirectUri: string;
    connected: boolean;
    accountEmail: string | null;
    accountName: string | null;
    rootFolderId: string | null;
    rootFolderName: string;
    rootFolderUrl: string | null;
    autoSyncClientFolders: boolean;
    autoSyncGed: boolean;
    connectedAt: string | null;
    quota: {
      limitBytes: number | null;
      usageBytes: number | null;
      usageInDriveBytes: number | null;
    } | null;
    warning: string | null;
  };
  googleCalendar: {
    connected: boolean;
    accountEmail: string | null;
    autoSyncCalendar: boolean;
  };
  gemini: {
    serverKeyConfigured: boolean;
    customKeyConfigured: boolean;
    customKeyMasked: string | null;
    activeSource: 'custom' | 'server' | 'none';
    preferredModel: string;
    lastTestedAt: string | null;
    lastTestOk: boolean | null;
    lastTestModel: string | null;
  };
  asaas: {
    configured: boolean;
    apiKeyMasked: string | null;
    environment: 'sandbox' | 'production';
    enabled: boolean;
  };
  whatsapp: {
    defaultCountryCode: string;
    signature: string;
    enabled: boolean;
  };
  emailSmtp?: {
    enabled: boolean;
    configured: boolean;
    providerPreset: 'uol_host' | 'gmail' | 'outlook' | 'custom';
    host: string;
    port: number;
    secure: boolean;
    user: string;
    passwordMasked: string | null;
    fromName: string;
    fromEmail: string;
    replyTo: string;
    lastTestedAt: string | null;
    lastTestOk: boolean | null;
    lastTestError: string | null;
    autoReminders?: {
      enabled: boolean;
      agreementDaysBefore: number[];
      hearingDaysBefore: number[];
      copyOfficeEmail: string;
      lastRunAt: string | null;
      lastRunSource: 'vercel_cron' | 'manual_lawyer' | null;
      lastRunSummary: string | null;
      lastRunSentCount: number;
      lastAutoRunAt: string | null;
      lastAutoRunSummary: string | null;
    };
  };
  nfseNacional?: {
    enabled: boolean;
    environment: 'homologacao' | 'producao';
    prestadorCnpj: string;
    prestadorRazaoSocial: string;
    prestadorIm: string;
    prestadorMunicipioIbge: string;
    prestadorMunicipioNome: string;
    prestadorUf: string;
    prestadorEndereco: string;
    prestadorCep: string;
    prestadorTelefone: string;
    prestadorEmail: string;
    opSimpNac: 1 | 2 | 3;
    regApTribSN: 1 | 2 | 3;
    regEspTrib: 0 | 1 | 2 | 3 | 4 | 5 | 6;
    cTribNac: string;
    cTribMun: string;
    cNbs: string;
    pTotTribSN: number;
    dpsSerie: string;
    nextDpsNumber: number;
    certUploaded: boolean;
    certFileName: string | null;
    certSubjectCn: string | null;
    certCnpj: string | null;
    certIssuer: string | null;
    certValidFrom: string | null;
    certValidTo: string | null;
    lastTestedAt: string | null;
    lastTestOk: boolean | null;
    lastTestMessage: string | null;
  };
}

function formatBytesHuman(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 GB';
  const tb = bytes / 1024 ** 4;
  if (tb >= 1) return `${tb.toFixed(2).replace('.', ',')} TB`;
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1).replace('.', ',')} GB`;
  const mb = bytes / 1024 ** 2;
  return `${mb.toFixed(0)} MB`;
}

function formatDateTimeBrasilia(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

export default function ConectoresTab() {
  const [status, setStatus] = useState<ConnectorStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const g = params.get('google');
      const m = params.get('msg');
      if (g === 'connected') {
        return {
          type: 'success',
          text: 'Google Drive conectado com sucesso! As pastas "T&S ADV BOX / Clientes" e "GED - Banco de Peças" já foram criadas no seu Drive.',
        };
      }
      if (g === 'error') {
        return {
          type: 'error',
          text: m
            ? `Erro ao conectar Google Drive: ${m}`
            : 'Não foi possível concluir a conexão com o Google.',
        };
      }
    } catch {
      // ignora
    }
    return null;
  });

  // Google Drive states
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [disconnectingGoogle, setDisconnectingGoogle] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);
  const [showGoogleGuide, setShowGoogleGuide] = useState(false);
  const [driveRootName, setDriveRootName] = useState('T&S ADV BOX');
  const [savingDrivePrefs, setSavingDrivePrefs] = useState(false);

  // Gemini states
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash');
  const [geminiCustomKey, setGeminiCustomKey] = useState('');
  const [savingGemini, setSavingGemini] = useState(false);
  const [testingGemini, setTestingGemini] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Asaas states
  const [asaasEnv, setAsaasEnv] = useState<'sandbox' | 'production'>('sandbox');
  const [asaasKeyInput, setAsaasKeyInput] = useState('');
  const [savingAsaas, setSavingAsaas] = useState(false);

  // WhatsApp states
  const [waDdi, setWaDdi] = useState('55');
  const [waSignature, setWaSignature] = useState('Equipe Torres & Silva Advogados');
  const [savingWa, setSavingWa] = useState(false);

  // E-mail Profissional (SMTP — UOL Host / Outlook / Gmail) states
  const [smtpPreset, setSmtpPreset] = useState<'uol_host' | 'gmail' | 'outlook' | 'custom'>('uol_host');
  const [smtpHost, setSmtpHost] = useState('smtps.uhserver.com');
  const [smtpPort, setSmtpPort] = useState('465');
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [smtpUser, setSmtpUser] = useState('contato@torresesilvaadvocacia.com.br');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [smtpFromName, setSmtpFromName] = useState('Torres & Silva Advogados Associados');
  const [smtpReplyTo, setSmtpReplyTo] = useState('contato@torresesilvaadvocacia.com.br');
  const [smtpTestEmail, setSmtpTestEmail] = useState('marcio@torresesilvaadvocacia.com.br');
  const [savingSmtp, setSavingSmtp] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpTestResult, setSmtpTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Automação Diária (08h Brasília — Vercel Cron)
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoAgreementDays, setAutoAgreementDays] = useState<number[]>([3, 0]);
  const [autoHearingDays, setAutoHearingDays] = useState<number[]>([2, 0]);
  const [autoCopyOffice, setAutoCopyOffice] = useState('contato@torresesilvaadvocacia.com.br');
  const [savingAuto, setSavingAuto] = useState(false);
  const [runningAuto, setRunningAuto] = useState<'dry' | 'live' | null>(null);
  const [autoRunReport, setAutoRunReport] = useState<{
    ok: boolean;
    dryRun?: boolean;
    summary: string;
    items: Array<{
      deadlineId: string;
      category: 'acordo' | 'audiencia';
      daysUntilDue: number;
      dueDateBr: string;
      processNumber: string;
      clientName: string;
      clientEmail: string | null;
      status: string;
      detail?: string;
    }>;
  } | null>(null);

  // NFS-e Nacional (Gov.br — Sefin Nacional direto com e-CNPJ A1)
  const [nfseEnv, setNfseEnv] = useState<'homologacao' | 'producao'>('homologacao');
  const [nfseCnpj, setNfseCnpj] = useState('55698582000113');
  const [nfseIm, setNfseIm] = useState('');
  const [nfseIbge, setNfseIbge] = useState('3523909');
  const [nfseCtribNac, setNfseCtribNac] = useState('171401');
  const [nfseCtribMun, setNfseCtribMun] = useState('001');
  const [nfseNbs, setNfseNbs] = useState('113019000');
  const [nfseAliqSn, setNfseAliqSn] = useState('4.50');
  const [nfseSerie, setNfseSerie] = useState('00001');
  const [nfseNextNum, setNfseNextNum] = useState('1');
  const [nfsePfxFile, setNfsePfxFile] = useState<File | null>(null);
  const [nfsePfxPassword, setNfsePfxPassword] = useState('');
  const [uploadingNfseCert, setUploadingNfseCert] = useState(false);
  const [savingNfseCfg, setSavingNfseCfg] = useState(false);
  const [testingNfse, setTestingNfse] = useState(false);
  const [nfseTestResult, setNfseTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const getToken = async (): Promise<string | null> => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || null;
  };

  const applyLoadedStatus = useCallback((data: ConnectorStatusResponse) => {
    setStatus(data);
    setDriveRootName(data.googleDrive.rootFolderName || 'T&S ADV BOX');
    setGeminiModel(data.gemini.preferredModel || 'gemini-2.5-flash');
    setAsaasEnv(data.asaas.environment || 'sandbox');
    setWaDdi(data.whatsapp.defaultCountryCode || '55');
    setWaSignature(data.whatsapp.signature || 'Equipe Torres & Silva Advogados');
    if (data.emailSmtp) {
      setSmtpPreset(data.emailSmtp.providerPreset || 'uol_host');
      setSmtpHost(data.emailSmtp.host || 'smtps.uhserver.com');
      setSmtpPort(String(data.emailSmtp.port || 465));
      setSmtpSecure(data.emailSmtp.secure !== false);
      setSmtpUser(data.emailSmtp.user || 'contato@torresesilvaadvocacia.com.br');
      setSmtpFromName(data.emailSmtp.fromName || 'Torres & Silva Advogados Associados');
      setSmtpReplyTo(data.emailSmtp.replyTo || data.emailSmtp.fromEmail || 'contato@torresesilvaadvocacia.com.br');
      if (data.emailSmtp.autoReminders) {
        setAutoEnabled(Boolean(data.emailSmtp.autoReminders.enabled));
        setAutoAgreementDays(data.emailSmtp.autoReminders.agreementDaysBefore || [3, 0]);
        setAutoHearingDays(data.emailSmtp.autoReminders.hearingDaysBefore || [2, 0]);
        setAutoCopyOffice(
          data.emailSmtp.autoReminders.copyOfficeEmail ||
            data.emailSmtp.fromEmail ||
            'contato@torresesilvaadvocacia.com.br'
        );
      }
    }
    if (data.nfseNacional) {
      setNfseEnv(data.nfseNacional.environment || 'homologacao');
      setNfseCnpj(data.nfseNacional.prestadorCnpj || '55698582000113');
      setNfseIm(data.nfseNacional.prestadorIm || '');
      setNfseIbge(data.nfseNacional.prestadorMunicipioIbge || '3523909');
      setNfseCtribNac(data.nfseNacional.cTribNac || '171401');
      setNfseCtribMun(data.nfseNacional.cTribMun || '001');
      setNfseNbs(data.nfseNacional.cNbs || '113019000');
      setNfseAliqSn(Number(data.nfseNacional.pTotTribSN ?? 4.5).toFixed(2));
      setNfseSerie(data.nfseNacional.dpsSerie || '00001');
      setNfseNextNum(String(data.nfseNacional.nextDpsNumber || 1));
    }
    if (!data.googleDrive.configuredOnServer && !data.googleDrive.connected) {
      setShowGoogleGuide(true);
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = await getToken();
      if (!token) {
        setErrorMsg('Sessão expirada. Faça login novamente para gerenciar os conectores.');
        return;
      }
      const res = await fetch('/api/connectors/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as ConnectorStatusResponse & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Falha ao carregar conectores.');
        return;
      }
      applyLoadedStatus(data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao conectar ao servidor.');
    } finally {
      setLoading(false);
    }
  }, [applyLoadedStatus]);

  useEffect(() => {
    // Limpa os parâmetros de retorno OAuth da URL sem disparar setState síncrono
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has('google') || params.has('msg')) {
        params.delete('google');
        params.delete('msg');
        const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    } catch {
      // ignora
    }

    let cancelled = false;
    const initLoad = async () => {
      try {
        const token = await getToken();
        if (cancelled) return;
        if (!token) {
          setErrorMsg('Sessão expirada. Faça login novamente para gerenciar os conectores.');
          setLoading(false);
          return;
        }
        const res = await fetch('/api/connectors/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json()) as ConnectorStatusResponse & { error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setErrorMsg(data.error || 'Falha ao carregar conectores.');
        } else {
          applyLoadedStatus(data);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Erro ao conectar ao servidor.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void initLoad();
    return () => {
      cancelled = true;
    };
  }, [applyLoadedStatus]);

  const patchConnectors = async (payload: Record<string, unknown>, okMessage: string) => {
    const token = await getToken();
    if (!token) {
      setToast({ type: 'error', text: 'Sessão expirada. Faça login novamente.' });
      return false;
    }
    const res = await fetch('/api/connectors/status', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setToast({ type: 'error', text: json.error || 'Erro ao salvar alterações.' });
      return false;
    }
    setToast({ type: 'success', text: okMessage });
    await fetchStatus();
    return true;
  };

  const handleConnectGoogle = async () => {
    setConnectingGoogle(true);
    setToast(null);
    try {
      const token = await getToken();
      if (!token) {
        setToast({ type: 'error', text: 'Sessão expirada. Faça login novamente.' });
        return;
      }
      const res = await fetch('/api/connectors/google/auth', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as {
        authUrl?: string;
        error?: string;
        needsGoogleSetup?: boolean;
      };
      if (!res.ok || !json.authUrl) {
        if (json.needsGoogleSetup) setShowGoogleGuide(true);
        setToast({
          type: 'error',
          text: json.error || 'Configure GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET antes de conectar.',
        });
        return;
      }
      window.location.href = json.authUrl;
    } catch (err: unknown) {
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao iniciar autenticação com Google.',
      });
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    if (
      !confirm(
        'Desconectar o Google Drive do aplicativo? Nenhum arquivo do seu Drive será apagado, mas novos anexos deixarão de subir automaticamente até reconectar.'
      )
    ) {
      return;
    }
    setDisconnectingGoogle(true);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch('/api/connectors/google/disconnect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setToast({ type: 'error', text: json.error || 'Erro ao desconectar.' });
      } else {
        setToast({ type: 'success', text: json.message || 'Google Drive desconectado.' });
        await fetchStatus();
      }
    } finally {
      setDisconnectingGoogle(false);
    }
  };

  const handleTestGemini = async () => {
    setTestingGemini(true);
    setGeminiTestResult(null);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch('/api/connectors/gemini/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as {
        success?: boolean;
        message?: string;
        error?: string;
      };
      if (res.ok && json.success) {
        setGeminiTestResult({ ok: true, text: json.message || 'Gemini conectado com sucesso!' });
        await fetchStatus();
      } else {
        setGeminiTestResult({
          ok: false,
          text: json.error || 'Não foi possível comunicar com o Gemini.',
        });
      }
    } catch (err: unknown) {
      setGeminiTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro de rede ao testar Gemini.',
      });
    } finally {
      setTestingGemini(false);
    }
  };

  const handleApplySmtpPreset = (preset: 'uol_host' | 'gmail' | 'outlook' | 'custom') => {
    setSmtpPreset(preset);
    if (preset === 'uol_host') {
      setSmtpHost('smtps.uhserver.com');
      setSmtpPort('465');
      setSmtpSecure(true);
    } else if (preset === 'gmail') {
      setSmtpHost('smtp.gmail.com');
      setSmtpPort('465');
      setSmtpSecure(true);
    } else if (preset === 'outlook') {
      setSmtpHost('smtp.office365.com');
      setSmtpPort('587');
      setSmtpSecure(false);
    }
  };

  const handleTestSmtp = async () => {
    setTestingSmtp(true);
    setSmtpTestResult(null);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch('/api/connectors/email/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          toEmail: smtpTestEmail.trim(),
          override: {
            host: smtpHost.trim(),
            port: Number(smtpPort) || 465,
            secure: smtpSecure,
            user: smtpUser.trim(),
            ...(smtpPassword.trim() ? { password: smtpPassword.trim() } : {}),
            fromName: smtpFromName.trim(),
            fromEmail: smtpUser.trim(),
            replyTo: smtpReplyTo.trim(),
          },
        }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string; error?: string };
      if (res.ok && json.success) {
        setSmtpTestResult({ ok: true, text: json.message || 'E-mail de teste enviado com sucesso!' });
        await fetchStatus();
      } else {
        setSmtpTestResult({ ok: false, text: json.error || 'Não foi possível enviar o e-mail de teste.' });
      }
    } catch (err: unknown) {
      setSmtpTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro de rede ao testar SMTP.',
      });
    } finally {
      setTestingSmtp(false);
    }
  };

  const toggleReminderDay = (list: number[], day: number, setter: (v: number[]) => void) => {
    if (list.includes(day)) {
      setter(list.filter((d) => d !== day));
    } else {
      setter([...list, day].sort((a, b) => b - a));
    }
  };

  const handleRunDailyRemindersNow = async (dryRun: boolean) => {
    setRunningAuto(dryRun ? 'dry' : 'live');
    setAutoRunReport(null);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch('/api/cron/daily-reminders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ dryRun }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        dryRun?: boolean;
        summary?: string;
        error?: string;
        items?: Array<{
          deadlineId: string;
          category: 'acordo' | 'audiencia';
          daysUntilDue: number;
          dueDateBr: string;
          processNumber: string;
          clientName: string;
          clientEmail: string | null;
          status: string;
          detail?: string;
        }>;
      };
      if (res.ok && json.success) {
        setAutoRunReport({
          ok: true,
          dryRun: json.dryRun,
          summary: json.summary || 'Varredura concluída.',
          items: json.items || [],
        });
        if (!dryRun) await fetchStatus();
      } else {
        setAutoRunReport({
          ok: false,
          dryRun,
          summary: json.error || 'Erro ao executar a rotina de lembretes.',
          items: [],
        });
      }
    } catch (err: unknown) {
      setAutoRunReport({
        ok: false,
        dryRun,
        summary: err instanceof Error ? err.message : 'Erro de rede ao executar varredura.',
        items: [],
      });
    } finally {
      setRunningAuto(null);
    }
  };

  const handleCopyUri = (uri: string) => {
    navigator.clipboard?.writeText(uri).catch(() => {});
    setCopiedUri(true);
    setTimeout(() => setCopiedUri(false), 2000);
  };

  if (loading && !status) {
    return (
      <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 p-10 flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin text-[#b8975a]" />
        <p className="text-sm font-medium">Carregando central de conectores...</p>
      </div>
    );
  }

  if (errorMsg && !status) {
    return (
      <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-2xl p-6 text-rose-700 dark:text-rose-200 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span className="text-sm font-medium">{errorMsg}</span>
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus()}
          className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  const gd = status?.googleDrive;
  const gcal = status?.googleCalendar;
  const gem = status?.gemini;
  const asaas = status?.asaas;
  const smtpCfg = status?.emailSmtp;

  const quotaPct =
    gd?.quota?.limitBytes && gd?.quota?.usageBytes
      ? Math.min(100, Math.round((gd.quota.usageBytes / gd.quota.limitBytes) * 1000) / 10)
      : null;

  return (
    <div className="space-y-6">
      {/* Banner de segurança e atualização */}
      <div className="bg-gradient-to-r from-[#0f172a] via-[#172136] to-[#1e293b] text-white rounded-2xl p-5 border border-[#b8975a]/40 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Plug className="h-5 w-5 text-[#e2c690]" />
            <h2 className="text-base font-serif font-bold text-white">
              Central de Conectores &amp; Integrações do Escritório
            </h2>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
              Cofre AES-256
            </span>
          </div>
          <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
            Plugue o seu <strong>Google Drive de 2 TB</strong> para armazenar as Pastas dos Clientes e o GED sem custo extra de nuvem, gerencie a IA <strong>Google Gemini</strong>, <strong>Google Agenda</strong> e futuras cobranças automáticas. Todas as credenciais ficam criptografadas apenas no servidor.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-[#e2c690] cursor-pointer shrink-0 self-start md:self-center"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Atualizar Status</span>
        </button>
      </div>

      {toast && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 border ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
              : 'bg-rose-50 dark:bg-rose-950/35 text-rose-700 dark:text-rose-200 border-rose-200 dark:border-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-[11px] opacity-70 hover:opacity-100 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* ==================== CARD 1 (DESTAQUE): GOOGLE DRIVE ==================== */}
      <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-blue-500/15 via-emerald-500/15 to-amber-500/15 border border-blue-500/25 flex items-center justify-center shrink-0">
              <HardDrive className="h-6 w-6 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Google Drive — Armazenamento em Nuvem (2 TB)
                </h3>
                {gd?.connected ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                    <CheckCircle2 className="h-3 w-3" /> Conectado
                  </span>
                ) : gd?.configuredOnServer ? (
                  <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30">
                    Pronto para conectar
                  </span>
                ) : (
                  <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    Aguardando OAuth Google Cloud (Passo 2)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Salva automaticamente os documentos das <strong>Pastas dos Clientes</strong> e do <strong>Banco de Peças (GED)</strong> dentro do seu Google Drive organizado por pastas, liberando o armazenamento do Supabase e compartilhando acesso com os sócios.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {gd?.connected ? (
              <>
                {gd.rootFolderUrl && (
                  <a
                    href={gd.rootFolderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-all"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Abrir no Drive</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleDisconnectGoogle}
                  disabled={disconnectingGoogle}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/25 cursor-pointer disabled:opacity-50"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  <span>{disconnectingGoogle ? 'Desconectando...' : 'Desconectar'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleConnectGoogle}
                disabled={connectingGoogle}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-[#111111] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/50 shadow-sm cursor-pointer disabled:opacity-50"
              >
                {connectingGoogle ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <HardDrive className="h-4 w-4" />
                )}
                <span>{connectingGoogle ? 'Redirecionando...' : 'Conectar Google Drive'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {gd?.connected && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Conta conectada & Cota 2TB */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Conta Google Conectada
                  </span>
                  <ShieldCheck className="h-4 w-4 text-emerald-500" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {gd.accountName || 'Conta Google'}
                  </p>
                  <p className="text-xs text-slate-500">{gd.accountEmail}</p>
                </div>

                {gd.quota?.limitBytes ? (
                  <div className="pt-1 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold">
                      <span className="text-slate-600 dark:text-slate-300">
                        {formatBytesHuman(gd.quota.usageBytes)} usados de{' '}
                        {formatBytesHuman(gd.quota.limitBytes)}
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {quotaPct?.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-blue-500"
                        style={{ width: `${Math.max(2, quotaPct || 0)}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    Estrutura ativa: <strong>{gd.rootFolderName}/Clientes</strong> e{' '}
                    <strong>{gd.rootFolderName}/GED - Banco de Peças</strong>
                  </p>
                )}
                {gd.warning && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">{gd.warning}</p>
                )}
              </div>

              {/* Preferências de Sincronização */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                  Regras de Armazenamento Automático
                </span>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    Subir anexos da <strong>Pasta do Cliente</strong> para o Drive
                  </span>
                  <input
                    type="checkbox"
                    checked={gd.autoSyncClientFolders}
                    onChange={(e) =>
                      void patchConnectors(
                        { googleDrive: { autoSyncClientFolders: e.target.checked } },
                        'Preferência de Pastas de Clientes atualizada.'
                      )
                    }
                    className="h-4 w-4 accent-[#b8975a] cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    Subir arquivos do <strong>Banco de Peças (GED)</strong> para o Drive
                  </span>
                  <input
                    type="checkbox"
                    checked={gd.autoSyncGed}
                    onChange={(e) =>
                      void patchConnectors(
                        { googleDrive: { autoSyncGed: e.target.checked } },
                        'Preferência do GED atualizada.'
                      )
                    }
                    className="h-4 w-4 accent-[#b8975a] cursor-pointer"
                  />
                </label>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={driveRootName}
                    onChange={(e) => setDriveRootName(e.target.value)}
                    placeholder="Nome da pasta raiz no Drive"
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                  />
                  <button
                    type="button"
                    disabled={savingDrivePrefs}
                    onClick={async () => {
                      setSavingDrivePrefs(true);
                      await patchConnectors(
                        { googleDrive: { rootFolderName: driveRootName } },
                        'Nome da pasta raiz atualizado!'
                      );
                      setSavingDrivePrefs(false);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Salvar</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Guia Rápido Google Cloud (Passo 2) com Redirect URI copiável */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGoogleGuide((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/40 transition-colors"
            >
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                <KeyRound className="h-3.5 w-3.5 text-[#b8975a]" />
                <span>
                  Credenciais OAuth do Google Cloud (Passo 2 — leve apenas 3 minutos para ativar)
                </span>
              </span>
              {showGoogleGuide ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {showGoogleGuide && (
              <div className="px-4 pb-4 pt-1 space-y-3 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-200/70 dark:border-slate-800">
                <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                  <li>
                    Acesse o <strong>Google Cloud Console</strong> → <em>APIs e Serviços</em> → ative a{' '}
                    <strong>Google Drive API</strong> (e opcionalmente a <strong>Google Calendar API</strong>).
                  </li>
                  <li>
                    Em <strong>Credenciais</strong> → <em>Criar Credenciais → ID do cliente OAuth → Aplicativo da Web</em>, adicione este <strong>URI de redirecionamento autorizado</strong>:
                  </li>
                </ol>

                <div className="flex items-center gap-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                  <code className="text-[11px] font-mono text-slate-800 dark:text-[#e2c690] flex-1 truncate">
                    {gd?.redirectUri || 'https://t-s-adv-box.vercel.app/api/connectors/google/callback'}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyUri(
                        gd?.redirectUri ||
                          'https://t-s-adv-box.vercel.app/api/connectors/google/callback'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 text-[#e2c690] text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    {copiedUri ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedUri ? 'Copiado!' : 'Copiar URI'}</span>
                  </button>
                </div>

                <p className="text-[11px] leading-relaxed">
                  3. Na <strong>Vercel</strong> (<em>Settings → Environment Variables</em>) e no seu{' '}
                  <code>.env.local</code>, adicione as 2 chaves:{' '}
                  <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-bold">
                    GOOGLE_CLIENT_ID
                  </code>{' '}
                  e{' '}
                  <code className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-bold">
                    GOOGLE_CLIENT_SECRET
                  </code>
                  , faça um Redeploy e clique em <strong>Conectar Google Drive</strong> acima!
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ==================== GRID DE DEMAIS CONECTORES ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* CARD 2: GOOGLE GEMINI (IA JURÍDICA) */}
        <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-[#b8975a]/15 border border-[#b8975a]/35 flex items-center justify-center shrink-0">
                  <Sparkles className="h-5 w-5 text-[#8c6b39] dark:text-[#e2c690]" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Google Gemini — IA Jurídica
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Prints do eproc, PDFs trabalhistas e Calculadoras
                  </p>
                </div>
              </div>
              <span
                className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border shrink-0 ${
                  gem?.activeSource !== 'none'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30'
                }`}
              >
                {gem?.activeSource === 'custom'
                  ? 'Chave Própria'
                  : gem?.activeSource === 'server'
                    ? 'Ativo (Servidor)'
                    : 'Sem Chave'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Modelo Preferencial
                </label>
                <select
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                >
                  <option value="auto">Automático (melhor Flash disponível)</option>
                  <option value="gemini-3.5-flash">Gemini 3.5 Flash (Recomendado)</option>
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (Mais rápido / menos congestionado)</option>
                  <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                  <option value="gemini-2.5-flash-lite">Gemini 2.5 Flash Lite</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Chave Própria (Opcional / SaaS BYOK)
                </label>
                <input
                  type="password"
                  value={geminiCustomKey}
                  onChange={(e) => setGeminiCustomKey(e.target.value)}
                  placeholder={
                    gem?.customKeyMasked
                      ? `Salva: ${gem.customKeyMasked}`
                      : 'Usando chave da Vercel (opcional)'
                  }
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            {geminiTestResult && (
              <div
                className={`rounded-lg px-3 py-2 text-[11px] font-semibold flex items-center gap-2 ${
                  geminiTestResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                }`}
              >
                {geminiTestResult.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{geminiTestResult.text}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleTestGemini}
              disabled={testingGemini}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 text-[#e2c690] cursor-pointer disabled:opacity-50"
            >
              {testingGemini ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{testingGemini ? 'Testando...' : 'Testar Conexão IA'}</span>
            </button>

            <div className="flex items-center gap-2">
              {gem?.customKeyConfigured && (
                <button
                  type="button"
                  onClick={() =>
                    void patchConnectors(
                      { gemini: { clearCustomKey: true } },
                      'Chave própria removida — voltando para a chave do servidor.'
                    )
                  }
                  className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                >
                  Usar padrão
                </button>
              )}
              <button
                type="button"
                disabled={savingGemini}
                onClick={async () => {
                  setSavingGemini(true);
                  const ok = await patchConnectors(
                    {
                      gemini: {
                        preferredModel: geminiModel,
                        ...(geminiCustomKey.trim() ? { customApiKey: geminiCustomKey.trim() } : {}),
                      },
                    },
                    'Configurações do Google Gemini salvas!'
                  );
                  if (ok) setGeminiCustomKey('');
                  setSavingGemini(false);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Salvar</span>
              </button>
            </div>
          </div>
        </div>

        {/* CARD 3: GOOGLE AGENDA (PRAZOS E AUDIÊNCIAS) */}
        <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0">
                  <Calendar className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Google Agenda — Prazos &amp; Audiências
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Usa o mesmo login Google para alertas no celular
                  </p>
                </div>
              </div>
              <span
                className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border shrink-0 ${
                  gcal?.connected
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                    : 'bg-slate-500/10 text-slate-500 border-slate-300 dark:border-slate-700'
                }`}
              >
                {gcal?.connected ? 'Autorizado' : 'Vinculado ao Google'}
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Ao conectar sua conta Google no card acima, o aplicativo já solicita permissão de Agenda (<code>calendar.events</code>) para enviar audiências telepresenciais (com link clicável) e prazos fatais direto para o calendário dos sócios.
            </p>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={Boolean(gcal?.autoSyncCalendar)}
                onChange={(e) =>
                  void patchConnectors(
                    { googleDrive: { autoSyncCalendar: e.target.checked } },
                    'Preferência do Google Agenda atualizada.'
                  )
                }
                className="h-4 w-4 accent-[#b8975a] cursor-pointer"
              />
              <span>Preparar sincronização automática de audiências</span>
            </label>
          </div>
        </div>

        {/* CARD 4: ASAAS (PIX & BOLETOS RECORRENTES) */}
        <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                  <CreditCard className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Asaas — Cobranças Automáticas (Pix &amp; Boleto)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Para contratos mensais (T&amp;S Classic a Prime)
                  </p>
                </div>
              </div>
              <span
                className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border shrink-0 ${
                  asaas?.configured
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                    : 'bg-slate-500/10 text-slate-500 border-slate-300 dark:border-slate-700'
                }`}
              >
                {asaas?.configured ? `Configurado (${asaas.environment})` : 'Opcional'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Ambiente
                </label>
                <select
                  value={asaasEnv}
                  onChange={(e) => setAsaasEnv(e.target.value as 'sandbox' | 'production')}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                >
                  <option value="sandbox">Sandbox (Testes)</option>
                  <option value="production">Produção</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  API Key Asaas (Criptografada)
                </label>
                <input
                  type="password"
                  value={asaasKeyInput}
                  onChange={(e) => setAsaasKeyInput(e.target.value)}
                  placeholder={
                    asaas?.apiKeyMasked
                      ? `Salva: ${asaas.apiKeyMasked}`
                      : '$aact_... (cole quando criar conta Asaas)'
                  }
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] text-slate-400">
              Pronto para emissão recorrente no Financeiro
            </span>
            <div className="flex items-center gap-2">
              {asaas?.configured && (
                <button
                  type="button"
                  onClick={() =>
                    void patchConnectors(
                      { asaas: { clearApiKey: true } },
                      'Chave Asaas removida do cofre.'
                    )
                  }
                  className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                >
                  Remover
                </button>
              )}
              <button
                type="button"
                disabled={savingAsaas}
                onClick={async () => {
                  setSavingAsaas(true);
                  const ok = await patchConnectors(
                    {
                      asaas: {
                        environment: asaasEnv,
                        enabled: Boolean(asaasKeyInput.trim() || asaas?.configured),
                        ...(asaasKeyInput.trim() ? { apiKey: asaasKeyInput.trim() } : {}),
                      },
                    },
                    'Configuração do Asaas salva com segurança!'
                  );
                  if (ok) setAsaasKeyInput('');
                  setSavingAsaas(false);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Salvar</span>
              </button>
            </div>
          </div>
        </div>

        {/* CARD 5: WHATSAPP + TRIBUNAIS */}
        <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <MessageCircle className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    WhatsApp &amp; Conectores de Tribunais
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Assinatura de mensagens + DJEN / DataJud / eproc
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                Ativos
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  DDI (Brasil: 55)
                </label>
                <input
                  type="text"
                  value={waDdi}
                  onChange={(e) => setWaDdi(e.target.value)}
                  placeholder="55"
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Assinatura Padrão WhatsApp
                </label>
                <input
                  type="text"
                  value={waSignature}
                  onChange={(e) => setWaSignature(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 px-3 py-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <Scale className="h-3.5 w-3.5 text-[#b8975a] shrink-0" />
              <span>
                <strong>Tribunais ativos:</strong> DJEN (OAB), DataJud CNJ, e-SAJ TJSP e eproc via Print IA.
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={savingWa}
              onClick={async () => {
                setSavingWa(true);
                await patchConnectors(
                  {
                    whatsapp: {
                      defaultCountryCode: waDdi,
                      signature: waSignature,
                      enabled: true,
                    },
                  },
                  'Configurações do WhatsApp salvas!'
                );
                setSavingWa(false);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Salvar</span>
            </button>
          </div>
        </div>

        {/* CARD 6: E-MAIL PROFISSIONAL (SMTP — UOL HOST / OUTLOOK) */}
        <div className="lg:col-span-2 bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-[#b8975a]/40 flex items-center justify-center shrink-0">
                <Mail className="h-5 w-5 text-[#b8975a]" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  E-mail Profissional do Escritório (SMTP — UOL Host / Outlook)
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Dispare avisos timbrados de movimentações, audiências e pagamentos de acordo saindo direto de <strong>contato@torresesilvaadvocacia.com.br</strong> (respostas chegam no seu Outlook).
                </p>
              </div>
            </div>
            <span
              className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border shrink-0 ${
                smtpCfg?.configured
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
              }`}
            >
              {smtpCfg?.configured ? 'SMTP Conectado' : 'Falta Senha da Caixa'}
            </span>
          </div>

          {/* Presets de Provedor */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">Provedor:</span>
            {(
              [
                { id: 'uol_host', label: 'UOL Host (Padrão)' },
                { id: 'gmail', label: 'Gmail / Workspace' },
                { id: 'outlook', label: 'Outlook / Microsoft 365' },
                { id: 'custom', label: 'Personalizado' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleApplySmtpPreset(p.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                  smtpPreset === p.id
                    ? 'bg-[#0f172a] text-[#e2c690] border-[#b8975a]/50'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#b8975a]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-4">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Servidor de Saída (SMTP)
              </label>
              <input
                type="text"
                value={smtpHost}
                onChange={(e) => {
                  setSmtpHost(e.target.value);
                  setSmtpPreset('custom');
                }}
                placeholder="smtps.uhserver.com"
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Porta
              </label>
              <input
                type="number"
                value={smtpPort}
                onChange={(e) => setSmtpPort(e.target.value)}
                placeholder="465"
                className="w-full px-2.5 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-2 flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={smtpSecure}
                  onChange={(e) => setSmtpSecure(e.target.checked)}
                  className="accent-[#b8975a] h-4 w-4"
                />
                <span>SSL/TLS</span>
              </label>
            </div>

            <div className="md:col-span-4">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Nome Exibido ao Cliente
              </label>
              <input
                type="text"
                value={smtpFromName}
                onChange={(e) => setSmtpFromName(e.target.value)}
                placeholder="Torres & Silva Advogados Associados"
                className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                E-mail Remetente (Usuário SMTP)
              </label>
              <input
                type="email"
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
                placeholder="contato@torresesilvaadvocacia.com.br"
                className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-4">
              <label className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500 mb-1">
                <span>Senha da Caixa de E-mail</span>
                {smtpCfg?.passwordMasked && (
                  <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                    Salva ({smtpCfg.passwordMasked})
                  </span>
                )}
              </label>
              <input
                type="password"
                value={smtpPassword}
                onChange={(e) => setSmtpPassword(e.target.value)}
                placeholder={
                  smtpCfg?.configured
                    ? 'Deixe em branco para manter a senha salva'
                    : 'Digite a senha do e-mail UOL Host'
                }
                className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Responder Para (Reply-To)
              </label>
              <input
                type="email"
                value={smtpReplyTo}
                onChange={(e) => setSmtpReplyTo(e.target.value)}
                placeholder="contato@torresesilvaadvocacia.com.br"
                className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              />
            </div>
          </div>

          {smtpTestResult && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                smtpTestResult.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              {smtpTestResult.ok ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <span>{smtpTestResult.text}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="email"
                value={smtpTestEmail}
                onChange={(e) => setSmtpTestEmail(e.target.value)}
                placeholder="E-mail p/ receber o teste"
                className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 w-60 outline-none focus:border-[#b8975a]"
              />
              <button
                type="button"
                disabled={testingSmtp}
                onClick={() => void handleTestSmtp()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {testingSmtp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>{testingSmtp ? 'Enviando teste...' : 'Testar Envio'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {smtpCfg?.configured && (
                <button
                  type="button"
                  onClick={() =>
                    void patchConnectors(
                      { emailSmtp: { clearPassword: true } },
                      'Senha SMTP removida do cofre.'
                    )
                  }
                  className="text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                >
                  Limpar Senha
                </button>
              )}
              <button
                type="button"
                disabled={savingSmtp}
                onClick={async () => {
                  setSavingSmtp(true);
                  const ok = await patchConnectors(
                    {
                      emailSmtp: {
                        providerPreset: smtpPreset,
                        host: smtpHost.trim(),
                        port: Number(smtpPort) || 465,
                        secure: smtpSecure,
                        user: smtpUser.trim(),
                        ...(smtpPassword.trim() ? { password: smtpPassword.trim() } : {}),
                        fromName: smtpFromName.trim(),
                        fromEmail: smtpUser.trim(),
                        replyTo: smtpReplyTo.trim(),
                        enabled: Boolean(smtpPassword.trim() || smtpCfg?.configured),
                      },
                    },
                    'Configuração de E-mail Profissional (SMTP) salva no cofre criptografado!'
                  );
                  if (ok) setSmtpPassword('');
                  setSavingSmtp(false);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingSmtp ? 'Salvando...' : 'Salvar SMTP'}</span>
              </button>
            </div>
          </div>

          {/* SUB-PAINEL ETAPA 2: ROBÔ DIÁRIO DE LEMBRETES AUTOMÁTICOS (08H BRASÍLIA) */}
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <Clock className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <h5 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                    Robô Diário de Lembretes Automáticos (todo dia às 08h00 · Brasília)
                  </h5>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Dispara sozinho os e-mails timbrados com logo oficial para <strong>Pagamentos de Acordo</strong> e <strong>Audiências</strong> (com proteção contra envio duplicado).
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoEnabled}
                  onChange={(e) => setAutoEnabled(e.target.checked)}
                  className="accent-emerald-600 h-4 w-4"
                />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {autoEnabled ? 'Robô Ativado (08h)' : 'Ativar Robô Diário'}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Pagamentos de Acordo
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { d: 5, label: '5 dias antes' },
                    { d: 3, label: '3 dias antes' },
                    { d: 1, label: '1 dia antes' },
                    { d: 0, label: 'No dia' },
                  ].map((opt) => {
                    const active = autoAgreementDays.includes(opt.d);
                    return (
                      <button
                        key={opt.d}
                        type="button"
                        onClick={() => toggleReminderDay(autoAgreementDays, opt.d, setAutoAgreementDays)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white dark:bg-[#14171f] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                  Audiências Agendadas
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { d: 3, label: '3 dias antes' },
                    { d: 2, label: '48h antes' },
                    { d: 1, label: 'Véspera' },
                    { d: 0, label: 'No dia' },
                  ].map((opt) => {
                    const active = autoHearingDays.includes(opt.d);
                    return (
                      <button
                        key={opt.d}
                        type="button"
                        onClick={() => toggleReminderDay(autoHearingDays, opt.d, setAutoHearingDays)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white dark:bg-[#14171f] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Cópia (CC) p/ Controle no Outlook
                </label>
                <input
                  type="email"
                  value={autoCopyOffice}
                  onChange={(e) => setAutoCopyOffice(e.target.value)}
                  placeholder="contato@torresesilvaadvocacia.com.br"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#14171f] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            {/* Painel de Confirmação de Execução Automática vs Manual */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${
                      smtpCfg?.autoReminders?.enabled
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {smtpCfg?.autoReminders?.enabled
                      ? 'Automação Salva e Ativa (08h Brasília)'
                      : 'Automação Pausada (marque acima e clique em Salvar)'}
                  </span>
                  {autoEnabled !== Boolean(smtpCfg?.autoReminders?.enabled) && (
                    <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      • Alteração pendente: clique em &quot;Salvar Regras do Robô&quot;
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-slate-400">
                  Contagem em dias corridos • Cron diário 08h00 (Vercel)
                </span>
              </div>

              <div className="text-slate-600 dark:text-slate-300">
                <strong>Último disparo automático (Robô 08h):</strong>{' '}
                {smtpCfg?.autoReminders?.lastAutoRunAt ? (
                  <span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatDateTimeBrasilia(smtpCfg.autoReminders.lastAutoRunAt)}
                    </span>{' '}
                    — {smtpCfg.autoReminders.lastAutoRunSummary || 'Executado com sucesso.'}
                  </span>
                ) : (
                  <span className="text-slate-400">
                    Ainda não executou no automático (próxima janela: 08h00 de Brasília após ativar e salvar).
                  </span>
                )}
              </div>

              {smtpCfg?.autoReminders?.lastRunAt &&
                smtpCfg.autoReminders.lastRunSource === 'manual_lawyer' && (
                  <div className="text-slate-500 dark:text-slate-400">
                    <strong>Último disparo manual:</strong>{' '}
                    <span className="font-mono">
                      {formatDateTimeBrasilia(smtpCfg.autoReminders.lastRunAt)}
                    </span>{' '}
                    — {smtpCfg.autoReminders.lastRunSummary}
                  </div>
                )}

              {smtpCfg?.autoReminders?.lastRunSummary &&
                !smtpCfg.autoReminders.lastAutoRunAt &&
                !smtpCfg.autoReminders.lastRunSource && (
                  <div className="text-slate-500 dark:text-slate-400">
                    <strong>Última rotina registrada:</strong> {smtpCfg.autoReminders.lastRunSummary}
                  </div>
                )}
            </div>

            {autoRunReport && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-2 ${
                  autoRunReport.ok
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                }`}
              >
                <p className="font-bold">{autoRunReport.summary}</p>
                {autoRunReport.items.length > 0 && (
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {autoRunReport.items.map((it) => (
                      <div
                        key={`${it.deadlineId}-${it.status}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 text-[11px]"
                      >
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          [{it.category === 'acordo' ? 'ACORDO' : 'AUDIÊNCIA'}] {it.clientName} ({it.dueDateBr}) →{' '}
                          <span className="font-mono">{it.clientEmail || 'SEM E-MAIL'}</span>
                        </span>
                        <span className="text-[10px] font-bold uppercase text-slate-500">
                          {it.detail || it.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={runningAuto !== null}
                  onClick={() => void handleRunDailyRemindersNow(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {runningAuto === 'dry' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="h-3.5 w-3.5 text-[#b8975a]" />
                  )}
                  <span>Simular Hoje (sem enviar)</span>
                </button>

                <button
                  type="button"
                  disabled={runningAuto !== null || !smtpCfg?.configured}
                  onClick={() => void handleRunDailyRemindersNow(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {runningAuto === 'live' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  <span>Disparar Lembretes de Hoje Agora</span>
                </button>
              </div>

              <button
                type="button"
                disabled={savingAuto}
                onClick={async () => {
                  setSavingAuto(true);
                  await patchConnectors(
                    {
                      emailSmtp: {
                        autoReminders: {
                          enabled: autoEnabled,
                          agreementDaysBefore: autoAgreementDays,
                          hearingDaysBefore: autoHearingDays,
                          copyOfficeEmail: autoCopyOffice.trim(),
                        },
                      },
                    },
                    autoEnabled
                      ? 'Robô diário das 08h ativado e regras salvas!'
                      : 'Regras do robô diário salvas (atualmente pausado).'
                  );
                  setSavingAuto(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/50 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingAuto ? 'Salvando...' : 'Salvar Regras do Robô'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* CARD NFS-e NACIONAL (GOV.BR — EMISSÃO DIRETA COM e-CNPJ A1, ZERO MENSALIDADE) */}
        <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <Receipt className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <h4 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                  NFS-e Nacional (Gov.br — Emissão Direta sem Mensalidade)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Conecta diretamente na API oficial da Sefin Nacional (<code>sefin.nfse.gov.br</code>) com seu certificado e-CNPJ A1 (.pfx) para emitir notas fiscais no Controle de Honorários.
                </p>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                status?.nfseNacional?.certUploaded
                  ? nfseEnv === 'producao'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700'
              }`}
            >
              {status?.nfseNacional?.certUploaded
                ? nfseEnv === 'producao'
                  ? 'A1 Ativo · Produção'
                  : 'A1 Ativo · Homologação'
                : 'Aguardando e-CNPJ A1 (.pfx)'}
            </span>
          </div>

          {/* Bloco 1: Certificado Digital A1 (.pfx) */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Certificado Digital e-CNPJ A1 (.pfx / .p12)</span>
              </span>
              {status?.nfseNacional?.certUploaded && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!confirm('Remover o certificado A1 armazenado no cofre?')) return;
                    const token = await getToken();
                    if (!token) return;
                    const res = await fetch('/api/connectors/nfse', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({ action: 'clear_cert' }),
                    });
                    const j = (await res.json()) as { success?: boolean; message?: string; error?: string };
                    setToast({
                      type: j.success ? 'success' : 'error',
                      text: j.message || j.error || 'Certificado removido.',
                    });
                    setNfseTestResult(null);
                    await fetchStatus();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remover A1</span>
                </button>
              )}
            </div>

            {status?.nfseNacional?.certUploaded && (
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <span className="block text-[10px] uppercase opacity-70 font-bold">Titular (CN)</span>
                  <span className="font-semibold break-words">
                    {status.nfseNacional.certSubjectCn || status.nfseNacional.certFileName}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase opacity-70 font-bold">CNPJ / Emissor</span>
                  <span className="font-mono">{status.nfseNacional.certCnpj || nfseCnpj}</span>
                  <span className="block text-[10px] opacity-80">{status.nfseNacional.certIssuer}</span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase opacity-70 font-bold">Validade</span>
                  <span className="font-semibold">
                    {status.nfseNacional.certValidTo
                      ? `Válido até ${new Date(status.nfseNacional.certValidTo).toLocaleDateString('pt-BR')}`
                      : 'Ativo'}
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
              <div className="md:col-span-5">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  {status?.nfseNacional?.certUploaded
                    ? 'Substituir arquivo .pfx / .p12'
                    : 'Selecionar arquivo e-CNPJ A1 (.pfx / .p12)'}
                </label>
                <input
                  type="file"
                  accept=".pfx,.p12"
                  onChange={(e) => setNfsePfxFile(e.target.files?.[0] || null)}
                  className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[#0f172a] file:text-[#e2c690] file:text-xs file:font-bold text-slate-600 dark:text-slate-300"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Senha do Certificado A1
                </label>
                <input
                  type="password"
                  value={nfsePfxPassword}
                  onChange={(e) => setNfsePfxPassword(e.target.value)}
                  placeholder="Senha do .pfx"
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#14171f] border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div className="md:col-span-3">
                <button
                  type="button"
                  disabled={uploadingNfseCert || !nfsePfxFile || !nfsePfxPassword}
                  onClick={async () => {
                    if (!nfsePfxFile || !nfsePfxPassword) return;
                    setUploadingNfseCert(true);
                    setNfseTestResult(null);
                    try {
                      const token = await getToken();
                      if (!token) throw new Error('Sessão expirada.');
                      const fd = new FormData();
                      fd.append('certFile', nfsePfxFile);
                      fd.append('certPassword', nfsePfxPassword);
                      const res = await fetch('/api/connectors/nfse', {
                        method: 'POST',
                        headers: { Authorization: `Bearer ${token}` },
                        body: fd,
                      });
                      const json = (await res.json()) as {
                        success?: boolean;
                        message?: string;
                        error?: string;
                      };
                      if (!res.ok || !json.success) {
                        throw new Error(json.error || 'Falha ao validar certificado A1.');
                      }
                      setToast({ type: 'success', text: json.message || 'Certificado A1 salvo!' });
                      setNfsePfxFile(null);
                      setNfsePfxPassword('');
                      await fetchStatus();
                    } catch (err: unknown) {
                      setToast({
                        type: 'error',
                        text: err instanceof Error ? err.message : 'Erro ao enviar certificado A1.',
                      });
                    } finally {
                      setUploadingNfseCert(false);
                    }
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {uploadingNfseCert ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>{uploadingNfseCert ? 'Validando...' : 'Validar e Salvar A1'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Bloco 2: Ambiente + Parâmetros Fiscais (pré-preenchidos conforme DANFSe Itu/SP) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Ambiente Gov.br
              </label>
              <select
                value={nfseEnv}
                onChange={(e) => setNfseEnv(e.target.value as 'homologacao' | 'producao')}
                className="w-full px-3 py-2 text-xs font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              >
                <option value="homologacao">
                  Homologação (Produção Restrita — Testes sem imposto)
                </option>
                <option value="producao">
                  Produção (Validade Fiscal Real — Emissão Oficial)
                </option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                CNPJ Prestador
              </label>
              <input
                type="text"
                value={nfseCnpj}
                onChange={(e) => setNfseCnpj(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                IBGE Município (Itu/SP)
              </label>
              <input
                type="text"
                value={nfseIbge}
                onChange={(e) => setNfseIbge(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Cód. Trib. Nacional (LC 116)
              </label>
              <input
                type="text"
                value={nfseCtribNac}
                onChange={(e) => setNfseCtribNac(e.target.value)}
                placeholder="171401"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Cód. Trib. Municipal
              </label>
              <input
                type="text"
                value={nfseCtribMun}
                onChange={(e) => setNfseCtribMun(e.target.value)}
                placeholder="001"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Código NBS
              </label>
              <input
                type="text"
                value={nfseNbs}
                onChange={(e) => setNfseNbs(e.target.value)}
                placeholder="113019000"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Alíq. Simples Nacional (%)
              </label>
              <input
                type="number"
                step="0.01"
                value={nfseAliqSn}
                onChange={(e) => setNfseAliqSn(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Inscrição Municipal (opcional)
              </label>
              <input
                type="text"
                value={nfseIm}
                onChange={(e) => setNfseIm(e.target.value)}
                placeholder="Deixe vazio se isento"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Série DPS (API)
              </label>
              <input
                type="text"
                value={nfseSerie}
                onChange={(e) => setNfseSerie(e.target.value)}
                placeholder="00001"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Próximo Nº DPS
              </label>
              <input
                type="number"
                min="1"
                value={nfseNextNum}
                onChange={(e) => setNfseNextNum(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
              />
            </div>
          </div>

          {(nfseTestResult || status?.nfseNacional?.lastTestMessage) && (
            <div
              className={`p-3 rounded-xl border text-xs ${
                (nfseTestResult ? nfseTestResult.ok : status?.nfseNacional?.lastTestOk)
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              {nfseTestResult?.text || status?.nfseNacional?.lastTestMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={testingNfse || !status?.nfseNacional?.certUploaded}
              onClick={async () => {
                setTestingNfse(true);
                setNfseTestResult(null);
                try {
                  const token = await getToken();
                  if (!token) throw new Error('Sessão expirada.');
                  const res = await fetch('/api/connectors/nfse', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({ action: 'test', environment: nfseEnv }),
                  });
                  const json = (await res.json()) as {
                    success?: boolean;
                    message?: string;
                    error?: string;
                  };
                  setNfseTestResult({
                    ok: Boolean(json.success),
                    text: json.message || json.error || 'Teste finalizado.',
                  });
                  await fetchStatus();
                } catch (err: unknown) {
                  setNfseTestResult({
                    ok: false,
                    text: err instanceof Error ? err.message : 'Erro ao testar conexão Gov.br.',
                  });
                } finally {
                  setTestingNfse(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-slate-900 hover:border-emerald-500 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {testingNfse ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              )}
              <span>{testingNfse ? 'Testando mTLS Gov.br...' : 'Testar Conexão mTLS Gov.br'}</span>
            </button>

            <button
              type="button"
              disabled={savingNfseCfg}
              onClick={async () => {
                setSavingNfseCfg(true);
                await patchConnectors(
                  {
                    nfseNacional: {
                      environment: nfseEnv,
                      prestadorCnpj: nfseCnpj,
                      prestadorIm: nfseIm,
                      prestadorMunicipioIbge: nfseIbge,
                      cTribNac: nfseCtribNac,
                      cTribMun: nfseCtribMun,
                      cNbs: nfseNbs,
                      pTotTribSN: Number(nfseAliqSn) || 4.5,
                      dpsSerie: nfseSerie,
                      nextDpsNumber: Number(nfseNextNum) || 1,
                      enabled: Boolean(status?.nfseNacional?.certUploaded),
                    },
                  },
                  `Parâmetros fiscais NFS-e (${nfseEnv === 'producao' ? 'Produção' : 'Homologação'}) salvos!`
                );
                setSavingNfseCfg(false);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{savingNfseCfg ? 'Salvando...' : 'Salvar Parâmetros NFS-e'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
