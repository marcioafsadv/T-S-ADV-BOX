'use client';

import { useState, useEffect } from 'react';
import {
  KeyRound,
  X,
  Check,
  Copy,
  MessageCircle,
  ShieldCheck,
  ShieldOff,
  Loader2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { formatWhatsAppUrl } from '@/lib/businessDays';

interface ClientPortalAccessModalProps {
  clientId?: string | null;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  cpfCnpj?: string;
  clientType?: 'individual' | 'corporate';
  onClose: () => void;
}

function generateFriendlyPassword(): string {
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `Torres@${digits}`;
}

export default function ClientPortalAccessModal({
  clientId,
  clientName,
  clientEmail = '',
  clientPhone = '',
  cpfCnpj = '',
  clientType = 'individual',
  onClose,
}: ClientPortalAccessModalProps) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [hasAccess, setHasAccess] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [lastSignInAt, setLastSignInAt] = useState<string | null>(null);

  const [email, setEmail] = useState(() =>
    clientEmail && !/@cliente\.torressilva\.local$/i.test(clientEmail) ? clientEmail : ''
  );
  const [password, setPassword] = useState(() => generateFriendlyPassword());
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedCredentials, setSavedCredentials] = useState<{
    email: string;
    password: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadStatus = async () => {
      try {
        const { data: sessionRes } = await supabase.auth.getSession();
        const token = sessionRes.session?.access_token;
        if (!token || cancelled) return;

        const qs = new URLSearchParams();
        if (clientEmail) qs.set('email', clientEmail);
        if (clientId) qs.set('clientId', clientId);

        const res = await fetch(`/api/admin/client-access?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!cancelled && res.ok && data.success) {
          setHasAccess(Boolean(data.hasAccess));
          setIsActive(Boolean(data.active));
          setLastSignInAt(data.lastSignInAt || null);
          if (data.email && !data.isPlaceholderEmail) {
            setEmail((prev) => prev || data.email);
          }
        }
      } catch {
        // ignora erro de consulta inicial
      } finally {
        if (!cancelled) setLoadingStatus(false);
      }
    };

    void loadStatus();
    return () => {
      cancelled = true;
    };
  }, [clientEmail, clientId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const portalUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://t-s-adv-box.vercel.app';

  const handleSaveAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Informe um e-mail válido do cliente.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('A senha deve ter no mínimo 6 caracteres.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const { data: sessionRes } = await supabase.auth.getSession();
      const token = sessionRes.session?.access_token;
      if (!token) throw new Error('Sessão expirada. Faça login novamente.');

      const res = await fetch('/api/admin/client-access', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clientId: clientId || undefined,
          name: clientName,
          email: cleanEmail,
          phone: clientPhone,
          cpfCnpj,
          clientType,
          password,
          action: 'create_or_reset',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao liberar acesso do cliente.');

      setHasAccess(true);
      setIsActive(true);
      setSavedCredentials({ email: cleanEmail, password });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async () => {
    setToggling(true);
    setErrorMsg('');
    try {
      const { data: sessionRes } = await supabase.auth.getSession();
      const token = sessionRes.session?.access_token;
      if (!token) throw new Error('Sessão expirada.');

      const res = await fetch('/api/admin/client-access', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clientId: clientId || undefined,
          email: email.trim().toLowerCase() || clientEmail,
          action: 'toggle_active',
          active: !isActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao alterar status do acesso.');
      setIsActive(Boolean(data.active));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setToggling(false);
    }
  };

  const firstName = (clientName || 'Cliente').split(' ')[0];
  const inviteMessage = savedCredentials
    ? [
        `Olá, ${firstName}! Tudo bem?`,
        `Seu acesso exclusivo à *Área do Cliente — Torres & Silva Advogados* já está liberado!`,
        ``,
        `Por lá você pode acompanhar seus processos em tempo real, acessar documentos e Notas Fiscais da sua pasta e consultar suas parcelas.`,
        ``,
        `🔗 *Link de acesso:* ${portalUrl}`,
        `👤 *Perfil:* Área do Cliente`,
        `📧 *E-mail:* ${savedCredentials.email}`,
        `🔑 *Senha:* ${savedCredentials.password}`,
        ``,
        `Qualquer dúvida, nossa equipe está à disposição!`,
      ].join('\n')
    : '';

  const waInviteUrl = savedCredentials
    ? formatWhatsAppUrl(clientPhone, inviteMessage)
    : null;

  const copyText = (key: string, val: string) => {
    navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-md transition-all duration-300">
      <div className="absolute inset-0 cursor-default" onClick={onClose} />

      <div className="relative w-full max-w-lg max-h-[92vh] bg-white dark:bg-[#13161e] rounded-3xl shadow-[0_30px_90px_-15px_rgba(15,23,42,0.6)] border border-slate-200/80 dark:border-[#b8975a]/25 flex flex-col overflow-hidden z-10">
        {/* Header Executivo */}
        <div className="relative px-6 py-5 bg-gradient-to-r from-[#0b1120] via-[#131d33] to-[#1a2640] text-white border-b border-[#b8975a]/30 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] uppercase font-extrabold text-[#e2c690] tracking-[0.14em]">
                  <KeyRound className="h-3.5 w-3.5 text-[#b8975a]" />
                  Acesso à Área do Cliente
                </span>
                {!loadingStatus && hasAccess && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      isActive
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                        : 'bg-red-500/15 text-red-300 border-red-400/30'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isActive ? 'bg-emerald-400' : 'bg-red-400'
                      }`}
                    />
                    {isActive ? 'Acesso Ativo' : 'Bloqueado'}
                  </span>
                )}
              </div>
              <h3 className="text-lg font-bold text-white truncate">{clientName}</h3>
              <p className="text-xs text-slate-300">
                Libera visualização exclusiva dos processos, pasta compartilhada e honorários deste cliente.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white border border-white/10 cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Corpo */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 bg-slate-50/70 dark:bg-[#0f1218]">
          {loadingStatus ? (
            <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-6 w-6 text-[#b8975a] animate-spin" />
              <span>Consultando credenciais do cliente...</span>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {hasAccess && lastSignInAt && (
                <div className="p-3 rounded-2xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 flex items-center justify-between gap-2">
                  <span>
                    Último acesso do cliente:{' '}
                    <strong className="text-slate-800 dark:text-slate-100">
                      {new Date(lastSignInAt).toLocaleString('pt-BR')}
                    </strong>
                  </span>
                  <button
                    type="button"
                    disabled={toggling}
                    onClick={handleToggleActive}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                      isActive
                        ? 'bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                    }`}
                  >
                    {isActive ? (
                      <>
                        <ShieldOff className="h-3 w-3" />
                        <span>Bloquear</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-3 w-3" />
                        <span>Reativar</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <form
                onSubmit={handleSaveAccess}
                className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4"
              >
                <div>
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                    E-mail de Login do Cliente *
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="cliente@email.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      {hasAccess ? 'Nova Senha de Acesso *' : 'Senha Inicial de Acesso *'}
                    </label>
                    <button
                      type="button"
                      onClick={() => setPassword(generateFriendlyPassword())}
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Gerar nova senha</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-mono font-bold outline-none focus:border-[#b8975a] text-slate-900 dark:text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-extrabold text-xs shadow-sm transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>
                    {saving
                      ? 'Salvando credenciais...'
                      : hasAccess
                        ? 'Atualizar E-mail / Redefinir Senha'
                        : 'Liberar Acesso à Área do Cliente'}
                  </span>
                </button>
              </form>

              {savedCredentials && (
                <div className="bg-emerald-50/80 dark:bg-emerald-950/25 p-5 rounded-2xl border border-emerald-300/80 dark:border-emerald-800/70 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Acesso liberado! Envie as credenciais abaixo ao cliente:</span>
                  </div>

                  <div className="p-3 rounded-xl bg-white dark:bg-[#161a24] border border-emerald-200/80 dark:border-emerald-900/50 text-xs space-y-1 font-mono text-slate-700 dark:text-slate-200">
                    <div className="truncate">
                      <span className="text-slate-400">Link:</span> {portalUrl}
                    </div>
                    <div>
                      <span className="text-slate-400">E-mail:</span> {savedCredentials.email}
                    </div>
                    <div>
                      <span className="text-slate-400">Senha:</span> {savedCredentials.password}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyText('invite', inviteMessage)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#161a24] hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      {copiedKey === 'invite' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                          <span>Convite copiado!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-[#b8975a]" />
                          <span>Copiar Convite</span>
                        </>
                      )}
                    </button>

                    {waInviteUrl && (
                      <a
                        href={waInviteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Enviar no WhatsApp</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
