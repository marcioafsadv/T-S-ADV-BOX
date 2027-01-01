import type { ProcessoAtivo } from './types';

export type LawsuitIncidentType =
  | 'Cumprimento de Sentença'
  | 'Execução de Alimentos'
  | 'Execução de Título / Honorários'
  | 'IDPJ (Desconsideração da PJ)'
  | 'Embargos à Execução / de Terceiro'
  | 'Impugnação ao Cumprimento'
  | 'Agravo / Recurso'
  | 'Incidente Processual'
  | 'Outro';

export const INCIDENT_TYPE_OPTIONS: LawsuitIncidentType[] = [
  'Cumprimento de Sentença',
  'Execução de Alimentos',
  'Execução de Título / Honorários',
  'IDPJ (Desconsideração da PJ)',
  'Embargos à Execução / de Terceiro',
  'Impugnação ao Cumprimento',
  'Agravo / Recurso',
  'Incidente Processual',
  'Outro',
];

export type LawsuitDisplayStatus = 'Ativo' | 'Suspenso' | 'Extinto' | 'Arquivado';

export const LAWSUIT_STATUS_OPTIONS: LawsuitDisplayStatus[] = [
  'Ativo',
  'Suspenso',
  'Extinto',
  'Arquivado',
];

export interface LawsuitRelationMeta {
  parent_lawsuit_id?: string | null;
  incident_type?: string | null;
  is_secret?: boolean;
  display_status?: LawsuitDisplayStatus | null;
  incident_notes?: string | null;
  updated_at?: string;
}

export type LawsuitRelationsMap = Record<string, LawsuitRelationMeta>;

/**
 * Converte o status exibido para o conjunto aceito pela constraint CHECK de `public.lawsuits.status`.
 * (`Extinto` é salvo como `Arquivado` na coluna SQL e preservado como `Extinto` em `display_status`.)
 */
export function toDbLawsuitStatus(
  status?: string | null
): 'Ativo' | 'Suspenso' | 'Arquivado' {
  if (status === 'Suspenso') return 'Suspenso';
  if (status === 'Arquivado' || status === 'Extinto') return 'Arquivado';
  return 'Ativo';
}

export function getEffectiveLawsuitStatus(
  lawsuit?: Pick<ProcessoAtivo, 'status' | 'display_status'> | null
): LawsuitDisplayStatus {
  if (!lawsuit) return 'Ativo';
  if (
    lawsuit.display_status === 'Ativo' ||
    lawsuit.display_status === 'Suspenso' ||
    lawsuit.display_status === 'Extinto' ||
    lawsuit.display_status === 'Arquivado'
  ) {
    return lawsuit.display_status;
  }
  if (lawsuit.status === 'Suspenso' || lawsuit.status === 'Arquivado') {
    return lawsuit.status;
  }
  return 'Ativo';
}

export function getLawsuitStatusBadgeStyle(status: string): {
  pill: string;
  dot: string;
  darkHeroPill: string;
  text: string;
} {
  if (status === 'Extinto') {
    return {
      pill: 'bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-400',
      dot: 'bg-rose-500',
      darkHeroPill: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
      text: 'text-rose-600 dark:text-rose-400',
    };
  }
  if (status === 'Suspenso') {
    return {
      pill: 'bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400',
      dot: 'bg-amber-500',
      darkHeroPill: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
      text: 'text-amber-600 dark:text-amber-400',
    };
  }
  if (status === 'Arquivado') {
    return {
      pill: 'bg-slate-500/10 border-slate-500/25 text-slate-600 dark:text-slate-300',
      dot: 'bg-slate-400',
      darkHeroPill: 'bg-slate-500/25 text-slate-200 border-slate-400/35',
      text: 'text-slate-600 dark:text-slate-300',
    };
  }
  return {
    pill: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400',
    dot: 'bg-emerald-500',
    darkHeroPill: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    text: 'text-emerald-600 dark:text-emerald-400',
  };
}

export function mergeLawsuitWithRelation(
  lawsuit: ProcessoAtivo,
  relationsMap: LawsuitRelationsMap
): ProcessoAtivo {
  const rel = relationsMap[lawsuit.id];
  if (!rel) return lawsuit;
  return {
    ...lawsuit,
    parent_lawsuit_id: rel.parent_lawsuit_id || null,
    incident_type: rel.incident_type || null,
    is_secret: Boolean(rel.is_secret),
    display_status: rel.display_status || null,
    incident_notes: rel.incident_notes || null,
  };
}

export function inferIncidentTypeFromClass(lawsuitClass?: string | null): LawsuitIncidentType {
  const c = String(lawsuitClass || '').toLowerCase();
  if (/alimento/i.test(c) && /(execu|cumprimento)/i.test(c)) {
    return 'Execução de Alimentos';
  }
  if (/cumprimento\s+de\s+senten/i.test(c) || /execu[çc][ãa]o\s+de\s+senten/i.test(c)) {
    return 'Cumprimento de Sentença';
  }
  if (/desconsidera|idpj/i.test(c)) {
    return 'IDPJ (Desconsideração da PJ)';
  }
  if (/embargo/i.test(c)) {
    return 'Embargos à Execução / de Terceiro';
  }
  if (/impugna/i.test(c)) {
    return 'Impugnação ao Cumprimento';
  }
  if (/agravo|apela[çc][ãa]o|recurso/i.test(c)) {
    return 'Agravo / Recurso';
  }
  if (/execu[çc][ãa]o|honor[áa]rio/i.test(c)) {
    return 'Execução de Título / Honorários';
  }
  return 'Cumprimento de Sentença';
}
