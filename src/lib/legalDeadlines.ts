import { addBusinessDays, parseLocalDate, toDateKey } from '@/lib/businessDays';

export interface LegalDeadlinePreset {
  id: string;
  label: string;
  titlePrefix: string;
  days: number | null; // null para atos de agenda fixa (Audiência / Perícia)
  tipo: 'PRAZO' | 'AUDIENCIA';
  isCriminal?: boolean;
  note?: string;
}

export const LEGAL_DEADLINE_PRESETS: LegalDeadlinePreset[] = [
  { id: 'manifestacao', label: 'MANIFESTAÇÃO (5 DIAS)', titlePrefix: 'MANIFESTAÇÃO', days: 5, tipo: 'PRAZO' },
  { id: 'recolher_custas', label: 'RECOLHER/AGENDAR CUSTAS - 2 DIAS', titlePrefix: 'RECOLHER/AGENDAR CUSTAS', days: 2, tipo: 'PRAZO' },
  { id: 'embargos_declaracao', label: 'EMBARGOS DE DECLARAÇÃO (5 DIAS)', titlePrefix: 'EMBARGOS DE DECLARAÇÃO', days: 5, tipo: 'PRAZO' },
  { id: 'audiencia', label: 'AUDIÊNCIA', titlePrefix: 'AUDIÊNCIA', days: null, tipo: 'AUDIENCIA' },
  { id: 'pericia', label: 'PERÍCIA', titlePrefix: 'PERÍCIA', days: null, tipo: 'AUDIENCIA' },
  { id: 'contestacao', label: 'CONTESTAÇÃO (15 DIAS)', titlePrefix: 'CONTESTAÇÃO', days: 15, tipo: 'PRAZO' },
  { id: 'replica', label: 'RÉPLICA À CONTESTAÇÃO (15 DIAS)', titlePrefix: 'RÉPLICA À CONTESTAÇÃO', days: 15, tipo: 'PRAZO' },
  { id: 'razoes_finais', label: 'RAZÕES FINAIS (15 DIAS SUCESSIVOS)', titlePrefix: 'RAZÕES FINAIS', days: 15, tipo: 'PRAZO', note: '15 dias úteis sucessivos' },
  { id: 'recurso_apelacao', label: 'RECURSO DE APELAÇÃO (15 DIAS)', titlePrefix: 'RECURSO DE APELAÇÃO', days: 15, tipo: 'PRAZO' },
  { id: 'agravo_instrumento', label: 'AGRAVO DE INSTRUMENTO (15 DIAS)', titlePrefix: 'AGRAVO DE INSTRUMENTO', days: 15, tipo: 'PRAZO' },
  { id: 'recurso_especial', label: 'RECURSO ESPECIAL (15 DIAS)', titlePrefix: 'RECURSO ESPECIAL', days: 15, tipo: 'PRAZO' },
  { id: 'agravo_resp', label: 'AGRAVO EM RECURSO ESPECIAL (15 DIAS)', titlePrefix: 'AGRAVO EM RECURSO ESPECIAL', days: 15, tipo: 'PRAZO' },
  { id: 'recurso_inominado', label: 'RECURSO INOMINADO (10 DIAS)', titlePrefix: 'RECURSO INOMINADO', days: 10, tipo: 'PRAZO' },
  { id: 'recurso_ordinario', label: 'RECURSO ORDINÁRIO (8 DIAS)', titlePrefix: 'RECURSO ORDINÁRIO', days: 8, tipo: 'PRAZO' },
  { id: 'recurso_revista', label: 'RECURSO DE REVISTA (8 DIAS)', titlePrefix: 'RECURSO DE REVISTA', days: 8, tipo: 'PRAZO' },
  { id: 'agravo_rr', label: 'AGRAVO EM RECURSO DE REVISTA (8 DIAS)', titlePrefix: 'AGRAVO EM RECURSO DE REVISTA', days: 8, tipo: 'PRAZO' },
  { id: 'contrarrazoes_ed', label: 'CONTRARRAZÕES DE EMBARGOS DE DECLARAÇÃO (5 DIAS)', titlePrefix: 'CONTRARRAZÕES DE EMBARGOS DE DECLARAÇÃO', days: 5, tipo: 'PRAZO' },
  { id: 'contrarrazoes_ro', label: 'CONTRARRAZÕES DE RECURSO ORDINÁRIO (8 DIAS)', titlePrefix: 'CONTRARRAZÕES DE RECURSO ORDINÁRIO', days: 8, tipo: 'PRAZO' },
  { id: 'contrarrazoes_apelacao', label: 'CONTRARRAZÕES DE APELAÇÃO (15 DIAS)', titlePrefix: 'CONTRARRAZÕES DE APELAÇÃO', days: 15, tipo: 'PRAZO' },
  { id: 'contrarrazoes_rr', label: 'CONTRARRAZÕES DE RECURSO DE REVISTA (8 DIAS)', titlePrefix: 'CONTRARRAZÕES DE RECURSO DE REVISTA', days: 8, tipo: 'PRAZO' },
  { id: 'contrarrazoes_ri', label: 'CONTRARRAZÕES DE RECURSO INOMINADO (10 DIAS)', titlePrefix: 'CONTRARRAZÕES DE RECURSO INOMINADO', days: 10, tipo: 'PRAZO' },
  { id: 'contraminuta_ai', label: 'CONTRAMINUTA AO AGRAVO DE INSTRUMENTO (15 DIAS)', titlePrefix: 'CONTRAMINUTA AO AGRAVO DE INSTRUMENTO', days: 15, tipo: 'PRAZO' },
  { id: 'contraminuta_aresp', label: 'CONTRAMINUTA AO AGRAVO EM RECURSO ESPECIAL (15 DIAS)', titlePrefix: 'CONTRAMINUTA AO AGRAVO EM RECURSO ESPECIAL', days: 15, tipo: 'PRAZO' },
  { id: 'contraminuta_airr', label: 'CONTRAMINUTA AO AGRAVO EM RECURSO DE REVISTA (8 DIAS)', titlePrefix: 'CONTRAMINUTA AO AGRAVO EM RECURSO DE REVISTA', days: 8, tipo: 'PRAZO' },
  { id: 'contraminuta_agravo_interno', label: 'CONTRAMINUTA AO AGRAVO INTERNO (15 DIAS)', titlePrefix: 'CONTRAMINUTA AO AGRAVO INTERNO', days: 15, tipo: 'PRAZO' },
  { id: 'embargos_execucao', label: 'EMBARGOS À EXECUÇÃO (15 DIAS)', titlePrefix: 'EMBARGOS À EXECUÇÃO', days: 15, tipo: 'PRAZO' },
  { id: 'impugnacao_embargos', label: 'IMPUGNAÇÃO AOS EMBARGOS (15 DIAS)', titlePrefix: 'IMPUGNAÇÃO AOS EMBARGOS', days: 15, tipo: 'PRAZO' },
  { id: 'apelacao_criminal', label: 'RECURSO DE APELAÇÃO CRIMINAL (5 DIAS)', titlePrefix: 'RECURSO DE APELAÇÃO CRIMINAL', days: 5, tipo: 'PRAZO', isCriminal: true },
  { id: 'rese', label: 'RECURSO EM SENTIDO ESTRITO (2 DIAS)', titlePrefix: 'RECURSO EM SENTIDO ESTRITO', days: 2, tipo: 'PRAZO', isCriminal: true },
];

