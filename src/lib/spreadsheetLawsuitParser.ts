import zlib from 'zlib';
import { formatCnjMask } from '@/lib/djenUtils';

export interface ParsedMigrationRow {
  rowIndex: number;
  processNumber: string;
  cleanDigits: string;
  clientName: string;
  opposingParty: string;
  activeParty: string;
  passiveParty: string;
  lawsuitClass: string;
  court: string;
  comarca: string;
  valueOfCause: string;
  distributionDate: string;
  tribunalSigla: string;
  detectedSystem: 'esaj' | 'eproc' | 'pje' | 'outro';
  rawNote?: string;
}

export interface SpreadsheetParseSummary {
  rows: ParsedMigrationRow[];
  totalRawRows: number;
  duplicateInFileCount: number;
  invalidCnjCount: number;
  detectedFormat: 'xlsx' | 'csv' | 'text';
}

// Mapa oficial dos principais códigos de Foro do TJSP (.8.26.OOOO)
const TJSP_FORO_MAP: Record<string, string> = {
  '0001': 'Foro Regional I - Santana (São Paulo / SP)',
  '0002': 'Foro Regional II - Santo Amaro (São Paulo / SP)',
  '0003': 'Foro Regional III - Jabaquara (São Paulo / SP)',
  '0004': 'Foro Regional IV - Lapa (São Paulo / SP)',
  '0005': 'Foro Regional V - São Miguel Paulista (São Paulo / SP)',
  '0006': 'Foro Regional VI - Penha de França (São Paulo / SP)',
  '0007': 'Foro Regional VII - Itaquera (São Paulo / SP)',
  '0008': 'Foro Regional VIII - Tatuapé (São Paulo / SP)',
  '0009': 'Foro Regional IX - Vila Prudente (São Paulo / SP)',
  '0010': 'Foro Regional X - Ipiranga (São Paulo / SP)',
  '0011': 'Foro Regional XI - Pinheiros (São Paulo / SP)',
  '0016': 'Foro Regional XV - Butantã (São Paulo / SP)',
  '0019': 'Comarca de Americana / SP',
  '0020': 'Foro Regional XII - Nossa Senhora do Ó (São Paulo / SP)',
  '0022': 'Comarca de Amparo / SP',
  '0024': 'Comarca de Andradina / SP',
  '0032': 'Comarca de Araçatuba / SP',
  '0037': 'Comarca de Araraquara / SP',
  '0038': 'Comarca de Araras / SP',
  '0047': 'Comarca de Assis / SP',
  '0048': 'Comarca de Atibaia / SP',
  '0068': 'Comarca de Barueri / SP',
  '0071': 'Comarca de Bauru / SP',
  '0073': 'Comarca de Avaré / SP',
  '0077': 'Comarca de Birigui / SP',
  '0079': 'Comarca de Botucatu / SP',
  '0099': 'Comarca de Bragança Paulista / SP',
  '0100': 'Foro Central Cível (São Paulo / SP)',
  '0114': 'Comarca de Campinas / SP',
  '0127': 'Comarca de Carapicuíba / SP',
  '0132': 'Comarca de Catanduva / SP',
  '0137': 'Comarca de Piracicaba / SP',
  '0152': 'Comarca de Cotia / SP',
  '0161': 'Comarca de Diadema / SP',
  '0176': 'Comarca de Embu das Artes / SP',
  '0189': 'Comarca de Fernandópolis / SP',
  '0191': 'Comarca de Ferraz de Vasconcelos / SP',
  '0196': 'Comarca de Franca / SP',
  '0197': 'Comarca de Francisco Morato / SP',
  '0198': 'Comarca de Franco da Rocha / SP',
  '0223': 'Comarca de Guarujá / SP',
  '0224': 'Comarca de Guarulhos / SP',
  '0229': 'Comarca de Hortolândia / SP',
  '0248': 'Comarca de Indaiatuba / SP',
  '0266': 'Comarca de Itanhaém / SP',
  '0268': 'Comarca de Itapecerica da Serra / SP',
  '0269': 'Comarca de Itapetininga / SP',
  '0271': 'Comarca de Itapevi / SP',
  '0278': 'Comarca de Itaquaquecetuba / SP',
  '0279': 'Comarca de Itararé / SP',
  '0286': 'Comarca de Itu / SP',
  '0292': 'Comarca de Jacareí / SP',
  '0296': 'Comarca de Jaguariúna / SP',
  '0299': 'Comarca de Jandira / SP',
  '0302': 'Comarca de Jaú / SP',
  '0309': 'Comarca de Jundiaí / SP',
  '0320': 'Comarca de Limeira / SP',
  '0337': 'Comarca de Mairinque / SP',
  '0338': 'Comarca de Mairiporã / SP',
  '0344': 'Comarca de Marília / SP',
  '0348': 'Comarca de Mauá / SP',
  '0361': 'Comarca de Mogi das Cruzes / SP',
  '0362': 'Comarca de Mogi Guaçu / SP',
  '0405': 'Comarca de Osasco / SP',
  '0408': 'Comarca de Ourinhos / SP',
  '0428': 'Comarca de Paulínia / SP',
  '0435': 'Comarca de Pedreira / SP',
  '0438': 'Comarca de Penápolis / SP',
  '0451': 'Comarca de Piracicaba / SP',
  '0452': 'Comarca de Piraju / SP',
  '0462': 'Comarca de Poá / SP',
  '0477': 'Comarca de Praia Grande / SP',
  '0482': 'Comarca de Presidente Prudente / SP',
  '0506': 'Comarca de Ribeirão Preto / SP',
  '0510': 'Comarca de Rio Claro / SP',
  '0514': 'Comarca de Itapeva / SP',
  '0526': 'Comarca de Salto / SP',
  '0533': 'Comarca de Santa Bárbara d’Oeste / SP',
  '0554': 'Comarca de Santo André / SP',
  '0562': 'Comarca de Santos / SP',
  '0564': 'Comarca de São Bernardo do Campo / SP',
  '0565': 'Comarca de São Caetano do Sul / SP',
  '0566': 'Comarca de São Carlos / SP',
  '0576': 'Comarca de São José do Rio Preto / SP',
  '0577': 'Comarca de São José dos Campos / SP',
  '0584': 'Comarca de São Pedro / SP',
  '0586': 'Comarca de São Roque / SP',
  '0590': 'Comarca de São Vicente / SP',
  '0602': 'Comarca de Sorocaba / SP',
  '0604': 'Comarca de Sumaré / SP',
  '0606': 'Comarca de Suzano / SP',
  '0609': 'Comarca de Taboão da Serra / SP',
  '0625': 'Comarca de Taubaté / SP',
  '0634': 'Comarca de Tremembé / SP',
  '0650': 'Comarca de Valinhos / SP',
  '0654': 'Comarca de Várzea Paulista / SP',
  '0655': 'Comarca de Vargem Grande Paulista / SP',
  '0663': 'Comarca de Votorantim / SP',
  '0699': 'Comarca de Salto de Pirapora / SP',
};

