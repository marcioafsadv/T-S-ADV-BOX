'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  Plus,
  Search,
  MessageCircle,
  Calendar,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Pencil,
  Trash2,
  X,
  UserPlus,
  FileSignature,
  Download,
  Sparkles,
  CheckCircle2,
  Database,
  Copy,
  Check,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { formatWhatsAppUrl, parseLocalDate, toDateKey } from '@/lib/businessDays';
import { parseMoneyInput } from '@/lib/retainerPlans';
import type { CrmLead, CrmStage } from '@/lib/types';

const LOCAL_STORAGE_KEY = 'ts_advbox_crm_leads_v1';

const STAGES: { id: CrmStage; label: string; accent: string; badgeBg: string; open: boolean }[] = [
  {
    id: 'novo_lead',
    label: 'Novo lead',
    accent: 'border-t-slate-500',
    badgeBg: 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200',
    open: true,
  },
  {
    id: 'em_conversa',
    label: 'Em conversa',
    accent: 'border-t-blue-500',
    badgeBg: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
    open: true,
  },
  {
    id: 'documentos',
    label: 'Documentos',
    accent: 'border-t-amber-500',
    badgeBg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    open: true,
  },
  {
    id: 'contrato_enviado',
    label: 'Contrato enviado',
    accent: 'border-t-[#b8975a]',
    badgeBg: 'bg-[#b8975a]/20 text-[#8c6b39] dark:text-[#e2c690]',
    open: true,
  },
  {
    id: 'fechado',
    label: 'Fechado',
    accent: 'border-t-emerald-500',
    badgeBg: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    open: false,
  },
  {
    id: 'perdido',
    label: 'Perdido',
    accent: 'border-t-red-500',
    badgeBg: 'bg-red-500/15 text-red-700 dark:text-red-300',
    open: false,
  },
];

const AREAS = [
  'Trabalhista',
  'Previdenciário',
  'Consumidor',
  'Cível',
  'Aéreo',
  'Bancário',
  'Família',
  'Empresarial',
  'Imobiliário',
  'Outro',
];

const ORIGENS = ['Instagram', 'WhatsApp', 'Indicação', 'Google', 'Anúncio', 'Site', 'Outro'];

function formatCurrency(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function daysSince(iso: string): number {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - dt.getTime()) / (1000 * 60 * 60 * 24)));
}