/**
 * Calcula a data fatal em dias úteis conforme Art. 224 CPC:
 * - Se `fromDisponibilizacao` for true (publicação DJEN): soma +1 dia útil para a data da publicação
 *   e depois soma `days` dias úteis (pulando finais de semana, feriados nacionais e, se marcado, Recesso Art. 220 CPC).
 */
export function calculateLegalDeadlineDate(params: {
  baseDateIso: string;
  days: number;
  fromDisponibilizacao?: boolean;
  considerRecesso?: boolean;
}): {
  publicationDateKey: string;
  fatalDateKey: string;
  summary: string;
} {
  const baseDate = parseLocalDate(params.baseDateIso);
  const recesso = params.considerRecesso ?? true;

  // Data da publicação (1º dia útil seguinte à disponibilização no DJEN) ou a própria data base
  const pubDate = params.fromDisponibilizacao
    ? addBusinessDays(baseDate, 1, recesso)
    : baseDate;

  const fatalDate = addBusinessDays(pubDate, params.days, recesso);

  const baseFmt = baseDate.toLocaleDateString('pt-BR');
  const pubFmt = pubDate.toLocaleDateString('pt-BR');
  const fatalFmt = fatalDate.toLocaleDateString('pt-BR');

  const summary = params.fromDisponibilizacao
    ? `Disp. ${baseFmt} → Publ. ${pubFmt} → +${params.days} d.ú.${recesso ? ' (c/ recesso)' : ''} = Fatal ${fatalFmt}`
    : `Base ${baseFmt} → +${params.days} d.ú.${recesso ? ' (c/ recesso)' : ''} = Fatal ${fatalFmt}`;

  return {
    publicationDateKey: toDateKey(pubDate),
    fatalDateKey: toDateKey(fatalDate),
    summary,
  };
}