export function inferTribunalMetaFromCnj(cleanDigits: string): {
  tribunalSigla: string;
  comarca: string;
  court: string;
  detectedSystem: 'esaj' | 'eproc' | 'pje' | 'outro';
} {
  if (cleanDigits.length !== 20) {
    return {
      tribunalSigla: 'TJSP',
      comarca: 'TJSP',
      court: 'Aguardando confirmação do juízo',
      detectedSystem: 'outro',
    };
  }
  const j = cleanDigits.slice(13, 14);
  const tr = cleanDigits.slice(14, 16);
  const foro = cleanDigits.slice(16, 20);

  if (j === '8' && tr === '26') {
    const isEproc = cleanDigits.startsWith('4');
    const comarcaLabel = TJSP_FORO_MAP[foro] || `TJSP (Foro ${foro})`;
    return {
      tribunalSigla: 'TJSP',
      comarca: comarcaLabel,
      court: isEproc ? `${comarcaLabel} — eproc TJSP` : `${comarcaLabel} — e-SAJ TJSP`,
      detectedSystem: isEproc ? 'eproc' : 'esaj',
    };
  }

  if (j === '5') {
    const trtNum = parseInt(tr, 10);
    return {
      tribunalSigla: `TRT${trtNum}`,
      comarca: `TRT da ${trtNum}ª Região`,
      court: `Vara do Trabalho — TRT${trtNum} (PJe)`,
      detectedSystem: 'pje',
    };
  }

  if (j === '4') {
    const trfNum = parseInt(tr, 10);
    return {
      tribunalSigla: `TRF${trfNum}`,
      comarca: `TRF da ${trfNum}ª Região`,
      court: `Justiça Federal — TRF${trfNum}`,
      detectedSystem: 'eproc',
    };
  }

  if (j === '8') {
    const ufMap: Record<string, string> = {
      '01': 'TJAC', '02': 'TJAL', '03': 'TJAP', '04': 'TJAM', '05': 'TJBA',
      '06': 'TJCE', '07': 'TJDFT', '08': 'TJES', '09': 'TJGO', '10': 'TJMA',
      '11': 'TJMT', '12': 'TJMS', '13': 'TJMG', '14': 'TJPA', '15': 'TJPB',
      '16': 'TJPR', '17': 'TJPE', '18': 'TJPI', '19': 'TJRJ', '20': 'TJRN',
      '21': 'TJRS', '22': 'TJRO', '23': 'TJRR', '24': 'TJSC', '25': 'TJSE',
      '26': 'TJSP', '27': 'TJTO',
    };
    const sigla = ufMap[tr] || `TJ${tr}`;
    return {
      tribunalSigla: sigla,
      comarca: sigla,
      court: `Juízo Cível — ${sigla}`,
      detectedSystem: 'pje',
    };
  }

  return {
    tribunalSigla: 'CNJ',
    comarca: 'CNJ',
    court: 'Tribunal Judicial',
    detectedSystem: 'outro',
  };
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function readZipEntries(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return entries;

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  let cursor = buf.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) break;
    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const comp = buf.subarray(dataStart, dataStart + compressedSize);
    try {
      const content =
        compressionMethod === 0
          ? comp
          : compressionMethod === 8
            ? zlib.inflateRawSync(comp)
            : Buffer.alloc(0);
      entries.set(name, content);
    } catch {
      // ignora entrada corrompida
    }

    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

/**
 * Extrai matriz de células (linhas x colunas) de um arquivo Excel .xlsx nativo sem dependências externas.
 */
export function extractGridFromXlsxBuffer(buf: Buffer): string[][] {
  const entries = readZipEntries(buf);
  if (entries.size === 0) return [];

  // 1. Shared Strings (xl/sharedStrings.xml)
  const sharedStrings: string[] = [];
  const ssBuf = entries.get('xl/sharedStrings.xml');
  if (ssBuf) {
    const ssXml = ssBuf.toString('utf8');
    const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
      const joined = tMatches
        .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, '')))
        .join('');
      sharedStrings.push(joined);
    }
  }

  // 2. Primeira planilha encontrada (xl/worksheets/sheet1.xml ou primeira worksheet)
  let sheetBuf = entries.get('xl/worksheets/sheet1.xml');
  if (!sheetBuf) {
    for (const [name, content] of entries.entries()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) {
        sheetBuf = content;
        break;
      }
    }
  }
  if (!sheetBuf) return [];

  const sheetXml = sheetBuf.toString('utf8');
  const rows: string[][] = [];
  const rowMatches = sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) || [];

  for (const rowXml of rowMatches) {
    const cells: string[] = [];
    const cellMatches = rowXml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || [];
    for (const cellXml of cellMatches) {
      const refMatch = cellXml.match(/\br="([A-Z]+)\d+"/i);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1].toUpperCase()) : cells.length;
      const typeMatch = cellXml.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : '';

      let val = '';
      if (cellType === 'inlineStr') {
        const tMatches = cellXml.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
        val = tMatches.map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, ''))).join('');
      } else {
        const vMatch = cellXml.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        if (vMatch) {
          const rawV = decodeXmlEntities(vMatch[1]);
          if (cellType === 's') {
            val = sharedStrings[Number(rawV)] ?? '';
          } else {
            val = rawV;
          }
        }
      }

      while (cells.length < colIdx) cells.push('');
      cells[colIdx] = val.trim();
    }
    if (cells.some((c) => c.trim().length > 0)) {
      rows.push(cells);
    }
  }

  return rows;
}

