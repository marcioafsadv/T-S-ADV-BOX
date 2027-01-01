'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, User, Lock, ArrowRight } from 'lucide-react';
import Logo from '@/components/Logo';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';

export default function LoginPage() {
  const router = useRouter();
  const [role, setRole] = useState<'client' | 'lawyer'>('client');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [lgpdAccepted, setLgpdAccepted] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Por favor, preencha e-mail e senha.');
      return;
    }
    if (!lgpdAccepted) {
      setError('Você precisa aceitar os termos da LGPD para prosseguir.');
      return;
    }

    setLoading(true);
    setError('');

    if (isSupabaseConfigured) {
      try {
        const { data, error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });

        if (authError) {
          setError(
            /invalid login credentials/i.test(authError.message)
              ? 'E-mail ou senha incorretos. Confira suas credenciais ou fale com o escritório.'
              : authError.message
          );
          setLoading(false);
          return;
        }

        const authUser = data.user;
        let authoritativeRole = String(authUser?.user_metadata?.role || 'client');

        if (authUser?.id) {
          const { data: dbUser } = await supabase
            .from('users')
            .select('role')
            .eq('id', authUser.id)
            .maybeSingle();
          if (dbUser?.role) {
            authoritativeRole = String(dbUser.role);
          }
        }

        // Segurança: clientes sempre entram exclusivamente na Área do Cliente
        if (authoritativeRole === 'client') {
          router.push('/portal/cliente');
        } else {
          router.push(role === 'client' ? '/portal/cliente' : '/dashboard/advogado');
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setError('Erro de conexão: ' + msg);
        setLoading(false);
      }
    } else {
      setTimeout(() => {
        setLoading(false);
        router.push(role === 'lawyer' ? '/dashboard/advogado' : '/portal/cliente');
      }, 600);
    }
  };

  return (
    <div className="flex min-h-screen flex-col lg:flex-row bg-[#111111] text-slate-100 font-sans">
      {/* Brand & Presentation Side (Hidden on Mobile) */}
      <div className="hidden lg:flex lg:w-1/2 relative bg-[#0b111e] flex-col justify-between p-16 border-r border-[#b8975a]/20 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center opacity-40 pointer-events-none scale-100 transition-all duration-700"
          style={{ backgroundImage: "url('/office_background.jpg')" }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b111e] via-[#0f243c]/70 to-[#0b1623]/40 pointer-events-none" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-[#b8975a]/10 via-transparent to-transparent pointer-events-none" />

        <div />

        <div className="flex flex-col items-center justify-center space-y-8 z-10 w-full max-w-md mx-auto my-auto">
          <Logo showText={true} maxHeight="340px" />

          <div className="space-y-4 text-center">
            <h1 className="text-3xl font-serif font-semibold leading-tight text-white drop-shadow-md">
              Excelência jurídica com transparência digital absoluta.
            </h1>
            <p className="text-slate-300 text-xs leading-relaxed max-w-sm mx-auto drop-shadow-sm">
              Bem-vindo ao nosso portal integrado de gestão e atendimento. Aqui, nossos advogados gerenciam prazos fatais com precisão, e nossos clientes acompanham cada atualização em tempo real.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-center gap-2 text-slate-400 text-xs z-10 w-full">
          <ShieldCheck className="h-4.5 w-4.5 text-[#b8975a] shrink-0" />
          <span>Plataforma 100% adequada à Lei Geral de Proteção de Dados (LGPD).</span>
        </div>
      </div>

      {/* Login Card Side */}
      <div className="flex-1 flex flex-col justify-center items-center px-6 py-12 lg:px-24 bg-gradient-to-b from-[#111111] to-[#121824]">
        <div className="flex lg:hidden items-center justify-center mb-10">
          <Logo showText={true} maxHeight="120px" />
        </div>

        <div className="w-full max-w-md space-y-8">
          <div className="text-center lg:text-left space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-3xl font-serif font-bold text-white tracking-tight">
                Portal Integrado
              </h2>
              <span
                className={`self-center text-[10px] px-2 py-0.5 rounded-full font-semibold border ${
                  isSupabaseConfigured
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : 'bg-yellow-500/10 border-yellow-500/30 text-yellow-500'
                }`}
              >
                {isSupabaseConfigured ? 'Ambiente Seguro' : 'Modo Local'}
              </span>
            </div>
            <p className="text-sm text-slate-400">
              Escolha seu perfil e insira suas credenciais de acesso.
            </p>
          </div>

          {/* Role Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-900/60 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setRole('client');
                setError('');
              }}
              className={`py-3 rounded-lg text-sm font-medium transition-all cursor-pointer ${
                role === 'client'
                  ? 'bg-[#b8975a] text-[#111111] shadow-lg font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Área do Cliente
            </button>
            <button
              type="button"
              onClick={() => {
                setRole('lawyer');
                setError('');
              }}
              className={`py-3 rounded-lg text-sm font-medium transition-all cursor-pointer ${
                role === 'lawyer'
                  ? 'bg-[#b8975a] text-[#111111] shadow-lg font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Painel do Advogado
            </button>
          </div>

          <form onSubmit={handleLogin} className="space-y-6">
            {error && (
              <div className="bg-red-500/10 border border-red-500/35 text-red-200 rounded-lg p-3 text-sm">
                {error}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">E-mail</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500">
                    <User className="h-5 w-5" />
                  </span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="email@exemplo.com"
                    className="w-full pl-10 pr-4 py-3 rounded-lg bg-slate-900/80 border border-slate-800 focus:border-[#b8975a] focus:ring-1 focus:ring-[#b8975a] text-white placeholder-slate-500 outline-none transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">Senha</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-500">
                    <Lock className="h-5 w-5" />
                  </span>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Sua senha"
                    className="w-full pl-10 pr-4 py-3 rounded-lg bg-slate-900/80 border border-slate-800 focus:border-[#b8975a] focus:ring-1 focus:ring-[#b8975a] text-white placeholder-slate-500 outline-none transition-all"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-start">
              <div className="flex items-center h-5">
                <input
                  id="lgpd"
                  type="checkbox"
                  checked={lgpdAccepted}
                  onChange={(e) => setLgpdAccepted(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-800 text-[#b8975a] focus:ring-offset-slate-900 focus:ring-[#b8975a] bg-slate-900"
                />
              </div>
              <label htmlFor="lgpd" className="ml-3 text-xs text-slate-400 leading-normal">
                Estou ciente e aceito que meus dados sejam tratados em total conformidade com a{' '}
                <span className="text-white font-medium">LGPD</span> para fins de acompanhamento processual.
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-3.5 bg-gradient-to-r from-[#b8975a] to-[#e2c690] hover:from-[#e2c690] hover:to-[#b8975a] text-[#111111] font-bold rounded-lg shadow-lg shadow-[#b8975a]/10 hover:shadow-[#b8975a]/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span>{loading ? 'Autenticando...' : 'Acessar o Painel'}</span>
              {!loading && <ArrowRight className="h-4 w-4" />}
            </button>

            <p className="text-center text-xs text-slate-500 leading-relaxed pt-1">
              Acesso exclusivo liberado pelo escritório{' '}
              <span className="text-slate-300 font-medium">Torres &amp; Silva Advogados</span>.
              <br />
              Precisa de acesso ou esqueceu sua senha? Solicite à nossa equipe pelo WhatsApp.
            </p>
          </form>

          <div className="lg:hidden flex items-center justify-center gap-2 text-slate-500 text-[11px] pt-6 border-t border-slate-900">
            <ShieldCheck className="h-4 w-4 text-[#b8975a]" />
            <span>Plataforma adequada à LGPD.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