export interface DeadlineVisualTheme {
  categoryLabel: string;
  cardClass: string;
  barClass: string;
  badgeClass: string;
  dotClass: string;
}

const CNJ_REGEX = /\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/;

/**
 * Limpa e padroniza o nome de uma parte (Autor / Réu) em caixa alta para composição do título do prazo.
 */
export function cleanPartyNameForDeadline(raw?: string | null): string {
  return String(raw || '')
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .toLocaleUpperCase('pt-BR');
}

/**
 * Identifica o tipo de prazo padronizado (ex.: MANIFESTAÇÃO, CONTESTAÇÃO, AUDIÊNCIA, RECURSO INOMINADO)
 * a partir de uma descrição livre ou título legado.
 */
export function inferDeadlineTypeLabel(
  title: string,
  tipo: 'PRAZO' | 'AUDIENCIA' = 'PRAZO'
): string {
  const raw = (title || '').trim();
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // Testa presets em ordem do mais específico (maior) para o mais genérico
  const sortedPresets = [...LEGAL_DEADLINE_PRESETS].sort(
    (a, b) => b.titlePrefix.length - a.titlePrefix.length
  );
  for (const preset of sortedPresets) {
    const pNorm = preset.titlePrefix
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (normalized.includes(pNorm)) {
      return preset.titlePrefix;
    }
  }

  if (/custas|recolher|guia|darf|dare|gru|preparo/i.test(raw)) return 'RECOLHER/AGENDAR CUSTAS';
  if (/per[íi]cia/i.test(raw)) return 'PERÍCIA';
  if (tipo === 'AUDIENCIA' || /audi[êe]ncia|concilia[çc][ãa]o|instru[çc][ãa]o/i.test(raw)) {
    return 'AUDIÊNCIA';
  }
  if (/contraminuta.*agravo.*revista/i.test(raw)) return 'CONTRAMINUTA AO AGRAVO EM RECURSO DE REVISTA';
  if (/contraminuta.*agravo.*especial/i.test(raw)) return 'CONTRAMINUTA AO AGRAVO EM RECURSO ESPECIAL';
  if (/contraminuta.*agravo\s+interno/i.test(raw)) return 'CONTRAMINUTA AO AGRAVO INTERNO';
  if (/contraminuta.*agravo/i.test(raw)) return 'CONTRAMINUTA AO AGRAVO DE INSTRUMENTO';
  if (/contrarraz[õo]es.*embargos/i.test(raw)) return 'CONTRARRAZÕES DE EMBARGOS DE DECLARAÇÃO';
  if (/contrarraz[õo]es.*ordin[áa]rio/i.test(raw)) return 'CONTRARRAZÕES DE RECURSO ORDINÁRIO';
  if (/contrarraz[õo]es.*apela[çc][ãa]o/i.test(raw)) return 'CONTRARRAZÕES DE APELAÇÃO';
  if (/contrarraz[õo]es.*revista/i.test(raw)) return 'CONTRARRAZÕES DE RECURSO DE REVISTA';
  if (/contrarraz[õo]es.*inominado/i.test(raw)) return 'CONTRARRAZÕES DE RECURSO INOMINADO';
  if (/embargos\s+de\s+declara[çc][ãa]o/i.test(raw)) return 'EMBARGOS DE DECLARAÇÃO';
  if (/embargos\s+[àa]\s+execu[çc][ãa]o/i.test(raw)) return 'EMBARGOS À EXECUÇÃO';
  if (/impugna[çc][ãa]o/i.test(raw)) return 'IMPUGNAÇÃO AOS EMBARGOS';
  if (/sentido\s+estrito|\brese\b/i.test(raw)) return 'RECURSO EM SENTIDO ESTRITO';
  if (/apela[çc][ãa]o\s+criminal/i.test(raw)) return 'RECURSO DE APELAÇÃO CRIMINAL';
  if (/apela[çc][ãa]o/i.test(raw)) return 'RECURSO DE APELAÇÃO';
  if (/agravo.*revista/i.test(raw)) return 'AGRAVO EM RECURSO DE REVISTA';
  if (/agravo.*especial/i.test(raw)) return 'AGRAVO EM RECURSO ESPECIAL';
  if (/agravo/i.test(raw)) return 'AGRAVO DE INSTRUMENTO';
  if (/inominado/i.test(raw)) return 'RECURSO INOMINADO';
  if (/revista/i.test(raw)) return 'RECURSO DE REVISTA';
  if (/ordin[áa]rio/i.test(raw)) return 'RECURSO ORDINÁRIO';
  if (/recurso\s+especial/i.test(raw)) return 'RECURSO ESPECIAL';
  if (/r[ée]plica/i.test(raw)) return 'RÉPLICA À CONTESTAÇÃO';
  if (/contesta[çc][ãa]o/i.test(raw)) return 'CONTESTAÇÃO';
  if (/raz[õo]es\s+finais|alega[çc][õo]es\s+finais/i.test(raw)) return 'RAZÕES FINAIS';
  if (/manifesta[çc][ãa]o|manifestar|intime-se|cumpra-se|comprovar|informar|indicar/i.test(raw)) {
    return 'MANIFESTAÇÃO';
  }

  return 'PRAZO';
}

