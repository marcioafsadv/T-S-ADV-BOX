import { formatCnjMask } from '@/lib/djenUtils';

export interface ParsedEsajMovement {
  title: string;
  description_leiga: string;
  event_date: string;
}

export interface ParsedEsajProcess {
  process_number: string | null;
  court: string | null;
  comarca: string | null;
  lawsuit_class: string | null;
  value_of_cause: string | null;
  distribution_date: string | null;
  active_parties: string | null;
  passive_parties: string | null;
  movements: ParsedEsajMovement[];
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function brDateToIso(raw: string): string | null {
  const m = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function isActiveRole(role: string): boolean {
  const r = role
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return (
    r.includes('AUTOR') ||
    r.includes('REQTE') ||
    r.includes('REQUERENTE') ||
    r.includes('EXEQTE') ||
    r.includes('EXEQUENTE') ||
    r.includes('RECLAMANTE') ||
    r.includes('IMPETRANTE') ||
    r.includes('APELANTE') ||
    r.includes('AGRAVANTE') ||
    r.includes('EMBARGANTE') ||
    r.includes('QUERELLANTE') ||
    r.includes('QUERELANTE') ||
    r.includes('MINISTERIO') ||
    r.includes('JUSTICA') ||
    r.includes('REPRESENTANTE') ||
    r.includes('POLO ATIVO')
  );
}

function isPassiveRole(role: string): boolean {
  const r = role
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return (
    r.includes('REU') ||
    r.includes('REQDO') ||
    r.includes('REQDA') ||
    r.includes('REQUERID') ||
    r.includes('EXECTDO') ||
    r.includes('EXECTDA') ||
    r.includes('EXECUTAD') ||
    r.includes('RECLAMAD') ||
    r.includes('IMPETRAD') ||
    r.includes('APELAD') ||
    r.includes('AGRAVAD') ||
    r.includes('EMBARGAD') ||
    r.includes('AVERIGUAD') ||
    r.includes('INDICIAD') ||
    r.includes('INVESTIGAD') ||
    r.includes('ACUSAD') ||
    r.includes('DENUNCIAD') ||
    r.includes('INFRATOR') ||
    r.includes('QUERELAD') ||
    r.includes('POLO PASSIVO')
  );
}

function cleanPartyCell(raw: string): string {
  // Remove linhas de advogado ("Advogado: ...", "Advogada: ...", "Defensor ...")
  const cut = raw.split(/\bAdvogad[oa]s?\s*:|\bDefensor(?:a)?\s*(?:P[uú]blic[oa])?\s*:|\bOAB\s*:/i)[0];
  return cut.replace(/\s+/g, ' ').trim();
}

/**
 * Faz o parse do HTML retornado pela consulta pública do e-SAJ TJSP (cpopg/search.do).
 * Retorna `restricted: true` se o e-SAJ exigir login, senha do processo ou CAPTCHA.
 */
export function parseEsajHtml(
  html: string,
  formattedNumber: string
): { restricted: boolean; data: ParsedEsajProcess | null } {
  const lower = html.toLowerCase();

  // Respeita qualquer controle de acesso / segredo de justiça / CAPTCHA sem jamais tentar contornar
  if (
    lower.includes('g-recaptcha') ||
    lower.includes('h-captcha') ||
    lower.includes('captcha') ||
    lower.includes('processo em segredo de justi') ||
    lower.includes('digite a senha do processo') ||
    lower.includes('informe a senha do processo') ||
    lower.includes('identifica&ccedil;&atilde;o do usu') ||
    lower.includes('acesso restrito')
  ) {
    return { restricted: true, data: null };
  }

  const extractById = (id: string): string | null => {
    const regex = new RegExp(`id=["']${id}["'][^>]*>([\\s\\S]*?)<\\/`, 'i');
    const match = html.match(regex);
    if (!match) return null;
    const text = stripTags(match[1]);
    return text || null;
  };

  const classe = extractById('classeProcesso');
  const foro = extractById('foroProcesso');
  const vara = extractById('varaProcesso');
  const distRaw = extractById('dataHoraDistribuicaoProcesso');
  const valorRaw = extractById('valorAcaoProcesso');

  // Partes principais
  const activeList: string[] = [];
  const passiveList: string[] = [];
  const partesTableMatch = html.match(
    /<table[^>]*id=["']tablePartesPrincipais["'][^>]*>([\s\S]*?)<\/table>/i
  );
  if (partesTableMatch) {
    const rowMatches = partesTableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const row of rowMatches) {
      const cells = Array.from(row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((c) =>
        stripTags(c[1])
      );
      if (cells.length >= 2) {
        const role = cells[0].replace(/:$/, '').trim();
        const name = cleanPartyCell(cells[1]);
        if (!name) continue;
        if (isActiveRole(role) && !activeList.includes(name)) activeList.push(name);
        else if (isPassiveRole(role) && !passiveList.includes(name)) passiveList.push(name);
      }
    }
  }

  // Últimas movimentações
  const movements: ParsedEsajMovement[] = [];
  const movTableMatch = html.match(
    /<tbody[^>]*id=["']tabelaUltimasMovimentacoes["'][^>]*>([\s\S]*?)<\/tbody>/i
  );
  if (movTableMatch) {
    const rowMatches = movTableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const row of rowMatches) {
      const cells = Array.from(row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((c) =>
        stripTags(c[1])
      );
      const dateCell = cells.find((c) => /\d{2}\/\d{2}\/\d{4}/.test(c));
      const descCell = cells[cells.length - 1];
      if (dateCell && descCell && descCell !== dateCell) {
        const lines = descCell.split(/\s{2,}/).filter(Boolean);
        movements.push({
          title: (lines[0] || descCell).slice(0, 140),
          description_leiga: descCell.slice(0, 400),
          event_date: dateCell,
        });
      }
      if (movements.length >= 15) break;
    }
  }

  if (!classe && !vara && !foro && activeList.length === 0 && passiveList.length === 0) {
    return { restricted: false, data: null };
  }

  const courtCombined =
    vara && foro && !vara.toLowerCase().includes(foro.toLowerCase())
      ? `${vara} — ${foro}`
      : vara || foro || null;

  return {
    restricted: false,
    data: {
      process_number: formattedNumber,
      court: courtCombined,
      comarca: foro ? `${foro} / SP` : 'TJSP',
      lawsuit_class: classe,
      value_of_cause: valorRaw,
      distribution_date: distRaw ? brDateToIso(distRaw) : null,
      active_parties: activeList.length > 0 ? activeList.join(', ') : null,
      passive_parties: passiveList.length > 0 ? passiveList.join(', ') : null,
      movements,
    },
  };
}

/**
 * Faz o parse de texto copiado diretamente da tela do e-SAJ (Ctrl+A -> Ctrl+C),
 * ideal para processos sob segredo de justiça, Inquéritos Policiais ou acesso autenticado.
 */
export function parseEsajClipboardText(rawText: string): ParsedEsajProcess {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Número CNJ
  const cnjMatch = text.match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/);
  const processNumber = cnjMatch ? formatCnjMask(cnjMatch[0]) : null;

  // Helper: encontra o valor na mesma linha ("Classe: X" ou "Classe\tX") ou na linha seguinte
  const findFieldValue = (labelRegex: RegExp): string | null => {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const sameLine = line.match(
        new RegExp(`^${labelRegex.source}\\s*[:\\t]\\s*(.+)$`, 'i')
      );
      if (sameLine && sameLine[1].trim()) {
        return sameLine[1].trim();
      }
      if (new RegExp(`^${labelRegex.source}\\s*:?$`, 'i').test(line)) {
        const next = lines[i + 1];
        if (next && !/^(classe|assunto|foro|vara|juiz|distribui|controle|[aá]rea|valor)/i.test(next)) {
          return next.trim();
        }
      }
    }
    return null;
  };

  const classe = findFieldValue(/Classe/);
  const foro = findFieldValue(/Foro/);
  const vara = findFieldValue(/Vara/);
  const distRaw = findFieldValue(/Distribui[çc][ãa]o/);
  const valorRaw = findFieldValue(/Valor da a[çc][ãa]o|Valor da causa/);

  // 2. Partes do processo (ex.: "Autor\tJustiça Pública", "Averiguado\tWILTON RONY CORREIA")
  const activeList: string[] = [];
  const passiveList: string[] = [];

  const roleLabels =
    '(?:Autor(?:a)?|Reqte|Requerente|Exeqte|Exequente|Reclamante|Impetrante|Apelante|Agravante|Embargante|Querelante|Polo Ativo|R[ée]u|R[ée]|Reqd[oa]|Requerid[oa]|Exectd[oa]|Executad[oa]|Reclamad[oa]|Impetrad[oa]|Apelad[oa]|Agravad[oa]|Embargad[oa]|Averiguad[oa]|Indiciad[oa]|Investigad[oa]|Acusad[oa]|Denunciad[oa]|Infrator(?:a)?|Querelad[oa]|Polo Passivo)';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inlineMatch = line.match(new RegExp(`^(${roleLabels})\\s*[:\\t]\\s*(.+)$`, 'i'));
    let role = '';
    let value = '';
    if (inlineMatch) {
      role = inlineMatch[1];
      value = cleanPartyCell(inlineMatch[2]);
    } else {
      const soloMatch = line.match(new RegExp(`^(${roleLabels})\\s*:?$`, 'i'));
      if (soloMatch && lines[i + 1]) {
        role = soloMatch[1];
        value = cleanPartyCell(lines[i + 1]);
      }
    }

    if (role && value && value.length >= 2) {
      if (isActiveRole(role) && !activeList.includes(value)) activeList.push(value);
      else if (isPassiveRole(role) && !passiveList.includes(value)) passiveList.push(value);
    }
  }

  // 3. Movimentações ("17/12/2026\tCertidão de Remessa...")
  const movements: ParsedEsajMovement[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mInline = line.match(/^(\d{2}\/\d{2}\/\d{4})\s+(.{5,})$/);
    if (mInline) {
      movements.push({
        title: mInline[2].trim().slice(0, 140),
        description_leiga: mInline[2].trim().slice(0, 400),
        event_date: mInline[1],
      });
    } else if (/^\d{2}\/\d{2}\/\d{4}$/.test(line) && lines[i + 1] && !/^\d{2}\/\d{2}\/\d{4}$/.test(lines[i + 1])) {
      const title = lines[i + 1];
      const detail =
        lines[i + 2] && !/^\d{2}\/\d{2}\/\d{4}$/.test(lines[i + 2]) && lines[i + 2].length < 300
          ? `${title} — ${lines[i + 2]}`
          : title;
      movements.push({
        title: title.slice(0, 140),
        description_leiga: detail.slice(0, 400),
        event_date: line,
      });
    }
    if (movements.length >= 15) break;
  }

  const courtCombined =
    vara && foro && !vara.toLowerCase().includes(foro.toLowerCase())
      ? `${vara} — ${foro}`
      : vara || foro || null;

  const isSp = processNumber?.includes('.8.26.') || /\btjsp\b|s[ãa]o paulo-sp/i.test(text);
  const comarca = foro
    ? isSp && !/\/sp\b/i.test(foro)
      ? `${foro} / SP`
      : foro
    : isSp
      ? 'TJSP'
      : null;

  return {
    process_number: processNumber,
    court: courtCombined,
    comarca,
    lawsuit_class: classe,
    value_of_cause: valorRaw,
    distribution_date: distRaw ? brDateToIso(distRaw) : null,
    active_parties: activeList.length > 0 ? activeList.join(', ') : null,
    passive_parties: passiveList.length > 0 ? passiveList.join(', ') : null,
    movements,
  };
}
