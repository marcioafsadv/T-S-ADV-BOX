'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Upload,
  Plus,
  Download,
  RotateCcw,
  Trash2,
  Pencil,
  X,
  Database,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import type { AdCampaign, AdTrafficSettings } from '@/lib/types';

const STORAGE_KEY = 'ts_advbox_ad_campaigns_v1';
const SETTINGS_STORAGE_KEY = 'ts_advbox_ad_settings_v1';

const DEFAULT_SETTINGS: AdTrafficSettings = {
  greenMaxCpl: 15,
  yellowMaxCpl: 30,
  avgContractFee: 1500,
};

function formatCurrency(val: number, decimals = 2): string {
  return val.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function parseLocaleNumber(raw: string): number {
  const cleaned = String(raw || '')
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/"/g, '')
    .trim();
  if (!cleaned) return 0;
  // Detecta formato brasileiro 1.840,50 vs americano 1840.50
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      return Number(cleaned.replace(/\./g, '').replace(',', '.')) || 0;
    }
    return Number(cleaned.replace(/,/g, '')) || 0;
  }
  if (cleaned.includes(',')) {
    return Number(cleaned.replace(',', '.')) || 0;
  }
  return Number(cleaned) || 0;
}

function splitCsvLine(line: string, sep: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseMetaAdsCsv(text: string): Omit<AdCampaign, 'id' | 'created_at'>[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const sep = headerLine.split(';').length > headerLine.split(',').length ? ';' : ',';
  const headers = splitCsvLine(headerLine, sep).map((h) =>
    h
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
  );

  const findCol = (patterns: RegExp[]) =>
    headers.findIndex((h) => patterns.some((re) => re.test(h)));

  const nameIdx = findCol([/nome da campanha/, /campaign name/, /^campanha$/, /^campaign$/]);
  const spentIdx = findCol([/valor usado/, /valor gasto/, /amount spent/, /custo/, /cost/, /invest/]);
  const impIdx = findCol([/impressoes/, /impressions/]);
  const clicksIdx = findCol([/cliques no link/, /link clicks/, /cliques/, /clicks/]);
  const leadsIdx = findCol([/resultados/, /results/, /leads/, /cadastros/, /conversoes/, /conversions/]);
  const contractsIdx = findCol([/contratos/, /contracts/, /fechados/]);

  const imported: Omit<AdCampaign, 'id' | 'created_at'>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], sep);
    const name = nameIdx >= 0 ? cols[nameIdx] : cols[0];
    if (!name || /^total$/i.test(name)) continue;

    const spent = spentIdx >= 0 ? parseLocaleNumber(cols[spentIdx]) : 0;
    const impressions = impIdx >= 0 ? Math.round(parseLocaleNumber(cols[impIdx])) : 0;
    const clicks = clicksIdx >= 0 ? Math.round(parseLocaleNumber(cols[clicksIdx])) : 0;
    const leads = leadsIdx >= 0 ? Math.round(parseLocaleNumber(cols[leadsIdx])) : 0;
    const contracts = contractsIdx >= 0 ? Math.round(parseLocaleNumber(cols[contractsIdx])) : 0;

    if (spent === 0 && impressions === 0 && leads === 0) continue;

    imported.push({
      name: name.replace(/^"|"$/g, ''),
      platform: 'Meta Ads',
      period_label: 'Importado CSV',
      amount_spent: spent,
      impressions,
      clicks,
      leads,
      contracts,
    });
  }

  return imported;
}