/**
 * Verifica se o título já segue a composição padronizada com o número do processo e separadores " - ".
 */
export function isAlreadyStandardDeadlineTitle(title: string, processNumber?: string): boolean {
  const trimmed = (title || '').trim();
  if (!trimmed.includes(' - ')) return false;
  const cleanProc = (processNumber || '').trim();
  if (cleanProc && trimmed.includes(cleanProc)) return true;
  return CNJ_REGEX.test(trimmed);
}

/**
 * Monta a nomenclatura padrão oficial da Torres & Silva:
 * NOME DA PARTE AUTORA - NOME DO RÉU - NÚMERO DO PROCESSO - TIPO DE PRAZO
 *
 * Exemplo:
 * CARLOS EDUARDO PEREIRA COSTA - IGOR DO NASCIMENTO - 1001063-79.2025.8.26.0127 - MANIFESTAÇÃO
 */
export function buildStandardDeadlineTitle(params: {
  autor?: string | null;
  reu?: string | null;
  processo?: string | null;
  tipoPrazo?: string | null;
  fallbackTipo?: 'PRAZO' | 'AUDIENCIA';
}): string {
  const autor = cleanPartyNameForDeadline(params.autor);
  const reu = cleanPartyNameForDeadline(params.reu);
  const processo = String(params.processo || '').trim();
  const rawTipo = String(params.tipoPrazo || '').trim();
  const tipoPrazo = rawTipo
    ? rawTipo.toLocaleUpperCase('pt-BR')
    : params.fallbackTipo === 'AUDIENCIA'
      ? 'AUDIÊNCIA'
      : 'MANIFESTAÇÃO';

  const parts = [autor, reu, processo, tipoPrazo].filter((p) => p.length > 0);
  return parts.join(' - ');
}

