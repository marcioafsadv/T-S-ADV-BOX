'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  KeyRound,
  UserPlus,
  Users,
  ShieldCheck,
  Eye,
  EyeOff,
  Check,
  Pencil,
  UserX,
  UserCheck,
  X,
  Mail,
  Lock,
  RefreshCw,
  Camera,
  Upload,
  Trash2,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import type { TeamOfficeRole } from '@/app/api/team/users/route';

export interface TeamMemberItem {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  oab: string;
  avatar_url?: string;
  office_role: TeamOfficeRole;
  active: boolean;
  is_current_user: boolean;
  last_sign_in_at: string | null;
  created_at: string;
}

function getInitials(name: string): string {
  return (
    name
      .split(' ')
      .filter(Boolean)
      .map((n) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase() || 'TS'
  );
}

/**
 * Redimensiona e recorta a imagem em quadrado 220x220px (JPEG leve ~15 KB)
 * para salvar direto no perfil do usuário no Supabase Auth e carregar instantaneamente.
 */
function compressProfileAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler a imagem selecionada.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo inválido. Selecione JPG, PNG ou WEBP.'));
      img.onload = () => {
        const size = 220;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas indisponível.'));
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export interface OfficeUsageStats {
  activeUsers: number;
  totalUsers: number;
  lawsuits: number;
  clients: number;
  gedDocuments: number;
}

const ROLE_LABELS: Record<TeamOfficeRole, { label: string; cls: string }> = {
  socio_admin: {
    label: 'Sócio / Admin',
    cls: 'bg-[#b8975a]/20 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/40',
  },
  advogado: {
    label: 'Advogado(a)',
    cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30',
  },
  estagiario: {
    label: 'Estagiário(a)',
    cls: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30',
  },
  assistente: {
    label: 'Assistente Jurídico',
    cls: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30',
  },
  financeiro: {
    label: 'Financeiro / Adm.',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
  },
};

function getPasswordStrength(pwd: string): { label: string; pct: number; color: string } {
  if (!pwd) return { label: '', pct: 0, color: 'bg-slate-200' };
  let score = 0;
  if (pwd.length >= 6) score += 1;
  if (pwd.length >= 10) score += 1;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 1;
  if (/\d/.test(pwd)) score += 1;
  if (/[^A-Za-z0-9]/.test(pwd)) score += 1;

  if (score <= 2) return { label: 'Fraca', pct: 33, color: 'bg-red-500' };
  if (score <= 3) return { label: 'Média', pct: 66, color: 'bg-amber-500' };
  return { label: 'Forte', pct: 100, color: 'bg-emerald-500' };
}

export default function UsuariosSegurancaTab({
  onUsageLoaded,
}: {
  onUsageLoaded?: (usage: OfficeUsageStats) => void;
}) {
  const [members, setMembers] = useState<TeamMemberItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Formulário "Meu Acesso"
  const [myId, setMyId] = useState('');
  const [myName, setMyName] = useState('');
  const [myEmail, setMyEmail] = useState('');
  const [myPhone, setMyPhone] = useState('');
  const [myOab, setMyOab] = useState('');
  const [myAvatarUrl, setMyAvatarUrl] = useState('');
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [savingMyProfile, setSavingMyProfile] = useState(false);
  const [mySavedFeedback, setMySavedFeedback] = useState<string | null>(null);

  // Câmera de Selfie ao vivo
  const [showSelfieModal, setShowSelfieModal] = useState(false);
  const [selfieTarget, setSelfieTarget] = useState<'me' | 'member'>('me');
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const myAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const memberAvatarInputRef = useRef<HTMLInputElement | null>(null);

  // Modal: Cadastrar / Editar Colaborador
  const [showMemberModal, setShowMemberModal] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamMemberItem | null>(null);
  const [mName, setMName] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mPassword, setMPassword] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mOab, setMOab] = useState('');
  const [mAvatarUrl, setMAvatarUrl] = useState('');
  const [mRole, setMRole] = useState<TeamOfficeRole>('advogado');
  const [savingMember, setSavingMember] = useState(false);

  const getToken = async (): Promise<string | null> => {
    if (!isSupabaseConfigured) return null;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || null;
  };

  const fetchTeam = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = await getToken();
      if (!token) {
        setErrorMsg('Faça login com sua conta Supabase para gerenciar usuários e senhas.');
        setLoading(false);
        return;
      }

      const res = await fetch('/api/team/users', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao carregar usuários da equipe.');

      const list: TeamMemberItem[] = data.members || [];
      setMembers(list);

      const me = list.find((m) => m.is_current_user);
      if (me) {
        setMyId(me.id);
        setMyName(me.full_name);
        setMyEmail(me.email);
        setMyPhone(me.phone || '');
        setMyOab(me.oab || '');
        setMyAvatarUrl(me.avatar_url || '');
      }

      if (data.usage && onUsageLoaded) {
        onUsageLoaded(data.usage as OfficeUsageStats);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onUsageLoaded]);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      if (!cancelled) {
        await Promise.resolve();
        if (!cancelled) await fetchTeam();
      }
    };
    init();
    return () => {
      cancelled = true;
    };
  }, [fetchTeam]);

  const broadcastProfileUpdate = (fullName: string, email: string, avatarUrl: string) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('ts-user-profile-updated', {
        detail: { fullName, email, avatarUrl },
      })
    );
  };

  const persistMyAvatarImmediate = async (nextAvatarUrl: string) => {
    if (!myId) return;
    setSavingAvatar(true);
    try {
      const token = await getToken();
      if (!token) throw new Error('Sessão expirada.');

      const res = await fetch('/api/team/users', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          user_id: myId,
          avatar_url: nextAvatarUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar foto de perfil.');

      setMyAvatarUrl(nextAvatarUrl);
      broadcastProfileUpdate(myName, myEmail, nextAvatarUrl);
      await supabase.auth.refreshSession().catch(() => {});
      setMySavedFeedback(
        nextAvatarUrl ? 'Foto de perfil atualizada no menu lateral!' : 'Foto de perfil removida.'
      );
      setTimeout(() => setMySavedFeedback(null), 3500);
      await fetchTeam();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao atualizar foto.');
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleMyAvatarFile = async (file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await compressProfileAvatar(file);
      await persistMyAvatarImmediate(dataUrl);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao processar foto.');
    }
  };

  const handleMemberAvatarFile = async (file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await compressProfileAvatar(file);
      setMAvatarUrl(dataUrl);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao processar foto.');
    }
  };

  const stopSelfieCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setShowSelfieModal(false);
    setCameraError('');
  }, []);

  const openSelfieCamera = async (target: 'me' | 'member') => {
    setSelfieTarget(target);
    setCameraError('');
    setShowSelfieModal(true);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Câmera não disponível neste navegador. Use o botão "Enviar Foto" da galeria.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setCameraError(
        'Não foi possível acessar a câmera (verifique a permissão do navegador) ou use "Enviar Foto".'
      );
    }
  };

  const handleCaptureSelfie = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const size = 220;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const minSide = Math.min(video.videoWidth, video.videoHeight);
    const sx = (video.videoWidth - minSide) / 2;
    const sy = (video.videoHeight - minSide) / 2;
    // Espelha horizontalmente para ficar natural como selfie
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, minSide, minSide, 0, 0, size, size);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    stopSelfieCamera();

    if (selfieTarget === 'me') {
      await persistMyAvatarImmediate(dataUrl);
    } else {
      setMAvatarUrl(dataUrl);
    }
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // Salvar meus dados de acesso / troca de senha
  const handleSaveMyAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingMyProfile) return;

    if (newPassword || confirmPassword) {
      if (newPassword.length < 6) {
        alert('A nova senha deve ter no mínimo 6 caracteres.');
        return;
      }
      if (newPassword !== confirmPassword) {
        alert('A confirmação de senha não confere com a nova senha digitada.');
        return;
      }
    }

    setSavingMyProfile(true);
    setMySavedFeedback(null);

    try {
      const token = await getToken();
      if (!token) throw new Error('Sessão expirada. Faça login novamente.');

      const res = await fetch('/api/team/users', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          user_id: myId,
          full_name: myName,
          email: myEmail,
          phone: myPhone,
          oab: myOab,
          avatar_url: myAvatarUrl,
          ...(newPassword ? { password: newPassword } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao atualizar seus dados de login.');

      setNewPassword('');
      setConfirmPassword('');
      broadcastProfileUpdate(myName, myEmail, myAvatarUrl);
      await supabase.auth.refreshSession().catch(() => {});
      setMySavedFeedback(
        newPassword
          ? 'Dados de login e nova senha atualizados com sucesso!'
          : 'Dados do seu usuário atualizados com sucesso!'
      );
      setTimeout(() => setMySavedFeedback(null), 4000);
      await fetchTeam();
    } catch (err: unknown) {
      alert('Erro ao atualizar acesso: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSavingMyProfile(false);
    }
  };

  // Abrir modal de novo colaborador ou edição
  const openCreateMemberModal = () => {
    setEditingMember(null);
    setMName('');
    setMEmail('');
    setMPassword('');
    setMPhone('');
    setMOab('');
    setMAvatarUrl('');
    setMRole('advogado');
    setShowMemberModal(true);
  };

  const openEditMemberModal = (member: TeamMemberItem) => {
    setEditingMember(member);
    setMName(member.full_name);
    setMEmail(member.email);
    setMPassword('');
    setMPhone(member.phone || '');
    setMOab(member.oab || '');
    setMAvatarUrl(member.avatar_url || '');
    setMRole(member.office_role);
    setShowMemberModal(true);
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingMember) return;
    setSavingMember(true);

    try {
      const token = await getToken();
      if (!token) throw new Error('Sessão expirada.');

      if (editingMember) {
        const res = await fetch('/api/team/users', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            user_id: editingMember.id,
            full_name: mName,
            email: mEmail,
            phone: mPhone,
            oab: mOab,
            avatar_url: mAvatarUrl,
            office_role: mRole,
            ...(mPassword.trim() ? { password: mPassword.trim() } : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Falha ao atualizar usuário.');
        if (editingMember.is_current_user) {
          broadcastProfileUpdate(mName, mEmail, mAvatarUrl);
          await supabase.auth.refreshSession().catch(() => {});
        }
      } else {
        if (mPassword.length < 6) {
          throw new Error('A senha inicial do colaborador deve ter no mínimo 6 caracteres.');
        }
        const res = await fetch('/api/team/users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            full_name: mName,
            email: mEmail,
            password: mPassword,
            phone: mPhone,
            oab: mOab,
            avatar_url: mAvatarUrl,
            office_role: mRole,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Falha ao cadastrar colaborador.');
      }

      setShowMemberModal(false);
      setEditingMember(null);
      await fetchTeam();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingMember(false);
    }
  };

  const handleToggleActive = async (member: TeamMemberItem) => {
    const actionLabel = member.active ? 'desativar' : 'reativar';
    if (
      !confirm(
        `Deseja ${actionLabel} o acesso de ${member.full_name}?\n\n` +
          (member.active
            ? 'O login será bloqueado imediatamente, mas todo o histórico de prazos, peças e processos será preservado com segurança.'
            : 'O usuário poderá voltar a acessar o painel imediatamente.')
      )
    ) {
      return;
    }

    try {
      const token = await getToken();
      if (!token) throw new Error('Sessão expirada.');

      const res = await fetch('/api/team/users', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          user_id: member.id,
          active: !member.active,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao alterar status do usuário.');

      await fetchTeam();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : String(err));
    }
  };

  const pwdStrength = getPasswordStrength(newPassword);

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          <strong>Atenção:</strong> {errorMsg}
        </div>
      )}

      {/* BLOCO 1: MEU ACESSO (LOGIN, E-MAIL E TROCA DE SENHA) */}
      <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#b8975a]/15 text-[#b8975a] flex items-center justify-center">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Meu Acesso — Login, E-mail e Senha
              </h2>
              <p className="text-xs text-slate-500">
                Atualize seus dados de acesso pessoal ou altere sua senha de login com segurança.
              </p>
            </div>
          </div>

          <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
            <ShieldCheck className="h-3 w-3" /> Autenticação Supabase
          </span>
        </div>

        <form onSubmit={handleSaveMyAccess} className="space-y-4">
          {/* Foto de Perfil / Selfie do Advogado */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3.5">
              {myAvatarUrl ? (
                <img
                  src={myAvatarUrl}
                  alt={myName || 'Foto de perfil'}
                  className="h-16 w-16 rounded-full object-cover ring-2 ring-[#b8975a] shadow-md shrink-0"
                />
              ) : (
                <div className="h-16 w-16 rounded-full bg-[#b8975a] text-[#111111] flex items-center justify-center font-bold text-lg uppercase ring-2 ring-[#b8975a]/40 shrink-0">
                  {getInitials(myName)}
                </div>
              )}
              <div>
                <span className="text-xs font-bold text-slate-900 dark:text-white block">
                  Sua Foto de Perfil / Selfie
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Aparece no canto inferior da barra lateral e na lista da equipe (sincronizada na nuvem).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={myAvatarInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleMyAvatarFile(e.target.files?.[0] || null);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={savingAvatar || loading}
                onClick={() => openSelfieCamera('me')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>Tirar Selfie</span>
              </button>
              <button
                type="button"
                disabled={savingAvatar || loading}
                onClick={() => myAvatarInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5 text-[#b8975a]" />
                <span>{savingAvatar ? 'Salvando...' : 'Enviar Foto'}</span>
              </button>
              {myAvatarUrl && (
                <button
                  type="button"
                  disabled={savingAvatar}
                  onClick={() => persistMyAvatarImmediate('')}
                  title="Remover foto"
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Nome Completo
              </label>
              <input
                type="text"
                required
                value={myName}
                onChange={(e) => setMyName(e.target.value)}
                className="w-full px-3 py-2 text-sm font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                E-mail de Login
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={myEmail}
                  onChange={(e) => setMyEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                OAB / Registro Profissional
              </label>
              <input
                type="text"
                value={myOab}
                onChange={(e) => setMyOab(e.target.value)}
                placeholder="Ex: OAB/SP 385.787"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Telefone / WhatsApp
              </label>
              <input
                type="text"
                value={myPhone}
                onChange={(e) => setMyPhone(e.target.value)}
                placeholder="(11) 99999-9999"
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>
          </div>

          {/* Troca de Senha */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-[#b8975a]" />
                <span>Alterar Senha de Acesso (deixe em branco se não quiser mudar)</span>
              </span>
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#b8975a] cursor-pointer"
              >
                {showPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{showPwd ? 'Ocultar' : 'Mostrar'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Nova Senha (mínimo 6 caracteres)
                </label>
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Digite a nova senha..."
                  autoComplete="new-password"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                />
                {newPassword && (
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className={`h-full transition-all ${pwdStrength.color}`}
                        style={{ width: `${pwdStrength.pct}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-bold text-slate-500">
                      Força: {pwdStrength.label}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Confirmar Nova Senha
                </label>
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a nova senha..."
                  autoComplete="new-password"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {mySavedFeedback ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                <Check className="h-4 w-4" />
                {mySavedFeedback}
              </span>
            ) : (
              <span className="text-[11px] text-slate-400">
                Dica de segurança: use senhas com letras maiúsculas, números e símbolos.
              </span>
            )}

            <button
              type="submit"
              disabled={savingMyProfile || loading}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs shadow-sm cursor-pointer disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              <span>{savingMyProfile ? 'Atualizando...' : 'Atualizar Meu Acesso'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* BLOCO 2: EQUIPE & COLABORADORES */}
      <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Equipe &amp; Colaboradores do Escritório ({members.length})
              </h2>
              <p className="text-xs text-slate-500">
                Cadastre sócios, advogados, estagiários ou financeiro, redefina senhas ou desative acessos preservando toda a auditoria.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchTeam}
              disabled={loading}
              className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              title="Atualizar lista"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={openCreateMemberModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/35 text-xs font-bold cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              <span>Novo Usuário / Colaborador</span>
            </button>
          </div>
        </div>

        {loading ? (
          <p className="text-center text-sm text-slate-500 py-8">Carregando equipe cadastrada...</p>
        ) : members.length === 0 ? (
          <p className="text-center text-sm text-slate-500 py-8">
            Nenhum membro da equipe encontrado.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase bg-slate-50 dark:bg-slate-900 text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3">Usuário</th>
                  <th className="px-4 py-3">Perfil / Cargo</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Último Acesso</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {members.map((m) => {
                  const roleMeta = ROLE_LABELS[m.office_role] || ROLE_LABELS.advogado;
                  return (
                    <tr
                      key={m.id}
                      className={`transition-colors ${
                        m.active
                          ? 'hover:bg-slate-50/60 dark:hover:bg-slate-900/30'
                          : 'opacity-60 bg-slate-50/40 dark:bg-slate-900/20'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {m.avatar_url ? (
                            <img
                              src={m.avatar_url}
                              alt={m.full_name}
                              className="h-9 w-9 rounded-full object-cover ring-1 ring-[#b8975a]/60 shrink-0"
                            />
                          ) : (
                            <div className="h-9 w-9 rounded-full bg-[#b8975a]/20 text-[#8c6b39] dark:text-[#e2c690] flex items-center justify-center font-bold text-[11px] uppercase shrink-0">
                              {getInitials(m.full_name)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 dark:text-white truncate">
                                {m.full_name}
                              </span>
                              {m.is_current_user && (
                                <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#b8975a] text-[#111111]">
                                  Você
                                </span>
                              )}
                            </div>
                            <span className="block text-[11px] text-slate-500 truncate">
                              {m.email}
                              {m.oab ? ` • ${m.oab}` : ''}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${roleMeta.cls}`}>
                          {roleMeta.label}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        {m.active ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Ativo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                            Desativado
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-slate-500">
                        {m.last_sign_in_at
                          ? new Date(m.last_sign_in_at).toLocaleString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Nunca acessou'}
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditMemberModal(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-[#b8975a]/20 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                            title="Editar e-mail, cargo ou redefinir senha"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Editar / Senha</span>
                          </button>

                          {!m.is_current_user && (
                            <button
                              type="button"
                              onClick={() => handleToggleActive(m)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer ${
                                m.active
                                  ? 'bg-red-500/10 hover:bg-red-600 text-red-600 hover:text-white'
                                  : 'bg-emerald-500/15 hover:bg-emerald-600 text-emerald-700 hover:text-white'
                              }`}
                            >
                              {m.active ? (
                                <>
                                  <UserX className="h-3 w-3" />
                                  <span>Desativar</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3 w-3" />
                                  <span>Reativar</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal: Cadastrar / Editar Colaborador */}
      {showMemberModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative">
            <button
              type="button"
              onClick={() => setShowMemberModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-lg font-serif font-bold text-slate-900 dark:text-white mb-1">
              {editingMember ? 'Editar Usuário / Redefinir Senha' : 'Cadastrar Novo Colaborador'}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              {editingMember
                ? 'Corrija o e-mail, altere o cargo ou defina uma nova senha para este usuário.'
                : 'O novo membro já poderá entrar imediatamente com o e-mail e senha definidos abaixo.'}
            </p>

            <form onSubmit={handleSaveMember} className="space-y-3.5">
              {/* Foto / Selfie do Colaborador */}
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  {mAvatarUrl ? (
                    <img
                      src={mAvatarUrl}
                      alt={mName || 'Foto'}
                      className="h-11 w-11 rounded-full object-cover ring-2 ring-[#b8975a]/60 shrink-0"
                    />
                  ) : (
                    <div className="h-11 w-11 rounded-full bg-[#b8975a]/20 text-[#8c6b39] dark:text-[#e2c690] flex items-center justify-center font-bold text-xs uppercase shrink-0">
                      {getInitials(mName)}
                    </div>
                  )}
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Foto de perfil (opcional)
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={memberAvatarInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleMemberAvatarFile(e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => openSelfieCamera('member')}
                    title="Tirar selfie"
                    className="p-2 rounded-lg bg-[#b8975a]/15 hover:bg-[#b8975a]/30 text-[#8c6b39] dark:text-[#e2c690] cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => memberAvatarInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    Enviar foto
                  </button>
                  {mAvatarUrl && (
                    <button
                      type="button"
                      onClick={() => setMAvatarUrl('')}
                      title="Remover foto"
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={mName}
                  onChange={(e) => setMName(e.target.value)}
                  placeholder="Ex: Dra. Ana Clara Mendes"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  E-mail de Login *
                </label>
                <input
                  type="email"
                  required
                  value={mEmail}
                  onChange={(e) => setMEmail(e.target.value)}
                  placeholder="colaborador@torressilvaadvocacia.com.br"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Perfil / Cargo
                  </label>
                  <select
                    value={mRole}
                    onChange={(e) => setMRole(e.target.value as TeamOfficeRole)}
                    className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="socio_admin">Sócio / Admin</option>
                    <option value="advogado">Advogado(a)</option>
                    <option value="estagiario">Estagiário(a)</option>
                    <option value="assistente">Assistente Jurídico</option>
                    <option value="financeiro">Financeiro / Adm.</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    OAB (opcional)
                  </label>
                  <input
                    type="text"
                    value={mOab}
                    onChange={(e) => setMOab(e.target.value)}
                    placeholder="OAB/SP 000.000"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Telefone / WhatsApp (opcional)
                </label>
                <input
                  type="text"
                  value={mPhone}
                  onChange={(e) => setMPhone(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  {editingMember
                    ? 'Redefinir Senha (opcional — deixe vazio para manter)'
                    : 'Senha Inicial * (mínimo 6 caracteres)'}
                </label>
                <input
                  type="password"
                  required={!editingMember}
                  value={mPassword}
                  onChange={(e) => setMPassword(e.target.value)}
                  placeholder={editingMember ? 'Nova senha (opcional)...' : 'Defina a senha inicial...'}
                  autoComplete="new-password"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowMemberModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingMember}
                  className="px-5 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingMember
                    ? 'Salvando...'
                    : editingMember
                      ? 'Salvar Alterações'
                      : 'Criar Acesso'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Câmera de Selfie ao Vivo */}
      {showSelfieModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs z-[60] flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-sm w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Camera className="h-4 w-4 text-[#b8975a]" />
                <span>Tirar Selfie de Perfil</span>
              </h3>
              <button
                type="button"
                onClick={stopSelfieCamera}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {cameraError ? (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-3">
                <p>{cameraError}</p>
                <button
                  type="button"
                  onClick={() => {
                    const target = selfieTarget;
                    stopSelfieCamera();
                    if (target === 'me') myAvatarInputRef.current?.click();
                    else memberAvatarInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#b8975a] text-[#111111] font-bold text-xs cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Escolher Foto do Dispositivo</span>
                </button>
              </div>
            ) : (
              <>
                <div className="relative mx-auto w-64 h-64 rounded-full overflow-hidden border-4 border-[#b8975a] bg-black shadow-lg">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover -scale-x-100"
                  />
                </div>
                <p className="text-[11px] text-center text-slate-500">
                  Centralize seu rosto no círculo dourado e clique em capturar.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={stopSelfieCamera}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleCaptureSelfie}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold shadow-md cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                    <span>Capturar Selfie</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
