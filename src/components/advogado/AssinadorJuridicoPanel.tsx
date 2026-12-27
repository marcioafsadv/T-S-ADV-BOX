'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  PenTool,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Copy,
  Check,
  MessageCircle,
  ExternalLink,
  Printer,
  Trash2,
  X,
  Upload,
  FileText,
  UserPlus,
  Ban,
  Database,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { formatWhatsAppUrl } from '@/lib/businessDays';
import { loadOfficeConfig, TORRES_SILVA_FULL_CONFIG } from '@/lib/officeConfig';
import { loadUnifiedClientDirectory } from '@/lib/unifiedClientDirectory';
import SignedCertificateView from '@/components/assinador/SignedCertificateView';
import {
  DOC_TYPE_LABELS,
  SIGNER_ROLE_LABELS,
  buildSignerWhatsAppMessage,
  type EnvelopeStatus,
  type SignatureDocType,
  type SignatureEnvelope,
  type SignerRole,
} from '@/lib/signatureTypes';
import type { OfficeSettings } from '@/lib/types';

interface DraftSigner {
  tempId: string;
  name: string;
  cpf_cnpj: string;
  email: string;
  whatsapp: string;
  role: SignerRole;
  require_selfie: boolean;
}

interface QuickClientOption {
  key: string;
  label: string;
  name: string;
  cpf_cnpj: string;
  email: string;
  whatsapp: string;
}

