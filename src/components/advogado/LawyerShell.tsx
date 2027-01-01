'use client';

import { useState, useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import {
  Calendar,
  Scale,
  Users,
  FileSignature,
  Kanban,
  ChevronRight,
  LogOut,
  Menu,
  X,
  Wallet,
  Mic,
  Calculator,
  TrendingUp,
  Clapperboard,
  Newspaper,
  Library,
  Settings,
  Sun,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
} from 'lucide-react';
import Logo from '@/components/Logo';
import { EmailSyncProvider } from '@/components/advogado/EmailSyncContext';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import {
  OFFICE_CONFIG_UPDATED_EVENT,
  loadOfficeConfig,
} from '@/lib/officeConfig';
import {
  APPEARANCE_UPDATED_EVENT,
  DEFAULT_APPEARANCE,
  loadAppearanceSettings,
  resolveEffectiveDark,
  saveAppearanceSettings,
  type AppearanceSettings,
} from '@/lib/appearanceTheme';
import type { OfficeSettings } from '@/lib/types';

interface NavItem {
  label: string;
  href: string;
  icon: typeof Calendar;
  match: (pathname: string, tab: string | null) => boolean;
  badge?: string;
}

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Operacional Jurídico',
    items: [
      {
        label: 'Prazos & Audiências',
        href: '/dashboard/advogado',
        icon: Calendar,
        match: (p, tab) => p === '/dashboard/advogado' && (!tab || tab === 'prazos'),
      },
      {
        label: 'Recorte Digital (OAB)',
        href: '/dashboard/advogado/publicacoes',
        icon: Newspaper,
        match: (p) => p.startsWith('/dashboard/advogado/publicacoes'),
        badge: 'DJEN',
      },
      {
        label: 'Processos Ativos',
        href: '/dashboard/advogado/processos',
        icon: Scale,
        match: (p, tab) =>
          p.startsWith('/dashboard/advogado/processos') ||
          (p === '/dashboard/advogado' && tab === 'processos'),
      },
      {
        label: 'Clientes & Pastas',
        href: '/dashboard/advogado/pastas',
        icon: Users,
        match: (p, tab) => p.startsWith('/dashboard/advogado/pastas') || (p === '/dashboard/advogado' && tab === 'clientes'),
      },
      {
        label: 'Contrato & Procuração',
        href: '/dashboard/advogado/documentos',
        icon: FileSignature,
        match: (p) => p.startsWith('/dashboard/advogado/documentos'),
      },
      {
        label: 'Assinador Jurídico',
        href: '/dashboard/advogado/assinador',
        icon: PenTool,
        match: (p) => p.startsWith('/dashboard/advogado/assinador'),
        badge: 'SIGN',
      },
      {
        label: 'Gerador de Petições',
        href: '/dashboard/advogado/ged',
        icon: Library,
        match: (p) => p.startsWith('/dashboard/advogado/ged'),
        badge: 'IA',
      },
      {
        label: 'Calculadora Jurídica',
        href: '/dashboard/advogado/calculadora',
        icon: Calculator,
        match: (p) => p.startsWith('/dashboard/advogado/calculadora'),
      },
    ],
  },
  {
    title: 'Comercial & Atendimento',
    items: [
      {
        label: 'CRM de Leads',
        href: '/dashboard/advogado/crm',
        icon: Kanban,
        match: (p) => p.startsWith('/dashboard/advogado/crm'),
      },
      {
        label: 'Ata de 1ª Consulta',
        href: '/dashboard/advogado/consulta',
        icon: Mic,
        match: (p) => p.startsWith('/dashboard/advogado/consulta'),
      },
    ],
  },
  {
    title: 'Financeiro & Marketing',
    items: [
      {
        label: 'Controle de Honorários',
        href: '/dashboard/advogado/honorarios',
        icon: Wallet,
        match: (p) => p.startsWith('/dashboard/advogado/honorarios'),
      },
      {
        label: 'Tráfego Pago',
        href: '/dashboard/advogado/trafego',
        icon: TrendingUp,
        match: (p) => p.startsWith('/dashboard/advogado/trafego'),
        badge: 'F3',
      },
      {
        label: 'Editor de Reels',
        href: '/dashboard/advogado/reels',
        icon: Clapperboard,
        match: (p) => p.startsWith('/dashboard/advogado/reels'),
        badge: 'F3',
      },
    ],
  },
  {
    title: 'Sistema',
    items: [
      {
        label: 'Configurações',
        href: '/dashboard/advogado/configuracoes',
        icon: Settings,
        match: (p) => p.startsWith('/dashboard/advogado/configuracoes'),
      },
    ],
  },
];

