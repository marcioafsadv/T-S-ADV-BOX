'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Settings,
  Save,
  Check,
  Building2,
  Users,
  Wallet,
  Image as ImageIcon,
  Upload,
  Plus,
  Trash2,
  Scale,
  RotateCcw,
  Database,
  Sparkles,
  KeyRound,
  CreditCard,
  Palette,
  Plug,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import type { OfficePartner, OfficeSettings } from '@/lib/types';
import {
  TORRES_SILVA_FULL_CONFIG,
  formatPartnersRepresentation,
  loadOfficeConfig,
  saveOfficeConfig,
  uploadOfficeAsset,
} from '@/lib/officeConfig';
import UsuariosSegurancaTab, {
  type OfficeUsageStats,
} from '@/components/advogado/UsuariosSegurancaTab';
import PlanosPagamentosTab from '@/components/advogado/PlanosPagamentosTab';
import AparenciaTab from '@/components/advogado/AparenciaTab';
import ConectoresTab from '@/components/advogado/ConectoresTab';

type SettingsSubTab = 'perfil' | 'conectores' | 'aparencia' | 'usuarios' | 'planos';

export default function ConfiguracoesPanel() {
  const [activeSubTab, setActiveSubTab] = useState<SettingsSubTab>('perfil');
  const [usageStats, setUsageStats] = useState<OfficeUsageStats | null>(null);
  const [config, setConfig] = useState<OfficeSettings>(TORRES_SILVA_FULL_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const headerInputRef = useRef<HTMLInputElement | null>(null);
  const watermarkInputRef = useRef<HTMLInputElement | null>(null);
  const footerInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const init = async () => {
      // Permite abrir direto em uma sub-aba via ?tab=aparencia | usuarios | planos
      try {
        const params = new URLSearchParams(window.location.search);
        const tabParam = params.get('tab');
        if (
          tabParam === 'conectores' ||
          tabParam === 'aparencia' ||
          tabParam === 'usuarios' ||
          tabParam === 'planos' ||
          tabParam === 'perfil'
        ) {
          setActiveSubTab(tabParam);
        }
      } catch {
        // ignora
      }
      setLoading(true);
      const res = await loadOfficeConfig();
      setConfig(res.config);
      setStorageMode(res.storageMode);
      setLoading(false);
    };
    init();
  }, []);

  const handleUsageLoaded = useCallback((stats: OfficeUsageStats) => {
    setUsageStats(stats);
  }, []);

  // Carrega medidores de uso se o usuário abrir "Planos & Pagamentos" direto
  useEffect(() => {
    if (activeSubTab !== 'planos' || usageStats || !isSupabaseConfigured) return;
    let cancelled = false;
    const loadUsage = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token || cancelled) return;
        const r = await fetch('/api/team/users', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const d = await r.json();
        if (!cancelled && d?.usage) setUsageStats(d.usage as OfficeUsageStats);
      } catch {
        // ignora
      }
    };
    loadUsage();
    return () => {
      cancelled = true;
    };
  }, [activeSubTab, usageStats]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveWarning(null);
    try {
      const res = await saveOfficeConfig(config);
      setConfig(res.saved);
      setStorageMode(res.storageMode);
      if (res.warning) setSaveWarning(res.warning);
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 3000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao salvar configurações: ' + msg);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadImage = async (
    file: File | null,
    slot: 'logo' | 'header' | 'watermark' | 'footer'
  ) => {
    if (!file) return;
    setUploadingSlot(slot);
    try {
      const url = await uploadOfficeAsset(file, slot);
      setConfig((prev) => ({
        ...prev,
        ...(slot === 'logo' ? { logo_url: url } : {}),
        ...(slot === 'header' ? { header_image_url: url } : {}),
        ...(slot === 'watermark' ? { watermark_image_url: url } : {}),
        ...(slot === 'footer' ? { footer_image_url: url } : {}),
      }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao carregar imagem: ' + msg);
    } finally {
      setUploadingSlot(null);
    }
  };

  const partners: OfficePartner[] = config.partners || [];

  const handleUpdatePartner = (id: string, field: keyof OfficePartner, value: string) => {
    const next = partners.map((p) => (p.id === id ? { ...p, [field]: value } : p));
    setConfig((prev) => ({
      ...prev,
      partners: next,
      partners_representation: formatPartnersRepresentation(next),
    }));
  };

  const handleAddPartner = () => {
    const next: OfficePartner[] = [
      ...partners,
      { id: `partner-${Date.now()}`, name: '', oab: 'OAB/SP ', role: 'Sócio(a)' },
    ];
    setConfig((prev) => ({ ...prev, partners: next }));
  };

  const handleRemovePartner = (id: string) => {
    if (partners.length <= 1) return;
    const next = partners.filter((p) => p.id !== id);
    setConfig((prev) => ({
      ...prev,
      partners: next,
      partners_representation: formatPartnersRepresentation(next),
    }));
  };

  const handleRestoreDefaults = () => {
    if (!confirm('Restaurar todos os campos para os dados padrão da Torres & Silva Advogados?')) {
      return;
    }
    setConfig((prev) => ({
      ...TORRES_SILVA_FULL_CONFIG,
      id: prev.id,
    }));
  };

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-6 overflow-y-auto">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Settings className="h-6 w-6 text-[#b8975a]" />
              <span>
                {activeSubTab === 'perfil'
                  ? 'Perfil do Escritório'
                  : activeSubTab === 'conectores'
                    ? 'Conectores & Integrações'
                    : activeSubTab === 'aparencia'
                      ? 'Aparência & Cores'
                      : activeSubTab === 'usuarios'
                        ? 'Usuários & Segurança'
                        : 'Planos & Pagamentos'}
              </span>
            </h1>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30">
              {activeSubTab === 'perfil'
                ? 'Identidade & Auto-Preenchimento'
                : activeSubTab === 'aparencia'
                  ? 'Temas & White-Label'
                  : activeSubTab === 'conectores'
                    ? 'Integrações & Nuvem'
                    : activeSubTab === 'usuarios'
                      ? 'Acessos & Equipe'
                      : 'Assinatura & SaaS'}
            </span>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {activeSubTab === 'perfil'
              ? 'Centralize a logomarca, papel timbrado, dados societários, sócios e PIX. Qualquer alteração aqui atualiza automaticamente o menu lateral, contratos, procurações, hipossuficiência e o GED.'
              : activeSubTab === 'conectores'
                ? 'Conecte seu Google Drive de 2 TB para armazenar Pastas dos Clientes e o GED, gerencie a IA Google Gemini, Google Agenda e integrações financeiras.'
                : activeSubTab === 'aparencia'
                  ? 'Escolha entre 12 paletas executivas (ou crie sua própria cor personalizada) e alterne entre os modos Claro, Escuro ou Automático.'
                  : activeSubTab === 'usuarios'
                    ? 'Gerencie seu login e senha, cadastre advogados e colaboradores da equipe ou desative acessos com segurança.'
                    : 'Acompanhe o uso da plataforma e a estrutura comercial de planos pronta para escalar como SaaS.'}
          </p>
        </div>

        {activeSubTab === 'perfil' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRestoreDefaults}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar Padrão T&amp;S</span>
            </button>

            <button
              type="button"
              onClick={() => handleSave()}
              disabled={saving || loading}
              className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold px-5 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer disabled:opacity-60 transition-all"
            >
              {savedOk ? (
                <>
                  <Check className="h-4 w-4 text-emerald-800" />
                  <span>Perfil Salvo!</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  <span>{saving ? 'Salvando...' : 'Salvar Perfil'}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Sub-abas de Configurações */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveSubTab('perfil')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeSubTab === 'perfil'
              ? 'bg-[#111111] text-[#e2c690] border border-[#b8975a]/50 shadow-sm'
              : 'bg-white dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Building2 className="h-4 w-4" />
          <span>Perfil do Escritório</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('conectores')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeSubTab === 'conectores'
              ? 'bg-[#111111] text-[#e2c690] border border-[#b8975a]/50 shadow-sm'
              : 'bg-white dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Plug className="h-4 w-4" />
          <span>Conectores</span>
          <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
            Drive · IA
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('aparencia')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeSubTab === 'aparencia'
              ? 'bg-[#111111] text-[#e2c690] border border-[#b8975a]/50 shadow-sm'
              : 'bg-white dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Palette className="h-4 w-4" />
          <span>Aparência</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('usuarios')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeSubTab === 'usuarios'
              ? 'bg-[#111111] text-[#e2c690] border border-[#b8975a]/50 shadow-sm'
              : 'bg-white dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <KeyRound className="h-4 w-4" />
          <span>Usuários &amp; Segurança</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('planos')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeSubTab === 'planos'
              ? 'bg-[#111111] text-[#e2c690] border border-[#b8975a]/50 shadow-sm'
              : 'bg-white dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <CreditCard className="h-4 w-4" />
          <span>Planos &amp; Pagamentos</span>
          <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-[#b8975a]/20 text-[#8c6b39] dark:text-[#e2c690]">
            SaaS
          </span>
        </button>
      </div>

      {/* CONTEÚDO DA SUB-ABA SELECIONADA */}
      {activeSubTab === 'conectores' ? (
        <ConectoresTab />
      ) : activeSubTab === 'aparencia' ? (
        <AparenciaTab />
      ) : activeSubTab === 'usuarios' ? (
        <UsuariosSegurancaTab onUsageLoaded={handleUsageLoaded} />
      ) : activeSubTab === 'planos' ? (
        <PlanosPagamentosTab usage={usageStats} />
      ) : (
        <>
          {/* Avisos de sincronização */}
      {(storageMode === 'local' || saveWarning) && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            {saveWarning ? (
              <span>{saveWarning}</span>
            ) : (
              <>
                <strong>Suas alterações já aplicam imediatamente neste navegador!</strong> Para sincronizar a logo, papel timbrado, sócios e PIX no Supabase entre todos os computadores da equipe, execute{' '}
                <code className="px-1.5 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900/60 font-mono">
                  src/lib/office_settings_schema.sql
                </code>{' '}
                no SQL Editor do Supabase.
              </>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-12 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
          Carregando configurações do escritório...
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {/* BLOCO 1: IDENTIDADE VISUAL & PAPEL TIMBRADO */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-[#b8975a]/15 text-[#b8975a] flex items-center justify-center">
                  <ImageIcon className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    1. Identidade Visual &amp; Papel Timbrado
                  </h2>
                  <p className="text-xs text-slate-500">
                    Anexe a logomarca do menu lateral e as artes do papel timbrado usadas automaticamente nos documentos gerados.
                  </p>
                </div>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                <Sparkles className="h-3 w-3" /> Pronto para White-Label
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {/* Slot 1: Logo do Menu */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    Logo Principal (Menu)
                  </span>
                  <div className="mt-2 h-28 rounded-lg bg-[#111111] border border-[#b8975a]/30 flex items-center justify-center p-2 overflow-hidden">
                    <img
                      src={config.logo_url || '/logo-torres-silva.jpg'}
                      alt="Logo do escritório"
                      className="max-h-full max-w-full object-contain rounded"
                    />
                  </div>
                </div>
                <div>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadImage(e.target.files?.[0] || null, 'logo')}
                  />
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    disabled={uploadingSlot === 'logo'}
                    className="w-full py-2 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#b8975a]" />
                    <span>{uploadingSlot === 'logo' ? 'Enviando...' : 'Trocar Logo'}</span>
                  </button>
                </div>
              </div>

              {/* Slot 2: Cabeçalho Timbrado */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    Cabeçalho Timbrado (A4)
                  </span>
                  <div className="mt-2 h-28 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-2 overflow-hidden">
                    <img
                      src={config.header_image_url || '/timbrado-header.png'}
                      alt="Cabeçalho timbrado"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                </div>
                <div>
                  <input
                    ref={headerInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadImage(e.target.files?.[0] || null, 'header')}
                  />
                  <button
                    type="button"
                    onClick={() => headerInputRef.current?.click()}
                    disabled={uploadingSlot === 'header'}
                    className="w-full py-2 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#b8975a]" />
                    <span>{uploadingSlot === 'header' ? 'Enviando...' : 'Trocar Cabeçalho'}</span>
                  </button>
                </div>
              </div>

              {/* Slot 3: Marca d'água */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    Marca d&apos;água (Fundo A4)
                  </span>
                  <div className="mt-2 h-28 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-2 overflow-hidden">
                    <img
                      src={config.watermark_image_url || '/timbrado-watermark.png'}
                      alt="Marca d'água"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                </div>
                <div>
                  <input
                    ref={watermarkInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadImage(e.target.files?.[0] || null, 'watermark')}
                  />
                  <button
                    type="button"
                    onClick={() => watermarkInputRef.current?.click()}
                    disabled={uploadingSlot === 'watermark'}
                    className="w-full py-2 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#b8975a]" />
                    <span>{uploadingSlot === 'watermark' ? 'Enviando...' : "Trocar Marca d'água"}</span>
                  </button>
                </div>
              </div>

              {/* Slot 4: Rodapé Timbrado */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    Rodapé Timbrado (A4)
                  </span>
                  <div className="mt-2 h-28 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-2 overflow-hidden">
                    <img
                      src={config.footer_image_url || '/timbrado-footer.png'}
                      alt="Rodapé timbrado"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                </div>
                <div>
                  <input
                    ref={footerInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadImage(e.target.files?.[0] || null, 'footer')}
                  />
                  <button
                    type="button"
                    onClick={() => footerInputRef.current?.click()}
                    disabled={uploadingSlot === 'footer'}
                    className="w-full py-2 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#b8975a]" />
                    <span>{uploadingSlot === 'footer' ? 'Enviando...' : 'Trocar Rodapé'}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* GRID 2 COLUNAS: DADOS INSTITUCIONAIS + SÓCIOS */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* BLOCO 2: DADOS INSTITUCIONAIS */}
            <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="h-8 w-8 rounded-lg bg-[#b8975a]/15 text-[#b8975a] flex items-center justify-center">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    2. Dados Institucionais da Sociedade
                  </h2>
                  <p className="text-xs text-slate-500">
                    Qualificação oficial usada em Contratos, Procurações e Declarações.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Razão Social do Escritório *
                </label>
                <input
                  type="text"
                  required
                  value={config.office_name}
                  onChange={(e) => setConfig({ ...config, office_name: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    CNPJ/MF
                  </label>
                  <input
                    type="text"
                    value={config.cnpj}
                    onChange={(e) => setConfig({ ...config, cnpj: e.target.value })}
                    placeholder="00.000.000/0001-00"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Registro OAB da Sociedade
                  </label>
                  <input
                    type="text"
                    value={config.oab_society_number || ''}
                    onChange={(e) => setConfig({ ...config, oab_society_number: e.target.value })}
                    placeholder="Ex: 54.315"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Endereço Completo da Sede
                </label>
                <input
                  type="text"
                  value={config.address}
                  onChange={(e) => setConfig({ ...config, address: e.target.value })}
                  placeholder="Rua, nº, bairro - Cidade/UF - CEP"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Foro / Cidade Padrão (Contratos)
                  </label>
                  <input
                    type="text"
                    value={config.city_uf}
                    onChange={(e) => setConfig({ ...config, city_uf: e.target.value })}
                    placeholder="Ex: Itu/SP"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Cidade do Fecho (Petições GED)
                  </label>
                  <input
                    type="text"
                    value={config.petition_city_uf || ''}
                    onChange={(e) => setConfig({ ...config, petition_city_uf: e.target.value })}
                    placeholder="Ex: Osasco/SP"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Telefone / WhatsApp Oficial
                  </label>
                  <input
                    type="text"
                    value={config.phone}
                    onChange={(e) => setConfig({ ...config, phone: e.target.value })}
                    placeholder="(11) 99999-9999"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    E-mail Institucional
                  </label>
                  <input
                    type="email"
                    value={config.email}
                    onChange={(e) => setConfig({ ...config, email: e.target.value })}
                    placeholder="contato@escritorio.com.br"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Site
                  </label>
                  <input
                    type="text"
                    value={config.website || ''}
                    onChange={(e) => setConfig({ ...config, website: e.target.value })}
                    placeholder="www.torressilvaadvocacia.com.br"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Instagram
                  </label>
                  <input
                    type="text"
                    value={config.instagram || ''}
                    onChange={(e) => setConfig({ ...config, instagram: e.target.value })}
                    placeholder="@torres_e_silva"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>
            </section>

            {/* BLOCO 3: SÓCIOS & ADVOGADOS RESPONSÁVEIS */}
            <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-lg bg-[#b8975a]/15 text-[#b8975a] flex items-center justify-center">
                      <Users className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        3. Sócios &amp; Advogados Responsáveis
                      </h2>
                      <p className="text-xs text-slate-500">
                        Usados automaticamente em Contratos, Procurações e Fecho de Petições.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddPartner}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#b8975a]/15 hover:bg-[#b8975a]/25 text-[#8c6b39] dark:text-[#e2c690] text-xs font-bold cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Adicionar</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {partners.map((partner, idx) => (
                    <div
                      key={partner.id}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                          Sócio / Advogado #{idx + 1}
                        </span>
                        {partners.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePartner(partner.id)}
                            className="text-slate-400 hover:text-red-500 cursor-pointer"
                            title="Remover sócio"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <input
                        type="text"
                        value={partner.name}
                        onChange={(e) => handleUpdatePartner(partner.id, 'name', e.target.value)}
                        placeholder="Nome completo do advogado"
                        className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={partner.oab}
                          onChange={(e) => handleUpdatePartner(partner.id, 'oab', e.target.value)}
                          placeholder="OAB/SP 000.000"
                          className="px-3 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                        />
                        <input
                          type="text"
                          value={partner.role || ''}
                          onChange={(e) => handleUpdatePartner(partner.id, 'role', e.target.value)}
                          placeholder="Cargo (ex: Sócio)"
                          className="px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-[#b8975a]/30 text-xs space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#8c6b39] dark:text-[#e2c690] block">
                  Texto gerado automaticamente nos contratos e procurações:
                </span>
                <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                  &ldquo;...neste ato representada por seus sócios{' '}
                  <strong>{formatPartnersRepresentation(partners)}</strong>.&rdquo;
                </p>
              </div>
            </section>
          </div>

          {/* GRID 2 COLUNAS: PIX & DADOS BANCÁRIOS + PADRÕES JURÍDICOS */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* BLOCO 4: DADOS BANCÁRIOS & PIX */}
            <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="h-8 w-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Wallet className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    4. Dados Bancários &amp; PIX (Honorários)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Inseridos automaticamente na Cláusula Segunda dos Contratos de Honorários.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Chave Pix Oficial (CNPJ / E-mail / Chave)
                </label>
                <input
                  type="text"
                  value={config.pix_key || ''}
                  onChange={(e) => setConfig({ ...config, pix_key: e.target.value })}
                  placeholder="55.698.582/0001-13"
                  className="w-full px-3 py-2 text-sm font-mono font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Instituição Bancária
                </label>
                <input
                  type="text"
                  value={config.bank_name || ''}
                  onChange={(e) => setConfig({ ...config, bank_name: e.target.value })}
                  placeholder="Ex: NU PAGAMENTOS S/A - Instituição de Pagamento (Banco 260)"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Agência
                  </label>
                  <input
                    type="text"
                    value={config.bank_agency || ''}
                    onChange={(e) => setConfig({ ...config, bank_agency: e.target.value })}
                    placeholder="0001"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Conta Corrente
                  </label>
                  <input
                    type="text"
                    value={config.bank_account || ''}
                    onChange={(e) => setConfig({ ...config, bank_account: e.target.value })}
                    placeholder="262729597-7"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>
            </section>

            {/* BLOCO 5: PADRÕES JURÍDICOS */}
            <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="h-8 w-8 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Scale className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    5. Padrões Jurídicos de Contratos &amp; Prazos
                  </h2>
                  <p className="text-xs text-slate-500">
                    Valores iniciais sugeridos ao abrir um novo contrato ou calcular prazos.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Modelo de Honorários Padrão
                  </label>
                  <select
                    value={config.default_fee_model || 'misto'}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        default_fee_model: e.target.value as 'misto' | 'exito' | 'fixo',
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  >
                    <option value="misto">Misto (Entrada + Êxito)</option>
                    <option value="exito">Êxito (%)</option>
                    <option value="fixo">Fixo (R$)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Percentual de Êxito Padrão (%)
                  </label>
                  <input
                    type="text"
                    value={config.default_fee_percent || '20'}
                    onChange={(e) => setConfig({ ...config, default_fee_percent: e.target.value })}
                    placeholder="20"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Referência Padrão da Tabela OAB
                </label>
                <input
                  type="text"
                  value={config.default_oab_table_ref || ''}
                  onChange={(e) => setConfig({ ...config, default_oab_table_ref: e.target.value })}
                  placeholder="Ex: Item 4.1 (Procedimento Ordinário) da Tabela de Honorários da OAB/SP vigente em 2026"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.default_consider_recesso !== false}
                  onChange={(e) =>
                    setConfig({ ...config, default_consider_recesso: e.target.checked })
                  }
                  className="accent-[#b8975a] h-4 w-4 rounded"
                />
                <span>
                  Considerar <strong>Recesso Forense (Art. 220 CPC — 20/12 a 20/01)</strong> ativo por padrão nos cálculos de prazo
                </span>
              </label>
            </section>
          </div>

          {/* Barra inferior de salvar */}
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 text-sm font-bold px-6 py-3 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-lg cursor-pointer disabled:opacity-60 transition-all"
            >
              {savedOk ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
              <span>{savedOk ? 'Alterações aplicadas em todo o painel!' : saving ? 'Salvando...' : 'Salvar Perfil do Escritório'}</span>
            </button>
          </div>
        </form>
      )}
        </>
      )}
    </main>
  );
}
