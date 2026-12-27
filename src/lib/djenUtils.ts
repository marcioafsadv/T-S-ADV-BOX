import { addBusinessDays, parseLocalDate, toDateKey } from '@/lib/businessDays';

export interface DjenDestinatario {
  nome?: string;
  polo?: string;
}

export interface DjenAdvogadoWrapper {
  advogado?: {
    nome?: string;
    numero_oab?: string;
    uf_oab?: string;
  };
}

export interface DjenRawItem {
  id: number;
  data_disponibilizacao?: string;
  datadisponibilizacao?: string;
  siglaTribunal?: string;
  tipoComunicacao?: string;
  nomeOrgao?: string;
  texto?: string;
  numero_processo?: string;
  numeroprocessocommascara?: string;
  link?: string;
  tipoDocumento?: string;
  nomeClasse?: string;
  meiocompleto?: string;
  destinatarios?: DjenDestinatario[];
  destinatarioadvogados?: DjenAdvogadoWrapper[];
}

export interface DjenPublication {
  id: number;
  data_disponibilizacao: string; // YYYY-MM-DD
  data_br: string; // DD/MM/YYYY
  tribunal: string;
  orgao: string;
  tipo_comunicacao: string;
  tipo_documento: string;
  classe: string;
  numero_processo_limpo: string;
  processo_cnj: string;
  texto_limpo: string;
  link: string;
  polo_ativo: string;
  polo_passivo: string;
  advogados: { nome: string; oab: string }[];
  detected_deadline_days: number | null;
  is_hearing: boolean;
  suggested_fatal_date: string | null; // YYYY-MM-DD
  suggested_summary: string;
  extracted_hearing_date: string | null; // YYYY-MM-DD
  extracted_hearing_time: string | null; // HH:MM
  extracted_meeting_link: string | null;
  extracted_meeting_id: string | null;
  extracted_meeting_password: string | null;
}

export interface MonitoredOab {
  id: string;
  lawyer_name: string;
  oab_number: string;
  oab_uf: string;
  active: boolean;
}

export type DjenHandlingStatus = 'pendente' | 'lida' | 'prazo_lancado' | 'descartada';

export function formatCnjMask(rawDigits: string): string {
  const digits = String(rawDigits || '').replace(/\D/g, '');
  if (digits.length !== 20) return rawDigits || '';
  return `${digits.slice(0, 7)}-${digits.slice(7, 9)}.${digits.slice(9, 13)}.${digits.slice(13, 14)}.${digits.slice(14, 16)}.${digits.slice(16, 20)}`;
}

const HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  ccedil: 'ç',
  Ccedil: 'Ç',
  atilde: 'ã',
  Atilde: 'Ã',
  otilde: 'õ',
  Otilde: 'Õ',
  aacute: 'á',
  Aacute: 'Á',
  eacute: 'é',
  Eacute: 'É',
  iacute: 'í',
  Iacute: 'Í',
  oacute: 'ó',
  Oacute: 'Ó',
  uacute: 'ú',
  Uacute: 'Ú',
  acirc: 'â',
  Acirc: 'Â',
  ecirc: 'ê',
  Ecirc: 'Ê',
  icirc: 'î',
  Icirc: 'Î',
  ocirc: 'ô',
  Ocirc: 'Ô',
  ucirc: 'û',
  Ucirc: 'Û',
  agrave: 'à',
  Agrave: 'À',
  uuml: 'ü',
  Uuml: 'Ü',
  ordm: 'º',
  ordf: 'ª',
  sect: '§',
  deg: '°',
  ndash: '–',
  mdash: '—',
  ldquo: '"',
  rdquo: '"',
  lsquo: "'",
  rsquo: "'",
  laquo: '«',
  raquo: '»',
  copy: '©',
  reg: '®',
  bull: '•',
  hellip: '...',
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&([a-zA-Z0-9#]+);/g, (full, key) => HTML_ENTITIES[key] ?? full);
}

export function cleanDjenHtmlText(raw: string): string {
  if (!raw) return '';
  const withoutTags = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<\/td>\s*<td[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '');

  return decodeHtmlEntities(withoutTags)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function detectDeadlineInfo(
  cleanText: string,
  dataDisponibilizacao: string
): {
  detectedDays: number | null;
  isHearing: boolean;
  suggestedFatalDate: string | null;
  suggestedSummary: string;
} {
  const lower = cleanText.toLowerCase();
  const isHearing =
    /audi[êe]ncia|concilia[çc][ãa]o|instru[çc][ãa]o|per[íi]cia\s+m[ée]dica|designad[ao]\s+audi[êe]ncia/i.test(
      lower
    );

  // Detecta padrões comuns: "prazo: 05 dias", "prazo de 15 dias", "em 10 (dez) dias", "no prazo legal de 08 dias"
  const patterns = [
    /prazo(?:\s+(?:legal|comum|sucessivo|improrrog[áa]vel))?\s*(?:de|:)\s*(\d{1,2})\s*(?:\([^)]+\)\s*)?dias?/i,
    /em\s+(\d{1,2})\s*(?:\([^)]+\)\s*)?dias?\s*(?:[úu]teis|corridos)?/i,
    /(\d{1,2})\s*(?:\([^)]+\)\s*)?dias?\s+[úu]teis/i,
  ];

  let detectedDays: number | null = null;
  for (const re of patterns) {
    const match = cleanText.match(re);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n >= 1 && n <= 60) {
        detectedDays = n;
        break;
      }
    }
  }

  let suggestedFatalDate: string | null = null;
  if (detectedDays && dataDisponibilizacao) {
    // Regra Art. 224 §2º CPC: data da publicação = 1º dia útil seguinte à disponibilização; contagem inicia no dia útil seguinte
    const dispDate = parseLocalDate(dataDisponibilizacao);
    const pubDate = addBusinessDays(dispDate, 1, false);
    const fatal = addBusinessDays(pubDate, detectedDays, false);
    suggestedFatalDate = toDateKey(fatal);
  }

  // Sugestão curta de título para o prazo
  let suggestedSummary = 'Analisar intimação DJEN';
  if (isHearing) {
    suggestedSummary = 'Audiência designada (verificar data e horário na intimação)';
  } else if (/r[ée]plica|contesta[çc][ãa]o/i.test(lower)) {
    suggestedSummary = 'Manifestar-se sobre contestação / Réplica';
  } else if (/laudo\s+pericial|per[íi]cia/i.test(lower)) {
    suggestedSummary = 'Manifestar-se sobre laudo pericial';
  } else if (/recurso|apela[çc][ãa]o|agravo|embargos/i.test(lower)) {
    suggestedSummary = 'Analisar decisão / Interpor recurso cabível';
  } else if (/senten[çc]a/i.test(lower)) {
    suggestedSummary = 'Analisar sentença proferida nos autos';
  } else if (/pagamento|darf|gru|custas|guia/i.test(lower)) {
    suggestedSummary = 'Comprovar pagamento / recolhimento nos autos';
  } else if (/emenda|emendar/i.test(lower)) {
    suggestedSummary = 'Emendar petição inicial';
  } else if (/cumprimento\s+de\s+senten[çc]a|impugna[çc][ãa]o/i.test(lower)) {
    suggestedSummary = 'Manifestar-se em cumprimento de sentença';
  }

  return { detectedDays, isHearing, suggestedFatalDate, suggestedSummary };
}