function buildSampleCampaigns(): AdCampaign[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: 'ad-sample-1',
      name: 'Voo cancelado ou atrasado',
      platform: 'Meta Ads',
      period_label: 'Mês atual',
      amount_spent: 1840.5,
      impressions: 96420,
      clicks: 2310,
      leads: 142,
      contracts: 19,
      created_at: nowIso,
    },
    {
      id: 'ad-sample-2',
      name: 'Bagagem extraviada',
      platform: 'Meta Ads',
      period_label: 'Mês atual',
      amount_spent: 920.0,
      impressions: 51280,
      clicks: 1105,
      leads: 58,
      contracts: 7,
      created_at: nowIso,
    },
    {
      id: 'ad-sample-3',
      name: 'Conta bancária bloqueada',
      platform: 'Meta Ads',
      period_label: 'Mês atual',
      amount_spent: 1365.8,
      impressions: 70110,
      clicks: 1688,
      leads: 61,
      contracts: 9,
      created_at: nowIso,
    },
    {
      id: 'ad-sample-4',
      name: 'Trabalhista - horas extras',
      platform: 'Meta Ads',
      period_label: 'Mês atual',
      amount_spent: 1110.0,
      impressions: 48900,
      clicks: 840,
      leads: 29,
      contracts: 3,
      created_at: nowIso,
    },
    {
      id: 'ad-sample-5',
      name: 'Consumidor - cobrança indevida',
      platform: 'Meta Ads',
      period_label: 'Mês atual',
      amount_spent: 640.2,
      impressions: 39750,
      clicks: 702,
      leads: 41,
      contracts: 4,
      created_at: nowIso,
    },
    {
      id: 'ad-sample-6',
      name: 'Remarketing - site',
      platform: 'Meta Ads',
      period_label: 'Mês atual',
      amount_spent: 385.0,
      impressions: 22040,
      clicks: 410,
      leads: 9,
      contracts: 1,
      created_at: nowIso,
    },
  ];
}