/**
 * Define uma paleta pastel suave e elegante para cada tipo de ato/prazo jurídico.
 */
export function getDeadlineVisualTheme(
  titulo: string,
  tipo: 'PRAZO' | 'AUDIENCIA'
): DeadlineVisualTheme {
  const rawTitle = titulo || '';
  // Se o título segue o padrão "AUTOR - RÉU - CNJ - TIPO DE PRAZO", prioriza o segmento após o CNJ
  const cnjMatch = rawTitle.match(CNJ_REGEX);
  const afterCnj = cnjMatch && cnjMatch.index !== undefined
    ? rawTitle.slice(cnjMatch.index + cnjMatch[0].length).replace(/^\s*[-–—]\s*/, '').trim()
    : '';
  const t = (afterCnj || rawTitle).toLowerCase();

  // 1. Perícia
  if (/per[íi]cia/i.test(t)) {
    return {
      categoryLabel: 'PERÍCIA',
      cardClass:
        'bg-fuchsia-50/65 dark:bg-fuchsia-950/20 border-fuchsia-200/80 dark:border-fuchsia-900/45 hover:border-fuchsia-300',
      barClass: 'bg-fuchsia-500',
      badgeClass:
        'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300 border border-fuchsia-500/25',
      dotClass: 'bg-fuchsia-500',
    };
  }

  // 1.5. Custas / Guias (azul-turquesa / cyan bem clarinho)
  if (/custas|recolher|guia|darf|dare|gru|preparo/i.test(t)) {
    return {
      categoryLabel: 'CUSTAS',
      cardClass:
        'bg-cyan-50/65 dark:bg-cyan-950/20 border-cyan-200/80 dark:border-cyan-900/45 hover:border-cyan-300',
      barClass: 'bg-cyan-500',
      badgeClass:
        'bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border border-cyan-500/25',
      dotClass: 'bg-cyan-500',
    };
  }

  // 2. Audiência (roxo/violeta suave)
  if (tipo === 'AUDIENCIA' || /audi[êe]ncia|concilia[çc][ãa]o|instru[çc][ãa]o/i.test(t)) {
    return {
      categoryLabel: 'AUDIÊNCIA',
      cardClass:
        'bg-violet-50/70 dark:bg-violet-950/20 border-violet-200/80 dark:border-violet-900/45 hover:border-violet-300',
      barClass: 'bg-violet-500',
      badgeClass:
        'bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/25',
      dotClass: 'bg-violet-500',
    };
  }

  // 3. Criminal (rosa-rubi bem suave)
  if (/criminal|sentido\s+estrito|\brese\b/i.test(t)) {
    return {
      categoryLabel: /sentido\s+estrito/i.test(t) ? 'RESE' : 'CRIMINAL',
      cardClass:
        'bg-rose-50/65 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/45 hover:border-rose-300',
      barClass: 'bg-rose-500',
      badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25',
      dotClass: 'bg-rose-500',
    };
  }

  // 3.5. Contrarrazões e Contraminutas (índigo suave)
  if (/contrarraz[õo]es|contraminuta/i.test(t)) {
    return {
      categoryLabel: /contraminuta/i.test(t) ? 'CONTRAMINUTA' : 'CONTRARRAZÕES',
      cardClass:
        'bg-indigo-50/65 dark:bg-indigo-950/20 border-indigo-200/80 dark:border-indigo-900/45 hover:border-indigo-300',
      barClass: 'bg-indigo-500',
      badgeClass:
        'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25',
      dotClass: 'bg-indigo-500',
    };
  }

  // 4. Trabalhista (RO, RR, Agravo em RR — verde-água/teal suave)
  if (/recurso\s+de\s+revista|recurso\s+ordin[áa]rio|agravo\s+em\s+recurso\s+de\s+revista/i.test(t)) {
    return {
      categoryLabel: /revista/i.test(t) ? 'REC. REVISTA' : 'REC. ORDINÁRIO',
      cardClass:
        'bg-teal-50/65 dark:bg-teal-950/20 border-teal-200/80 dark:border-teal-900/45 hover:border-teal-300',
      barClass: 'bg-teal-500',
      badgeClass: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/25',
      dotClass: 'bg-teal-500',
    };
  }

  // 5. Execução (Embargos à Execução / Impugnação — pêssego/laranja-coral claro)
  if (/embargos\s+[àa]\s+execu[çc][ãa]o|impugna[çc][ãa]o/i.test(t)) {
    return {
      categoryLabel: /impugna/i.test(t) ? 'IMPUGNAÇÃO' : 'EMB. EXECUÇÃO',
      cardClass:
        'bg-orange-50/60 dark:bg-orange-950/20 border-orange-200/80 dark:border-orange-900/45 hover:border-orange-300',
      barClass: 'bg-orange-400',
      badgeClass:
        'bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-500/25',
      dotClass: 'bg-orange-400',
    };
  }

  // 6. Embargos de Declaração (amarelo-dourado bem suave)
  if (/embargos\s+de\s+declara[çc][ãa]o/i.test(t)) {
    return {
      categoryLabel: 'EMB. DECLARAÇÃO',
      cardClass:
        'bg-yellow-50/70 dark:bg-yellow-950/20 border-yellow-200/80 dark:border-yellow-900/45 hover:border-yellow-300',
      barClass: 'bg-yellow-500',
      badgeClass:
        'bg-yellow-500/15 text-yellow-800 dark:text-yellow-300 border border-yellow-500/30',
      dotClass: 'bg-yellow-500',
    };
  }

  // 7. Manifestação (laranjinha puxado para o amarelo bem claro, quase transparente)
  if (/manifesta[çc][ãa]o|manifestar/i.test(t)) {
    return {
      categoryLabel: 'MANIFESTAÇÃO',
      cardClass:
        'bg-amber-50/55 dark:bg-amber-950/15 border-amber-200/75 dark:border-amber-900/40 hover:border-amber-300',
      barClass: 'bg-amber-400',
      badgeClass:
        'bg-amber-400/20 text-amber-800 dark:text-amber-300 border border-amber-400/35',
      dotClass: 'bg-amber-400',
    };
  }

  // 8. Recursos Cíveis / Superiores / Inominado (azul suave)
  if (/apela[çc][ãa]o|agravo|recurso\s+especial|recurso\s+inominado/i.test(t)) {
    const label = /inominado/i.test(t)
      ? 'REC. INOMINADO'
      : /agravo.*especial/i.test(t)
        ? 'AGRAVO RESP'
        : /especial/i.test(t)
          ? 'REC. ESPECIAL'
          : /instrumento/i.test(t)
            ? 'AGRAVO INST.'
            : 'APELAÇÃO';
    return {
      categoryLabel: label,
      cardClass:
        'bg-blue-50/65 dark:bg-blue-950/20 border-blue-200/80 dark:border-blue-900/45 hover:border-blue-300',
      barClass: 'bg-blue-500',
      badgeClass: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/25',
      dotClass: 'bg-blue-500',
    };
  }

  // 9. Contestação, Réplica e Razões Finais (azul-celeste / sky bem clarinho)
  if (/contesta[çc][ãa]o|r[ée]plica|raz[õo]es\s+finais/i.test(t)) {
    const label = /r[ée]plica/i.test(t)
      ? 'RÉPLICA'
      : /raz[õo]es/i.test(t)
        ? 'RAZÕES FINAIS'
        : 'CONTESTAÇÃO';
    return {
      categoryLabel: label,
      cardClass:
        'bg-sky-50/65 dark:bg-sky-950/20 border-sky-200/80 dark:border-sky-900/45 hover:border-sky-300',
      barClass: 'bg-sky-500',
      badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/25',
      dotClass: 'bg-sky-500',
    };
  }

  // 10. Padrão geral (neutro elegante)
  return {
    categoryLabel: 'PRAZO',
    cardClass:
      'bg-slate-50/80 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50',
    barClass: 'bg-slate-600 dark:bg-slate-500',
    badgeClass:
      'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300/60 dark:border-slate-700',
    dotClass: 'bg-slate-500',
  };
}
