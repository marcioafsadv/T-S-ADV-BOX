import { formatCnjMask } from '@/lib/djenUtils';

export interface ParsedEsajMovement {
  title: string;
  description_leiga: string;
  event_date: string;
}

export interface ParsedEsajProcess {
  detected_system?: 'eproc' | 'esaj' | 'pje' | 'generico';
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

const EPROC_PARTY_SIG_RE =
  /([^\t\n]+?)\s*\(\s*[\d./-]{11,18}\s*\)\s*-\s*Pessoa\s+(?:F[ií]sica|Jur[ií]dica)/gi;

const EPROC_UI_NOISE_RE =
  /^(?:hist[óo]rico\b.*|ver\s+hist[óo]rico\b.*|parte\s+ativa\s+no\s+domic[íi]lio\s+judicial.*|domic[íi]lio\s+judicial\s+eletr[ôo]nico.*|-\s*dje$|dje$|consulta\s+de\s+endere[çc]os.*|op[çc][ãa]o\s+por\s+ju[íi]zo\s+100%\s+digital.*|expandir$|recolher$|novo$|lembretes$|assuntos$|a[çc][õo]es$|download\s+completo$|nova\s+consulta$|imprimir$|voltar$|filtros$|pesquisar\s+nos\s+eventos.*)$/i;

function stripInlineEprocNoise(raw: string): string {
  return raw
    .replace(
      /Hist[óo]rico\s+(?:Classe\/Compet[êe]ncia|[ÓO]rg[ãa]o\s+Julgador|do\s+Valor\s+da\s+Causa|de\s+Situa[çc][ãa]o|Juiz(?:\(a\))?|de\s+Autua[çc][ãa]o)/gi,
      ''
    )
    .replace(/Parte\s+ativa\s+no\s+Domic[íi]lio\s+Judicial\s+Eletr[ôo]nico(?:\s*-\s*DJE)?/gi, '')
    .replace(/Domic[íi]lio\s+Judicial\s+Eletr[ôo]nico(?:\s*-\s*DJE)?/gi, '')
    .replace(/^\s*(?:Expandir|Recolher|Exibir\s+detalhes|Consulta\s+de\s+Endere[çc]os|Endere[çc]o|Detalhes\s+da\s+parte)\s*[:|-]?\s+/i, '');
}

function isEprocNoiseLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  // NUNCA descarta uma linha que contenha uma parte do eproc (CPF/CNPJ - Pessoa Física/Jurídica) ou nº CNJ
  if (/\(\s*[\d./-]{11,18}\s*\)\s*-\s*Pessoa\s+(?:F[ií]sica|Jur[ií]dica)/i.test(t)) return false;
  if (/(?<!\d)\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}(?!\d)/.test(t)) return false;
  return EPROC_UI_NOISE_RE.test(t);
}

function cleanPartyCell(raw: string): string {
  // Remove ruído de ícones/tooltips do eproc
  let cut = stripInlineEprocNoise(raw);
  // Remove linhas de advogado ("Advogado: ...", "Advogada: ...", "Defensor ...", "Tipo de Usuário: ADVOGADO")
  cut = cut.split(
    /\bAdvogad[oa]s?\s*:|\bDefensor(?:a)?\s*(?:P[uú]blic[oa])?\s*:|\bOAB\s*:|\bTipo\s+de\s+Usu[aá]rio\s*:/i
  )[0];
  // Remove sufixo do eproc e tudo o que vier colado depois dele (ex.: primeiro advogado na mesma linha):
  // "( 18.325.147/0001-17 ) - Pessoa Jurídica ANTONIO WASHINGTON... SP432030 Tipo de Usuário: ADVOGADO"
  cut = cut.replace(
    /\(\s*[\d./-]{11,18}\s*\)\s*(?:-\s*Pessoa\s+(?:F[ií]sica|Jur[ií]dica))?.*$/i,
    ''
  );
  // Remove sufixo PJe: "- CPF: 000.000.000-00 (AUTOR)" ou "- CNPJ: ..."
  cut = cut.replace(/\s*-\s*(?:CPF|CNPJ)\s*:\s*[\d./-]+.*$/i, '');
  cut = cut.replace(/\s*-\s*Pessoa\s+(?:F[ií]sica|Jur[ií]dica).*$/i, '');
  // Remove pontuações soltas nas pontas (ex.: "- DJE" ou "- ")
  return cut.replace(/^[-–—:,;\s]+/, '').replace(/\s+/g, ' ').replace(/[-–—:,;\s]+$/, '').trim();
}

function isLawyerOrNoiseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length < 3) return true;
  if (isEprocNoiseLine(trimmed)) return true;
  // Linha de advogado no eproc: "Tipo de Usuário: ADVOGADO" ou código OAB ("SP385787", "SP432030", "OAB/SP 385787")
  if (/Tipo\s+de\s+Usu[aá]rio\s*:\s*ADVOGADO/i.test(trimmed)) {
    return true;
  }
  if (/\b(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*\d{4,7}[A-Z]?\b/i.test(trimmed)) {
    return true;
  }
  if (/^(?:Advogad[oa]s?|Defensor|Procurador|OAB|Minist[eé]rio P[uú]blico\s*-?\s*Fiscal|Intima[çc][ãa]o|Citar|Endere[çc]o|Sem advogado|Parte\s+ativa\b|Hist[óo]rico\b|-\s*DJE$|DJE$)/i.test(trimmed)) {
    return true;
  }
  return false;
}

function extractComarcaFromCourt(court: string | null, isSp: boolean): string | null {
  if (!court) return isSp ? 'TJSP' : null;
  const comarcaMatch = court.match(/Comarca\s+de\s+([^-\n/]+)/i);
  if (comarcaMatch && comarcaMatch[1].trim()) {
    const city = comarcaMatch[1].trim();
    return isSp && !/\/sp\b/i.test(city) ? `${city} / SP` : city;
  }
  const regionalMatch = court.match(/Regional\s+[IVX0-9]+\s*-\s*([^-\n/]+)/i);
  if (regionalMatch && regionalMatch[1].trim()) {
    const reg = regionalMatch[1].trim();
    return isSp ? `São Paulo (${reg}) / SP` : reg;
  }
  const foroMatch = court.match(/Foro\s+(?:Regional\s+[IVX0-9]+\s*-\s*)?(?:de\s+)?([^-\n/]+)/i);
  if (foroMatch && foroMatch[1].trim()) {
    const f = foroMatch[1].trim();
    return isSp && !/\/sp\b/i.test(f) ? `${f} / SP` : f;
  }
  return isSp ? 'TJSP' : null;
}

