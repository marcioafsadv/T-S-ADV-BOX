export type ThemeMode = 'light' | 'dark' | 'system';
export type SidebarStyle = 'palette-dark' | 'brand-gradient' | 'light-clean' | 'glass-executive';
export type NavItemStyle = 'border-left' | 'filled-pill' | 'soft-outline';
export type SidebarDensity = 'comfortable' | 'compact';

export interface PaletteDefinition {
  id: string;
  name: string;
  tagline: string;
  accent: string;
  accentLight: string;
  accentDark: string;
  accentFg: '#111111' | '#ffffff';
  sidebarBg: string;
  sidebarActiveBg: string;
  surfaceLight: string;
  surfaceDark: string;
  // Cores do círculo tricolor (estilo Chrome)
  swatchTop: string;
  swatchLeft: string;
  swatchRight: string;
}

export interface AppearanceSettings {
  mode: ThemeMode;
  paletteId: string;
  customAccent?: string;
  customSidebarBg?: string;
  // Personalização dedicada da Barra Lateral
  sidebarStyle: SidebarStyle;
  navItemStyle: NavItemStyle;
  sidebarDensity: SidebarDensity;
  sidebarCollapsed: boolean;
  sidebarOverrideBg?: string;
}

export interface ResolvedSidebarTokens {
  bgCss: string;
  solidBg: string;
  isLightSurface: boolean;
  textColor: string;
  mutedColor: string;
  groupColor: string;
  borderColor: string;
  dividerColor: string;
  hoverBg: string;
  subtitleColor: string;
  activeBg: string;
  activeText: string;
  activeBorder: string;
}

export const APPEARANCE_STORAGE_KEY = 'ts_advbox_appearance_v1';
export const APPEARANCE_UPDATED_EVENT = 'ts:appearance-updated';

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  mode: 'light',
  paletteId: 'obsidian-gold',
  customAccent: '#2563eb',
  customSidebarBg: '#0f172a',
  sidebarStyle: 'palette-dark',
  navItemStyle: 'border-left',
  sidebarDensity: 'comfortable',
  sidebarCollapsed: false,
  sidebarOverrideBg: '',
};

