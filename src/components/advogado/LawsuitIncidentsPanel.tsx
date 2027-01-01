'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Camera,
  Check,
  Copy,
  FileText,
  GitBranch,
  Link2,
  Loader2,
  Lock,
  Plus,
  Scale,
  Sparkles,
  Unlink,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import type { ProcessoAtivo } from '@/lib/types';
import {
  getEffectiveLawsuitStatus,
  getLawsuitStatusBadgeStyle,
  INCIDENT_TYPE_OPTIONS,
  inferIncidentTypeFromClass,
  LAWSUIT_STATUS_OPTIONS,
  type LawsuitDisplayStatus,
  type LawsuitRelationsMap,
} from '@/lib/lawsuitIncidents';

interface LawsuitIncidentsPanelProps {
  lawsuit: ProcessoAtivo;
  allLawsuits: ProcessoAtivo[];
  onOpenLawsuit: (target: ProcessoAtivo) => void;
  onRelationsUpdated: (relations: LawsuitRelationsMap, reloadLawsuits?: boolean) => Promise<void> | void;
}

interface ExtractedMovement {
  title: string;
  description_leiga: string;
  event_date: string;
}

export default function LawsuitIncidentsPanel({
  lawsuit,
  allLawsuits,
  onOpenLawsuit,
  onRelationsUpdated,
}: LawsuitIncidentsPanelProps) {
  const [mode, setMode] = useState<'list' | 'create' | 'link'>('list');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Estado do formulário "Cadastrar Novo Incidente"
  const [incNumber, setIncNumber] = useState('');
  const [incType, setIncType] = useState<string>('Cumprimento de Sentença');
  const [incClass, setIncClass] = useState('Cumprimento de Sentença');
  const [incStatus, setIncStatus] = useState<LawsuitDisplayStatus>('Ativo');
  const [incSecret, setIncSecret] = useState(false);
  const [incCourt, setIncCourt] = useState(lawsuit.court || '');
  const [incComarca, setIncComarca] = useState(lawsuit.comarca || '');
  const [incDistDate, setIncDistDate] = useState('');
  const [incValue, setIncValue] = useState('');
  const [incActiveParties, setIncActiveParties] = useState(lawsuit.active_parties || '');
  const [incPassiveParties, setIncPassiveParties] = useState(lawsuit.passive_parties || '');
  const [incNotes, setIncNotes] = useState('');
  const [incMovements, setIncMovements] = useState<ExtractedMovement[]>([]);
  const [extractingPrint, setExtractingPrint] = useState(false);
  const [printFeedback, setPrintFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Estado do formulário "Vincular Processo Existente"
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkType, setLinkType] = useState<string>('Cumprimento de Sentença');
  const [linkStatus, setLinkStatus] = useState<LawsuitDisplayStatus>('Ativo');
  const [linkSecret, setLinkSecret] = useState(false);
  const [linkNotes, setLinkNotes] = useState('');

  // Estado de edição rápida de metadados do próprio processo aberto (Segredo / Status / Tipo)
  const [selfType, setSelfType] = useState<string>(lawsuit.incident_type || 'Cumprimento de Sentença');
  const [selfStatus, setSelfStatus] = useState<LawsuitDisplayStatus>(getEffectiveLawsuitStatus(lawsuit));
  const [selfSecret, setSelfSecret] = useState<boolean>(Boolean(lawsuit.is_secret));
  const [selfNotes, setSelfNotes] = useState<string>(lawsuit.incident_notes || '');

  const parentLawsuit = useMemo(() => {
    if (!lawsuit.parent_lawsuit_id) return null;
    return allLawsuits.find((l) => l.id === lawsuit.parent_lawsuit_id) || null;
  }, [allLawsuits, lawsuit.parent_lawsuit_id]);

  const childIncidents = useMemo(() => {
    return allLawsuits.filter((l) => l.parent_lawsuit_id === lawsuit.id);
  }, [allLawsuits, lawsuit.id]);

  const linkableCandidates = useMemo(() => {
    return allLawsuits
      .filter((l) => {
        if (l.id === lawsuit.id) return false;
        if (l.id === lawsuit.parent_lawsuit_id) return false;
        if (l.parent_lawsuit_id === lawsuit.id) return false;
        return true;
      })
      .sort((a, b) => {
        // Prioriza processos do mesmo cliente no topo da lista
        const aSame = a.client_id === lawsuit.client_id ? 0 : 1;
        const bSame = b.client_id === lawsuit.client_id ? 0 : 1;
        if (aSame !== bSame) return aSame - bSame;
        return (a.process_number || '').localeCompare(b.process_number || '');
      });
  }, [allLawsuits, lawsuit.id, lawsuit.client_id, lawsuit.parent_lawsuit_id]);

  const getAccessToken = async (): Promise<string | null> => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token || null;
  };

  const resetCreateForm = () => {
    setIncNumber('');
    setIncType('Cumprimento de Sentença');
    setIncClass('Cumprimento de Sentença');
    setIncStatus('Ativo');
    setIncSecret(false);
    setIncCourt(lawsuit.court || '');
    setIncComarca(lawsuit.comarca || '');
    setIncDistDate('');
    setIncValue('');
    setIncActiveParties(lawsuit.active_parties || '');
    setIncPassiveParties(lawsuit.passive_parties || '');
    setIncNotes('');
    setIncMovements([]);
    setPrintFeedback(null);
  };

  const handleCopyCnj = (e: React.MouseEvent, id: string, cnj: string) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(cnj);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleExtractPrint = async (fileOrBlob: File | Blob) => {
    setExtractingPrint(true);
    setPrintFeedback(null);
    try {
      const fd = new FormData();
      const file =
        fileOrBlob instanceof File
          ? fileOrBlob
          : new File([fileOrBlob], 'print-incidente.png', {
              type: fileOrBlob.type || 'image/png',
            });
      fd.append('image', file);

      const res = await fetch('/api/lawsuits/extract-from-screenshot', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: {
          process_number?: string | null;
          court?: string | null;
          comarca?: string | null;
          lawsuit_class?: string | null;
          value_of_cause?: string | null;
          distribution_date?: string | null;
          active_parties?: string | null;
          passive_parties?: string | null;
          status?: 'Ativo' | 'Suspenso' | 'Arquivado' | null;
          display_status?: LawsuitDisplayStatus | null;
          is_secret?: boolean;
          movements?: ExtractedMovement[];
        };
      };

      if (!res.ok || !json.success || !json.data) {
        setPrintFeedback({
          ok: false,
          text: json.error || 'Não foi possível ler os dados deste print.',
        });
        return;
      }

      const d = json.data;
      if (d.process_number) setIncNumber(d.process_number);
      if (d.court) setIncCourt(d.court);
      if (d.comarca) setIncComarca(d.comarca);
      if (d.lawsuit_class) {
        setIncClass(d.lawsuit_class);
        setIncType(inferIncidentTypeFromClass(d.lawsuit_class));
      }
      if (d.value_of_cause) setIncValue(d.value_of_cause);
      if (d.distribution_date) setIncDistDate(d.distribution_date);
      if (d.active_parties) setIncActiveParties(d.active_parties);
      if (d.passive_parties) setIncPassiveParties(d.passive_parties);
      if (d.display_status) {
        setIncStatus(d.display_status);
      } else if (d.status) {
        setIncStatus(d.status);
      }
      if (typeof d.is_secret === 'boolean') {
        setIncSecret(d.is_secret);
      }
      if (Array.isArray(d.movements) && d.movements.length > 0) {
        setIncMovements(d.movements);
      }

      const tags: string[] = [];
      if (d.process_number) tags.push(`CNJ ${d.process_number}`);
      if (d.display_status || d.status) tags.push(`Status: ${d.display_status || d.status}`);
      if (d.is_secret) tags.push('Segredo de Justiça');
      if (d.movements?.length) tags.push(`${d.movements.length} movimentações`);
      setPrintFeedback({
        ok: true,
        text: `Print lido com IA! ${tags.join(' • ')} — confira e salve abaixo.`,
      });
    } catch (err: unknown) {
      setPrintFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao processar print.',
      });
    } finally {
      setExtractingPrint(false);
    }
  };

  const handlePastePrint = async () => {
    setPrintFeedback(null);
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
        setPrintFeedback({
          ok: false,
          text: 'Aperte Ctrl+V dentro do formulário ou clique em "Escolher print".',
        });
        return;
      }
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const imgType = it.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await it.getType(imgType);
          await handleExtractPrint(blob);
          return;
        }
      }
      setPrintFeedback({
        ok: false,
        text: 'Nenhuma imagem na área de transferência. Tire o print do e-SAJ/eproc (Win + Shift + S) e tente de novo.',
      });
    } catch {
      setPrintFeedback({
        ok: false,
        text: 'Use Ctrl+V direto no formulário ou clique em "Escolher print".',
      });
    }
  };

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incNumber.trim()) {
      setFeedback({ ok: false, text: 'Informe o número CNJ do processo incidente.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sessão expirada. Faça login novamente.');

      const res = await fetch('/api/lawsuits/incidents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'create',
          parentLawsuitId: lawsuit.id,
          processNumber: incNumber.trim(),
          incidentType: incType,
          lawsuitClass: incClass.trim() || incType,
          displayStatus: incStatus,
          isSecret: incSecret,
          court: incCourt.trim() || lawsuit.court,
          comarca: incComarca.trim() || lawsuit.comarca,
          distributionDate: incDistDate || null,
          valueOfCause: incValue.trim() || null,
          activeParties: incActiveParties.trim() || lawsuit.active_parties || null,
          passiveParties: incPassiveParties.trim() || lawsuit.passive_parties || null,
          incidentNotes: incNotes.trim() || null,
          movements: incMovements,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erro ao cadastrar incidente.');

      await onRelationsUpdated(json.relations || {}, true);
      resetCreateForm();
      setMode('list');
      setFeedback({
        ok: true,
        text: json.alreadyExisted
          ? 'Processo encontrado na carteira e vinculado como incidente ao processo principal!'
          : 'Incidente cadastrado e vinculado ao processo principal com sucesso!',
      });
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao salvar incidente.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLinkExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkTargetId) {
      setFeedback({ ok: false, text: 'Selecione o processo que deseja vincular como incidente.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sessão expirada. Faça login novamente.');

      const res = await fetch('/api/lawsuits/incidents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'link',
          lawsuitId: linkTargetId,
          parentLawsuitId: lawsuit.id,
          incidentType: linkType,
          displayStatus: linkStatus,
          isSecret: linkSecret,
          incidentNotes: linkNotes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erro ao vincular incidente.');

      await onRelationsUpdated(json.relations || {}, true);
      setLinkTargetId('');
      setLinkNotes('');
      setMode('list');
      setFeedback({
        ok: true,
        text: 'Processo vinculado como incidente ao processo principal!',
      });
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao vincular incidente.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUnlink = async (targetId: string, targetCnj: string) => {
    if (
      !confirm(
        `Deseja desvincular o incidente ${targetCnj} do processo principal? O processo continuará existindo normalmente na carteira.`
      )
    ) {
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sessão expirada. Faça login novamente.');

      const res = await fetch('/api/lawsuits/incidents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'unlink',
          lawsuitId: targetId,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erro ao desvincular.');

      await onRelationsUpdated(json.relations || {}, false);
      setFeedback({ ok: true, text: `Vínculo de ${targetCnj} removido.` });
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao desvincular.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSelfMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('Sessão expirada. Faça login novamente.');

      const res = await fetch('/api/lawsuits/incidents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'update_meta',
          lawsuitId: lawsuit.id,
          ...(lawsuit.parent_lawsuit_id ? { incidentType: selfType } : {}),
          displayStatus: selfStatus,
          isSecret: selfSecret,
          incidentNotes: selfNotes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erro ao atualizar dados.');

      await onRelationsUpdated(json.relations || {}, true);
      setFeedback({ ok: true, text: 'Status e marcações do processo atualizados!' });
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao atualizar dados.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 px-4 py-3 rounded-2xl text-xs font-semibold border ${
            feedback.ok
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/25 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* BLOCO 1: Se este processo É um incidente, exibe card do Processo Principal */}
      {parentLawsuit && (
        <div className="bg-gradient-to-r from-[#0f172a] via-[#162138] to-[#1d2b49] text-white rounded-2xl p-5 border border-[#b8975a]/40 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-[#b8975a]/20 text-[#e2c690]">
                <GitBranch className="h-4 w-4" />
              </span>
              <div>
                <span className="block text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#e2c690]">
                  Processo Principal Vinculado
                </span>
                <p className="text-xs text-slate-300">
                  Este processo tramita como{' '}
                  <strong className="text-white">
                    {lawsuit.incident_type || 'Incidente Processual'}
                  </strong>{' '}
                  derivado da ação principal abaixo.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenLawsuit(parentLawsuit)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#b8975a] hover:bg-[#c9a86b] text-[#111111] text-xs font-extrabold transition-colors cursor-pointer"
              >
                <span>Abrir Principal</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleUnlink(lawsuit.id, lawsuit.process_number)}
                title="Desvincular do processo principal"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/10 hover:bg-red-500/20 text-slate-200 hover:text-red-200 border border-white/15 text-xs font-bold transition-colors cursor-pointer"
              >
                <Unlink className="h-3.5 w-3.5" />
                <span>Desvincular</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/10 text-xs">
            <div>
              <span className="block text-[10px] uppercase font-bold text-slate-400">
                CNJ Principal
              </span>
              <span className="font-mono font-bold text-white">{parentLawsuit.process_number}</span>
            </div>
            <div>
              <span className="block text-[10px] uppercase font-bold text-slate-400">Classe</span>
              <span className="font-semibold text-slate-200">{parentLawsuit.lawsuit_class}</span>
            </div>
            <div>
              <span className="block text-[10px] uppercase font-bold text-slate-400">
                Vara / Comarca
              </span>
              <span className="font-semibold text-slate-200">
                {parentLawsuit.court} • {parentLawsuit.comarca}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* BLOCO 2: Barra de controle rápida de Status / Segredo de Justiça do processo atual */}
      <form
        onSubmit={handleSaveSelfMeta}
        className="bg-white dark:bg-[#161a24] p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#b8975a]" />
            <h5 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Situação &amp; Sigilo deste Processo
            </h5>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0f172a] hover:bg-slate-800 dark:bg-[#b8975a] dark:hover:bg-[#c9a86b] text-[#e2c690] dark:text-[#111111] text-[11px] font-extrabold transition-colors cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            <span>Salvar Situação</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
              Situação (Status)
            </label>
            <select
              value={selfStatus}
              onChange={(e) => setSelfStatus(e.target.value as LawsuitDisplayStatus)}
              className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
            >
              {LAWSUIT_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          {lawsuit.parent_lawsuit_id && (
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Tipo do Incidente
              </label>
              <select
                value={selfType}
                onChange={(e) => setSelfType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
              >
                {INCIDENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-rose-500/5 border border-rose-500/20 cursor-pointer select-none sm:mt-4">
            <input
              type="checkbox"
              checked={selfSecret}
              onChange={(e) => setSelfSecret(e.target.checked)}
              className="h-4 w-4 rounded accent-rose-600 cursor-pointer"
            />
            <span className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5" />
              Segredo de Justiça
            </span>
          </label>
        </div>

        {lawsuit.parent_lawsuit_id && (
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
              Observação do Incidente (opcional — visível no resumo)
            </label>
            <input
              type="text"
              value={selfNotes}
              onChange={(e) => setSelfNotes(e.target.value)}
              placeholder="Ex.: Cumprimento de sentença instaurado após trânsito em julgado..."
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
            />
          </div>
        )}
      </form>

      {/* BLOCO 3: Cabeçalho e ações dos Incidentes Vinculados a este Processo */}
      <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
              <GitBranch className="h-4 w-4" />
            </span>
            <div>
              <h5 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-2">
                <span>Processos Incidentes &amp; Cumprimentos</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {childIncidents.length}
                </span>
              </h5>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Cumprimentos de sentença, execuções, IDPJ, embargos e recursos derivados desta ação.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (mode === 'create') {
                  setMode('list');
                } else {
                  resetCreateForm();
                  setMode('create');
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                mode === 'create'
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  : 'bg-[#0f172a] hover:bg-slate-800 dark:bg-[#b8975a] dark:hover:bg-[#c9a86b] text-[#e2c690] dark:text-[#111111] shadow-xs'
              }`}
            >
              {mode === 'create' ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{mode === 'create' ? 'Cancelar' : 'Cadastrar Novo Incidente'}</span>
            </button>

            <button
              type="button"
              onClick={() => setMode(mode === 'link' ? 'list' : 'link')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                mode === 'link'
                  ? 'bg-[#b8975a]/20 border-[#b8975a] text-[#8c6b39] dark:text-[#e2c690]'
                  : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Vincular Existente</span>
            </button>
          </div>
        </div>

        {/* FORMULÁRIO A: Cadastrar Novo Incidente (com Leitor IA de Print do e-SAJ/eproc!) */}
        {mode === 'create' && (
          <form
            onSubmit={handleCreateIncident}
            onPaste={(e) => {
              const items = e.clipboardData?.items;
              if (!items) return;
              for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                  const file = item.getAsFile();
                  if (file) {
                    e.preventDefault();
                    void handleExtractPrint(file);
                    return;
                  }
                }
              }
            }}
            className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-900/70 border border-[#b8975a]/35 space-y-4"
          >
            {/* Leitor IA de Print ou PDF do e-SAJ / eproc */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const dropped = e.dataTransfer.files?.[0];
                if (
                  dropped &&
                  (dropped.type.startsWith('image/') ||
                    dropped.type === 'application/pdf' ||
                    dropped.name.toLowerCase().endsWith('.pdf'))
                ) {
                  void handleExtractPrint(dropped);
                }
              }}
              className="p-3.5 rounded-xl bg-gradient-to-r from-[#0f172a] to-[#1a2640] text-white border border-[#b8975a]/40 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#e2c690]" />
                  <div>
                    <p className="text-xs font-extrabold text-white">
                      Leitor IA de PDF ou Print (e-SAJ / eproc / PJe)
                    </p>
                    <p className="text-[11px] text-slate-300">
                      Anexe o <strong>PDF dos andamentos</strong> (ou cole print com{' '}
                      <kbd className="px-1 py-0.5 rounded bg-white/10 font-mono text-[10px]">Ctrl+V</kbd>) para preencher CNJ, status, Segredo de Justiça e sincronizar todas as movimentações.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={extractingPrint}
                    onClick={() => void handlePastePrint()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#c9a86b] text-[#111111] text-[11px] font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {extractingPrint ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                    <span>{extractingPrint ? 'Lendo com IA...' : 'Colar Print'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={extractingPrint}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/15 text-[11px] font-bold cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#e2c690]" />
                    <span>Anexar PDF / Print</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,application/pdf,.pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleExtractPrint(f);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>
              {printFeedback && (
                <p
                  className={`text-[11px] font-semibold px-2.5 py-1.5 rounded-lg ${
                    printFeedback.ok
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'bg-rose-500/20 text-rose-200'
                  }`}
                >
                  {printFeedback.text}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Número CNJ do Incidente *
                </label>
                <input
                  type="text"
                  required
                  value={incNumber}
                  onChange={(e) => setIncNumber(e.target.value)}
                  placeholder="0001193-19.2025.8.26.0602"
                  className="w-full px-3 py-2 rounded-xl text-xs font-mono font-bold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Tipo do Incidente *
                </label>
                <select
                  value={incType}
                  onChange={(e) => {
                    setIncType(e.target.value);
                    if (!incClass || INCIDENT_TYPE_OPTIONS.includes(incClass as never)) {
                      setIncClass(e.target.value);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                >
                  {INCIDENT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Classe Processual
                </label>
                <input
                  type="text"
                  value={incClass}
                  onChange={(e) => setIncClass(e.target.value)}
                  placeholder="Cumprimento de sentença"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Situação (Status)
                  </label>
                  <select
                    value={incStatus}
                    onChange={(e) => setIncStatus(e.target.value as LawsuitDisplayStatus)}
                    className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                  >
                    {LAWSUIT_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Data Recebimento / Dist.
                  </label>
                  <input
                    type="date"
                    value={incDistDate}
                    onChange={(e) => setIncDistDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Vara / Órgão Julgador (herdado do principal)
                </label>
                <input
                  type="text"
                  value={incCourt}
                  onChange={(e) => setIncCourt(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Comarca
                  </label>
                  <input
                    type="text"
                    value={incComarca}
                    onChange={(e) => setIncComarca(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Valor (opcional)
                  </label>
                  <input
                    type="text"
                    value={incValue}
                    onChange={(e) => setIncValue(e.target.value)}
                    placeholder="R$ 0,00"
                    className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Polo Ativo / Exequente
                </label>
                <input
                  type="text"
                  value={incActiveParties}
                  onChange={(e) => setIncActiveParties(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Polo Passivo / Executado
                </label>
                <input
                  type="text"
                  value={incPassiveParties}
                  onChange={(e) => setIncPassiveParties(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-8">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Observação (opcional)
                </label>
                <input
                  type="text"
                  value={incNotes}
                  onChange={(e) => setIncNotes(e.target.value)}
                  placeholder="Ex.: Execução de Alimentos — pós trânsito em julgado"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                />
              </div>

              <label className="md:col-span-4 flex items-center gap-2 px-3 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 cursor-pointer select-none md:mt-4">
                <input
                  type="checkbox"
                  checked={incSecret}
                  onChange={(e) => setIncSecret(e.target.checked)}
                  className="h-4 w-4 accent-rose-600 cursor-pointer"
                />
                <span className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5" />
                  Segredo de Justiça
                </span>
              </label>
            </div>

            {incMovements.length > 0 && (
              <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                ✓ {incMovements.length} movimentação(ões) lida(s) do print serão importadas automaticamente para a linha do tempo deste incidente.
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setMode('list')}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 dark:bg-[#b8975a] dark:hover:bg-[#c9a86b] text-[#e2c690] dark:text-[#111111] text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>Salvar e Vincular Incidente</span>
              </button>
            </div>
          </form>
        )}

        {/* FORMULÁRIO B: Vincular Processo Existente na Carteira */}
        {mode === 'link' && (
          <form
            onSubmit={handleLinkExisting}
            className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-900/70 border border-[#b8975a]/35 space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="md:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Escolha o processo já cadastrado na carteira *
                </label>
                <select
                  required
                  value={linkTargetId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setLinkTargetId(id);
                    const found = allLawsuits.find((x) => x.id === id);
                    if (found) {
                      setLinkType(inferIncidentTypeFromClass(found.lawsuit_class));
                      setLinkStatus(getEffectiveLawsuitStatus(found));
                      setLinkSecret(Boolean(found.is_secret));
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                >
                  <option value="">Selecione um processo...</option>
                  {linkableCandidates.map((cand) => (
                    <option key={cand.id} value={cand.id}>
                      {cand.client_id === lawsuit.client_id ? '★ ' : ''}
                      {cand.process_number} — {cand.lawsuit_class} ({cand.client_name})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Tipo do Incidente
                </label>
                <select
                  value={linkType}
                  onChange={(e) => setLinkType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                >
                  {INCIDENT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5 items-center">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Situação
                  </label>
                  <select
                    value={linkStatus}
                    onChange={(e) => setLinkStatus(e.target.value as LawsuitDisplayStatus)}
                    className="w-full px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                  >
                    {LAWSUIT_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/25 cursor-pointer select-none mt-4">
                  <input
                    type="checkbox"
                    checked={linkSecret}
                    onChange={(e) => setLinkSecret(e.target.checked)}
                    className="h-3.5 w-3.5 accent-rose-600 cursor-pointer"
                  />
                  <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                    Segredo
                  </span>
                </label>
              </div>

              <div className="md:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Observação (opcional)
                </label>
                <input
                  type="text"
                  value={linkNotes}
                  onChange={(e) => setLinkNotes(e.target.value)}
                  placeholder="Ex.: Fase de execução de sentença vinculada"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setMode('list')}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || !linkTargetId}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 dark:bg-[#b8975a] dark:hover:bg-[#c9a86b] text-[#e2c690] dark:text-[#111111] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                <span>Confirmar Vínculo</span>
              </button>
            </div>
          </form>
        )}

        {/* LISTA DE INCIDENTES VINCULADOS */}
        {childIncidents.length === 0 ? (
          mode === 'list' && (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
              <Scale className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Nenhum processo incidente vinculado a esta ação ainda
              </p>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                Use <strong>Cadastrar Novo Incidente</strong> (você pode até colar o print do e-SAJ com Ctrl+V) ou <strong>Vincular Existente</strong> para agrupar Cumprimentos de Sentença, Execuções, Embargos ou Recursos sob este processo principal.
              </p>
            </div>
          )
        ) : (
          <div className="space-y-3">
            {childIncidents.map((inc) => {
              const effStatus = getEffectiveLawsuitStatus(inc);
              const badge = getLawsuitStatusBadgeStyle(effStatus);
              const distFormatted = inc.distribution_date
                ? new Date(inc.distribution_date + 'T12:00:00').toLocaleDateString('pt-BR')
                : null;
              return (
                <div
                  key={inc.id}
                  onClick={() => onOpenLawsuit(inc)}
                  className="group p-4 rounded-2xl bg-slate-50/80 hover:bg-slate-100/80 dark:bg-slate-900/60 dark:hover:bg-slate-800/80 border border-slate-200/80 dark:border-slate-800 hover:border-[#b8975a]/50 transition-all cursor-pointer space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#0f172a] text-[#e2c690]">
                          <GitBranch className="h-3 w-3" />
                          {inc.incident_type || 'Incidente Processual'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${badge.pill}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                          {effStatus}
                        </span>
                        {inc.is_secret && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                            <Lock className="h-3 w-3" />
                            Segredo de Justiça
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-extrabold text-slate-900 dark:text-white">
                          {inc.process_number}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleCopyCnj(e, inc.id, inc.process_number)}
                          title="Copiar CNJ"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold text-slate-500 hover:text-[#8c6b39] hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
                        >
                          {copiedId === inc.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-500" />
                              <span className="text-emerald-600">Copiado</span>
                            </>
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">{inc.lawsuit_class}</span>
                        {inc.court ? ` • ${inc.court}` : ''}
                        {inc.comarca ? ` (${inc.comarca})` : ''}
                        {distFormatted ? ` • Dist.: ${distFormatted}` : ''}
                        {inc.value_of_cause ? ` • ${inc.value_of_cause}` : ''}
                      </p>

                      {inc.incident_notes && (
                        <p className="text-[11px] italic text-slate-500 dark:text-slate-400">
                          {inc.incident_notes}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenLawsuit(inc);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0f172a] hover:bg-slate-800 dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] text-[11px] font-extrabold transition-colors cursor-pointer"
                      >
                        <span>Abrir Autos</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleUnlink(inc.id, inc.process_number);
                        }}
                        title="Desvincular incidente"
                        className="p-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-red-500/15 text-slate-400 hover:text-red-500 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