export default function TrafegoPagoPanel() {
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [settings, setSettings] = useState<AdTrafficSettings>(() => {
    if (typeof window === 'undefined') return DEFAULT_SETTINGS;
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [loading, setLoading] = useState(true);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [isDragOver, setIsDragOver] = useState(false);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  // Modal Criar / Editar Campanha
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<AdCampaign | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    platform: 'Meta Ads',
    period_label: '',
    amount_spent: '',
    impressions: '',
    clicks: '',
    leads: '',
    contracts: '',
  });

  const saveLocal = (next: AdCampaign[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignora
    }
  };

  const updateSettings = (patch: Partial<AdTrafficSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignora
      }
      return next;
    });
  };

  useEffect(() => {
    const loadCampaigns = async () => {
      setLoading(true);
      if (isSupabaseConfigured) {
        try {
          const { data, error } = await supabase
            .from('ad_campaigns')
            .select('*')
            .order('created_at', { ascending: false });
          if (error) throw error;
          setStorageMode('supabase');
          setCampaigns(
            (data || []).map((row: Record<string, unknown>) => ({
              id: String(row.id),
              name: String(row.name || ''),
              platform: String(row.platform || 'Meta Ads'),
              period_label: String(row.period_label || ''),
              amount_spent: Number(row.amount_spent || 0),
              impressions: Number(row.impressions || 0),
              clicks: Number(row.clicks || 0),
              leads: Number(row.leads || 0),
              contracts: Number(row.contracts || 0),
              created_at: String(row.created_at || ''),
            }))
          );
          setLoading(false);
          return;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('Tabela ad_campaigns indisponível, ativando modo local:', msg);
        }
      }

      setStorageMode('local');
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) setCampaigns(JSON.parse(raw));
      } catch {
        setCampaigns([]);
      }
      setLoading(false);
    };

    loadCampaigns();
  }, []);

  const getCplStatus = (cpl: number): 'good' | 'warn' | 'bad' => {
    if (cpl <= 0) return 'warn';
    if (cpl <= settings.greenMaxCpl) return 'good';
    if (cpl <= settings.yellowMaxCpl) return 'warn';
    return 'bad';
  };

  // Totais e KPIs
  const totals = useMemo(() => {
    const spent = campaigns.reduce((s, c) => s + c.amount_spent, 0);
    const impressions = campaigns.reduce((s, c) => s + c.impressions, 0);
    const clicks = campaigns.reduce((s, c) => s + c.clicks, 0);
    const leads = campaigns.reduce((s, c) => s + c.leads, 0);
    const contracts = campaigns.reduce((s, c) => s + c.contracts, 0);

    const avgCpl = leads > 0 ? spent / leads : 0;
    const avgCac = contracts > 0 ? spent / contracts : 0;
    const leadToContractPct = leads > 0 ? (contracts / leads) * 100 : 0;
    const estimatedRevenue = contracts * settings.avgContractFee;
    const roiPct = spent > 0 ? ((estimatedRevenue - spent) / spent) * 100 : 0;

    return {
      count: campaigns.length,
      spent,
      impressions,
      clicks,
      leads,
      contracts,
      avgCpl,
      avgCac,
      leadToContractPct,
      estimatedRevenue,
      roiPct,
    };
  }, [campaigns, settings.avgContractFee]);

  const maxCplChart = useMemo(() => {
    const cpls = campaigns.map((c) => (c.leads > 0 ? c.amount_spent / c.leads : 0));
    return Math.max(settings.yellowMaxCpl * 1.25, 10, ...cpls);
  }, [campaigns, settings.yellowMaxCpl]);

  const handleImportCsvFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseMetaAdsCsv(text);
    if (parsed.length === 0) {
      alert(
        'Não encontramos campanhas válidas neste CSV. Verifique se o arquivo exportado do Gerenciador de Anúncios contém colunas como "Nome da campanha", "Valor usado", "Impressões", "Cliques" e "Resultados/Leads".'
      );
      return;
    }

    const nowIso = new Date().toISOString();
    if (storageMode === 'supabase') {
      const { data, error } = await supabase.from('ad_campaigns').insert(parsed).select();
      if (error) {
        alert('Erro ao salvar campanhas importadas: ' + error.message);
        return;
      }
      const mapped: AdCampaign[] = (data || []).map((row: Record<string, unknown>) => ({
        id: String(row.id),
        name: String(row.name || ''),
        platform: String(row.platform || 'Meta Ads'),
        period_label: String(row.period_label || ''),
        amount_spent: Number(row.amount_spent || 0),
        impressions: Number(row.impressions || 0),
        clicks: Number(row.clicks || 0),
        leads: Number(row.leads || 0),
        contracts: Number(row.contracts || 0),
        created_at: String(row.created_at || nowIso),
      }));
      setCampaigns((prev) => [...mapped, ...prev]);
    } else {
      const created: AdCampaign[] = parsed.map((p, idx) => ({
        id: `ad-csv-${Date.now()}-${idx}`,
        ...p,
        created_at: nowIso,
      }));
      const next = [...created, ...campaigns];
      setCampaigns(next);
      saveLocal(next);
    }

    alert(`${parsed.length} campanha(s) importada(s) com sucesso! Informe o nº de contratos fechados em cada linha para calcular o ROI.`);
  };

  const handleInlineContractsChange = async (id: string, nextContracts: number) => {
    const safeVal = Math.max(0, Math.round(nextContracts || 0));
    const next = campaigns.map((c) => (c.id === id ? { ...c, contracts: safeVal } : c));
    setCampaigns(next);

    if (storageMode === 'supabase' && !id.startsWith('ad-sample-')) {
      await supabase
        .from('ad_campaigns')
        .update({ contracts: safeVal, updated_at: new Date().toISOString() })
        .eq('id', id);
    } else {
      saveLocal(next);
    }
  };

  const openNewModal = () => {
    setEditing(null);
    setForm({
      name: '',
      platform: 'Meta Ads',
      period_label: 'Mês atual',
      amount_spent: '',
      impressions: '',
      clicks: '',
      leads: '',
      contracts: '0',
    });
    setShowModal(true);
  };

  const openEditModal = (c: AdCampaign) => {
    setEditing(c);
    setForm({
      name: c.name,
      platform: c.platform || 'Meta Ads',
      period_label: c.period_label || '',
      amount_spent: String(c.amount_spent),
      impressions: String(c.impressions),
      clicks: String(c.clicks),
      leads: String(c.leads),
      contracts: String(c.contracts),
    });
    setShowModal(true);
  };

  const handleSaveCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);

    const payload = {
      name: form.name.trim(),
      platform: form.platform,
      period_label: form.period_label.trim(),
      amount_spent: parseLocaleNumber(form.amount_spent),
      impressions: Math.max(0, Math.round(parseLocaleNumber(form.impressions))),
      clicks: Math.max(0, Math.round(parseLocaleNumber(form.clicks))),
      leads: Math.max(0, Math.round(parseLocaleNumber(form.leads))),
      contracts: Math.max(0, Math.round(parseLocaleNumber(form.contracts))),
    };

    try {
      if (editing) {
        if (storageMode === 'supabase' && !editing.id.startsWith('ad-sample-')) {
          const { data, error } = await supabase
            .from('ad_campaigns')
            .update({ ...payload, updated_at: new Date().toISOString() })
            .eq('id', editing.id)
            .select()
            .single();
          if (error) throw error;
          setCampaigns((prev) =>
            prev.map((c) => (c.id === editing.id ? { ...c, ...data, amount_spent: Number(data.amount_spent) } : c))
          );
        } else {
          const next = campaigns.map((c) => (c.id === editing.id ? { ...c, ...payload } : c));
          setCampaigns(next);
          saveLocal(next);
        }
      } else {
        if (storageMode === 'supabase') {
          const { data, error } = await supabase.from('ad_campaigns').insert(payload).select().single();
          if (error) throw error;
          setCampaigns((prev) => [{ ...data, amount_spent: Number(data.amount_spent) } as AdCampaign, ...prev]);
        } else {
          const created: AdCampaign = {
            id: `ad-${Date.now()}`,
            ...payload,
            created_at: new Date().toISOString(),
          };
          const next = [created, ...campaigns];
          setCampaigns(next);
          saveLocal(next);
        }
      }
      setShowModal(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao salvar campanha: ' + msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Deseja excluir esta campanha?')) return;
    const next = campaigns.filter((c) => c.id !== id);
    setCampaigns(next);
    if (storageMode === 'supabase' && !id.startsWith('ad-sample-')) {
      await supabase.from('ad_campaigns').delete().eq('id', id);
    } else {
      saveLocal(next);
    }
  };

  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify({ settings, campaigns }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trafego-pago-torres-silva.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreBackup = async (file: File | null) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed.settings) updateSettings(parsed.settings);
      if (Array.isArray(parsed.campaigns)) {
        setCampaigns(parsed.campaigns);
        saveLocal(parsed.campaigns);
        alert('Backup restaurado localmente com sucesso!');
      }
    } catch {
      alert('Arquivo de backup inválido.');
    }
  };

  const hasSamples = campaigns.some((c) => c.id.startsWith('ad-sample-'));
  const avgCplStatus = getCplStatus(totals.avgCpl);

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Painel de Tráfego Pago
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Importe o relatório CSV da Meta / Google Ads e acompanhe o custo por lead, custo por contrato e ROI estimado de cada campanha.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {campaigns.length === 0 && (
            <button
              onClick={() => {
                const samples = buildSampleCampaigns();
                setCampaigns(samples);
                if (storageMode === 'local') saveLocal(samples);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>Carregar exemplos</span>
            </button>
          )}
          {hasSamples && (
            <button
              onClick={() => {
                const next = campaigns.filter((c) => !c.id.startsWith('ad-sample-'));
                setCampaigns(next);
                if (storageMode === 'local') saveLocal(next);
              }}
              className="text-xs font-semibold px-3 py-2 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 cursor-pointer"
            >
              Limpar exemplos
            </button>
          )}

          <button
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-sm cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Importar CSV da Meta</span>
          </button>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              handleImportCsvFile(e.target.files?.[0] || null);
              e.target.value = '';
            }}
          />

          <button
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white border border-[#b8975a]/30 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Lançar campanha</span>
          </button>

          <button
            onClick={handleExportBackup}
            title="Exportar backup JSON"
            className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Backup</span>
          </button>

          <button
            onClick={() => restoreInputRef.current?.click()}
            title="Restaurar backup JSON"
            className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Restaurar</span>
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              handleRestoreBackup(e.target.files?.[0] || null);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {storageMode === 'local' && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Modo local ativo:</strong> execute <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">src/lib/fase3_schema.sql</code> no Supabase para salvar suas campanhas na nuvem.
          </div>
        </div>
      )}

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Investido</span>
          <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : formatCurrency(totals.spent, 0)}
          </span>
          <span className="text-[11px] text-slate-400">{totals.count} campanha(s)</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Leads</span>
          <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : totals.leads}
          </span>
          <span className="text-[11px] text-slate-400">
            {totals.clicks.toLocaleString('pt-BR')} cliques no link
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Custo por Lead</span>
          <span
            className={`block text-xl sm:text-2xl font-bold mt-1 ${
              avgCplStatus === 'good'
                ? 'text-emerald-600 dark:text-emerald-400'
                : avgCplStatus === 'warn'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-red-600 dark:text-red-400'
            }`}
          >
            {loading ? '...' : totals.leads > 0 ? formatCurrency(totals.avgCpl) : '—'}
          </span>
          <span className="text-[11px] text-slate-400">média ponderada</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Contratos</span>
          <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : totals.contracts}
          </span>
          <span className="text-[11px] text-slate-400">
            lead→contrato {totals.leadToContractPct.toFixed(1).replace('.', ',')}%
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Custo por Contrato</span>
          <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {loading ? '...' : totals.contracts > 0 ? formatCurrency(totals.avgCac, 0) : '—'}
          </span>
          <span className="text-[11px] text-slate-400">investido ÷ contratos</span>
        </div>

        <div className="bg-[#111111] text-white rounded-xl p-4 border border-[#b8975a]/40 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#e2c690]">ROI Estimado</span>
          <span className="block text-xl sm:text-2xl font-bold text-white mt-1">
            {loading ? '...' : totals.spent > 0 ? `${Math.round(totals.roiPct).toLocaleString('pt-BR')}%` : '—'}
          </span>
          <span className="text-[11px] text-slate-400">
            honorário {formatCurrency(settings.avgContractFee, 0)}
          </span>
        </div>
      </div>

      {/* Tabela de Campanhas */}
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-base font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#b8975a]" />
            <span>Campanhas</span>
          </h2>
          <span className="text-[11px] text-slate-500">
            Altere o número de <strong>contratos fechados</strong> direto na tabela para recalcular o ROI na hora.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 pr-3">Campanha</th>
                <th className="py-2.5 px-2 text-right">Valor Usado</th>
                <th className="py-2.5 px-2 text-right">Impressões</th>
                <th className="py-2.5 px-2 text-right">Cliques</th>
                <th className="py-2.5 px-2 text-right">Leads</th>
                <th className="py-2.5 px-2 text-center">Contratos</th>
                <th className="py-2.5 px-2 text-right">Custo / Lead</th>
                <th className="py-2.5 px-2 text-right">Custo / Contrato</th>
                <th className="py-2.5 px-2 text-right">Lead → Contr.</th>
                <th className="py-2.5 pl-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-400">
                    Carregando campanhas...
                  </td>
                </tr>
              ) : campaigns.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-400">
                    Nenhuma campanha cadastrada. Importe um CSV da Meta ou clique em &ldquo;Lançar campanha&rdquo;.
                  </td>
                </tr>
              ) : (
                campaigns.map((c) => {
                  const cpl = c.leads > 0 ? c.amount_spent / c.leads : 0;
                  const cac = c.contracts > 0 ? c.amount_spent / c.contracts : 0;
                  const conv = c.leads > 0 ? (c.contracts / c.leads) * 100 : 0;
                  const st = getCplStatus(cpl);

                  const dotColor =
                    st === 'good' ? 'bg-emerald-500' : st === 'warn' ? 'bg-amber-500' : 'bg-red-500';
                  const pillColor =
                    st === 'good'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : st === 'warn'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-red-500/15 text-red-700 dark:text-red-300';

                  return (
                    <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                      <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                        <span className="inline-flex items-center gap-2">
                          <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${dotColor}`} />
                          <span>{c.name}</span>
                        </span>
                      </td>
                      <td className="py-3 px-2 text-right font-mono">
                        {c.amount_spent.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-2 text-right font-mono text-slate-500">
                        {c.impressions.toLocaleString('pt-BR')}
                      </td>
                      <td className="py-3 px-2 text-right font-mono text-slate-500">
                        {c.clicks.toLocaleString('pt-BR')}
                      </td>
                      <td className="py-3 px-2 text-right font-mono font-semibold">{c.leads}</td>
                      <td className="py-3 px-2 text-center">
                        <input
                          type="number"
                          min="0"
                          value={c.contracts}
                          onChange={(e) => handleInlineContractsChange(c.id, Number(e.target.value))}
                          className="w-16 text-center px-2 py-1 rounded-md bg-amber-50 dark:bg-slate-900 border border-[#b8975a]/40 font-bold text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                        />
                      </td>
                      <td className="py-3 px-2 text-right">
                        <span className={`font-mono font-bold px-2 py-0.5 rounded ${pillColor}`}>
                          {c.leads > 0 ? formatCurrency(cpl) : '—'}
                        </span>
                      </td>
                      <td className="py-3 px-2 text-right font-mono font-semibold">
                        {c.contracts > 0 ? formatCurrency(cac, 0) : '—'}
                      </td>
                      <td className="py-3 px-2 text-right font-mono text-slate-600 dark:text-slate-300">
                        {c.leads > 0 ? `${conv.toFixed(1).replace('.', ',')}%` : '—'}
                      </td>
                      <td className="py-3 pl-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openEditModal(c)}
                            title="Editar campanha"
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(c.id)}
                            title="Excluir campanha"
                            className="p-1.5 rounded-lg hover:bg-red-500/10 text-slate-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {campaigns.length > 0 && (
              <tfoot className="border-t-2 border-slate-900 dark:border-slate-700 font-bold text-slate-900 dark:text-white">
                <tr>
                  <td className="py-3 pr-3">Total</td>
                  <td className="py-3 px-2 text-right font-mono">{formatCurrency(totals.spent)}</td>
                  <td className="py-3 px-2 text-right font-mono">{totals.impressions.toLocaleString('pt-BR')}</td>
                  <td className="py-3 px-2 text-right font-mono">{totals.clicks.toLocaleString('pt-BR')}</td>
                  <td className="py-3 px-2 text-right font-mono">{totals.leads}</td>
                  <td className="py-3 px-2 text-center font-mono">{totals.contracts}</td>
                  <td className="py-3 px-2 text-right font-mono">
                    {totals.leads > 0 ? formatCurrency(totals.avgCpl) : '—'}
                  </td>
                  <td className="py-3 px-2 text-right font-mono">
                    {totals.contracts > 0 ? formatCurrency(totals.avgCac, 0) : '—'}
                  </td>
                  <td className="py-3 px-2 text-right font-mono">
                    {totals.leads > 0 ? `${totals.leadToContractPct.toFixed(1).replace('.', ',')}%` : '—'}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Parte inferior: Gráfico Custo por Lead + Ajustes do Semáforo e Dropzone CSV */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Gráfico horizontal CPL */}
        <div className="xl:col-span-8 bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
              Custo por lead por campanha
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> bom (≤ R$ {settings.greenMaxCpl})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> atenção (≤ R$ {settings.yellowMaxCpl})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> caro
              </span>
            </div>
          </div>

          {campaigns.length === 0 ? (
            <p className="text-center text-xs text-slate-400 py-8">
              Adicione ou importe campanhas para visualizar o gráfico comparativo de Custo por Lead.
            </p>
          ) : (
            <div className="space-y-3">
              {campaigns.map((c) => {
                const cpl = c.leads > 0 ? c.amount_spent / c.leads : 0;
                const widthPct = Math.min(100, Math.max(4, (cpl / maxCplChart) * 100));
                const st = getCplStatus(cpl);
                const barColor =
                  st === 'good' ? 'bg-emerald-600' : st === 'warn' ? 'bg-amber-500' : 'bg-red-600';

                return (
                  <div key={c.id} className="grid grid-cols-12 gap-3 items-center text-xs">
                    <span className="col-span-4 truncate text-slate-700 dark:text-slate-300 font-medium text-right">
                      {c.name}
                    </span>
                    <div className="col-span-8 flex items-center gap-2">
                      <div className="flex-1 h-5 bg-slate-100 dark:bg-slate-900 rounded-md overflow-hidden">
                        <div
                          style={{ width: `${c.leads > 0 ? widthPct : 0}%` }}
                          className={`h-full rounded-md transition-all ${barColor}`}
                        />
                      </div>
                      <span className="w-16 font-mono font-bold text-slate-800 dark:text-slate-200 text-right">
                        {c.leads > 0 ? `R$ ${cpl.toFixed(2).replace('.', ',')}` : '—'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Ajustes do Semáforo + Dropzone CSV */}
        <div className="xl:col-span-4 bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
            Ajustes do semáforo & ROI
          </h3>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Verde até (R$/lead)
              </label>
              <input
                type="number"
                min="1"
                value={settings.greenMaxCpl}
                onChange={(e) => updateSettings({ greenMaxCpl: Number(e.target.value) || 1 })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Amarelo até (R$/lead)
              </label>
              <input
                type="number"
                min="1"
                value={settings.yellowMaxCpl}
                onChange={(e) => updateSettings({ yellowMaxCpl: Number(e.target.value) || 1 })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Honorário médio por contrato (R$) — para o ROI
            </label>
            <input
              type="number"
              min="100"
              step="50"
              value={settings.avgContractFee}
              onChange={(e) => updateSettings({ avgContractFee: Number(e.target.value) || 0 })}
              className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              handleImportCsvFile(e.dataTransfer.files?.[0] || null);
            }}
            onClick={() => csvInputRef.current?.click()}
            className={`p-5 rounded-xl border-2 border-dashed text-center cursor-pointer transition-colors ${
              isDragOver
                ? 'border-[#b8975a] bg-[#b8975a]/10'
                : 'border-slate-300 dark:border-slate-700 hover:border-[#b8975a]'
            }`}
          >
            <Upload className="h-5 w-5 text-[#b8975a] mx-auto mb-1.5" />
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Solte aqui o CSV exportado do Gerenciador de Anúncios
            </p>
            <p className="text-[10px] text-slate-400 mt-1">
              Compatível com Meta Ads e Google Ads (PT-BR ou EN)
            </p>
          </div>
        </div>
      </div>

      {/* Modal Criar / Editar Campanha */}
      {showModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative">
            <button
              onClick={() => setShowModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-4">
              {editing ? 'Editar Campanha' : 'Lançar Campanha Manualmente'}
            </h3>

            <form onSubmit={handleSaveCampaign} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Nome da Campanha *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex: Trabalhista — Horas Extras SP"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Plataforma</label>
                  <select
                    value={form.platform}
                    onChange={(e) => setForm({ ...form, platform: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="Meta Ads">Meta Ads (Instagram/Facebook)</option>
                    <option value="Google Ads">Google Ads</option>
                    <option value="TikTok Ads">TikTok Ads</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Valor Usado (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.amount_spent}
                    onChange={(e) => setForm({ ...form, amount_spent: e.target.value })}
                    placeholder="1500.00"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Impressões</label>
                  <input
                    type="number"
                    min="0"
                    value={form.impressions}
                    onChange={(e) => setForm({ ...form, impressions: e.target.value })}
                    placeholder="50000"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Cliques</label>
                  <input
                    type="number"
                    min="0"
                    value={form.clicks}
                    onChange={(e) => setForm({ ...form, clicks: e.target.value })}
                    placeholder="1200"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Leads *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={form.leads}
                    onChange={(e) => setForm({ ...form, leads: e.target.value })}
                    placeholder="60"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Contratos</label>
                  <input
                    type="number"
                    min="0"
                    value={form.contracts}
                    onChange={(e) => setForm({ ...form, contracts: e.target.value })}
                    placeholder="8"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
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
                  {saving ? 'Salvando...' : editing ? 'Salvar Alterações' : 'Adicionar Campanha'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