export const APP_PALETTES: PaletteDefinition[] = [
  {
    id: 'obsidian-gold',
    name: 'Obsidian & Ouro',
    tagline: 'Padrão Torres & Silva',
    accent: '#b8975a',
    accentLight: '#e2c690',
    accentDark: '#8c6b39',
    accentFg: '#111111',
    sidebarBg: '#111111',
    sidebarActiveBg: 'rgba(30, 41, 59, 0.72)',
    surfaceLight: '#dce2ea',
    surfaceDark: '#050911',
    swatchTop: '#f5ebd6',
    swatchLeft: '#141414',
    swatchRight: '#b8975a',
  },
  {
    id: 'navy-sapphire',
    name: 'Marinho & Safira',
    tagline: 'Clássico Jurídico',
    accent: '#2563eb',
    accentLight: '#60a5fa',
    accentDark: '#1d4ed8',
    accentFg: '#ffffff',
    sidebarBg: '#0f172a',
    sidebarActiveBg: 'rgba(37, 99, 235, 0.22)',
    surfaceLight: '#d7e0ef',
    surfaceDark: '#050a14',
    swatchTop: '#dbeafe',
    swatchLeft: '#0f172a',
    swatchRight: '#2563eb',
  },
  {
    id: 'petrol-sky',
    name: 'Petróleo & Celeste',
    tagline: 'Corporativo Moderno',
    accent: '#0284c7',
    accentLight: '#38bdf8',
    accentDark: '#0369a1',
    accentFg: '#ffffff',
    sidebarBg: '#0b1d28',
    sidebarActiveBg: 'rgba(2, 132, 199, 0.22)',
    surfaceLight: '#d5e4ee',
    surfaceDark: '#040d13',
    swatchTop: '#d7f0fb',
    swatchLeft: '#0b1d28',
    swatchRight: '#0284c7',
  },
  {
    id: 'emerald-graphite',
    name: 'Esmeralda & Grafite',
    tagline: 'Sóbrio & Contemporâneo',
    accent: '#059669',
    accentLight: '#34d399',
    accentDark: '#047857',
    accentFg: '#ffffff',
    sidebarBg: '#0a1c17',
    sidebarActiveBg: 'rgba(5, 150, 105, 0.22)',
    surfaceLight: '#d6e6df',
    surfaceDark: '#040d0b',
    swatchTop: '#d1fae5',
    swatchLeft: '#0a1c17',
    swatchRight: '#059669',
  },
  {
    id: 'teal-mint',
    name: 'Turquesa & Menta',
    tagline: 'Fresco & Digital',
    accent: '#0d9488',
    accentLight: '#2dd4bf',
    accentDark: '#0f766e',
    accentFg: '#ffffff',
    sidebarBg: '#091e1e',
    sidebarActiveBg: 'rgba(13, 148, 136, 0.24)',
    surfaceLight: '#d3e5e3',
    surfaceDark: '#040e0e',
    swatchTop: '#ccfbf1',
    swatchLeft: '#091e1e',
    swatchRight: '#0d9488',
  },
  {
    id: 'forest-olive',
    name: 'Floresta & Oliva',
    tagline: 'Boutique Jurídica',
    accent: '#4d7c0f',
    accentLight: '#a3e635',
    accentDark: '#3f6212',
    accentFg: '#ffffff',
    sidebarBg: '#111d11',
    sidebarActiveBg: 'rgba(77, 124, 15, 0.24)',
    surfaceLight: '#dce5d4',
    surfaceDark: '#070d07',
    swatchTop: '#e4f5cc',
    swatchLeft: '#111d11',
    swatchRight: '#4d7c0f',
  },
  {
    id: 'burgundy-ruby',
    name: 'Bordô & Rubi',
    tagline: 'Tradicional Direito',
    accent: '#9f1239',
    accentLight: '#fb7185',
    accentDark: '#881337',
    accentFg: '#ffffff',
    sidebarBg: '#1d0d13',
    sidebarActiveBg: 'rgba(159, 18, 57, 0.26)',
    surfaceLight: '#e8dae0',
    surfaceDark: '#0d0609',
    swatchTop: '#ffe0e6',
    swatchLeft: '#1d0d13',
    swatchRight: '#9f1239',
  },
  {
    id: 'wine-rose',
    name: 'Vinho & Rosé',
    tagline: 'Elegante & Sofisticado',
    accent: '#be185d',
    accentLight: '#f472b6',
    accentDark: '#9d174d',
    accentFg: '#ffffff',
    sidebarBg: '#200f1a',
    sidebarActiveBg: 'rgba(190, 24, 93, 0.24)',
    surfaceLight: '#e9dae4',
    surfaceDark: '#0e070c',
    swatchTop: '#fce0ee',
    swatchLeft: '#200f1a',
    swatchRight: '#be185d',
  },
  {
    id: 'royal-purple',
    name: 'Roxo Imperial & Lavanda',
    tagline: 'Inovação LegalTech',
    accent: '#7c3aed',
    accentLight: '#a78bfa',
    accentDark: '#6d28d9',
    accentFg: '#ffffff',
    sidebarBg: '#161026',
    sidebarActiveBg: 'rgba(124, 58, 237, 0.25)',
    surfaceLight: '#dfd9ec',
    surfaceDark: '#090611',
    swatchTop: '#ede5ff',
    swatchLeft: '#161026',
    swatchRight: '#7c3aed',
  },
  {
    id: 'indigo-steel',
    name: 'Índigo & Aço',
    tagline: 'Executivo Premium',
    accent: '#4f46e5',
    accentLight: '#818cf8',
    accentDark: '#4338ca',
    accentFg: '#ffffff',
    sidebarBg: '#12152a',
    sidebarActiveBg: 'rgba(79, 70, 229, 0.24)',
    surfaceLight: '#d9deef',
    surfaceDark: '#060812',
    swatchTop: '#e0e4ff',
    swatchLeft: '#12152a',
    swatchRight: '#4f46e5',
  },
  {
    id: 'copper-espresso',
    name: 'Cobre & Café',
    tagline: 'Luxo Contemporâneo',
    accent: '#c26a2d',
    accentLight: '#f5a86b',
    accentDark: '#9a4d1a',
    accentFg: '#ffffff',
    sidebarBg: '#1b1410',
    sidebarActiveBg: 'rgba(194, 106, 45, 0.24)',
    surfaceLight: '#e6dcd4',
    surfaceDark: '#0c0907',
    swatchTop: '#fbe6d4',
    swatchLeft: '#1b1410',
    swatchRight: '#c26a2d',
  },
  {
    id: 'graphite-silver',
    name: 'Grafite & Prata',
    tagline: 'Minimalista Monocromático',
    accent: '#475569',
    accentLight: '#94a3b8',
    accentDark: '#334155',
    accentFg: '#ffffff',
    sidebarBg: '#14161a',
    sidebarActiveBg: 'rgba(148, 163, 184, 0.18)',
    surfaceLight: '#dce0e7',
    surfaceDark: '#08090c',
    swatchTop: '#e2e8f0',
    swatchLeft: '#14161a',
    swatchRight: '#64748b',
  },
];