export default function AssinadorJuridicoPanel() {
  const [envelopes, setEnvelopes] = useState<SignatureEnvelope[]>([]);
  const [loading, setLoading] = useState(true);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [officeCfg, setOfficeCfg] = useState<OfficeSettings>(TORRES_SILVA_FULL_CONFIG);
  const [quickClients, setQuickClients] = useState<QuickClientOption[]>([]);

  // Filtros
  const [statusFilter, setStatusFilter] = useState<'todos' | EnvelopeStatus>('todos');
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Modal: Novo Documento para Assinar
  const [showNewModal, setShowNewModal] = useState(false);
  const [inputMode, setInputMode] = useState<'pdf' | 'text'>('pdf');
  const [newTitle, setNewTitle] = useState('');
  const [newDocType, setNewDocType] = useState<SignatureDocType>('contrato');
  const [newDocText, setNewDocText] = useState('');
  const [pdfDataUrl, setPdfDataUrl] = useState('');
  const [pdfFilename, setPdfFilename] = useState('');
  const [draftSigners, setDraftSigners] = useState<DraftSigner[]>([
    {
      tempId: 's-1',
      name: '',
      cpf_cnpj: '',
      email: '',
      whatsapp: '',
      role: 'contratante',
      require_selfie: false,
    },
  ]);
  const [creating, setCreating] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  // Modal: Visualizar / Imprimir Documento + Certificado Oficial
  const [viewingEnvelope, setViewingEnvelope] = useState<SignatureEnvelope | null>(null);

  const loadEnvelopes = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/assinador/envelopes');
      const data = await res.json();
      if (res.ok && Array.isArray(data.envelopes)) {
        setEnvelopes(data.envelopes as SignatureEnvelope[]);
        setStorageMode(data.storageMode === 'supabase' ? 'supabase' : 'local');
      }
    } catch (err) {
      console.warn('Erro ao carregar envelopes:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const init = async () => {
      const [{ config: cfg }] = await Promise.all([loadOfficeConfig(), loadEnvelopes()]);
      setOfficeCfg(cfg);

      // Carrega diretório unificado (Cadastro + Pasta do Cliente + Processos) para signatários
      try {
        const unified = await loadUnifiedClientDirectory();
        const options: QuickClientOption[] = unified.map((c) => {
          const signerName =
            c.clientType === 'corporate' && c.legalRepName.trim()
              ? `${c.legalRepName.trim()} (Rep. ${c.fullName})`
              : c.fullName;
          const signerCpf =
            c.clientType === 'corporate' && c.legalRepCpf.trim()
              ? c.legalRepCpf.trim()
              : c.cpfCnpj;
          const badge = c.sources.includes('pasta') ? ' (Pasta do Cliente)' : '';
          return {
            key: c.key,
            label: `${c.fullName}${signerCpf ? ` — ${signerCpf}` : ''}${badge}`,
            name: signerName,
            cpf_cnpj: signerCpf,
            email: c.email,
            whatsapp: c.phone,
          };
        });
        setQuickClients(options);
      } catch {
        setQuickClients([]);
      }
    };
    init();
  }, []);

  const kpis = useMemo(() => {
    const total = envelopes.length;
    const aguardando = envelopes.filter((e) => e.status === 'aguardando' || e.status === 'parcial').length;
    const assinados = envelopes.filter((e) => e.status === 'assinado').length;
    const taxa = total > 0 ? Math.round((assinados / total) * 100) : 0;
    return { total, aguardando, assinados, taxa };
  }, [envelopes]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return envelopes.filter((e) => {
      if (statusFilter !== 'todos' && e.status !== statusFilter) return false;
      if (q) {
        const signersText = (e.signers || []).map((s) => `${s.name} ${s.cpf_cnpj}`).join(' ');
        const hay = `${e.title} ${e.verification_code} ${e.client_name || ''} ${signersText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [envelopes, statusFilter, searchTerm]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const copyValue = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
  };

  const handlePdfUpload = (file: File | null) => {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      alert('O arquivo PDF deve ter no máximo 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPdfDataUrl(String(reader.result || ''));
      setPdfFilename(file.name);
      if (!newTitle.trim()) {
        setNewTitle(file.name.replace(/\.pdf$/i, ''));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddSignerRow = () => {
    setDraftSigners((prev) => [
      ...prev,
      {
        tempId: `s-${prev.length + 1}-${Date.now()}`,
        name: '',
        cpf_cnpj: '',
        email: '',
        whatsapp: '',
        role: 'testemunha',
        require_selfie: false,
      },
    ]);
  };

  const handleAddOfficePartnerSigner = () => {
    const firstPartner = officeCfg.partners?.[0];
    setDraftSigners((prev) => [
      ...prev,
      {
        tempId: `s-adv-${Date.now()}`,
        name: firstPartner?.name || officeCfg.lawyer_name || 'Sócio Responsável',
        cpf_cnpj: officeCfg.cnpj || '',
        email: officeCfg.email || '',
        whatsapp: officeCfg.phone || '',
        role: 'advogado',
        require_selfie: false,
      },
    ]);
  };

  const handleCreateEnvelope = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || !newTitle.trim()) return;
    if (inputMode === 'pdf' && !pdfDataUrl) {
      alert('Anexe um arquivo PDF ou mude para "Texto Timbrado".');
      return;
    }
    if (inputMode === 'text' && !newDocText.trim()) {
      alert('Digite ou cole o texto do documento.');
      return;
    }
    const validSigners = draftSigners.filter((s) => s.name.trim().length > 0);
    if (validSigners.length === 0) {
      alert('Informe pelo menos um signatário.');
      return;
    }

    setCreating(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      const res = await fetch('/api/assinador/envelopes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          title: newTitle.trim(),
          doc_type: newDocType,
          document_text: inputMode === 'text' ? newDocText.trim() : undefined,
          pdf_data_url: inputMode === 'pdf' ? pdfDataUrl : undefined,
          pdf_filename: inputMode === 'pdf' ? pdfFilename : undefined,
          office_snapshot: officeCfg,
          client_name: validSigners[0]?.name || '',
          signers: validSigners.map((s) => ({
            name: s.name.trim(),
            cpf_cnpj: s.cpf_cnpj.trim(),
            email: s.email.trim(),
            whatsapp: s.whatsapp.trim(),
            role: s.role,
            require_selfie: s.require_selfie,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao criar envelope.');

      setEnvelopes((prev) => [data.envelope as SignatureEnvelope, ...prev]);
      if (data.storageMode) setStorageMode(data.storageMode);

      // Reset modal
      setNewTitle('');
      setNewDocText('');
      setPdfDataUrl('');
      setPdfFilename('');
      setDraftSigners([
        {
          tempId: 's-1',
          name: '',
          cpf_cnpj: '',
          email: '',
          whatsapp: '',
          role: 'contratante',
          require_selfie: false,
        },
      ]);
      setShowNewModal(false);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao criar documento.');
    } finally {
      setCreating(false);
    }
  };

  const handleCancelEnvelope = async (id: string) => {
    if (!confirm('Deseja cancelar este envelope? Os links pendentes deixarão de aceitar assinaturas.')) {
      return;
    }
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const res = await fetch('/api/assinador/envelopes', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ id, action: 'cancel' }),
      });
      const data = await res.json();
      if (res.ok && data.envelope) {
        setEnvelopes((prev) =>
          prev.map((e) => (e.id === id ? (data.envelope as SignatureEnvelope) : e))
        );
      }
    } catch {
      alert('Não foi possível cancelar o envelope.');
    }
  };

  const handleDeleteEnvelope = async (id: string) => {
    if (!confirm('Deseja excluir permanentemente este envelope do painel?')) return;
    try {
      const res = await fetch(`/api/assinador/envelopes?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setEnvelopes((prev) => prev.filter((e) => e.id !== id));
      }
    } catch {
      alert('Erro ao excluir envelope.');
    }
  };

  const statusBadge = (st: EnvelopeStatus) => {
    if (st === 'assinado') {
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30';
    }
    if (st === 'parcial') {
      return 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30';
    }
    if (st === 'cancelado') {
      return 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/25';
    }
    return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30';
  };

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho */}
      <div className="no-print flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <PenTool className="h-6 w-6 text-[#b8975a]" />
              <span>Assinador Eletrônico Jurídico</span>
            </h1>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              MP 2.200-2/2001 • SHA-256
            </span>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Envie contratos, procurações, hipossuficiência ou PDFs para assinatura pelo celular com trilha de auditoria, IP, QR Code e validade jurídica.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadEnvelopes}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>

          <Link
            href="/dashboard/advogado/documentos"
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-200"
          >
            <FileText className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Gerar Contrato / Proc.</span>
          </Link>

          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-sm px-4 py-2.5 rounded-xl shadow-md cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Novo Documento p/ Assinar</span>
          </button>
        </div>
      </div>

      {storageMode === 'local' && (
        <div className="no-print p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Modo local ativo (já pronto para testar agora!):</strong> para salvar os envelopes e trilhas de auditoria na nuvem do Supabase, execute{' '}
            <code className="px-1.5 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900/60 font-mono">
              src/lib/assinador_schema.sql
            </code>{' '}
            no SQL Editor do Supabase.
          </div>
        </div>
      )}

      {/* 4 KPIs */}
      <div className="no-print grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Envelopes Enviados</span>
          <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : kpis.total}
          </span>
          <span className="text-xs text-slate-400">documentos sob auditoria</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm border-t-4 border-t-amber-500">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Aguardando Assinatura</span>
          <span className="block text-3xl font-bold text-amber-600 dark:text-amber-400 mt-1">
            {loading ? '...' : kpis.aguardando}
          </span>
          <span className="text-xs text-slate-400">pendentes ou parciais</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm border-t-4 border-t-emerald-500">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Concluídos (100%)</span>
          <span className="block text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {loading ? '...' : kpis.assinados}
          </span>
          <span className="text-xs text-slate-400">selados com hash SHA-256</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Taxa de Assinatura</span>
          <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : `${kpis.taxa}%`}
          </span>
          <span className="text-xs text-slate-400">conversão de envelopes</span>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="no-print bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por documento, cliente, CPF ou código (TS-...)..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'todos', label: 'Todos' },
              { id: 'aguardando', label: 'Aguardando' },
              { id: 'parcial', label: 'Parciais' },
              { id: 'assinado', label: 'Assinados' },
              { id: 'cancelado', label: 'Cancelados' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lista de Envelopes */}
      <div className="no-print space-y-4">
        {loading ? (
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-12 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
            Carregando envelopes de assinatura...
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-12 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
            <ShieldCheck className="h-10 w-10 text-[#b8975a] mx-auto" />
            <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white">
              Nenhum documento enviado para assinatura ainda
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Suba um PDF agora mesmo ou clique em <strong>&ldquo;Enviar p/ Assinatura&rdquo;</strong> direto na aba <strong>Contrato &amp; Procuração</strong> para gerar o link do cliente.
            </p>
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Enviar primeiro documento</span>
            </button>
          </div>
        ) : (
          filtered.map((env) => {
            const signedCount = (env.signers || []).filter((s) => s.status === 'assinado').length;
            const totalSigners = (env.signers || []).length;
            const verifyUrl = `${origin}/verificar/${env.verification_code}`;

            return (
              <article
                key={env.id}
                className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 sm:p-5 space-y-4"
              >
                {/* Topo do Envelope */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${statusBadge(env.status)}`}>
                        {env.status === 'assinado'
                          ? 'Assinado 100%'
                          : env.status === 'parcial'
                            ? `Parcial (${signedCount}/${totalSigners})`
                            : env.status === 'cancelado'
                              ? 'Cancelado'
                              : `Aguardando (${signedCount}/${totalSigners})`}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
                        {DOC_TYPE_LABELS[env.doc_type] || env.doc_type}
                      </span>
                      <span className="text-[11px] font-mono font-bold text-[#8c6b39] dark:text-[#e2c690]">
                        {env.verification_code}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        Criado em {new Date(env.created_at).toLocaleString('pt-BR')}
                      </span>
                    </div>

                    <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white truncate">
                      {env.title}
                    </h3>

                    <p className="text-[11px] font-mono text-slate-400 truncate">
                      SHA-256: {env.final_hash || env.document_hash}
                    </p>
                  </div>

                  {/* Ações do Envelope */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setViewingEnvelope(env)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-xs cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Ver / Baixar Certificado PDF</span>
                    </button>

                    <Link
                      href={verifyUrl}
                      target="_blank"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-200"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Validar</span>
                    </Link>

                    {env.status !== 'assinado' && env.status !== 'cancelado' && (
                      <button
                        type="button"
                        onClick={() => handleCancelEnvelope(env.id)}
                        title="Cancelar envelope"
                        className="p-2 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-500/10 cursor-pointer"
                      >
                        <Ban className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDeleteEnvelope(env.id)}
                      title="Excluir envelope"
                      className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Lista de Signatários com Links Individuais + WhatsApp */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {(env.signers || []).map((signer) => {
                    const signUrl = `${origin}/assinar/${signer.token}`;
                    const waMsg = buildSignerWhatsAppMessage({
                      signerName: signer.name,
                      officeName: env.office_snapshot?.office_name || officeCfg.office_name,
                      documentTitle: env.title,
                      signUrl,
                      verificationCode: env.verification_code,
                    });
                    const waUrl = formatWhatsAppUrl(signer.whatsapp, waMsg);
                    const isSigned = signer.status === 'assinado';

                    return (
                      <div
                        key={signer.id}
                        className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                          isSigned
                            ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/50'
                            : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            {isSigned ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                            )}
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {signer.name}
                            </span>
                            <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 text-slate-500 shrink-0">
                              {SIGNER_ROLE_LABELS[signer.role]}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 truncate">
                            {isSigned
                              ? `Assinado em ${signer.signed_at_br} • IP ${signer.ip_address || 'registrado'}`
                              : `${signer.cpf_cnpj || 'CPF a confirmar'}${signer.whatsapp ? ` • ${signer.whatsapp}` : ''}`}
                          </p>
                        </div>

                        {env.status !== 'cancelado' && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => copyValue(signer.id, signUrl)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              {copiedId === signer.id ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-500" />
                                  <span>Copiado</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>Link</span>
                                </>
                              )}
                            </button>

                            {!isSigned && (
                              <>
                                <a
                                  href={waUrl || `https://wa.me/?text=${encodeURIComponent(waMsg)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                  <span>WhatsApp</span>
                                </a>

                                <Link
                                  href={`/assinar/${signer.token}`}
                                  target="_blank"
                                  title="Abrir tela de assinatura (ideal para assinar agora ou testar)"
                                  className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690]"
                                >
                                  <span>Assinar</span>
                                  <ExternalLink className="h-3 w-3" />
                                </Link>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* MODAL: NOVO DOCUMENTO PARA ASSINAR */}
      {showNewModal && (
        <div className="no-print fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[92vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setShowNewModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">
              Novo Documento para Assinatura Eletrônica
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Suba um arquivo PDF ou cole o texto de um termo/contrato. O sistema gera automaticamente o Hash SHA-256 e os links individuais.
            </p>

            <form onSubmit={handleCreateEnvelope} className="space-y-4">
              {/* Alternador PDF vs Texto Timbrado */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setInputMode('pdf')}
                  className={`py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    inputMode === 'pdf' ? 'bg-[#111111] text-[#e2c690]' : 'text-slate-500'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Anexar Arquivo PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('text')}
                  className={`py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    inputMode === 'text' ? 'bg-[#111111] text-[#e2c690]' : 'text-slate-500'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Texto no Papel Timbrado</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Título do Documento *
                  </label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Ex: Contrato de Honorários — Maria Silva"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Tipo</label>
                  <select
                    value={newDocType}
                    onChange={(e) => setNewDocType(e.target.value as SignatureDocType)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  >
                    {Object.entries(DOC_TYPE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {inputMode === 'pdf' ? (
                <div
                  onClick={() => pdfInputRef.current?.click()}
                  className="p-6 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#b8975a] text-center cursor-pointer transition-colors space-y-1.5"
                >
                  <Upload className="h-6 w-6 text-[#b8975a] mx-auto" />
                  {pdfFilename ? (
                    <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      ✓ PDF carregado: {pdfFilename} (clique para trocar)
                    </p>
                  ) : (
                    <>
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        Clique para selecionar o arquivo PDF (máx. 4 MB)
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Ideal para contratos prontos, acordos, procurações ou recibos.
                      </p>
                    </>
                  )}
                  <input
                    ref={pdfInputRef}
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      handlePdfUpload(e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Conteúdo do Documento (será exibido no papel timbrado do escritório) *
                  </label>
                  <textarea
                    rows={5}
                    value={newDocText}
                    onChange={(e) => setNewDocText(e.target.value)}
                    placeholder="Cole aqui o texto do contrato, termo de ciência, acordo ou declaração..."
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              )}

              {/* Signatários */}
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    Signatários ({draftSigners.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleAddOfficePartnerSigner}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-900 text-[#e2c690] hover:bg-slate-800 cursor-pointer"
                    >
                      + Sócio do Escritório
                    </button>
                    <button
                      type="button"
                      onClick={handleAddSignerRow}
                      className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30 cursor-pointer"
                    >
                      <UserPlus className="h-3 w-3" />
                      <span>Adicionar Signatário</span>
                    </button>
                  </div>
                </div>

                {draftSigners.map((sig, idx) => (
                  <div
                    key={sig.tempId}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase text-[#8c6b39] dark:text-[#e2c690]">
                        Signatário #{idx + 1}
                      </span>

                      <div className="flex items-center gap-2">
                        {quickClients.length > 0 && (
                          <select
                            value=""
                            onChange={(e) => {
                              const picked = quickClients.find((c) => c.key === e.target.value);
                              if (!picked) return;
                              setDraftSigners((prev) =>
                                prev.map((item) =>
                                  item.tempId === sig.tempId
                                    ? {
                                        ...item,
                                        name: picked.name,
                                        cpf_cnpj: picked.cpf_cnpj,
                                        email: picked.email,
                                        whatsapp: picked.whatsapp,
                                      }
                                    : item
                                )
                              );
                            }}
                            className="max-w-[200px] px-2 py-1 text-[11px] rounded-md bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                          >
                            <option value="">Importar cliente...</option>
                            {quickClients.map((c) => (
                              <option key={c.key} value={c.key}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        )}

                        {draftSigners.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraftSigners((prev) => prev.filter((item) => item.tempId !== sig.tempId))
                            }
                            className="text-slate-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        value={sig.name}
                        onChange={(e) =>
                          setDraftSigners((prev) =>
                            prev.map((item) =>
                              item.tempId === sig.tempId ? { ...item, name: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Nome completo *"
                        className="sm:col-span-2 px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                      />
                      <select
                        value={sig.role}
                        onChange={(e) =>
                          setDraftSigners((prev) =>
                            prev.map((item) =>
                              item.tempId === sig.tempId
                                ? { ...item, role: e.target.value as SignerRole }
                                : item
                            )
                          )
                        }
                        className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                      >
                        {Object.entries(SIGNER_ROLE_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={sig.cpf_cnpj}
                        onChange={(e) =>
                          setDraftSigners((prev) =>
                            prev.map((item) =>
                              item.tempId === sig.tempId ? { ...item, cpf_cnpj: e.target.value } : item
                            )
                          )
                        }
                        placeholder="CPF / CNPJ (valida na hora)"
                        className="px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                      />
                      <input
                        type="text"
                        value={sig.whatsapp}
                        onChange={(e) =>
                          setDraftSigners((prev) =>
                            prev.map((item) =>
                              item.tempId === sig.tempId ? { ...item, whatsapp: e.target.value } : item
                            )
                          )
                        }
                        placeholder="WhatsApp (ex: 11 99999-9999)"
                        className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                      />
                      <input
                        type="email"
                        value={sig.email}
                        onChange={(e) =>
                          setDraftSigners((prev) =>
                            prev.map((item) =>
                              item.tempId === sig.tempId ? { ...item, email: e.target.value } : item
                            )
                          )
                        }
                        placeholder="E-mail (opcional)"
                        className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                      />
                    </div>

                    <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sig.require_selfie}
                        onChange={(e) =>
                          setDraftSigners((prev) =>
                            prev.map((item) =>
                              item.tempId === sig.tempId
                                ? { ...item, require_selfie: e.target.checked }
                                : item
                            )
                          )
                        }
                        className="accent-[#b8975a] h-3.5 w-3.5"
                      />
                      <span>Exigir selfie de validação de identidade deste signatário</span>
                    </label>
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full py-3 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold rounded-xl text-sm shadow-md cursor-pointer disabled:opacity-60"
              >
                {creating ? 'Gerando Hash SHA-256 e Links...' : 'Criar Envelope & Gerar Links de Assinatura'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VISUALIZAR / IMPRIMIR DOCUMENTO + CERTIFICADO OFICIAL */}
      {viewingEnvelope && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-slate-100 dark:bg-[#111111] rounded-2xl max-w-4xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[94vh] overflow-hidden">
            <div className="no-print p-4 bg-white dark:bg-[#1a1a1a] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white truncate">
                  {viewingEnvelope.title}
                </h3>
                <p className="text-[11px] font-mono text-slate-500">
                  Código: {viewingEnvelope.verification_code}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir / Salvar PDF Completo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewingEnvelope(null)}
                  className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <SignedCertificateView
                verificationCode={viewingEnvelope.verification_code}
                title={viewingEnvelope.title}
                docType={viewingEnvelope.doc_type}
                status={viewingEnvelope.status}
                documentText={viewingEnvelope.document_text}
                pdfDataUrl={viewingEnvelope.pdf_data_url}
                pdfFilename={viewingEnvelope.pdf_filename}
                documentHash={viewingEnvelope.document_hash}
                finalHash={viewingEnvelope.final_hash}
                office={viewingEnvelope.office_snapshot}
                signers={viewingEnvelope.signers}
                auditTrail={viewingEnvelope.audit_trail}
                verifyUrl={`${origin}/verificar/${viewingEnvelope.verification_code}`}
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