function buildSampleLeads(): CrmLead[] {
  const now = new Date();
  const offsetDate = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return toDateKey(d);
  };
  const offsetIso = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return d.toISOString();
  };

  return [
    {
      id: 'sample-1',
      nome: 'Rafael Nogueira Pinto',
      whatsapp: '(11) 99123-4567',
      email: 'rafael.nogueira@exemplo.com',
      cpf_cnpj: '123.456.789-00',
      area: 'Consumidor',
      origem: 'Instagram',
      stage: 'novo_lead',
      valor_estimado: 3500,
      proxima_acao: 'Responder mensagem sobre cobrança indevida',
      proxima_acao_data: offsetDate(-1),
      parte_contraria: 'Banco Digital S.A.',
      observacoes: 'Enviou print do extrato pelo direct.',
      stage_changed_at: offsetIso(-1),
      created_at: offsetIso(-1),
    },
    {
      id: 'sample-2',
      nome: 'Lucas Andrade Fernandes',
      whatsapp: '(11) 98765-4321',
      email: 'lucas.fernandes@exemplo.com',
      cpf_cnpj: '234.567.890-11',
      area: 'Trabalhista',
      origem: 'Google',
      stage: 'em_conversa',
      valor_estimado: 8000,
      proxima_acao: 'Enviar lista de documentos da rescisão',
      proxima_acao_data: offsetDate(0),
      parte_contraria: 'Logística Express Ltda.',
      observacoes: 'Demitido sem receber horas extras dos últimos 2 anos.',
      stage_changed_at: offsetIso(-5),
      created_at: offsetIso(-6),
    },
    {
      id: 'sample-3',
      nome: 'Tereza Batista Moura',
      whatsapp: '(11) 97654-3210',
      email: 'tereza.moura@exemplo.com',
      cpf_cnpj: '345.678.901-22',
      area: 'Previdenciário',
      origem: 'Indicação',
      stage: 'documentos',
      valor_estimado: 6500,
      proxima_acao: 'Conferir CNIS e laudo médico enviado',
      proxima_acao_data: offsetDate(2),
      parte_contraria: 'INSS',
      observacoes: 'Aposentadoria por incapacidade / auxílio-doença.',
      stage_changed_at: offsetIso(-4),
      created_at: offsetIso(-8),
    },
    {
      id: 'sample-4',
      nome: 'Beatriz Lemos Carvalho',
      whatsapp: '(11) 96543-2109',
      email: 'beatriz.carvalho@exemplo.com',
      cpf_cnpj: '456.789.012-33',
      area: 'Aéreo',
      origem: 'Anúncio',
      stage: 'contrato_enviado',
      valor_estimado: 4200,
      proxima_acao: 'Lembrar de assinar contrato e procuração',
      proxima_acao_data: offsetDate(0),
      parte_contraria: 'Cia Aérea Nacional S.A.',
      observacoes: 'Cancelamento de voo com atraso superior a 18h.',
      stage_changed_at: offsetIso(-2),
      created_at: offsetIso(-5),
    },
    {
      id: 'sample-5',
      nome: 'Roberto Dias Monteiro',
      whatsapp: '(11) 95432-1098',
      email: 'roberto.monteiro@exemplo.com',
      cpf_cnpj: '567.890.123-44',
      area: 'Trabalhista',
      origem: 'Indicação',
      stage: 'fechado',
      valor_estimado: 9500,
      proxima_acao: 'Protocolar petição inicial',
      proxima_acao_data: offsetDate(3),
      parte_contraria: 'Indústria Metalúrgica Paulista',
      observacoes: 'Contrato assinado (30% êxito).',
      stage_changed_at: offsetIso(-1),
      created_at: offsetIso(-10),
    },
  ];
}

const EMPTY_FORM = {
  nome: '',
  whatsapp: '',
  email: '',
  cpf_cnpj: '',
  area: 'Trabalhista',
  origem: 'Instagram',
  stage: 'novo_lead' as CrmStage,
  valor_estimado: '',
  proxima_acao: '',
  proxima_acao_data: toDateKey(new Date()),
  parte_contraria: '',
  observacoes: '',
};