export function extractHearingMetadata(cleanText: string): {
  hearingDate: string | null;
  hearingTime: string | null;
  meetingLink: string | null;
  meetingId: string | null;
  meetingPassword: string | null;
} {
  // 1. Link de videoconferência (Zoom, Teams, Meet, Webex, Jitsi, salas virtuais)
  const urlMatches = cleanText.match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
  let meetingLink: string | null = null;
  for (const rawUrl of urlMatches) {
    const cleaned = rawUrl.replace(/[.,;]+$/, '');
    if (
      /zoom\.us\/j\/|teams\.microsoft\.com|meet\.google\.com|webex\.com|jit\.si|whereby\.com|videoconferencia|audiencia|reuniao/i.test(
        cleaned
      ) &&
      !/jte\.csjt\.jus\.br|balcao-virtual/i.test(cleaned)
    ) {
      meetingLink = cleaned;
      break;
    }
  }

  // 2. ID da reunião (Zoom / Teams / Webex)
  const idMatch = cleanText.match(/id\s+da\s+reuni[ãa]o\s*:\s*([0-9\s-]{6,22})/i);
  const meetingId = idMatch ? idMatch[1].trim() : null;

  // 3. Senha de acesso / Código de acesso
  const pwdMatch = cleanText.match(
    /(?:senha\s+de\s+acesso|senha\s+da\s+reuni[ãa]o|senha|passcode|c[óo]digo\s+de\s+acesso)\s*:\s*([A-Za-z0-9@#._-]{3,24})/i
  );
  const meetingPassword = pwdMatch ? pwdMatch[1].trim() : null;

  // 4. Data e hora da audiência (ex: "para o dia 12/02/2027 12:50", "dia 12/02/2027 às 14h30")
  let hearingDate: string | null = null;
  let hearingTime: string | null = null;

  const dateTimePatterns = [
    /(?:audi[êe]ncia[^.\n]{0,80}?|para\s+o\s+dia\s+|designad[ao]\s+para\s+(?:o\s+dia\s+)?)(\d{2})\/(\d{2})\/(\d{4})(?:\s*(?:[àa]s\s*|\s+)(\d{1,2})[:h](\d{2}))?/i,
    /hora\s*:\s*(\d{1,2})\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\.?\s+(\d{4})\s+(\d{1,2}):(\d{2})/i,
  ];

  const dtMatch = cleanText.match(dateTimePatterns[0]);
  if (dtMatch) {
    hearingDate = `${dtMatch[3]}-${dtMatch[2]}-${dtMatch[1]}`;
    if (dtMatch[4] && dtMatch[5]) {
      hearingTime = `${dtMatch[4].padStart(2, '0')}:${dtMatch[5]}`;
    }
  } else {
    const ptMatch = cleanText.match(dateTimePatterns[1]);
    if (ptMatch) {
      const mMap: Record<string, string> = {
        jan: '01', fev: '02', mar: '03', abr: '04', mai: '05', jun: '06',
        jul: '07', ago: '08', set: '09', out: '10', nov: '11', dez: '12',
      };
      const mm = mMap[ptMatch[2].toLowerCase()];
      if (mm) {
        hearingDate = `${ptMatch[3]}-${mm}-${ptMatch[1].padStart(2, '0')}`;
        hearingTime = `${ptMatch[4].padStart(2, '0')}:${ptMatch[5]}`;
      }
    }
  }

  return { hearingDate, hearingTime, meetingLink, meetingId, meetingPassword };
}

export function normalizeDjenItem(item: DjenRawItem): DjenPublication {
  const textoLimpo = cleanDjenHtmlText(item.texto || '');
  const dataIso = item.data_disponibilizacao || '';
  const dataBr =
    item.datadisponibilizacao ||
    (dataIso ? parseLocalDate(dataIso).toLocaleDateString('pt-BR') : '');

  const cnj = item.numeroprocessocommascara || formatCnjMask(item.numero_processo || '');
  const cleanDigits = String(item.numero_processo || cnj).replace(/\D/g, '');

  const dest = Array.isArray(item.destinatarios) ? item.destinatarios : [];
  const poloAtivo = dest
    .filter((d) => String(d.polo || '').toUpperCase() === 'A')
    .map((d) => String(d.nome || '').trim())
    .filter(Boolean)
    .join(', ');
  const poloPassivo = dest
    .filter((d) => String(d.polo || '').toUpperCase() === 'P')
    .map((d) => String(d.nome || '').trim())
    .filter(Boolean)
    .join(', ');

  const advs = Array.isArray(item.destinatarioadvogados)
    ? item.destinatarioadvogados
        .map((w) => w.advogado)
        .filter((a): a is NonNullable<typeof a> => !!a?.nome)
        .map((a) => ({
          nome: a.nome || '',
          oab: a.numero_oab ? `${a.numero_oab}/${a.uf_oab || ''}` : '',
        }))
    : [];

  const detected = detectDeadlineInfo(textoLimpo, dataIso);
  const hearingMeta = extractHearingMetadata(textoLimpo);

  return {
    id: item.id,
    data_disponibilizacao: dataIso,
    data_br: dataBr,
    tribunal: item.siglaTribunal || 'DJEN',
    orgao: item.nomeOrgao || 'Órgão Julgador',
    tipo_comunicacao: item.tipoComunicacao || 'Comunicação',
    tipo_documento: item.tipoDocumento || '',
    classe: item.nomeClasse || 'Processo Judicial',
    numero_processo_limpo: cleanDigits,
    processo_cnj: cnj,
    texto_limpo: textoLimpo,
    link: item.link || '',
    polo_ativo: poloAtivo,
    polo_passivo: poloPassivo,
    advogados: advs,
    detected_deadline_days: detected.detectedDays,
    is_hearing: detected.isHearing,
    suggested_fatal_date: hearingMeta.hearingDate || detected.suggestedFatalDate,
    suggested_summary: detected.suggestedSummary,
    extracted_hearing_date: hearingMeta.hearingDate,
    extracted_hearing_time: hearingMeta.hearingTime,
    extracted_meeting_link: hearingMeta.meetingLink,
    extracted_meeting_id: hearingMeta.meetingId,
    extracted_meeting_password: hearingMeta.meetingPassword,
  };
}

export interface AggregatedProcessFromDjen {
  process_number: string;
  court: string | null;
  comarca: string | null;
  lawsuit_class: string | null;
  distribution_date: string | null;
  active_parties: string | null;
  passive_parties: string | null;
  movements: {
    title: string;
    description_leiga: string;
    event_date: string;
  }[];
}

function normalizeUpperClass(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const letters = trimmed.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  const upperCount = (letters.match(/[A-ZÀ-Ý]/g) || []).length;
  if (letters.length > 0 && upperCount / letters.length >= 0.7) {
    return trimmed.toLocaleUpperCase('pt-BR');
  }
  return trimmed;
}

export function aggregateDjenProcessItems(
  items: DjenRawItem[],
  fallbackProcessNumber?: string
): AggregatedProcessFromDjen | null {
  if (!Array.isArray(items) || items.length === 0) return null;

  const sorted = [...items].sort((a, b) =>
    String(b.data_disponibilizacao || '').localeCompare(String(a.data_disponibilizacao || ''))
  );

  const firstMasked =
    sorted.find((i) => i.numeroprocessocommascara)?.numeroprocessocommascara ||
    formatCnjMask(sorted[0]?.numero_processo || fallbackProcessNumber || '');

  const court = sorted.find((i) => i.nomeOrgao?.trim())?.nomeOrgao?.trim() || null;
  const comarca = sorted.find((i) => i.siglaTribunal?.trim())?.siglaTribunal?.trim() || null;
  const rawClass = sorted.find((i) => i.nomeClasse?.trim())?.nomeClasse?.trim() || '';
  const lawsuitClass = rawClass ? normalizeUpperClass(rawClass) : null;

  const activeSeen = new Map<string, string>();
  const passiveSeen = new Map<string, string>();

  let distributionDate: string | null = null;
  const movements: { title: string; description_leiga: string; event_date: string }[] = [];

  for (const item of sorted) {
    const dest = Array.isArray(item.destinatarios) ? item.destinatarios : [];
    for (const d of dest) {
      const name = String(d.nome || '').trim();
      if (!name) continue;
      const key = name.toLocaleLowerCase('pt-BR');
      const polo = String(d.polo || '').toUpperCase();
      if (polo === 'A' && !activeSeen.has(key)) {
        activeSeen.set(key, name);
      } else if (polo === 'P' && !passiveSeen.has(key)) {
        passiveSeen.set(key, name);
      }
    }

    const cleanText = cleanDjenHtmlText(item.texto || '');

    if (!distributionDate && cleanText) {
      const distMatch =
        cleanText.match(/distribu[íi]d[oa][^.\n]{0,120}?na\s+data\s+de\s+(\d{2})\/(\d{2})\/(\d{4})/i) ||
        cleanText.match(/distribu[íi]d[oa][^.\n]{0,80}?(?:em|dia)\s+(\d{2})\/(\d{2})\/(\d{4})/i) ||
        cleanText.match(/data\s+de\s+(?:autua[çc][ãa]o|distribui[çc][ãa]o)\s*[:\-]?\s*(\d{2})\/(\d{2})\/(\d{4})/i);
      if (distMatch) {
        distributionDate = `${distMatch[3]}-${distMatch[2]}-${distMatch[1]}`;
      }
    }

    const tipoCom = (item.tipoComunicacao || 'Publicação DJEN').trim();
    const tipoDoc = (item.tipoDocumento || '').trim();
    const title =
      tipoDoc && tipoDoc.toLowerCase() !== 'outros' && tipoDoc.toLowerCase() !== tipoCom.toLowerCase()
        ? `${tipoCom} — ${tipoDoc}`
        : tipoCom;

    const eventDate = item.data_disponibilizacao
      ? parseLocalDate(item.data_disponibilizacao).toLocaleDateString('pt-BR', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : item.datadisponibilizacao || new Date().toLocaleDateString('pt-BR');

    const desc = cleanText
      ? cleanText.length > 600
        ? `${cleanText.slice(0, 597)}...`
        : cleanText
      : 'Comunicação registrada no Diário de Justiça Eletrônico Nacional (DJEN).';

    movements.push({
      title,
      description_leiga: desc,
      event_date: eventDate,
    });
  }

  return {
    process_number: firstMasked || fallbackProcessNumber || '',
    court,
    comarca,
    lawsuit_class: lawsuitClass,
    distribution_date: distributionDate,
    active_parties: activeSeen.size > 0 ? Array.from(activeSeen.values()).join(', ') : null,
    passive_parties: passiveSeen.size > 0 ? Array.from(passiveSeen.values()).join(', ') : null,
    movements,
  };
}