function inferTribunalLabelFromCnj(cnj: string | null): string | null {
  if (!cnj) return null;
  const clean = cnj.replace(/\D/g, '');
  if (clean.length !== 20) return null;
  const j = clean.slice(13, 14);
  const tr = clean.slice(14, 16);
  if (j === '8' && tr === '26') return 'TJSP';
  if (j === '5') return `TRT-${parseInt(tr, 10)}`;
  if (j === '4') return `TRF-${parseInt(tr, 10)}`;
  return null;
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
 * Faz o parse de texto copiado diretamente da tela do eproc (TJSP/TRF/TJRS/TJSC),
 * e-SAJ (TJSP) ou PJe (Ctrl+A -> Ctrl+C), inclusive processos novos no eproc,
 * Inquéritos Policiais ou sob segredo de justiça.
 */
export function parseEsajClipboardText(rawText: string): ParsedEsajProcess {
  // Limpa tooltips/alt-text de ícones do eproc (ex.: "Histórico Órgão Julgador", "Parte ativa no Domicílio Judicial Eletrônico")
  // preservando quebras de linha e separadores \t de tabelas!
  const text = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .split('\t')
        .map((cell) => stripInlineEprocNoise(cell).trim())
        .join('\t')
        .replace(/\t+$/g, '')
    )
    .filter((line) => {
      const onlyTabsRemoved = line.replace(/\t+/g, '').trim();
      return onlyTabsRemoved.length > 0 && !isEprocNoiseLine(onlyTabsRemoved);
    })
    .join('\n');

  const rawLines = text.split('\n');
  const lines = rawLines.map((l) => l.trim()).filter(Boolean);

  // Detecta o sistema de origem para feedback claro ao advogado
  const isEproc =
    /consulta processual\s*-\s*detalhes do processo|classe da a[çc][ãa]o|data de autua[çc][ãa]o|partes e representantes|jus\.br|eproc/i.test(
      rawText
    );
  const isPje = !isEproc && /classe judicial|autuado em|polo ativo|polo passivo/i.test(rawText);
  const isEsaj = !isEproc && !isPje && /\bforo\b|\bvara\b|dados do processo|e-?saj/i.test(rawText);
  const detectedSystem: ParsedEsajProcess['detected_system'] = isEproc
    ? 'eproc'
    : isPje
      ? 'pje'
      : isEsaj
        ? 'esaj'
        : 'generico';

  // 1. Número CNJ (prioriza o nº logo após "Nº do processo", mesmo colado sem espaço como "Nº do processo4032927-...",
  // evitando capturar um processo relacionado mais abaixo na tela do eproc!)
  const labeledCnj = text.match(
    /n[º°o]?\s*do\s*processo[\s:\t\n]*(\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}|\d{20})(?!\d)/i
  );
  const cnjMatch = labeledCnj
    ? labeledCnj
    : text.match(/(?<!\d)(\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})(?!\d)/);
  const processNumber = cnjMatch ? formatCnjMask(cnjMatch[1]) : null;

  // Helper A: pares tabulares do eproc/PJe onde linha i tem cabeçalhos separados por \t e linha i+1 tem os valores correspondentes
  const tabularFields = new Map<string, string>();
  for (let i = 0; i < rawLines.length - 1; i++) {
    const headerRow = rawLines[i];
    if (!headerRow.includes('\t')) continue;
    const headers = headerRow
      .split('\t')
      .map((c) => c.trim().replace(/:$/, ''))
      .filter((c) => c.length > 0);
    if (headers.length < 2) continue;

    let nextIdx = i + 1;
    while (nextIdx < rawLines.length && !rawLines[nextIdx].replace(/\t+/g, '').trim()) nextIdx++;
    if (nextIdx >= rawLines.length) continue;

    const valRow = rawLines[nextIdx];
    const values = valRow
      .split('\t')
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    if (values.length >= 2) {
      headers.forEach((h, idx) => {
        const normH = h
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();
        const v = values[idx];
        if (v && !isEprocNoiseLine(v) && !tabularFields.has(normH)) {
          tabularFields.set(normH, v);
        }
      });
    }
  }

  const getTabular = (keys: string[]): string | null => {
    for (const k of keys) {
      for (const [hk, hv] of tabularFields.entries()) {
        if (hk === k || hk.startsWith(k)) return hv;
      }
    }
    return null;
  };

  // Helper B: encontra o valor na mesma linha ("Classe: X" ou "Classe\tX") ou na linha seguinte válida
  const findFieldValue = (labelRegex: RegExp): string | null => {
    const headerGuard =
      /^(n[º°o]?\s*do\s*processo|classe(?:\s+da\s+a[çc][ãa]o|\s+judicial)?|compet[êe]ncia|situa[çc][ãa]o|assunto|[óo]rg[ãa]o\s+julgador|foro|vara|juiz(?:\(a\))?|distribui[çc][ãa]o|data\s+de\s+autua[çc][ãa]o|autuado\s+em|controle|[aá]rea|valor\s+da\s+(?:a[çc][ãa]o|causa)|lembretes|partes\s+e\s+representantes)$/i;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const sameLine = line.match(
        new RegExp(`^(?:${labelRegex.source})\\s*[:\\t]\\s*(.+)$`, 'i')
      );
      if (sameLine?.[1]?.trim()) {
        const firstTabCell = sameLine[1].split('\t').map((s) => s.trim()).find(Boolean) || '';
        if (firstTabCell && !headerGuard.test(firstTabCell) && !isEprocNoiseLine(firstTabCell)) {
          return firstTabCell;
        }
      }
      if (new RegExp(`^(?:${labelRegex.source})\\s*:?$`, 'i').test(line)) {
        for (let k = i + 1; k <= Math.min(lines.length - 1, i + 3); k++) {
          const candidate = lines[k].split('\t').map((s) => s.trim()).find(Boolean) || '';
          if (!candidate || isEprocNoiseLine(candidate)) continue;
          if (headerGuard.test(candidate)) break;
          return candidate;
        }
      }
    }
    return null;
  };

  const classe =
    getTabular(['classe da acao', 'classe judicial', 'classe']) ||
    findFieldValue(/Classe(?:\s+da\s+a[çc][ãa]o|\s+judicial)?/);
  const orgaoJulgador =
    getTabular(['orgao julgador']) || findFieldValue(/[ÓO]rg[ãa]o\s+Julgador/);
  const foro = findFieldValue(/Foro/);
  const vara = findFieldValue(/Vara/);
  const distRaw =
    getTabular(['data de autuacao', 'autuado em', 'distribuicao']) ||
    findFieldValue(/Data\s+de\s+autua[çc][ãa]o|Autuado\s+em|Distribui[çc][ãa]o/);
  const valorCandidate =
    getTabular(['valor da causa', 'valor da acao']) ||
    findFieldValue(/Valor\s+da\s+(?:a[çc][ãa]o|causa)/);
  // Só aceita Valor da Causa se contiver número (evita pegar rótulos/tooltips como "Histórico do Valor da Causa")
  const valorRaw = valorCandidate && /\d/.test(valorCandidate) ? valorCandidate : null;

  // 2. Partes do processo
  const activeList: string[] = [];
  const passiveList: string[] = [];

  const pushUnique = (target: string[], rawName: string) => {
    const hasEprocPartySig = /\(\s*[\d./-]{11,18}\s*\)\s*-\s*Pessoa\s+(?:F[ií]sica|Jur[ií]dica)/i.test(
      rawName
    );
    const cleaned = cleanPartyCell(rawName);
    if (!cleaned || cleaned.length < 2) return;
    if ((!hasEprocPartySig && isLawyerOrNoiseLine(rawName)) || isLawyerOrNoiseLine(cleaned)) return;
    if (/^(exequente|executado|autor|r[ée]u|requerente|requerido|reclamante|reclamado|partes e representantes|informa[çc][õo]es adicionais|a[çc][õo]es|eventos)$/i.test(cleaned)) {
      return;
    }
    if (!target.includes(cleaned)) target.push(cleaned);
  };

  const roleLabels =
    '(?:Autor(?:a)?|Reqte|Requerente|Exeqte|Exequente|Reclamante|Impetrante|Apelante|Agravante|Embargante|Querelante|Inventariante|Polo Ativo|R[ée]u|R[ée]|Reqd[oa]|Requerid[oa]|Exectd[oa]|Executad[oa]|Reclamad[oa]|Impetrad[oa]|Apelad[oa]|Agravad[oa]|Embargad[oa]|Averiguad[oa]|Indiciad[oa]|Investigad[oa]|Acusad[oa]|Denunciad[oa]|Infrator(?:a)?|Querelad[oa]|Esp[óo]lio|Polo Passivo)';

  // 2A. Tabela 2 colunas do eproc: cabeçalho "EXEQUENTE\tEXECUTADO" (1 linha com tab) OU
  // cabeçalho empilhado em 2 linhas consecutivas ("EXEQUENTE\nEXECUTADO", formato real do Ctrl+A no eproc TJSP).
  const stopSectionRe =
    /^(?:informa[çc][õo]es\s+adicionais|a[çc][õo]es\b|eventos\b|movimenta[çc][õo]es\b|processos\s+relacionados|documentos\b|peti[çc][õo]es\b)/i;
  const soloRoleRe = new RegExp(`^${roleLabels}$`, 'i');

  for (let i = 0; i < rawLines.length; i++) {
    const row = rawLines[i].trim();
    let bodyStartIdx = -1;

    if (row.includes('\t')) {
      const cols = row.split('\t').map((c) => c.trim().replace(/:$/, '')).filter(Boolean);
      if (cols.length === 2 && isActiveRole(cols[0]) && isPassiveRole(cols[1])) {
        bodyStartIdx = i + 1;
      }
    } else if (i + 1 < rawLines.length) {
      const firstRole = row.replace(/:$/, '').trim();
      const secondRole = rawLines[i + 1].trim().replace(/:$/, '').trim();
      if (
        soloRoleRe.test(firstRole) &&
        soloRoleRe.test(secondRole) &&
        isActiveRole(firstRole) &&
        isPassiveRole(secondRole)
      ) {
        bodyStartIdx = i + 2;
      }
    }

    if (bodyStartIdx !== -1) {
      // Coleta todas as linhas da tabela de partes até a próxima seção do eproc
      const bodyLines: string[] = [];
      for (let j = bodyStartIdx; j < rawLines.length; j++) {
        const probe = rawLines[j].trim();
        if (!probe) continue;
        if (stopSectionRe.test(probe)) break;
        // Se outra tabela de 2 colunas de papéis começar, para aqui
        if (probe.includes('\t')) {
          const nextCols = probe.split('\t').map((c) => c.trim());
          if (nextCols.length === 2 && isActiveRole(nextCols[0]) && isPassiveRole(nextCols[1])) {
            break;
          }
        }
        bodyLines.push(rawLines[j]);
      }

      // Normaliza casos em que o navegador coloca \t ou quebra de linha entre o nome da parte e "( CPF/CNPJ ) - Pessoa..."
      const normalizedBodyLines: string[] = [];
      for (const rawBl of bodyLines) {
        const glued = rawBl.replace(
          /\t+(\(\s*[\d./-]{11,18}\s*\)\s*-\s*Pessoa\s+(?:F[ií]sica|Jur[ií]dica))/gi,
          ' $1'
        );
        if (
          /^\(\s*[\d./-]{11,18}\s*\)\s*-\s*Pessoa\s+(?:F[ií]sica|Jur[ií]dica)/i.test(glued.trim()) &&
          normalizedBodyLines.length > 0
        ) {
          normalizedBodyLines[normalizedBodyLines.length - 1] =
            `${normalizedBodyLines[normalizedBodyLines.length - 1]} ${glued.trim()}`;
        } else {
          normalizedBodyLines.push(glued);
        }
      }

      const bodyRaw = normalizedBodyLines.join('\n');

      // 2A-1 (Prioridade máxima para eproc): extrai APENAS entradas com assinatura oficial do eproc
      // "NOME DA PARTE ( CPF/CNPJ ) - Pessoa Física/Jurídica", impedindo que advogados ou ícones entrem como parte!
      const extractSignedParties = (chunk: string): string[] => {
        const found: string[] = [];
        const matches = chunk.matchAll(new RegExp(EPROC_PARTY_SIG_RE.source, 'gi'));
        for (const m of matches) {
          let rawCandidate = m[1];
          // Caso um advogado tenha ficado colado ANTES da 2ª parte na mesma linha
          rawCandidate = rawCandidate
            .replace(/^.*Tipo\s+de\s+Usu[aá]rio\s*:\s*ADVOGADO\s*/i, '')
            .replace(
              /^.*\b(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*\d{4,7}[A-Z]?\s+/i,
              ''
            );
          const cleaned = cleanPartyCell(rawCandidate);
          if (cleaned && cleaned.length >= 2 && !isLawyerOrNoiseLine(cleaned) && !found.includes(cleaned)) {
            found.push(cleaned);
          }
        }
        return found;
      };

      // Verifica se uma linha com parte assinada também termina com um advogado colado logo após "- Pessoa Física/Jurídica"
      const hasTrailingLawyerAfterParty = (line: string): boolean => {
        let lastEnd = -1;
        for (const m of line.matchAll(new RegExp(EPROC_PARTY_SIG_RE.source, 'gi'))) {
          lastEnd = (m.index ?? 0) + m[0].length;
        }
        if (lastEnd < 0) return false;
        const tail = line.slice(lastEnd).trim();
        if (!tail) return false;
        return (
          /Tipo\s+de\s+Usu[aá]rio\s*:\s*ADVOGADO/i.test(tail) ||
          /\b(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*\d{4,7}[A-Z]?\b/i.test(
            tail
          )
        );
      };

      const allSignedParties = extractSignedParties(bodyRaw);
      if (allSignedParties.length > 0) {
        // Verifica se há linhas com tab separando a coluna da esquerda (Polo Ativo) da coluna da direita (Polo Passivo)
        let splitHandled = false;
        for (const bl of normalizedBodyLines) {
          if (!bl.includes('\t')) continue;
          const tabParts = bl.split('\t');
          const leftSigned = extractSignedParties(tabParts[0] || '');
          const rightSigned = extractSignedParties(tabParts.slice(1).join(' '));
          if (leftSigned.length > 0 || rightSigned.length > 0) {
            leftSigned.forEach((p) => pushUnique(activeList, p));
            rightSigned.forEach((p) => pushUnique(passiveList, p));
            splitHandled = true;
          }
        }

        if (splitHandled) {
          // Captura também partes assinadas em linhas sem tab:
          // - Se a linha não tem \t, ela pertence à coluna esquerda (Polo Ativo) a menos que o Polo Ativo já tenha sido preenchido e o Passivo esteja vazio
          for (const bl of normalizedBodyLines) {
            if (bl.includes('\t')) continue;
            const signedOnLine = extractSignedParties(bl);
            if (signedOnLine.length === 0) continue;
            signedOnLine.forEach((p) => {
              if (!activeList.includes(p) && !passiveList.includes(p)) {
                if (activeList.length === 0 || passiveList.length > 0) {
                  pushUnique(activeList, p);
                } else {
                  pushUnique(passiveList, p);
                }
              }
            });
          }
        } else {
          // Sem tab nas linhas das partes: separa pelo bloco de advogados entre polo ativo e polo passivo
          // (incluindo o caso real do eproc em que o 1º advogado vem colado na mesma linha após "- Pessoa Jurídica/Física")
          let seenLawyerAfterActive = false;
          for (const bl of normalizedBodyLines) {
            const signedOnLine = extractSignedParties(bl);
            if (signedOnLine.length > 0) {
              if (
                signedOnLine.length === 2 &&
                activeList.length === 0 &&
                passiveList.length === 0 &&
                !seenLawyerAfterActive
              ) {
                pushUnique(activeList, signedOnLine[0]);
                pushUnique(passiveList, signedOnLine[1]);
                seenLawyerAfterActive = true;
              } else {
                signedOnLine.forEach((p) => {
                  if (!seenLawyerAfterActive) pushUnique(activeList, p);
                  else pushUnique(passiveList, p);
                });
                if (!seenLawyerAfterActive && activeList.length > 0 && hasTrailingLawyerAfterParty(bl)) {
                  seenLawyerAfterActive = true;
                }
              }
            } else if (isLawyerOrNoiseLine(bl) && activeList.length > 0) {
              seenLawyerAfterActive = true;
            }
          }
          if (passiveList.length === 0 && activeList.length >= 2) {
            const last = activeList.pop();
            if (last) passiveList.push(last);
          }
        }
        break;
      }

      if (bodyRaw.includes('\t')) {
        const linesWithTab = bodyLines.filter((l) => l.includes('\t'));
        if (linesWithTab.length === 1) {
          const tabIdx = bodyRaw.indexOf('\t');
          const leftChunk = bodyRaw.slice(0, tabIdx);
          const rightChunk = bodyRaw.slice(tabIdx + 1);
          leftChunk.split('\n').forEach((l) => pushUnique(activeList, l));
          rightChunk.split('\n').forEach((l) => pushUnique(passiveList, l));
        } else {
          for (const bl of bodyLines) {
            if (bl.includes('\t')) {
              const parts = bl.split('\t').map((p) => p.trim()).filter(Boolean);
              if (parts.length >= 2) {
                pushUnique(activeList, parts[0]);
                pushUnique(passiveList, parts[parts.length - 1]);
              } else if (parts.length === 1) {
                if (passiveList.length === 0) pushUnique(activeList, parts[0]);
                else pushUnique(passiveList, parts[0]);
              }
            } else {
              if (passiveList.length === 0) pushUnique(activeList, bl);
              else pushUnique(passiveList, bl);
            }
          }
        }
      } else {
        // Sem \t na tabela de partes (alguns navegadores empilham): separa polo ativo dos réus após bloco de advogados
        let seenLawyerAfterActive = false;
        for (const bl of bodyLines) {
          if (isLawyerOrNoiseLine(bl)) {
            if (activeList.length > 0) seenLawyerAfterActive = true;
            continue;
          }
          if (!seenLawyerAfterActive) pushUnique(activeList, bl);
          else pushUnique(passiveList, bl);
        }
        if (passiveList.length === 0 && activeList.length >= 2) {
          const last = activeList.pop();
          if (last) passiveList.push(last);
        }
      }
      break;
    }
  }

  // 2B. Blocos empilhados (eproc mobile/Firefox, PJe "Polo ativo / Polo passivo", e-SAJ "Autor: ...")
  if (activeList.length === 0 && passiveList.length === 0) {
    let currentSide: 'active' | 'passive' | null = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (stopSectionRe.test(line)) {
        currentSide = null;
        continue;
      }

      const inlineMatch = line.match(new RegExp(`^(${roleLabels})\\s*[:\\t]\\s*(.+)$`, 'i'));
      if (inlineMatch) {
        const role = inlineMatch[1];
        const value = inlineMatch[2];
        if (isActiveRole(role)) {
          currentSide = 'active';
          pushUnique(activeList, value);
        } else if (isPassiveRole(role)) {
          currentSide = 'passive';
          pushUnique(passiveList, value);
        }
        continue;
      }

      const soloMatch = line.match(new RegExp(`^(${roleLabels})\\s*:?$`, 'i'));
      if (soloMatch) {
        const role = soloMatch[1];
        currentSide = isActiveRole(role) ? 'active' : isPassiveRole(role) ? 'passive' : null;
        continue;
      }

      if (currentSide && !/^(classe|assunto|foro|vara|juiz|distribui|[óo]rg[ãa]o|valor|compet[êe]ncia|situa[çc][ãa]o|lembretes)/i.test(line)) {
        if (currentSide === 'active') pushUnique(activeList, line);
        else pushUnique(passiveList, line);
      }
    }
  }

  // 3. Movimentações / Eventos (e-SAJ "17/12/2026\tTexto..." e eproc "1\t02/12/2026 18:38:13\tTexto...")
  const movements: ParsedEsajMovement[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Formato eproc: "12\t02/12/2026 18:38:13\tPetição inicial..."
    const mEproc = line.match(/^\d{1,5}[\s\t]+(\d{2}\/\d{2}\/\d{4})(?:\s+\d{2}:\d{2}:\d{2})?[\s\t]+(.{5,})$/);
    if (mEproc) {
      const desc = mEproc[2].replace(/\t+/g, ' — ').trim();
      movements.push({
        title: desc.split(' — ')[0].slice(0, 140),
        description_leiga: desc.slice(0, 400),
        event_date: mEproc[1],
      });
    } else {
      const mInline = line.match(/^(\d{2}\/\d{2}\/\d{4})(?:\s+\d{2}:\d{2}(?::\d{2})?)?[\s\t]+(.{5,})$/);
      if (mInline && !/^\d{2}:\d{2}/.test(mInline[2])) {
        const desc = mInline[2].replace(/\t+/g, ' — ').trim();
        movements.push({
          title: desc.slice(0, 140),
          description_leiga: desc.slice(0, 400),
          event_date: mInline[1],
        });
      } else if (
        /^\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?)?$/.test(line) &&
        lines[i + 1] &&
        !/^\d{2}\/\d{2}\/\d{4}/.test(lines[i + 1]) &&
        !/^(movimento|situa[çc][ãa]o|compet[êe]ncia|classe|[óo]rg[ãa]o\s+julgador|juiz|lembretes|assuntos|partes|informa[çc][õo]es|a[çc][õo]es|eventos)/i.test(lines[i + 1])
      ) {
        const dateOnly = line.slice(0, 10);
        const title = lines[i + 1];
        const detail =
          lines[i + 2] && !/^\d{2}\/\d{2}\/\d{4}/.test(lines[i + 2]) && lines[i + 2].length < 300
            ? `${title} — ${lines[i + 2]}`
            : title;
        movements.push({
          title: title.slice(0, 140),
          description_leiga: detail.slice(0, 400),
          event_date: dateOnly,
        });
      }
    }
    if (movements.length >= 15) break;
  }

  const courtCombined =
    orgaoJulgador ||
    (vara && foro && !vara.toLowerCase().includes(foro.toLowerCase())
      ? `${vara} — ${foro}`
      : vara || foro || null);

  const isSp = processNumber?.includes('.8.26.') || /\btjsp\b|s[ãa]o paulo-sp|SP\d{5,6}/i.test(text);
  const comarca = foro
    ? isSp && !/\/sp\b/i.test(foro)
      ? `${foro} / SP`
      : foro
    : extractComarcaFromCourt(orgaoJulgador || vara, isSp) || inferTribunalLabelFromCnj(processNumber);

  return {
    detected_system: detectedSystem,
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

export const parseCourtClipboardText = parseEsajClipboardText;