function getBreadcrumbTitle(pathname: string, tab: string | null): string {
  if (pathname.startsWith('/dashboard/advogado/processos')) return 'Processos Ativos e Acompanhamento';
  if (pathname.startsWith('/dashboard/advogado/crm')) return 'CRM de Leads & Funil Comercial';
  if (pathname.startsWith('/dashboard/advogado/documentos')) return 'Gerador de Contrato e Procuração';
  if (pathname.startsWith('/dashboard/advogado/assinador')) return 'Assinador Eletrônico Jurídico (MP 2.200-2)';
  if (pathname.startsWith('/dashboard/advogado/ged')) return 'Gerador de Petições & Acervo GED';
  if (pathname.startsWith('/dashboard/advogado/honorarios')) return 'Controle de Honorários & Despesas';
  if (pathname.startsWith('/dashboard/advogado/pastas')) return 'Clientes & Pastas — Visão 360º';
  if (pathname.startsWith('/dashboard/advogado/consulta')) return 'Ata da Primeira Consulta';
  if (pathname.startsWith('/dashboard/advogado/calculadora')) return 'Central de Calculadoras Jurídicas';
  if (pathname.startsWith('/dashboard/advogado/publicacoes')) return 'Recorte Digital OAB — Diário Oficial (DJEN CNJ)';
  if (pathname.startsWith('/dashboard/advogado/trafego')) return 'Painel de Tráfego Pago & ROI';
  if (pathname.startsWith('/dashboard/advogado/reels')) return 'Editor de Reels & Vídeos Curtos (9:16)';
  if (pathname.startsWith('/dashboard/advogado/configuracoes')) return 'Configurações — Perfil, Usuários & Planos';
  if (tab === 'processos') return 'Processos Ativos e Acompanhamento';
  if (tab === 'clientes') return 'Clientes Cadastrados no Portal';
  return 'Painel Operacional de Prazos & Audiências';
}