/**
 * Extrai matriz de células de texto CSV / TSV (suporta vírgula, ponto-e-vírgula ou TAB e aspas).
 */
export function extractGridFromDelimitedText(rawText: string): string[][] {
  const clean = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = clean.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  // Detecta delimitador dominante nas primeiras linhas
  const sample = lines.slice(0, 5).join('\n');
  const tabCount = (sample.match(/\t/g) || []).length;
  const semiCount = (sample.match(/;/g) || []).length;
  const commaCount = (sample.match(/,/g) || []).length;
  const delim =
    tabCount >= semiCount && tabCount >= commaCount && tabCount > 0
      ? '\t'
      : semiCount > commaCount
        ? ';'
        : ',';

  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  return lines.map(parseLine).filter((r) => r.some((c) => c.length > 0));
}

function normalizeHeader(h: string): string {
  return String(h || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const CNJ_REGEX = /\b(\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4})\b/;

function extractCnjDigits(raw: string): string | null {
  const m = raw.match(CNJ_REGEX);
  if (m) {
    const d = m[1].replace(/\D/g, '');
    if (d.length === 20) return d;
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 20) return digits;
  return null;
}

function cleanOpposingPartyAndInferClass(rawName: string): {
  cleanName: string;
  hintClass: string | null;
} {
  let name = rawName.trim();
  let hintClass: string | null = null;

  if (/^RITO\s+COMUM\s*[-–:]\s*/i.test(name)) {
    hintClass = 'PROCEDIMENTO COMUM CÍVEL';
    name = name.replace(/^RITO\s+COMUM\s*[-–:]\s*/i, '').trim();
  } else if (/^CUMPRIMENTO\s+DE\s+SENTEN[ÇC]A\s*[-–:]\s*/i.test(name)) {
    hintClass = 'CUMPRIMENTO DE SENTENÇA';
    name = name.replace(/^CUMPRIMENTO\s+DE\s+SENTEN[ÇC]A\s*[-–:]\s*/i, '').trim();
  } else if (/^COBRAN[ÇC]A\s*[-–:]\s*/i.test(name)) {
    hintClass = 'AÇÃO DE COBRANÇA';
    name = name.replace(/^COBRAN[ÇC]A\s*[-–:]\s*/i, '').trim();
  } else if (/^EXECU[ÇC][ÃA]O\s*[-–:]\s*/i.test(name)) {
    hintClass = 'EXECUÇÃO DE TÍTULO EXTRAJUDICIAL';
    name = name.replace(/^EXECU[ÇC][ÃA]O\s*[-–:]\s*/i, '').trim();
  }

  return { cleanName: name, hintClass };
}

/**
 * Converte matriz de células (Excel ou CSV) em lista normalizada de processos prontos para migração.
 */
export function parseLawsuitGrid(
  grid: string[][],
  detectedFormat: 'xlsx' | 'csv' | 'text'
): SpreadsheetParseSummary {
  if (grid.length === 0) {
    return {
      rows: [],
      totalRawRows: 0,
      duplicateInFileCount: 0,
      invalidCnjCount: 0,
      detectedFormat,
    };
  }

  // Detecta se a primeira linha é cabeçalho
  const firstRow = grid[0].map(normalizeHeader);
  const hasHeader = firstRow.some((h) =>
    /^(n|no|num|numero|processo|cnj|cliente|parte|nome|autor|reu|executado|classe|vara|comarca|valor)/.test(h)
  );

  let colCnj = -1;
  let colClient = -1;
  let colParty = -1;
  let colActive = -1;
  let colPassive = -1;
  let colClass = -1;
  let colCourt = -1;
  let colComarca = -1;
  let colValue = -1;
  let colDate = -1;

  if (hasHeader) {
    firstRow.forEach((h, idx) => {
      if (colCnj < 0 && /(processo|cnj|n proc|num proc)/.test(h)) colCnj = idx;
      else if (colClient < 0 && /(cliente|contratante|escritorio|carteira)/.test(h)) colClient = idx;
      else if (colActive < 0 && /^(autor|exequente|reclamante|polo ativo)$/.test(h)) colActive = idx;
      else if (colPassive < 0 && /^(reu|executado|reclamado|polo passivo|parte contraria)$/.test(h)) colPassive = idx;
      else if (colParty < 0 && /(nome da parte|parte|devedor|adverso|nome)/.test(h)) colParty = idx;
      else if (colClass < 0 && /(classe|acao|tipo)/.test(h)) colClass = idx;
      else if (colCourt < 0 && /(vara|orgao|juizo|forum)/.test(h)) colCourt = idx;
      else if (colComarca < 0 && /(comarca|cidade|tribunal)/.test(h)) colComarca = idx;
      else if (colValue < 0 && /(valor|causa)/.test(h)) colValue = idx;
      else if (colDate < 0 && /(data|distribuicao|autuacao)/.test(h)) colDate = idx;
    });
  }

  const dataRows = hasHeader ? grid.slice(1) : grid;
  const seenDigits = new Set<string>();
  const rows: ParsedMigrationRow[] = [];
  let duplicateInFileCount = 0;
  let invalidCnjCount = 0;

  for (let i = 0; i < dataRows.length; i++) {
    const r = dataRows[i];
    if (!r || r.every((c) => !c.trim())) continue;

    // 1. Tenta extrair CNJ da coluna detectada ou varre toda a linha
    let cleanDigits: string | null = null;
    let foundCnjCol = colCnj;
    if (colCnj >= 0 && r[colCnj]) {
      cleanDigits = extractCnjDigits(r[colCnj]);
    }
    if (!cleanDigits) {
      for (let c = 0; c < r.length; c++) {
        const d = extractCnjDigits(r[c] || '');
        if (d) {
          cleanDigits = d;
          foundCnjCol = c;
          break;
        }
      }
    }

    if (!cleanDigits) {
      invalidCnjCount++;
      continue;
    }

    if (seenDigits.has(cleanDigits)) {
      duplicateInFileCount++;
      continue;
    }
    seenDigits.add(cleanDigits);

    const formattedCnj = formatCnjMask(cleanDigits);
    const meta = inferTribunalMetaFromCnj(cleanDigits);

    const rawClient = colClient >= 0 ? (r[colClient] || '').trim() : '';
    const rawParty =
      colPassive >= 0 && r[colPassive]
        ? r[colPassive].trim()
        : colParty >= 0
          ? (r[colParty] || '').trim()
          : '';
    const rawActive = colActive >= 0 ? (r[colActive] || '').trim() : '';

    // Se não havia cabeçalho, tenta inferir colunas vizinhas
    const inferredParty =
      rawParty ||
      r.find((cell, idx) => idx !== foundCnjCol && idx !== colClient && cell.trim().length > 3 && !/^\d+$/.test(cell.trim())) ||
      '';

    const { cleanName: cleanOpposing, hintClass } = cleanOpposingPartyAndInferClass(inferredParty);
    const explicitClass = colClass >= 0 ? (r[colClass] || '').trim() : '';
    const explicitCourt = colCourt >= 0 ? (r[colCourt] || '').trim() : '';
    const explicitComarca = colComarca >= 0 ? (r[colComarca] || '').trim() : '';
    const explicitValue = colValue >= 0 ? (r[colValue] || '').trim() : '';
    const explicitDate = colDate >= 0 ? (r[colDate] || '').trim() : '';

    const defaultClass =
      explicitClass ||
      hintClass ||
      (rawClient.toUpperCase().includes('COSTA') && cleanDigits.includes('826')
        ? 'EXECUÇÃO DE TÍTULO EXTRAJUDICIAL'
        : meta.tribunalSigla.startsWith('TRT')
          ? 'Reclamação Trabalhista'
          : 'Procedimento Cível');

    rows.push({
      rowIndex: i + (hasHeader ? 2 : 1),
      processNumber: formattedCnj,
      cleanDigits,
      clientName: rawClient || rawActive || 'Cliente a Vincular',
      opposingParty: cleanOpposing,
      activeParty: rawActive || rawClient,
      passiveParty: cleanOpposing,
      lawsuitClass: defaultClass,
      court: explicitCourt || meta.court,
      comarca: explicitComarca || meta.comarca,
      valueOfCause: explicitValue,
      distributionDate: explicitDate,
      tribunalSigla: meta.tribunalSigla,
      detectedSystem: meta.detectedSystem,
    });
  }

  return {
    rows,
    totalRawRows: dataRows.length,
    duplicateInFileCount,
    invalidCnjCount,
    detectedFormat,
  };
}
