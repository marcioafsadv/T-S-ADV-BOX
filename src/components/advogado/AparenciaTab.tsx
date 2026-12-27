'use client';

import { useState, useEffect } from 'react';
import {
  Sun,
  Moon,
  Monitor,
  Check,
  Pipette,
  RotateCcw,
  Sparkles,
  Palette,
  Calendar,
  Scale,
  FolderCheck,
  PanelLeft,
} from 'lucide-react';
import {
  APP_PALETTES,
  CUSTOM_SIDEBAR_PRESETS,
  DEFAULT_APPEARANCE,
  loadAppearanceSettings,
  resolveEffectiveDark,
  resolvePalette,
  resolveSidebarTokens,
  saveAppearanceSettings,
  type AppearanceSettings,
  type NavItemStyle,
  type SidebarDensity,
  type SidebarStyle,
  type ThemeMode,
} from '@/lib/appearanceTheme';

export default function AparenciaTab() {
  const [settings, setSettings] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const loaded = loadAppearanceSettings();
    const timer = setTimeout(() => {
      setSettings(loaded);
      setHydrated(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const updateSettings = (patch: Partial<AppearanceSettings>) => {
    const next: AppearanceSettings = { ...settings, ...patch };
    setSettings(next);
    saveAppearanceSettings(next);
  };

  const handleReset = () => {
    setSettings(DEFAULT_APPEARANCE);
    saveAppearanceSettings(DEFAULT_APPEARANCE);
  };

  const activePalette = resolvePalette(settings);
  const activeSidebar = resolveSidebarTokens(settings);
  const previewDark = hydrated ? resolveEffectiveDark(settings.mode) : false;

  const sidebarStyleOptions: { id: SidebarStyle; label: string; desc: string }[] = [
    { id: 'palette-dark', label: 'Escura da Paleta', desc: 'Sólida e executiva' },
    { id: 'brand-gradient', label: 'Degradê da Marca', desc: 'Cor rica em degradê' },
    { id: 'glass-executive', label: 'Brilho Executivo', desc: 'Luz suave no topo' },
    { id: 'light-clean', label: 'Clara Minimalista', desc: 'Fundo branco clean' },
  ];

  const navStyleOptions: { id: NavItemStyle; label: string; desc: string }[] = [
    { id: 'border-left', label: 'Linha Lateral', desc: 'Clássico jurídico' },
    { id: 'filled-pill', label: 'Pílula Preenchida', desc: 'Destaque vibrante' },
    { id: 'soft-outline', label: 'Contorno Suave', desc: 'Minimalista moderno' },
  ];

  const densityOptions: { id: SidebarDensity; label: string }[] = [
    { id: 'comfortable', label: 'Confortável (Padrão)' },
    { id: 'compact', label: 'Compacta (Mais itens)' },
  ];

  const modeOptions: { id: ThemeMode; label: string; desc: string; icon: typeof Sun }[] = [
    { id: 'light', label: 'Claro', desc: 'Dia / Máxima nitidez', icon: Sun },
    { id: 'dark', label: 'Escuro', desc: 'Noite / Conforto visual', icon: Moon },
    { id: 'system', label: 'Dispositivo', desc: 'Segue o Windows/Mac', icon: Monitor },
  ];

  return (
    <div className="space-y-6">
      {/* Cabeçalho interno da aba Aparência */}
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border"
            style={{
              backgroundColor: `${activePalette.accent}1f`,
              borderColor: `${activePalette.accent}4d`,
              color: previewDark ? activePalette.accentLight : activePalette.accentDark,
            }}
          >
            <Palette className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-serif font-bold text-slate-900 dark:text-white">
                Aparência, Cores &amp; Modo Dia/Noite
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                Pronto para White-Label
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Personalize instantaneamente a paleta de cores e o modo Claro/Escuro para adaptar o painel à identidade visual de cada escritório.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-600 dark:text-slate-300 cursor-pointer shrink-0 self-start md:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Restaurar Padrão T&amp;S</span>
        </button>
      </div>

      {/* Grid 2 Colunas: Controles (Esquerda) + Preview Interativo (Direita) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 space-y-6">
          {/* BLOCO 1: MODO CLARO / ESCURO / DISPOSITIVO (Estilo Chrome) */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div>
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                Modo de Exibição (Dia / Noite)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Escolha entre tema Claro, Escuro ou automático conforme o sistema operacional do computador.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800">
              {modeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = settings.mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateSettings({ mode: opt.id })}
                    className={`flex flex-col sm:flex-row items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      active
                        ? 'shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    style={
                      active
                        ? {
                            backgroundColor: activePalette.accent,
                            color: activePalette.accentFg,
                          }
                        : undefined
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{opt.label}</span>
                    {active && <Check className="h-3.5 w-3.5 hidden sm:inline shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 px-1">
              <span>
                Modo atual:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {settings.mode === 'light'
                    ? 'Claro (Dia)'
                    : settings.mode === 'dark'
                      ? 'Escuro (Noite)'
                      : `Dispositivo (${previewDark ? 'Escuro agora' : 'Claro agora'})`}
                </strong>
              </span>
              <span>Você também pode alternar rapidamente pelo ícone ☀️/🌙 no topo do painel.</span>
            </div>
          </section>

          {/* BLOCO 2: PALETAS DE CORES (Estilo Personalizar Chrome — Círculos Tricolores) */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                  Paleta de Cores do Escritório
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Clique em qualquer círculo para aplicar imediatamente no menu lateral, botões, destaques e barras de rolagem.
                </p>
              </div>
              <span
                className="text-[11px] font-bold px-2.5 py-1 rounded-full border"
                style={{
                  backgroundColor: `${activePalette.accent}1a`,
                  borderColor: `${activePalette.accent}44`,
                  color: previewDark ? activePalette.accentLight : activePalette.accentDark,
                }}
              >
                {activePalette.name}
              </span>
            </div>

            {/* Grade de Círculos Tricolores Estilo Chrome */}
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
              {APP_PALETTES.map((pal) => {
                const isSelected = settings.paletteId === pal.id;
                return (
                  <button
                    key={pal.id}
                    type="button"
                    onClick={() => updateSettings({ paletteId: pal.id })}
                    title={`${pal.name} — ${pal.tagline}`}
                    className={`group relative flex flex-col items-center gap-2 p-3 rounded-2xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-slate-100/90 dark:bg-slate-900 shadow-sm'
                        : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                    }`}
                    style={
                      isSelected
                        ? {
                            borderColor: pal.accent,
                            boxShadow: `0 0 0 2px ${pal.accent}40`,
                          }
                        : undefined
                    }
                  >
                    {isSelected && (
                      <span
                        className="absolute top-2 right-2 h-5 w-5 rounded-full flex items-center justify-center shadow-xs"
                        style={{ backgroundColor: pal.accent, color: pal.accentFg }}
                      >
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    )}

                    {/* Círculo Tricolor (Topo claro | Esq. Sidebar | Dir. Destaque) */}
                    <div className="relative h-14 w-14 rounded-full overflow-hidden shadow-inner border border-black/10 dark:border-white/10 transition-transform group-hover:scale-105">
                      <div
                        className="absolute inset-x-0 top-0 h-1/2"
                        style={{ backgroundColor: pal.swatchTop }}
                      />
                      <div
                        className="absolute left-0 bottom-0 w-1/2 h-1/2"
                        style={{ backgroundColor: pal.swatchLeft }}
                      />
                      <div
                        className="absolute right-0 bottom-0 w-1/2 h-1/2"
                        style={{ backgroundColor: pal.swatchRight }}
                      />
                    </div>

                    <div className="text-center min-w-0 w-full">
                      <span className="block text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                        {pal.name}
                      </span>
                      <span className="block text-[9px] text-slate-400 truncate">
                        {pal.tagline}
                      </span>
                    </div>
                  </button>
                );
              })}

              {/* 13º Botão: Cor Personalizada (Conta-gotas estilo Chrome) */}
              <button
                type="button"
                onClick={() => updateSettings({ paletteId: 'custom' })}
                title="Criar paleta personalizada com a cor exata do seu escritório"
                className={`group relative flex flex-col items-center gap-2 p-3 rounded-2xl border transition-all cursor-pointer ${
                  settings.paletteId === 'custom'
                    ? 'bg-slate-100/90 dark:bg-slate-900 shadow-sm'
                    : 'bg-slate-50/70 dark:bg-slate-900/40 border-dashed border-slate-300 dark:border-slate-700 hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                }`}
                style={
                  settings.paletteId === 'custom'
                    ? {
                        borderColor: activePalette.accent,
                        boxShadow: `0 0 0 2px ${activePalette.accent}40`,
                      }
                    : undefined
                }
              >
                {settings.paletteId === 'custom' && (
                  <span
                    className="absolute top-2 right-2 h-5 w-5 rounded-full flex items-center justify-center shadow-xs"
                    style={{ backgroundColor: activePalette.accent, color: activePalette.accentFg }}
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}

                <div
                  className="h-14 w-14 rounded-full flex items-center justify-center border border-black/10 dark:border-white/15 transition-transform group-hover:scale-105"
                  style={{
                    backgroundColor:
                      settings.paletteId === 'custom'
                        ? activePalette.accent
                        : 'rgba(148, 163, 184, 0.22)',
                    color:
                      settings.paletteId === 'custom' ? activePalette.accentFg : undefined,
                  }}
                >
                  <Pipette className="h-5 w-5" />
                </div>

                <div className="text-center min-w-0 w-full">
                  <span className="block text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                    Personalizada
                  </span>
                  <span className="block text-[9px] text-slate-400 truncate">
                    Sua cor exata
                  </span>
                </div>
              </button>
            </div>

            {/* Painel de Cor Personalizada (quando 'custom' está selecionado) */}
            {settings.paletteId === 'custom' && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <Sparkles className="h-4 w-4 text-[#b8975a]" />
                  <span>Construtor de Paleta Exclusiva (White-Label)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold uppercase text-slate-500">
                      Cor Principal / Destaque (botões e ícones)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={settings.customAccent || '#2563eb'}
                        onChange={(e) =>
                          updateSettings({ paletteId: 'custom', customAccent: e.target.value })
                        }
                        className="h-10 w-12 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent"
                      />
                      <input
                        type="text"
                        value={(settings.customAccent || '#2563eb').toUpperCase()}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (/^#?[0-9a-fA-F]{0,6}$/.test(val)) {
                            updateSettings({
                              paletteId: 'custom',
                              customAccent: val.startsWith('#') ? val : `#${val}`,
                            });
                          }
                        }}
                        className="flex-1 px-3 py-2 text-xs font-mono font-bold rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold uppercase text-slate-500">
                      Fundo do Menu Lateral (Sidebar)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={settings.customSidebarBg || '#0f172a'}
                        onChange={(e) =>
                          updateSettings({ paletteId: 'custom', customSidebarBg: e.target.value })
                        }
                        className="h-10 w-12 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {CUSTOM_SIDEBAR_PRESETS.map((preset) => (
                          <button
                            key={preset.hex}
                            type="button"
                            onClick={() =>
                              updateSettings({ paletteId: 'custom', customSidebarBg: preset.hex })
                            }
                            title={preset.label}
                            className="h-7 w-7 rounded-full border-2 border-white dark:border-slate-700 shadow-xs cursor-pointer hover:scale-110 transition-transform"
                            style={{ backgroundColor: preset.hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* BLOCO 3: PERSONALIZAR BARRA LATERAL (MENU) */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PanelLeft className="h-4 w-4 text-[#b8975a]" />
                <div>
                  <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                    Aparência da Barra Lateral (Menu)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Escolha o acabamento da barra lateral, o estilo do botão ativo, o espaçamento ou uma cor exclusiva de fundo.
                  </p>
                </div>
              </div>
            </div>

            {/* 3.1 Estilo Visual da Barra Lateral */}
            <div className="space-y-2">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Acabamento &amp; Fundo do Menu
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {sidebarStyleOptions.map((opt) => {
                  const previewTokens = resolveSidebarTokens({
                    ...settings,
                    sidebarStyle: opt.id,
                    sidebarOverrideBg: '',
                  });
                  const selected = settings.sidebarStyle === opt.id && !settings.sidebarOverrideBg;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateSettings({ sidebarStyle: opt.id, sidebarOverrideBg: '' })}
                      className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer space-y-2 ${
                        selected
                          ? 'bg-slate-50 dark:bg-slate-900 shadow-xs'
                          : 'bg-white dark:bg-[#141414] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                      style={
                        selected
                          ? {
                              borderColor: activePalette.accent,
                              boxShadow: `0 0 0 2px ${activePalette.accent}35`,
                            }
                          : undefined
                      }
                    >
                      {/* Mini ilustração da sidebar */}
                      <div
                        className="h-12 rounded-lg p-1.5 flex flex-col justify-between border"
                        style={{
                          background: previewTokens.bgCss,
                          borderColor: previewTokens.borderColor,
                        }}
                      >
                        <div className="h-2 w-10 rounded-full opacity-70" style={{ backgroundColor: previewTokens.subtitleColor }} />
                        <div
                          className="h-3 w-full rounded px-1 flex items-center"
                          style={{
                            backgroundColor: previewTokens.activeBg,
                            borderLeft: `2px solid ${previewTokens.activeBorder}`,
                          }}
                        >
                          <span className="h-1 w-8 rounded-full" style={{ backgroundColor: previewTokens.activeText }} />
                        </div>
                      </div>
                      <div>
                        <span className="block text-[11px] font-bold text-slate-800 dark:text-slate-100 leading-tight">
                          {opt.label}
                        </span>
                        <span className="block text-[9px] text-slate-400 mt-0.5">{opt.desc}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3.2 Estilo do Item Selecionado + Densidade */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-2">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Estilo do Item Ativo
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {navStyleOptions.map((opt) => {
                    const active = settings.navItemStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateSettings({ navItemStyle: opt.id })}
                        className={`p-2 rounded-lg border text-center transition-all cursor-pointer ${
                          active
                            ? 'font-bold shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                        style={
                          active
                            ? {
                                backgroundColor: activePalette.accent,
                                color: activePalette.accentFg,
                                borderColor: activePalette.accent,
                              }
                            : undefined
                        }
                      >
                        <span className="block text-[10px] leading-tight">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Espaçamento &amp; Modo Mini
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {densityOptions.map((opt) => {
                    const active = settings.sidebarDensity === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateSettings({ sidebarDensity: opt.id })}
                        className={`flex-1 py-2 px-2.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                          active
                            ? 'shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                        style={
                          active
                            ? {
                                backgroundColor: activePalette.accent,
                                color: activePalette.accentFg,
                                borderColor: activePalette.accent,
                              }
                            : undefined
                        }
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={!!settings.sidebarCollapsed}
                    onChange={(e) => updateSettings({ sidebarCollapsed: e.target.checked })}
                    className="accent-[#b8975a] h-3.5 w-3.5 rounded"
                  />
                  <span>Barra recolhida (exibir só ícones para ampliar tabelas)</span>
                </label>
              </div>
            </div>

            {/* 3.3 Cor exclusiva de fundo da Barra Lateral (opcional) */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Cor de Fundo Própria da Barra Lateral (opcional)
                </span>
                {settings.sidebarOverrideBg && (
                  <button
                    type="button"
                    onClick={() => updateSettings({ sidebarOverrideBg: '' })}
                    className="text-[10px] font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                  >
                    Voltar à cor da paleta
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {CUSTOM_SIDEBAR_PRESETS.map((preset) => {
                  const isCurrent =
                    settings.sidebarOverrideBg?.toLowerCase() === preset.hex.toLowerCase();
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => updateSettings({ sidebarOverrideBg: preset.hex })}
                      title={preset.label}
                      className={`h-8 px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer transition-all ${
                        isCurrent
                          ? 'ring-2 ring-offset-1 dark:ring-offset-[#1a1a1a]'
                          : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
                      }`}
                      style={{
                        borderColor: isCurrent ? activePalette.accent : undefined,
                      }}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-black/15 shrink-0"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span className="text-slate-700 dark:text-slate-200">{preset.label}</span>
                    </button>
                  );
                })}

                <label
                  title="Escolher qualquer cor exata para a barra lateral"
                  className="h-8 px-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer hover:border-[#b8975a]"
                >
                  <Pipette className="h-3.5 w-3.5" />
                  <span>Outra cor</span>
                  <input
                    type="color"
                    value={settings.sidebarOverrideBg || activeSidebar.solidBg}
                    onChange={(e) => updateSettings({ sidebarOverrideBg: e.target.value })}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </section>
        </div>

        {/* COLUNA DIREITA: MINI-PREVIEW AO VIVO DO PAINEL */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                Pré-visualização em Tempo Real
              </h3>
              <span className="text-[10px] font-semibold text-slate-400">
                {previewDark ? 'Tema Escuro' : 'Tema Claro'} • {activePalette.name}
              </span>
            </div>

            {/* Simulação fiel de Sidebar + Área Principal */}
            <div
              className="rounded-xl overflow-hidden border border-slate-300/70 dark:border-slate-700 shadow-md flex h-[280px]"
              style={{
                backgroundColor: previewDark
                  ? activePalette.surfaceDark
                  : activePalette.surfaceLight,
              }}
            >
              {/* Mini Sidebar sincronizada com o estilo real */}
              <div
                className={`${settings.sidebarCollapsed ? 'w-16 items-center' : 'w-36'} p-3 flex flex-col justify-between shrink-0 border-r transition-all`}
                style={{
                  background: activeSidebar.bgCss,
                  borderColor: activeSidebar.borderColor,
                }}
              >
                <div className="space-y-3 w-full">
                  <div
                    className="h-9 rounded-lg border flex items-center justify-center text-[10px] font-serif font-bold tracking-wide"
                    style={{
                      borderColor: activeSidebar.borderColor,
                      color: activeSidebar.subtitleColor,
                      backgroundColor: activeSidebar.isLightSurface
                        ? 'rgba(15,23,42,0.03)'
                        : 'rgba(255,255,255,0.04)',
                    }}
                  >
                    {settings.sidebarCollapsed ? 'TS' : 'SEU ESCRITÓRIO'}
                  </div>

                  <div className={settings.sidebarDensity === 'compact' ? 'space-y-0.5' : 'space-y-1.5'}>
                    <div
                      className={`flex items-center ${settings.sidebarCollapsed ? 'justify-center' : 'gap-1.5'} px-2 py-1.5 rounded-md text-[10px] font-bold`}
                      style={{
                        backgroundColor: activeSidebar.activeBg,
                        color: activeSidebar.activeText,
                        borderLeft:
                          settings.navItemStyle === 'border-left'
                            ? `2px solid ${activeSidebar.activeBorder}`
                            : undefined,
                        border:
                          settings.navItemStyle === 'soft-outline'
                            ? `1px solid ${activeSidebar.activeBorder}`
                            : undefined,
                      }}
                    >
                      <Calendar className="h-3 w-3 shrink-0" />
                      {!settings.sidebarCollapsed && <span className="truncate">Prazos</span>}
                    </div>
                    <div
                      className={`flex items-center ${settings.sidebarCollapsed ? 'justify-center' : 'gap-1.5'} px-2 py-1.5 rounded-md text-[10px]`}
                      style={{ color: activeSidebar.mutedColor }}
                    >
                      <Scale className="h-3 w-3 shrink-0" />
                      {!settings.sidebarCollapsed && <span className="truncate">Processos</span>}
                    </div>
                    <div
                      className={`flex items-center ${settings.sidebarCollapsed ? 'justify-center' : 'gap-1.5'} px-2 py-1.5 rounded-md text-[10px]`}
                      style={{ color: activeSidebar.mutedColor }}
                    >
                      <FolderCheck className="h-3 w-3 shrink-0" />
                      {!settings.sidebarCollapsed && <span className="truncate">Pastas</span>}
                    </div>
                  </div>
                </div>

                <div
                  className={`flex items-center ${settings.sidebarCollapsed ? 'justify-center' : 'gap-1.5'} pt-2 border-t w-full`}
                  style={{ borderColor: activeSidebar.dividerColor }}
                >
                  <span
                    className="h-6 w-6 rounded-full flex items-center justify-center text-[9px] font-bold shrink-0"
                    style={{
                      backgroundColor: activePalette.accent,
                      color: activePalette.accentFg,
                    }}
                  >
                    AD
                  </span>
                  {!settings.sidebarCollapsed && (
                    <div className="min-w-0">
                      <span className="block text-[9px] font-bold truncate" style={{ color: activeSidebar.textColor }}>
                        Dr. Sócio
                      </span>
                      <span className="block text-[8px] truncate" style={{ color: activeSidebar.mutedColor }}>
                        OAB/SP
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Mini Área de Conteúdo */}
              <div className="flex-1 p-3.5 flex flex-col justify-between min-w-0">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span
                        className={`block text-xs font-serif font-bold ${
                          previewDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        Prazos &amp; Audiências
                      </span>
                      <span className="block text-[9px] text-slate-400">Agenda jurídica ativa</span>
                    </div>
                    <span
                      className="text-[9px] font-bold px-2.5 py-1 rounded-lg shadow-xs shrink-0"
                      style={{
                        backgroundColor: activePalette.accent,
                        color: activePalette.accentFg,
                      }}
                    >
                      + Novo Prazo
                    </span>
                  </div>

                  {/* Mini KPIs */}
                  <div className="grid grid-cols-2 gap-2">
                    <div
                      className={`p-2.5 rounded-lg border-t-2 border-x border-b ${
                        previewDark
                          ? 'bg-[#1a1a1a] border-slate-800'
                          : 'bg-white border-slate-200'
                      }`}
                      style={{ borderTopColor: activePalette.accent }}
                    >
                      <span className="block text-[8px] uppercase font-bold text-slate-400">
                        Vencem Hoje
                      </span>
                      <span
                        className="block text-base font-bold mt-0.5"
                        style={{
                          color: previewDark ? activePalette.accentLight : activePalette.accentDark,
                        }}
                      >
                        03
                      </span>
                    </div>
                    <div
                      className={`p-2.5 rounded-lg border ${
                        previewDark
                          ? 'bg-[#1a1a1a] border-slate-800'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <span className="block text-[8px] uppercase font-bold text-slate-400">
                        Cumpridos
                      </span>
                      <span className="block text-base font-bold text-emerald-500 mt-0.5">18</span>
                    </div>
                  </div>

                  {/* Mini Card */}
                  <div
                    className={`p-2.5 rounded-lg border space-y-1 ${
                      previewDark
                        ? 'bg-[#1a1a1a] border-slate-800'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-[8px] font-bold px-1.5 py-0.5 rounded"
                        style={{
                          backgroundColor: `${activePalette.accent}22`,
                          color: previewDark ? activePalette.accentLight : activePalette.accentDark,
                        }}
                      >
                        MANIFESTAÇÃO
                      </span>
                      <span className="text-[8px] font-mono text-slate-400 truncate">
                        1001063-79.2025.8.26.0127
                      </span>
                    </div>
                    <p
                      className={`text-[10px] font-bold truncate ${
                        previewDark ? 'text-slate-100' : 'text-slate-800'
                      }`}
                    >
                      AUTOR - RÉU - 1001063-79.2025.8.26.0127 - MANIFESTAÇÃO
                    </p>
                  </div>
                </div>

                {/* Amostra das 3 cores da paleta */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[9px] text-slate-400">
                  <span>Cores ativas:</span>
                  <div className="flex items-center gap-1.5 font-mono">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-black/15"
                        style={{ backgroundColor: activePalette.sidebarBg }}
                      />
                      {activePalette.sidebarBg}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-black/15"
                        style={{ backgroundColor: activePalette.accent }}
                      />
                      {activePalette.accent}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              <strong>Dica White-Label:</strong> cada escritório que adquirir a plataforma poderá escolher sua paleta aqui e subir sua própria logomarca na aba <strong>Perfil do Escritório</strong> — deixando o sistema 100% com a cara da banca em menos de 1 minuto.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