export default function CrmBoard() {
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [sqlBannerCopied, setSqlBannerCopied] = useState(false);

  // Filtros
  const [areaFilter, setAreaFilter] = useState('Todas');
  const [origemFilter, setOrigemFilter] = useState('Todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyOverdue, setOnlyOverdue] = useState(false);

  // Drag & Drop
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<CrmStage | null>(null);

  // Modal Criar / Editar Lead
  const [showModal, setShowModal] = useState(false);
  const [editingLead, setEditingLead] = useState<CrmLead | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Modal Converter em Cliente
  const [convertingLead, setConvertingLead] = useState<CrmLead | null>(null);
  const [convertClientType, setConvertClientType] = useState<'individual' | 'corporate'>('individual');
  const [convertEmail, setConvertEmail] = useState('');
  const [convertCpfCnpj, setConvertCpfCnpj] = useState('');
  const [convertPhone, setConvertPhone] = useState('');
  const [isConverting, setIsConverting] = useState(false);

  const todayKey = toDateKey(new Date());

  // Persistência local auxiliar
  const saveLocal = (next: CrmLead[]) => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignora erro de quota
    }
  };

  // Carregar leads
  useEffect(() => {
    const loadLeads = async () => {
      setLoading(true);
      if (isSupabaseConfigured) {
        try {
          const { data, error } = await supabase
            .from('crm_leads')
            .select('*')
            .order('created_at', { ascending: false });

          if (error) throw error;

          setStorageMode('supabase');
          setLeads(
            (data || []).map((row: Record<string, unknown>) => ({
              id: String(row.id),
              nome: String(row.nome || ''),
              area: String(row.area || 'Cível'),
              origem: String(row.origem || 'Instagram'),
              stage: (row.stage as CrmStage) || 'novo_lead',
              stage_changed_at: String(row.stage_changed_at || row.created_at || new Date().toISOString()),
              created_at: String(row.created_at || new Date().toISOString()),
              updated_at: row.updated_at ? String(row.updated_at) : undefined,
              converted_client_id: row.converted_client_id ? String(row.converted_client_id) : null,
              valor_estimado: Number(row.valor_estimado || 0),
              whatsapp: String(row.whatsapp || ''),
              email: String(row.email || ''),
              cpf_cnpj: String(row.cpf_cnpj || ''),
              proxima_acao: String(row.proxima_acao || ''),
              proxima_acao_data: String(row.proxima_acao_data || ''),
              parte_contraria: String(row.parte_contraria || ''),
              observacoes: String(row.observacoes || ''),
            }))
          );
          setLoading(false);
          return;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('Tabela crm_leads indisponível no Supabase, ativando armazenamento local:', msg);
        }
      }

      // Fallback localStorage
      setStorageMode('local');
      try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (raw) {
          setLeads(JSON.parse(raw));
        } else {
          setLeads([]);
        }
      } catch {
        setLeads([]);
      }
      setLoading(false);
    };

    loadLeads();
  }, []);

  // KPIs
  const kpis = useMemo(() => {
    const now = new Date();
    const leadsMonth = leads.filter((l) => {
      const d = new Date(l.created_at);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;

    const fechados = leads.filter((l) => l.stage === 'fechado').length;
    const perdidos = leads.filter((l) => l.stage === 'perdido').length;
    const taxaFechamento = leads.length > 0 ? Math.round((fechados / leads.length) * 100) : 0;

    const openLeads = leads.filter((l) => l.stage !== 'fechado' && l.stage !== 'perdido');
    const parados = openLeads.filter((l) => daysSince(l.stage_changed_at || l.created_at) >= 3).length;
    const valorEmNegociacao = openLeads.reduce((sum, l) => sum + Number(l.valor_estimado || 0), 0);

    return {
      leadsMonth,
      total: leads.length,
      fechados,
      perdidos,
      taxaFechamento,
      parados,
      valorEmNegociacao,
      openCount: openLeads.length,
    };
  }, [leads]);

  // Filtrados
  const filteredLeads = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return leads.filter((l) => {
      if (areaFilter !== 'Todas' && l.area !== areaFilter) return false;
      if (origemFilter !== 'Todas' && l.origem !== origemFilter) return false;
      if (onlyOverdue) {
        const isOpen = l.stage !== 'fechado' && l.stage !== 'perdido';
        if (!isOpen || !l.proxima_acao_data || l.proxima_acao_data >= todayKey) return false;
      }
      if (q) {
        const hay = `${l.nome} ${l.whatsapp} ${l.email} ${l.area} ${l.origem} ${l.proxima_acao} ${l.parte_contraria}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, areaFilter, origemFilter, onlyOverdue, searchTerm, todayKey]);

  const openCreateModal = (stage: CrmStage = 'novo_lead') => {
    setEditingLead(null);
    setForm({ ...EMPTY_FORM, stage });
    setShowModal(true);
  };

  const openEditModal = (lead: CrmLead) => {
    setEditingLead(lead);
    setForm({
      nome: lead.nome,
      whatsapp: lead.whatsapp || '',
      email: lead.email || '',
      cpf_cnpj: lead.cpf_cnpj || '',
      area: lead.area || 'Cível',
      origem: lead.origem || 'Instagram',
      stage: lead.stage,
      valor_estimado: lead.valor_estimado ? String(lead.valor_estimado) : '',
      proxima_acao: lead.proxima_acao || '',
      proxima_acao_data: lead.proxima_acao_data || '',
      parte_contraria: lead.parte_contraria || '',
      observacoes: lead.observacoes || '',
    });
    setShowModal(true);
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nome.trim()) return;
    setSaving(true);

    const parsedValor = parseMoneyInput(form.valor_estimado);
    const nowIso = new Date().toISOString();

    const payload = {
      nome: form.nome.trim(),
      whatsapp: form.whatsapp.trim(),
      email: form.email.trim(),
      cpf_cnpj: form.cpf_cnpj.trim(),
      area: form.area,
      origem: form.origem,
      stage: form.stage,
      valor_estimado: parsedValor,
      proxima_acao: form.proxima_acao.trim(),
      proxima_acao_data: form.proxima_acao_data || null,
      parte_contraria: form.parte_contraria.trim(),
      observacoes: form.observacoes.trim(),
      updated_at: nowIso,
    };

    try {
      if (editingLead) {
        const stageChanged = editingLead.stage !== form.stage;
        const updatePayload = {
          ...payload,
          stage_changed_at: stageChanged ? nowIso : editingLead.stage_changed_at,
        };

        if (storageMode === 'supabase') {
          const { data, error } = await supabase
            .from('crm_leads')
            .update(updatePayload)
            .eq('id', editingLead.id)
            .select()
            .single();
          if (error) throw error;
          setLeads((prev) =>
            prev.map((l) =>
              l.id === editingLead.id
                ? { ...data, valor_estimado: Number(data.valor_estimado || 0), proxima_acao_data: data.proxima_acao_data || '' }
                : l
            )
          );
        } else {
          const next = leads.map((l) =>
            l.id === editingLead.id
              ? { ...l, ...updatePayload, proxima_acao_data: updatePayload.proxima_acao_data || '' }
              : l
          );
          setLeads(next);
          saveLocal(next);
        }
      } else {
        const insertPayload = {
          ...payload,
          stage_changed_at: nowIso,
        };

        if (storageMode === 'supabase') {
          const { data, error } = await supabase
            .from('crm_leads')
            .insert(insertPayload)
            .select()
            .single();
          if (error) throw error;
          setLeads((prev) => [
            { ...data, valor_estimado: Number(data.valor_estimado || 0), proxima_acao_data: data.proxima_acao_data || '' },
            ...prev,
          ]);
        } else {
          const created: CrmLead = {
            id: `lead-${Date.now()}`,
            ...insertPayload,
            proxima_acao_data: insertPayload.proxima_acao_data || '',
            created_at: nowIso,
          };
          const next = [created, ...leads];
          setLeads(next);
          saveLocal(next);
        }
      }

      setShowModal(false);
      setEditingLead(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao salvar lead: ' + msg);
    } finally {
      setSaving(false);
    }
  };

  const handleMoveStage = async (leadId: string, newStage: CrmStage) => {
    const target = leads.find((l) => l.id === leadId);
    if (!target || target.stage === newStage) return;

    const nowIso = new Date().toISOString();
    const updatedList = leads.map((l) =>
      l.id === leadId ? { ...l, stage: newStage, stage_changed_at: nowIso, updated_at: nowIso } : l
    );
    setLeads(updatedList);

    if (storageMode === 'supabase') {
      const { error } = await supabase
        .from('crm_leads')
        .update({ stage: newStage, stage_changed_at: nowIso, updated_at: nowIso })
        .eq('id', leadId);
      if (error) {
        alert('Erro ao mover lead no Supabase: ' + error.message);
        setLeads(leads);
      }
    } else {
      saveLocal(updatedList);
    }
  };

  const handleDeleteLead = async (leadId: string) => {
    if (!confirm('Deseja excluir este lead do funil?')) return;
    const prev = leads;
    const next = leads.filter((l) => l.id !== leadId);
    setLeads(next);

    if (storageMode === 'supabase') {
      const { error } = await supabase.from('crm_leads').delete().eq('id', leadId);
      if (error) {
        alert('Erro ao excluir lead: ' + error.message);
        setLeads(prev);
      }
    } else {
      saveLocal(next);
    }
  };

  const openConvertModal = (lead: CrmLead) => {
    setConvertingLead(lead);
    setConvertEmail(lead.email || '');
    setConvertCpfCnpj(lead.cpf_cnpj || '');
    setConvertPhone(lead.whatsapp || '');
    setConvertClientType('individual');
  };

  const handleConvertToClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertingLead || !convertEmail.trim() || !convertCpfCnpj.trim()) return;
    setIsConverting(true);

    try {
      const res = await fetch('/api/admin/create-client', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: convertingLead.nome,
          email: convertEmail.trim(),
          phone: convertPhone.trim(),
          cpfCnpj: convertCpfCnpj.trim(),
          clientType: convertClientType,
        }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Não foi possível criar o cliente.');

      // Move lead para fechado automaticamente
      await handleMoveStage(convertingLead.id, 'fechado');
      alert(`Lead "${convertingLead.nome}" convertido em Cliente cadastrado com sucesso e movido para Fechado!`);
      setConvertingLead(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao converter lead em cliente: ' + msg);
    } finally {
      setIsConverting(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(leads, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `crm-leads-torres-silva-${todayKey}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadSamples = () => {
    if (leads.length > 0 && !confirm('Isso adicionará leads de exemplo ao seu funil local. Deseja continuar?')) {
      return;
    }
    const samples = buildSampleLeads();
    const next = [...samples, ...leads];
    setLeads(next);
    if (storageMode === 'local') saveLocal(next);
  };

  const handleClearSamples = () => {
    const next = leads.filter((l) => !l.id.startsWith('sample-'));
    setLeads(next);
    if (storageMode === 'local') saveLocal(next);
  };

  const hasSamples = leads.some((l) => l.id.startsWith('sample-'));

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            CRM de Leads — Funil Comercial
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Do primeiro contato ao contrato fechado, com alerta de lead parado, WhatsApp direto e conversão em cliente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {storageMode === 'local' && !hasSamples && leads.length === 0 && (
            <button
              onClick={handleLoadSamples}
              className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>Carregar exemplos</span>
            </button>
          )}
          {hasSamples && (
            <button
              onClick={handleClearSamples}
              className="text-xs font-semibold px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/25 text-red-600 dark:text-red-400 hover:bg-red-500/20 cursor-pointer"
            >
              Limpar exemplos
            </button>
          )}
          <button
            onClick={handleExportJson}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-300 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar backup</span>
          </button>
          <button
            onClick={() => openCreateModal('novo_lead')}
            className="flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-semibold text-sm px-4 py-2.5 rounded-xl shadow-md transition-all cursor-pointer hover:shadow-lg"
          >
            <Plus className="h-4 w-4" />
            <span>Novo Lead</span>
          </button>
        </div>
      </div>

      {/* Aviso discreto caso a tabela crm_leads ainda não tenha sido criada no Supabase */}
      {storageMode === 'local' && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <strong className="font-semibold">Modo local ativo (navegador):</strong> a tabela{' '}
              <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">crm_leads</code> ainda não foi criada no Supabase. Execute o arquivo{' '}
              <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">src/lib/fase1_schema.sql</code> no SQL Editor do Supabase para salvar na nuvem!
            </div>
          </div>
          <button
            onClick={() => {
              navigator.clipboard?.writeText('src/lib/fase1_schema.sql');
              setSqlBannerCopied(true);
              setTimeout(() => setSqlBannerCopied(false), 2000);
            }}
            className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-amber-600 text-white hover:bg-amber-700 cursor-pointer"
          >
            {sqlBannerCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{sqlBannerCopied ? 'Caminho copiado' : 'Copiar caminho SQL'}</span>
          </button>
        </div>
      )}

      {/* 4 KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Leads no Mês
          </span>
          <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : kpis.leadsMonth}
          </span>
          <span className="text-xs text-slate-400">{kpis.total} no funil ao todo</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Taxa de Fechamento
          </span>
          <span className="block text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {loading ? '...' : `${kpis.taxaFechamento}%`}
          </span>
          <span className="text-xs text-slate-400">
            {kpis.fechados} fechados • {kpis.perdidos} perdidos
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Parados há +3 Dias
          </span>
          <span className={`block text-3xl font-bold mt-1 ${kpis.parados > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
            {loading ? '...' : kpis.parados}
          </span>
          <span className="text-xs text-slate-400">sem mudar de etapa</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Honorários em Negociação
          </span>
          <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1 truncate">
            {loading ? '...' : formatCurrency(kpis.valorEmNegociacao)}
          </span>
          <span className="text-xs text-slate-400">{kpis.openCount} leads em aberto</span>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-500">Área</span>
          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
          >
            <option value="Todas">Todas</option>
            {AREAS.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-500">Origem</span>
          <select
            value={origemFilter}
            onChange={(e) => setOrigemFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
          >
            <option value="Todas">Todas</option>
            {ORIGENS.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        </div>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por nome, telefone, ação..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
          />
        </div>

        <button
          onClick={() => setOnlyOverdue((v) => !v)}
          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
            onlyOverdue
              ? 'bg-red-500/15 border-red-500/40 text-red-600 dark:text-red-400'
              : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-red-500" />
          <span>Próxima ação vencida</span>
        </button>
      </div>

      {/* Quadro Kanban */}
      <div className="flex gap-4 overflow-x-auto pb-4 items-start">
        {STAGES.map((col, colIndex) => {
          const colLeads = filteredLeads.filter((l) => l.stage === col.id);
          const colTotal = colLeads.reduce((s, l) => s + Number(l.valor_estimado || 0), 0);
          const isOver = dragOverStage === col.id;

          return (
            <div
              key={col.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverStage(col.id);
              }}
              onDragLeave={() => setDragOverStage(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverStage(null);
                const id = e.dataTransfer.getData('text/plain') || draggedId;
                if (id) handleMoveStage(id, col.id);
                setDraggedId(null);
              }}
              className={`w-[285px] shrink-0 rounded-xl border border-t-4 ${col.accent} transition-colors flex flex-col max-h-[calc(100vh-310px)] ${
                isOver
                  ? 'bg-[#b8975a]/10 border-[#b8975a]'
                  : 'bg-slate-100/80 dark:bg-[#14171f] border-slate-200 dark:border-slate-800'
              }`}
            >
              {/* Topo da Coluna */}
              <div className="p-3 border-b border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">{col.label}</h2>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${col.badgeBg}`}>
                      {colLeads.length}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {formatCurrency(colTotal)}
                  </span>
                </div>
                <button
                  onClick={() => openCreateModal(col.id)}
                  title={`Adicionar lead em ${col.label}`}
                  className="p-1 text-slate-400 hover:text-[#b8975a] hover:bg-white dark:hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {/* Lista de Cards */}
              <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                {colLeads.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-8 px-2 border border-dashed border-slate-300/70 dark:border-slate-800 rounded-lg">
                    Arraste um lead para cá ou clique no +
                  </p>
                ) : (
                  colLeads.map((lead) => {
                    const stagnantDays = col.open ? daysSince(lead.stage_changed_at || lead.created_at) : 0;
                    const isStagnant = stagnantDays >= 3;
                    const actionOverdue = col.open && !!lead.proxima_acao_data && lead.proxima_acao_data < todayKey;
                    const actionToday = col.open && lead.proxima_acao_data === todayKey;

                    const waUrl = formatWhatsAppUrl(
                      lead.whatsapp,
                      `Olá ${lead.nome.split(' ')[0]}, tudo bem? Aqui é do escritório Torres & Silva Advogados sobre o seu atendimento (${lead.area}).`
                    );

                    const cardLeftBorder = actionOverdue
                      ? 'border-l-red-500'
                      : col.id === 'fechado'
                        ? 'border-l-emerald-500'
                        : isStagnant
                          ? 'border-l-amber-500'
                          : 'border-l-[#b8975a]';

                    return (
                      <div
                        key={lead.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedId(lead.id);
                          e.dataTransfer.setData('text/plain', lead.id);
                        }}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setDragOverStage(null);
                        }}
                        className={`bg-white dark:bg-[#1a1d24] rounded-xl p-3 border border-slate-200 dark:border-slate-800 border-l-4 ${cardLeftBorder} shadow-xs hover:shadow-md transition-all cursor-grab active:cursor-grabbing space-y-2`}
                      >
                        {/* Nome + WhatsApp */}
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                            {lead.nome}
                          </h3>
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Chamar no WhatsApp"
                              onClick={(e) => e.stopPropagation()}
                              className="p-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white shrink-0 transition-colors"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>

                        {/* Badges Área + Origem */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {lead.area}
                          </span>
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#b8975a]/10 text-[#8c6b39] dark:text-[#e2c690]">
                            {lead.origem}
                          </span>
                        </div>

                        {/* Valor estimado */}
                        {lead.valor_estimado > 0 && (
                          <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                            {formatCurrency(lead.valor_estimado)}
                          </div>
                        )}

                        {/* Próxima ação */}
                        {lead.proxima_acao && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                            › {lead.proxima_acao}
                          </p>
                        )}

                        {/* Data próxima ação + Alerta parado */}
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {lead.proxima_acao_data && (
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                actionOverdue
                                  ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                                  : actionToday
                                    ? 'bg-[#b8975a]/20 text-[#8c6b39] dark:text-[#e2c690]'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              <Calendar className="h-3 w-3" />
                              {actionOverdue
                                ? `Venceu ${parseLocalDate(lead.proxima_acao_data).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`
                                : actionToday
                                  ? 'Hoje'
                                  : parseLocalDate(lead.proxima_acao_data).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                            </span>
                          )}

                          {isStagnant && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                              <AlertTriangle className="h-3 w-3" />
                              parado há {stagnantDays}d
                            </span>
                          )}
                        </div>

                        {/* Rodapé de Ações */}
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1">
                            {colIndex > 0 && (
                              <button
                                onClick={() => handleMoveStage(lead.id, STAGES[colIndex - 1].id)}
                                title={`Mover para ${STAGES[colIndex - 1].label}`}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                              >
                                <ArrowLeft className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {colIndex < STAGES.length - 1 && (
                              <button
                                onClick={() => handleMoveStage(lead.id, STAGES[colIndex + 1].id)}
                                title={`Mover para ${STAGES[colIndex + 1].label}`}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                              >
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            <Link
                              href={`/dashboard/advogado/documentos?leadName=${encodeURIComponent(lead.nome)}&leadCpf=${encodeURIComponent(lead.cpf_cnpj || '')}&leadEmail=${encodeURIComponent(lead.email || '')}&leadPhone=${encodeURIComponent(lead.whatsapp || '')}&leadArea=${encodeURIComponent(lead.area || '')}&leadOpp=${encodeURIComponent(lead.parte_contraria || '')}`}
                              title="Gerar Contrato ou Procuração"
                              className="p-1 rounded hover:bg-[#b8975a]/15 text-slate-500 hover:text-[#b8975a]"
                            >
                              <FileSignature className="h-3.5 w-3.5" />
                            </Link>

                            {lead.stage !== 'perdido' && (
                              <button
                                onClick={() => openConvertModal(lead)}
                                title="Converter em Cliente Cadastrado"
                                className="p-1 rounded hover:bg-emerald-500/15 text-slate-500 hover:text-emerald-600 cursor-pointer"
                              >
                                <UserPlus className="h-3.5 w-3.5" />
                              </button>
                            )}

                            <button
                              onClick={() => openEditModal(lead)}
                              title="Editar lead"
                              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>

                            <button
                              onClick={() => handleDeleteLead(lead.id)}
                              title="Excluir lead"
                              className="p-1 rounded hover:bg-red-500/15 text-slate-400 hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal: Criar / Editar Lead */}
      {showModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setShowModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-4">
              {editingLead ? 'Editar Lead' : 'Novo Lead no Funil'}
            </h3>

            <form onSubmit={handleSaveLead} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={form.nome}
                  onChange={(e) => setForm({ ...form, nome: e.target.value })}
                  placeholder="Ex: Maria Aparecida da Silva"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    WhatsApp
                  </label>
                  <input
                    type="text"
                    value={form.whatsapp}
                    onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                    placeholder="(11) 99999-9999"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="cliente@email.com"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Área Jurídica
                  </label>
                  <select
                    value={form.area}
                    onChange={(e) => setForm({ ...form, area: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  >
                    {AREAS.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Origem
                  </label>
                  <select
                    value={form.origem}
                    onChange={(e) => setForm({ ...form, origem: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  >
                    {ORIGENS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Etapa
                  </label>
                  <select
                    value={form.stage}
                    onChange={(e) => setForm({ ...form, stage: e.target.value as CrmStage })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  >
                    {STAGES.map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Honorários Estimados (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.valor_estimado}
                    onChange={(e) => setForm({ ...form, valor_estimado: e.target.value })}
                    placeholder="3500"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    CPF / CNPJ (opcional)
                  </label>
                  <input
                    type="text"
                    value={form.cpf_cnpj}
                    onChange={(e) => setForm({ ...form, cpf_cnpj: e.target.value })}
                    placeholder="000.000.000-00"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Próxima Ação
                  </label>
                  <input
                    type="text"
                    value={form.proxima_acao}
                    onChange={(e) => setForm({ ...form, proxima_acao: e.target.value })}
                    placeholder="Ex: Cobrar comprovante de residência"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Data da Ação
                  </label>
                  <input
                    type="date"
                    value={form.proxima_acao_data}
                    onChange={(e) => setForm({ ...form, proxima_acao_data: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Parte Contrária (opcional)
                </label>
                <input
                  type="text"
                  value={form.parte_contraria}
                  onChange={(e) => setForm({ ...form, parte_contraria: e.target.value })}
                  placeholder="Ex: Empresa X Ltda. / Banco Y S.A."
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Observações
                </label>
                <textarea
                  rows={2}
                  value={form.observacoes}
                  onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
                  placeholder="Resumo do caso ou detalhes do atendimento..."
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-bold rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : editingLead ? 'Salvar Alterações' : 'Adicionar Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Converter Lead em Cliente Cadastrado */}
      {convertingLead && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative">
            <button
              onClick={() => setConvertingLead(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 mb-2">
              <CheckCircle2 className="h-5 w-5" />
              <span className="text-xs font-bold uppercase tracking-wider">Integração CRM → Portal</span>
            </div>
            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">
              Converter em Cliente
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Cria automaticamente o acesso de <strong>{convertingLead.nome}</strong> na base de clientes do escritório e move o lead para <strong>Fechado</strong>.
            </p>

            <form onSubmit={handleConvertToClient} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  E-mail do Cliente *
                </label>
                <input
                  type="email"
                  required
                  value={convertEmail}
                  onChange={(e) => setConvertEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  CPF / CNPJ *
                </label>
                <input
                  type="text"
                  required
                  value={convertCpfCnpj}
                  onChange={(e) => setConvertCpfCnpj(e.target.value)}
                  placeholder="000.000.000-00"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    WhatsApp / Telefone
                  </label>
                  <input
                    type="text"
                    value={convertPhone}
                    onChange={(e) => setConvertPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Tipo de Pessoa
                  </label>
                  <select
                    value={convertClientType}
                    onChange={(e) => setConvertClientType(e.target.value as 'individual' | 'corporate')}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  >
                    <option value="individual">Pessoa Física</option>
                    <option value="corporate">Pessoa Jurídica</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={isConverting}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-sm shadow-md transition-all cursor-pointer disabled:opacity-50"
              >
                {isConverting ? 'Convertendo...' : 'Confirmar Conversão em Cliente'}
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