export const CUSTOM_SIDEBAR_PRESETS = [
  { label: 'Obsidian', hex: '#111111' },
  { label: 'Marinho', hex: '#0f172a' },
  { label: 'Grafite', hex: '#18181b' },
  { label: 'Floresta', hex: '#0a1c17' },
  { label: 'Vinho', hex: '#1d0d13' },
  { label: 'Noite', hex: '#161026' },
  { label: 'Branco Clean', hex: '#ffffff' },
  { label: 'Gelo', hex: '#f1f5f9' },
  { label: 'Areia', hex: '#f7f3eb' },
];

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function normalizeHex(hex: string, fallback = '#2563eb'): string {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toLowerCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`.toLowerCase();
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex).slice(1);
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  );
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(r1 + (r2 - r1) * w, g1 + (g2 - g1) * w, b1 + (b2 - b1) * w);
}

function getLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function getContrastFg(hex: string): '#111111' | '#ffffff' {
  return getLuminance(hex) > 0.62 ? '#111111' : '#ffffff';
}

export function resolvePalette(settings: AppearanceSettings): PaletteDefinition {
  if (settings.paletteId === 'custom') {
    const accent = normalizeHex(settings.customAccent || '#2563eb', '#2563eb');
    const sidebarBg = normalizeHex(settings.customSidebarBg || '#0f172a', '#0f172a');
    const accentLight = mixHex(accent, '#ffffff', 0.34);
    const accentDark = mixHex(accent, '#000000', 0.24);
    const [r, g, b] = hexToRgb(accent);
    return {
      id: 'custom',
      name: 'Cor Personalizada',
      tagline: `Destaque ${accent.toUpperCase()}`,
      accent,
      accentLight,
      accentDark,
      accentFg: getContrastFg(accent),
      sidebarBg,
      sidebarActiveBg: `rgba(${r}, ${g}, ${b}, 0.22)`,
      surfaceLight: mixHex('#dde3ea', accent, 0.12),
      surfaceDark: mixHex('#05080f', sidebarBg, 0.32),
      swatchTop: mixHex('#ffffff', accent, 0.18),
      swatchLeft: sidebarBg,
      swatchRight: accent,
    };
  }

  return APP_PALETTES.find((p) => p.id === settings.paletteId) || APP_PALETTES[0];
}

export function resolveSidebarTokens(settings: AppearanceSettings): ResolvedSidebarTokens {
  const palette = resolvePalette(settings);
  const style = settings.sidebarStyle || 'palette-dark';
  const navStyle = settings.navItemStyle || 'border-left';
  const overrideHex =
    settings.sidebarOverrideBg && /^#[0-9a-fA-F]{3,6}$/.test(settings.sidebarOverrideBg.trim())
      ? normalizeHex(settings.sidebarOverrideBg)
      : '';

  let solidBg = overrideHex || palette.sidebarBg;
  let bgCss = solidBg;

  if (!overrideHex) {
    if (style === 'light-clean') {
      solidBg = mixHex('#ffffff', palette.accent, 0.035);
      bgCss = solidBg;
    } else if (style === 'brand-gradient') {
      const top = mixHex(palette.sidebarBg, palette.accent, 0.38);
      const bottom = mixHex(palette.sidebarBg, '#000000', 0.12);
      solidBg = top;
      bgCss = `linear-gradient(180deg, ${top} 0%, ${palette.sidebarBg} 52%, ${bottom} 100%)`;
    } else if (style === 'glass-executive') {
      const topGlow = mixHex(palette.sidebarBg, palette.accent, 0.22);
      const mid = mixHex(palette.sidebarBg, '#1e293b', 0.28);
      solidBg = palette.sidebarBg;
      bgCss = `radial-gradient(120% 45% at 50% 0%, ${topGlow} 0%, ${mid} 48%, ${palette.sidebarBg} 100%)`;
    }
  } else if (style === 'brand-gradient') {
    const bottom = mixHex(overrideHex, '#000000', 0.16);
    bgCss = `linear-gradient(180deg, ${overrideHex} 0%, ${bottom} 100%)`;
  }

  const isLightSurface = getLuminance(solidBg) > 0.6;
  const [ar, ag, ab] = hexToRgb(palette.accent);

  const textColor = isLightSurface ? '#1e293b' : '#cbd5e1';
  const mutedColor = isLightSurface ? '#64748b' : '#94a3b8';
  const groupColor = isLightSurface ? '#64748b' : '#64748b';
  const borderColor = isLightSurface
    ? `rgba(${ar}, ${ag}, ${ab}, 0.25)`
    : `rgba(${ar}, ${ag}, ${ab}, 0.28)`;
  const dividerColor = isLightSurface ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.08)';
  const hoverBg = isLightSurface ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.06)';
  const subtitleColor = isLightSurface ? palette.accentDark : palette.accentLight;

  let activeBg: string;
  let activeText: string;
  let activeBorder: string;

  if (navStyle === 'filled-pill') {
    activeBg = palette.accent;
    activeText = palette.accentFg;
    activeBorder = palette.accent;
  } else if (navStyle === 'soft-outline') {
    activeBg = isLightSurface
      ? `rgba(${ar}, ${ag}, ${ab}, 0.10)`
      : `rgba(${ar}, ${ag}, ${ab}, 0.15)`;
    activeText = isLightSurface ? palette.accentDark : palette.accentLight;
    activeBorder = `rgba(${ar}, ${ag}, ${ab}, 0.55)`;
  } else {
    // border-left (clássico)
    activeBg = isLightSurface ? `rgba(${ar}, ${ag}, ${ab}, 0.12)` : palette.sidebarActiveBg;
    activeText = isLightSurface ? palette.accentDark : palette.accentLight;
    activeBorder = palette.accent;
  }

  return {
    bgCss,
    solidBg,
    isLightSurface,
    textColor,
    mutedColor,
    groupColor,
    borderColor,
    dividerColor,
    hoverBg,
    subtitleColor,
    activeBg,
    activeText,
    activeBorder,
  };
}

export function loadAppearanceSettings(): AppearanceSettings {
  if (typeof window === 'undefined') return DEFAULT_APPEARANCE;
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    const mode: ThemeMode =
      parsed.mode === 'light' || parsed.mode === 'dark' || parsed.mode === 'system'
        ? parsed.mode
        : 'light';
    const sidebarStyle: SidebarStyle =
      parsed.sidebarStyle === 'palette-dark' ||
      parsed.sidebarStyle === 'brand-gradient' ||
      parsed.sidebarStyle === 'light-clean' ||
      parsed.sidebarStyle === 'glass-executive'
        ? parsed.sidebarStyle
        : 'palette-dark';
    const navItemStyle: NavItemStyle =
      parsed.navItemStyle === 'border-left' ||
      parsed.navItemStyle === 'filled-pill' ||
      parsed.navItemStyle === 'soft-outline'
        ? parsed.navItemStyle
        : 'border-left';
    const sidebarDensity: SidebarDensity =
      parsed.sidebarDensity === 'compact' ? 'compact' : 'comfortable';

    return {
      mode,
      paletteId:
        typeof parsed.paletteId === 'string' && parsed.paletteId ? parsed.paletteId : 'obsidian-gold',
      customAccent: parsed.customAccent || DEFAULT_APPEARANCE.customAccent,
      customSidebarBg: parsed.customSidebarBg || DEFAULT_APPEARANCE.customSidebarBg,
      sidebarStyle,
      navItemStyle,
      sidebarDensity,
      sidebarCollapsed: !!parsed.sidebarCollapsed,
      sidebarOverrideBg: typeof parsed.sidebarOverrideBg === 'string' ? parsed.sidebarOverrideBg : '',
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function resolveEffectiveDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export function applyAppearanceToDocument(settings: AppearanceSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const palette = resolvePalette(settings);
  const sb = resolveSidebarTokens(settings);
  const isDark = resolveEffectiveDark(settings.mode);

  root.classList.toggle('dark', isDark);
  root.style.colorScheme = isDark ? 'dark' : 'light';
  root.setAttribute('data-palette', palette.id);
  root.setAttribute('data-theme-mode', settings.mode);
  root.setAttribute('data-sidebar-style', settings.sidebarStyle || 'palette-dark');
  root.setAttribute('data-nav-style', settings.navItemStyle || 'border-left');

  root.style.setProperty('--ts-accent', palette.accent);
  root.style.setProperty('--ts-accent-light', palette.accentLight);
  root.style.setProperty('--ts-accent-dark', palette.accentDark);
  root.style.setProperty('--ts-accent-fg', palette.accentFg);
  root.style.setProperty('--ts-sidebar-bg', sb.solidBg);
  root.style.setProperty('--ts-sidebar-active-bg', sb.activeBg);
  root.style.setProperty('--ts-surface-light', palette.surfaceLight);
  root.style.setProperty('--ts-surface-dark', palette.surfaceDark);

  // Tokens dedicados da Barra Lateral
  root.style.setProperty('--ts-sb-bg', sb.bgCss);
  root.style.setProperty('--ts-sb-solid', sb.solidBg);
  root.style.setProperty('--ts-sb-text', sb.textColor);
  root.style.setProperty('--ts-sb-muted', sb.mutedColor);
  root.style.setProperty('--ts-sb-group', sb.groupColor);
  root.style.setProperty('--ts-sb-border', sb.borderColor);
  root.style.setProperty('--ts-sb-divider', sb.dividerColor);
  root.style.setProperty('--ts-sb-hover', sb.hoverBg);
  root.style.setProperty('--ts-sb-subtitle', sb.subtitleColor);
  root.style.setProperty('--ts-sb-active-bg', sb.activeBg);
  root.style.setProperty('--ts-sb-active-text', sb.activeText);
  root.style.setProperty('--ts-sb-active-border', sb.activeBorder);
}

export function saveAppearanceSettings(settings: AppearanceSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignora
  }
  applyAppearanceToDocument(settings);
  window.dispatchEvent(new CustomEvent<AppearanceSettings>(APPEARANCE_UPDATED_EVENT, { detail: settings }));
}

/**
 * Script mínimo síncrono para evitar flash de tema claro/escuro ou paleta antes da hidratação do React.
 */
export const APPEARANCE_ANTI_FLASH_SCRIPT = `
(function(){
  try {
    var raw = localStorage.getItem('${APPEARANCE_STORAGE_KEY}');
    if (!raw) return;
    var s = JSON.parse(raw);
    var mode = s && s.mode ? s.mode : 'light';
    var isDark = mode === 'dark' || (mode === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var root = document.documentElement;
    root.classList.toggle('dark', !!isDark);
    root.style.colorScheme = isDark ? 'dark' : 'light';
    if (s && s.paletteId) root.setAttribute('data-palette', s.paletteId);
    if (s && s.sidebarStyle) root.setAttribute('data-sidebar-style', s.sidebarStyle);
    if (s && s.navItemStyle) root.setAttribute('data-nav-style', s.navItemStyle);
  } catch (e) {}
})();
`;