export default function LawyerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const currentTab = searchParams.get('tab');

  const [mobileOpen, setMobileOpen] = useState(false);
  const [lawyerName, setLawyerName] = useState('Dr. Advogado');
  const [lawyerEmail, setLawyerEmail] = useState('advogado@torressilvaadvocacia.com.br');
  const [lawyerAvatarUrl, setLawyerAvatarUrl] = useState('');
  const [officeLogoUrl, setOfficeLogoUrl] = useState('/logo-torres-silva.jpg');
  const [officeName, setOfficeName] = useState('Torres & Silva');
  const [appearance, setAppearance] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
  const [blockedAsClient, setBlockedAsClient] = useState(false);

  // Auto-recuperação quando um novo deploy na Vercel invalida chunks antigos em abas já abertas
  useEffect(() => {
    const RELOAD_KEY = 'ts_chunk_reload_ts';
    const maybeReloadOnStaleChunk = (msg: string) => {
      if (
        !/ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
          msg
        )
      ) {
        return;
      }
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || '0');
        if (Date.now() - last < 15_000) return;
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      } catch {
        // segue para reload
      }
      window.location.reload();
    };

    const onError = (e: ErrorEvent) => {
      maybeReloadOnStaleChunk(String(e.message || e.error?.message || ''));
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const reason = e.reason;
      const msg = typeof reason === 'string' ? reason : String(reason?.message || reason || '');
      maybeReloadOnStaleChunk(msg);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  useEffect(() => {
    const syncApp = () => setAppearance(loadAppearanceSettings());
    const timer = setTimeout(syncApp, 0);
    const onAppearanceUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<AppearanceSettings>).detail;
      if (detail) setAppearance(detail);
      else syncApp();
    };
    window.addEventListener(APPEARANCE_UPDATED_EVENT, onAppearanceUpdated);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(APPEARANCE_UPDATED_EVENT, onAppearanceUpdated);
    };
  }, []);

  const handleQuickToggleDark = () => {
    const currentIsDark = resolveEffectiveDark(appearance.mode);
    const next: AppearanceSettings = {
      ...appearance,
      mode: currentIsDark ? 'light' : 'dark',
    };
    setAppearance(next);
    saveAppearanceSettings(next);
  };

  const handleToggleCollapseSidebar = () => {
    const next: AppearanceSettings = {
      ...appearance,
      sidebarCollapsed: !appearance.sidebarCollapsed,
    };
    setAppearance(next);
    saveAppearanceSettings(next);
  };

  useEffect(() => {
    let active = true;
    loadOfficeConfig().then(({ config }) => {
      if (!active) return;
      if (config.logo_url) setOfficeLogoUrl(config.logo_url);
      if (config.office_name) setOfficeName(config.office_name);
    });

    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<OfficeSettings>).detail;
      if (detail?.logo_url) setOfficeLogoUrl(detail.logo_url);
      if (detail?.office_name) setOfficeName(detail.office_name);
    };
    window.addEventListener(OFFICE_CONFIG_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(OFFICE_CONFIG_UPDATED_EVENT, onUpdated);
    };
  }, []);

  useEffect(() => {
    const loadProfile = async () => {
      if (!isSupabaseConfigured) return;
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const metaAvatar = String(user.user_metadata?.avatar_url || '');
        if (metaAvatar) setLawyerAvatarUrl(metaAvatar);

        const { data: dbUser } = await supabase
          .from('users')
          .select('full_name, email, role')
          .eq('id', user.id)
          .maybeSingle();

        const resolvedRole = String(dbUser?.role || user.user_metadata?.role || 'lawyer');
        if (resolvedRole === 'client') {
          setBlockedAsClient(true);
          router.replace('/portal/cliente');
          return;
        }

        if (dbUser) {
          setLawyerName(dbUser.full_name || 'Dr. Advogado');
          setLawyerEmail(dbUser.email || user.email || '');
        } else {
          setLawyerName(user.user_metadata?.full_name || 'Dr. Advogado');
          setLawyerEmail(user.email || '');
        }
      } catch (err) {
        console.warn('Erro ao carregar perfil do advogado:', err);
      }
    };
    loadProfile();

    const onUserProfileUpdated = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ fullName?: string; email?: string; avatarUrl?: string }>
      ).detail;
      if (!detail) return;
      if (detail.fullName !== undefined) setLawyerName(detail.fullName || 'Dr. Advogado');
      if (detail.email !== undefined) setLawyerEmail(detail.email || '');
      if (detail.avatarUrl !== undefined) setLawyerAvatarUrl(detail.avatarUrl);
    };
    window.addEventListener('ts-user-profile-updated', onUserProfileUpdated);
    return () => {
      window.removeEventListener('ts-user-profile-updated', onUserProfileUpdated);
    };
  }, [router]);

  const handleSignOut = async () => {
    if (isSupabaseConfigured) {
      await supabase.auth.signOut().catch(() => {});
    }
    router.push('/');
  };

  const initials = lawyerName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();

  const isCompact = appearance.sidebarDensity === 'compact';

  const renderNavContent = (closeOnClick = false, collapsed = false) => (
    <>
      <div className={`${collapsed ? 'p-3' : 'p-4'} border-b ts-sidebar-divider`}>
        <div className={`flex ${collapsed ? 'flex-col items-center gap-2' : 'items-start justify-between gap-2'}`}>
          <Link
            href="/dashboard/advogado"
            onClick={() => closeOnClick && setMobileOpen(false)}
            className={`block ${collapsed ? '' : 'flex-1 min-w-0'} group`}
            title={officeName || 'Torres & Silva'}
          >
            {collapsed ? (
              <div className="h-11 w-11 rounded-xl overflow-hidden border border-[#b8975a]/35 shadow-md bg-[#141414] flex items-center justify-center">
                <img
                  src="/logo-ts-shield.png"
                  alt={officeName || 'Torres & Silva'}
                  className="h-9 w-9 object-contain"
                />
              </div>
            ) : (
              <>
                <div className="rounded-xl overflow-hidden border border-[#b8975a]/25 shadow-lg bg-[#141414] transition-all group-hover:border-[#b8975a]/50">
                  <img
                    src={officeLogoUrl || '/logo-torres-silva.jpg'}
                    alt={officeName || 'Torres & Silva — Advogados Associados'}
                    className="w-full h-auto block object-cover"
                  />
                </div>
                <span className="text-[9px] uppercase tracking-[0.22em] ts-sidebar-subtitle font-semibold block mt-2 text-center">
                  Painel do Advogado
                </span>
              </>
            )}
          </Link>

          {closeOnClick ? (
            <button
              onClick={() => setMobileOpen(false)}
              className="p-1.5 ts-sidebar-item rounded-lg cursor-pointer shrink-0"
              aria-label="Fechar menu"
            >
              <X className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleToggleCollapseSidebar}
              title={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral (modo compacto)'}
              className="p-1.5 ts-sidebar-item rounded-lg cursor-pointer shrink-0 transition-colors"
              aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          )}
        </div>
      </div>

      <nav
        className={`flex-1 ${
          collapsed ? 'p-2 space-y-3' : isCompact ? 'p-3 space-y-4' : 'p-4 space-y-6'
        } overflow-y-auto sidebar-scrollbar`}
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className={isCompact ? 'space-y-0.5' : 'space-y-1'}>
            {!collapsed && (
              <span
                className={`text-[10px] uppercase font-bold ts-sidebar-group tracking-wider px-3 block ${
                  isCompact ? 'mb-1' : 'mb-2'
                }`}
              >
                {group.title}
              </span>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = item.match(pathname, currentTab);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  onClick={() => closeOnClick && setMobileOpen(false)}
                  className={`w-full flex items-center ${
                    collapsed ? 'justify-center px-2 py-2.5' : isCompact ? 'justify-between gap-2 px-3 py-2 text-[13px]' : 'justify-between gap-2 px-3 py-2.5 text-sm'
                  } rounded-lg transition-all ${
                    isActive
                      ? 'ts-sidebar-active font-semibold border-l-2'
                      : 'ts-sidebar-item'
                  }`}
                >
                  <span className={`flex items-center ${collapsed ? '' : 'gap-3 min-w-0'}`}>
                    <Icon className="h-4 w-4 shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!collapsed && item.badge && (
                    <span
                      className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#b8975a]/15 border border-[#b8975a]/30 shrink-0"
                      style={{ color: isActive ? 'var(--ts-sb-active-text)' : 'var(--ts-sb-subtitle)' }}
                    >
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className={`${collapsed ? 'p-2.5' : 'p-4'} border-t ts-sidebar-divider`}>
        <Link
          href="/dashboard/advogado/configuracoes"
          onClick={() => closeOnClick && setMobileOpen(false)}
          title={`${lawyerName} — Clique para editar foto, perfil e senha`}
          className={`flex items-center ${collapsed ? 'justify-center mb-2' : 'gap-3 mb-3 px-2 py-1.5'} rounded-xl hover:bg-white/5 transition-colors group`}
        >
          {lawyerAvatarUrl ? (
            <img
              src={lawyerAvatarUrl}
              alt={lawyerName}
              className="h-9 w-9 rounded-full object-cover ring-2 ring-[#b8975a]/70 shrink-0 shadow-sm"
            />
          ) : (
            <div className="h-9 w-9 rounded-full bg-[#b8975a] text-[#111111] flex items-center justify-center font-bold uppercase shrink-0 text-xs">
              {initials || 'TS'}
            </div>
          )}
          {!collapsed && (
            <div className="min-w-0">
              <span className="text-xs font-semibold block truncate group-hover:underline" style={{ color: 'var(--ts-sb-text)' }}>
                {lawyerName}
              </span>
              <span className="text-[10px] block truncate" style={{ color: 'var(--ts-sb-muted)' }}>
                {lawyerEmail}
              </span>
            </div>
          )}
        </Link>
        <button
          onClick={handleSignOut}
          title="Sair do Painel"
          className={`w-full flex items-center justify-center gap-2 py-2 text-xs ts-sidebar-signout border rounded-lg transition-all cursor-pointer`}
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          {!collapsed && <span>Sair do Painel</span>}
        </button>
      </div>
    </>
  );

  const isCurrentlyDark = resolveEffectiveDark(appearance.mode);
  const isCollapsed = !!appearance.sidebarCollapsed;

  if (blockedAsClient) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#070c14] flex items-center justify-center text-sm text-slate-500">
        Redirecionando para a Área do Cliente...
      </div>
    );
  }

  return (
    <EmailSyncProvider>
    <div className="min-h-screen ts-app-canvas text-slate-800 dark:text-slate-100 font-sans flex transition-colors duration-200">
      {/* Sidebar Desktop */}
      <aside
        className={`no-print hidden lg:flex ${
          isCollapsed ? 'w-[76px]' : 'w-64'
        } ts-sidebar flex-col border-r shrink-0 sticky top-0 h-screen transition-all duration-200`}
      >
        {renderNavContent(false, isCollapsed)}
      </aside>

      {/* Drawer Mobile */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] ts-sidebar flex flex-col border-r h-full z-10">
            {renderNavContent(true, false)}
          </aside>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="no-print bg-white dark:bg-[#1a1a1a] border-b border-slate-200 dark:border-slate-800/80 px-4 sm:px-6 py-3.5 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 lg:hidden">
              <Logo className="h-8 w-8" showText={false} />
              <span className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                TORRES & SILVA
              </span>
            </div>

            <div className="hidden lg:flex items-center gap-2 text-slate-500 dark:text-slate-400 text-sm">
              <span>Escritório Central</span>
              <ChevronRight className="h-4 w-4" />
              <span className="text-slate-900 dark:text-white font-medium">
                {getBreadcrumbTitle(pathname, currentTab)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Atalho rápido: Modo Dia / Noite */}
            <button
              type="button"
              onClick={handleQuickToggleDark}
              title={isCurrentlyDark ? 'Mudar para Modo Claro (Dia)' : 'Mudar para Modo Escuro (Noite)'}
              className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-[#b8975a] transition-all cursor-pointer"
              aria-label="Alternar modo claro e escuro"
            >
              {isCurrentlyDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Atalho rápido: Paletas de Cores (Aparência) */}
            <Link
              href="/dashboard/advogado/configuracoes?tab=aparencia"
              title="Personalizar paleta de cores e aparência"
              className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-[#b8975a] transition-all"
              aria-label="Aparência e paleta de cores"
            >
              <Palette className="h-4 w-4" />
            </Link>

            <span
              className={`text-[10px] px-2.5 py-1 rounded-full font-semibold border ${
                isSupabaseConfigured
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400'
              }`}
            >
              {isSupabaseConfigured ? 'Supabase Ativo' : 'Modo Demo'}
            </span>
            <button
              onClick={handleSignOut}
              className="lg:hidden p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg transition-all cursor-pointer"
              aria-label="Sair"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Conteúdo da Rota */}
        <div className="flex-1 flex flex-col min-w-0">{children}</div>
      </div>
    </div>
    </EmailSyncProvider>
  );
}
