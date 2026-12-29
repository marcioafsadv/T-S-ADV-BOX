import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { formatPortugueseLongDate } from './gedTemplates';
import {
  parseInlineMarkdown,
  type InlineRun,
  type PetitionDocBlock,
} from './peticoes/documentAst';

interface ZipEntryRecord {
  name: string;
  nameBytes: Buffer;
  compressionMethod: number;
  dosTime: number;
  dosDate: number;
  crc32: number;
  compressedData: Buffer;
  uncompressedSize: number;
  externalAttr: number;
}

// Tabela padrão CRC-32 (IEEE 802.3) para gerar arquivos ZIP / DOCX 100% válidos
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Lê todas as entradas de um arquivo ZIP (.docx) preservando bytes comprimidos originais
 * para que imagens, cabeçalhos, rodapés e marca d'água permaneçam 100% intactos.
 */
function parseZipEntries(zipBuf: Buffer): ZipEntryRecord[] {
  // Localiza End of Central Directory (0x06054b50) a partir do fim do buffer
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Arquivo .docx inválido: assinatura EOCD do ZIP não encontrada.');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  const entries: ZipEntryRecord[] = [];
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Cabeçalho de diretório central inválido no .docx.');
    }

    const compressionMethod = zipBuf.readUInt16LE(cursor + 10);
    const dosTime = zipBuf.readUInt16LE(cursor + 12);
    const dosDate = zipBuf.readUInt16LE(cursor + 14);
    const crc32 = zipBuf.readUInt32LE(cursor + 16);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const externalAttr = zipBuf.readUInt32LE(cursor + 38);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);

    const nameBytes = Buffer.from(zipBuf.subarray(cursor + 46, cursor + 46 + nameLen));
    const name = nameBytes.toString('utf8');

    // Lê os dados comprimidos no local header
    if (zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Cabeçalho local inválido para ${name}.`);
    }
    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressedData = Buffer.from(zipBuf.subarray(dataStart, dataStart + compressedSize));

    entries.push({
      name,
      nameBytes,
      compressionMethod,
      dosTime,
      dosDate,
      crc32,
      compressedData,
      uncompressedSize,
      externalAttr,
    });

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function readEntryText(entry: ZipEntryRecord): string {
  const raw =
    entry.compressionMethod === 0
      ? entry.compressedData
      : entry.compressionMethod === 8
        ? zlib.inflateRawSync(entry.compressedData)
        : (() => {
            throw new Error(`Método de compressão ZIP não suportado: ${entry.compressionMethod}`);
          })();
  return raw.toString('utf8');
}

function replaceEntryText(entry: ZipEntryRecord, nextText: string): ZipEntryRecord {
  const raw = Buffer.from(nextText, 'utf8');
  const compressed = zlib.deflateRawSync(raw, { level: 6 });
  return {
    ...entry,
    compressionMethod: 8,
    crc32: computeCrc32(raw),
    compressedData: compressed,
    uncompressedSize: raw.length,
  };
}

function buildZipBuffer(entries: ZipEntryRecord[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(entry.compressionMethod, 8);
    localHeader.writeUInt16LE(entry.dosTime, 10);
    localHeader.writeUInt16LE(entry.dosDate, 12);
    localHeader.writeUInt32LE(entry.crc32, 14);
    localHeader.writeUInt32LE(entry.compressedData.length, 18);
    localHeader.writeUInt32LE(entry.uncompressedSize, 22);
    localHeader.writeUInt16LE(entry.nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localChunks.push(localHeader, entry.nameBytes, entry.compressedData);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(entry.compressionMethod, 10);
    centralHeader.writeUInt16LE(entry.dosTime, 12);
    centralHeader.writeUInt16LE(entry.dosDate, 14);
    centralHeader.writeUInt32LE(entry.crc32, 16);
    centralHeader.writeUInt32LE(entry.compressedData.length, 20);
    centralHeader.writeUInt32LE(entry.uncompressedSize, 24);
    centralHeader.writeUInt16LE(entry.nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attr
    centralHeader.writeUInt32LE(entry.externalAttr, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, entry.nameBytes);
    offset += localHeader.length + entry.nameBytes.length + entry.compressedData.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Remove eventual fecho duplicado ao final do texto, pois o Template 2027 oficial
 * já possui "Termos em que, / Pede deferimento. / Osasco/SP, ... / WASHINGTON TORRES | MÁRCIO SILVA".
 */
function stripTrailingOfficialClosing(rawText: string): string {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  const closingIdx = cleaned.search(/\n*\s*Termos\s+em\s+que\s*,[\s\S]*?(?:WASHINGTON\s+TORRES|M[ÁA]RCIO\s+SILVA|Pede\s+deferimento\.?)[\s\S]*$/i);
  if (closingIdx > 0) {
    return cleaned.slice(0, closingIdx).trim();
  }
  return cleaned;
}

const FONT_RPR =
  '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi" w:cstheme="majorHAnsi"/>';

function ptToTwips(pt: number): number {
  return Math.max(0, Math.round(pt * 20));
}

function buildRunXml(
  run: InlineRun,
  extra?: {
    sizeHalfPt?: number;
    colorHex?: string;
    forceBold?: boolean;
    forceItalic?: boolean;
    cleanExport?: boolean;
  }
): string {
  const cleanExport = extra?.cleanExport !== false;
  const isBold = Boolean(extra?.forceBold || run.bold);
  const isItalic = Boolean(extra?.forceItalic || run.italic);
  // No modo protocolo limpo, remove sublinhados de placeholder e qualquer marca-texto amarelo
  const isUnderline = Boolean(run.underline && !(cleanExport && run.isPlaceholder));
  const sz = extra?.sizeHalfPt
    ? `<w:sz w:val="${extra.sizeHalfPt}"/><w:szCs w:val="${extra.sizeHalfPt}"/>`
    : '';
  const color = extra?.colorHex ? `<w:color w:val="${extra.colorHex}"/>` : '';
  const highlight = !cleanExport && run.isPlaceholder ? '<w:highlight w:val="yellow"/>' : '';
  const rPrInner = `${FONT_RPR}${isBold ? '<w:b/><w:bCs/>' : ''}${isItalic ? '<w:i/><w:iCs/>' : ''}${
    isUnderline ? '<w:u w:val="single"/>' : ''
  }${sz}${color}${highlight}`;

  const lines = run.text.split('\n');
  return lines
    .map((line, idx) => {
      const breakXml = idx > 0 ? '<w:br/>' : '';
      return `<w:r><w:rPr>${rPrInner}</w:rPr>${breakXml}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`;
    })
    .join('');
}

function buildInlineRunsXml(
  markdown: string,
  defaults?: {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    sizeHalfPt?: number;
    colorHex?: string;
    cleanExport?: boolean;
  }
): string {
  const parsed = parseInlineMarkdown(markdown, {
    bold: defaults?.bold,
    italic: defaults?.italic,
    underline: defaults?.underline,
  });
  return parsed
    .map((r) =>
      buildRunXml(r, {
        sizeHalfPt: defaults?.sizeHalfPt,
        colorHex: defaults?.colorHex,
        cleanExport: defaults?.cleanExport,
      })
    )
    .join('');
}

/**
 * Caixa de tópico / título de seção com moldura dourada dupla (#B8860B),
 * padding interno confortável (140 twips top/bottom), respiro externo
 * (spacing.before = 360 antes e spacing.after = 240 depois) e keepNext
 * para jamais deixar título órfão no final da página.
 */
function buildGoldFramedHeadingXml(titleText: string, cleanExport = true): string {
  const totalWidth = 8504;
  const runs = buildInlineRunsXml(titleText.toUpperCase(), {
    bold: true,
    sizeHalfPt: 24,
    colorHex: '0F172A',
    cleanExport,
  });

  // Parágrafo de respiro ANTES da caixa (spacing.before = 360) colado na caixa (keepNext)
  const beforeSpacer = `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:keepNext/><w:spacing w:before="360" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>`;

  // Moldura dourada dupla (#B8860B) centralizada com padding interno top/bottom = 140 twips
  const goldDoubleBorders =
    '<w:tcBorders><w:top w:val="double" w:sz="6" w:space="0" w:color="B8860B"/><w:left w:val="double" w:sz="6" w:space="0" w:color="B8860B"/><w:bottom w:val="double" w:sz="6" w:space="0" w:color="B8860B"/><w:right w:val="double" w:sz="6" w:space="0" w:color="B8860B"/></w:tcBorders>';
  const cellMar =
    '<w:tcMar><w:top w:w="140" w:type="dxa"/><w:bottom w:w="140" w:type="dxa"/><w:left w:w="220" w:type="dxa"/><w:right w:w="220" w:type="dxa"/></w:tcMar>';
  const innerPara = `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:keepNext/><w:spacing w:before="0" w:after="0" w:line="280" w:lineRule="auto"/><w:jc w:val="center"/><w:rPr>${FONT_RPR}<w:b/><w:bCs/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:pPr>${runs}</w:p>`;

  const tbl = `<w:tbl><w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders><w:top w:val="double" w:sz="6" w:space="0" w:color="B8860B"/><w:left w:val="double" w:sz="6" w:space="0" w:color="B8860B"/><w:bottom w:val="double" w:sz="6" w:space="0" w:color="B8860B"/><w:right w:val="double" w:sz="6" w:space="0" w:color="B8860B"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="${totalWidth}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${totalWidth}" w:type="dxa"/>${goldDoubleBorders}<w:shd w:val="clear" w:color="auto" w:fill="FDFBF7"/>${cellMar}<w:vAlign w:val="center"/></w:tcPr>${innerPara}</w:tc></w:tr></w:tbl>`;

  // Parágrafo de respiro DEPOIS da caixa (spacing.after = 240) colado no próximo parágrafo (keepNext)
  const afterSpacer = `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:keepNext/><w:spacing w:before="0" w:after="240" w:line="20" w:lineRule="exact"/></w:pPr></w:p>`;

  return `${beforeSpacer}${tbl}${afterSpacer}`;
}

function buildCalcTableXml(
  block: Extract<PetitionDocBlock, { type: 'calc_table' }>
): string {
  // Largura útil A4 com margens 3,0 cm esq/dir: 11906 - 3402 = 8504 twips
  const colWidths = [4104, 1500, 1400, 1500];
  const totalWidth = colWidths.reduce((a, b) => a + b, 0);

  const cellBorders =
    '<w:tcBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tcBorders>';
  const cellMar =
    '<w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar>';

  const makeCell = (opts: {
    width: number;
    gridSpan?: number;
    fill?: string;
    jc?: 'left' | 'center' | 'right';
    paragraphsXml: string;
  }) => {
    const span = opts.gridSpan && opts.gridSpan > 1 ? `<w:gridSpan w:val="${opts.gridSpan}"/>` : '';
    const shd = opts.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.fill}"/>` : '';
    return `<w:tc><w:tcPr><w:tcW w:w="${opts.width}" w:type="dxa"/>${span}${cellBorders}${shd}${cellMar}<w:vAlign w:val="center"/></w:tcPr>${opts.paragraphsXml}</w:tc>`;
  };

  const makeTblPara = (
    md: string,
    opts?: {
      jc?: 'left' | 'center' | 'right';
      bold?: boolean;
      sizeHalfPt?: number;
      colorHex?: string;
      after?: number;
    }
  ) => {
    const jc = opts?.jc || 'left';
    const after = opts?.after ?? 20;
    const runs = buildInlineRunsXml(md, {
      bold: opts?.bold,
      sizeHalfPt: opts?.sizeHalfPt ?? 19,
      colorHex: opts?.colorHex,
    });
    return `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="0" w:after="${after}" w:line="240" w:lineRule="auto"/><w:jc w:val="${jc}"/></w:pPr>${runs}</w:p>`;
  };

  const rowsXml: string[] = [];

  // Linha 1: Título do quadro em azul-marinho com destaque dourado
  rowsXml.push(
    `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${makeCell({
      width: totalWidth,
      gridSpan: 4,
      fill: '0F172A',
      paragraphsXml: makeTblPara(`**${block.title.toUpperCase()}**`, {
        jc: 'center',
        bold: true,
        sizeHalfPt: 20,
        colorHex: 'E2C690',
        after: 0,
      }),
    })}</w:tr>`
  );

  // Linha 2: Subtítulos (Base, Cláusula Penal, Marco Inicial, Índice, Juros)
  if (block.subtitleLines.length > 0) {
    const subParas = block.subtitleLines
      .map((line, i) =>
        makeTblPara(line, {
          jc: 'left',
          sizeHalfPt: 18,
          colorHex: '1E293B',
          after: i === block.subtitleLines.length - 1 ? 0 : 40,
        })
      )
      .join('');
    rowsXml.push(
      `<w:tr><w:trPr><w:cantSplit/></w:trPr>${makeCell({
        width: totalWidth,
        gridSpan: 4,
        fill: 'F8FAFC',
        paragraphsXml: subParas,
      })}</w:tr>`
    );
  }

  // Linha 3: Cabeçalho das colunas
  rowsXml.push(
    `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${[
      makeCell({
        width: colWidths[0],
        fill: 'E2E8F0',
        paragraphsXml: makeTblPara('**RUBRICA / FÓRMULA**', { jc: 'left', bold: true, sizeHalfPt: 17, colorHex: '0F172A', after: 0 }),
      }),
      makeCell({
        width: colWidths[1],
        fill: 'E2E8F0',
        paragraphsXml: makeTblPara('**MARCO / PERÍODO**', { jc: 'center', bold: true, sizeHalfPt: 17, colorHex: '0F172A', after: 0 }),
      }),
      makeCell({
        width: colWidths[2],
        fill: 'E2E8F0',
        paragraphsXml: makeTblPara('**BASE**', { jc: 'right', bold: true, sizeHalfPt: 17, colorHex: '0F172A', after: 0 }),
      }),
      makeCell({
        width: colWidths[3],
        fill: 'E2E8F0',
        paragraphsXml: makeTblPara('**SUBTOTAL**', { jc: 'right', bold: true, sizeHalfPt: 17, colorHex: '0F172A', after: 0 }),
      }),
    ].join('')}</w:tr>`
  );

  // Linhas de rubricas
  block.rows.forEach((row, idx) => {
    const fill = row.isDeduction ? 'FFF1F2' : idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    const rubricaParas =
      makeTblPara(`**${row.rubrica}**`, {
        jc: 'left',
        bold: true,
        sizeHalfPt: 18,
        colorHex: '0F172A',
        after: row.formula ? 20 : 0,
      }) +
      (row.formula
        ? makeTblPara(row.formula, {
            jc: 'left',
            sizeHalfPt: 16,
            colorHex: '475569',
            after: 0,
          })
        : '');

    rowsXml.push(
      `<w:tr><w:trPr><w:cantSplit/></w:trPr>${[
        makeCell({ width: colWidths[0], fill, paragraphsXml: rubricaParas }),
        makeCell({
          width: colWidths[1],
          fill,
          paragraphsXml: makeTblPara(row.marco || '—', {
            jc: 'center',
            sizeHalfPt: 17,
            colorHex: '334155',
            after: 0,
          }),
        }),
        makeCell({
          width: colWidths[2],
          fill,
          paragraphsXml: makeTblPara(row.base || '—', {
            jc: 'right',
            sizeHalfPt: 17,
            colorHex: '334155',
            after: 0,
          }),
        }),
        makeCell({
          width: colWidths[3],
          fill,
          paragraphsXml: makeTblPara(`**${row.subtotal}**`, {
            jc: 'right',
            bold: true,
            sizeHalfPt: 18,
            colorHex: row.isDeduction ? 'BE123C' : '0F172A',
            after: 0,
          }),
        }),
      ].join('')}</w:tr>`
    );
  });

  // Linha Final: TOTAL DEVIDO ATUALIZADO em negrito e destaque
  rowsXml.push(
    `<w:tr><w:trPr><w:cantSplit/></w:trPr>${[
      makeCell({
        width: colWidths[0] + colWidths[1] + colWidths[2],
        gridSpan: 3,
        fill: '0F172A',
        paragraphsXml: makeTblPara(`**${block.totalLabel.toUpperCase()}**`, {
          jc: 'left',
          bold: true,
          sizeHalfPt: 20,
          colorHex: 'FFFFFF',
          after: 0,
        }),
      }),
      makeCell({
        width: colWidths[3],
        fill: '0F172A',
        paragraphsXml: makeTblPara(`**${block.totalValue}**`, {
          jc: 'right',
          bold: true,
          sizeHalfPt: 21,
          colorHex: 'E2C690',
          after: 0,
        }),
      }),
    ].join('')}</w:tr>`
  );

  // Linha de auditoria SHA-256 opcional
  if (block.auditFooter) {
    rowsXml.push(
      `<w:tr><w:trPr><w:cantSplit/></w:trPr>${makeCell({
        width: totalWidth,
        gridSpan: 4,
        fill: 'F8FAFC',
        paragraphsXml: makeTblPara(block.auditFooter, {
          jc: 'left',
          sizeHalfPt: 15,
          colorHex: '64748B',
          after: 0,
        }),
      })}</w:tr>`
    );
  }

  const gridColsXml = colWidths.map((w) => `<w:gridCol w:w="${w}"/>`).join('');
  const spacerAfter = `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="0" w:after="120" w:line="240" w:lineRule="auto"/></w:pPr></w:p>`;

  return `<w:tbl><w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders><w:top w:val="single" w:sz="8" w:space="0" w:color="0F172A"/><w:left w:val="single" w:sz="12" w:space="0" w:color="B8975A"/><w:bottom w:val="single" w:sz="8" w:space="0" w:color="0F172A"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/></w:tblBorders></w:tblPr><w:tblGrid>${gridColsXml}</w:tblGrid>${rowsXml.join('')}</w:tbl>${spacerAfter}`;
}

function buildSignaturesXml(
  block: Extract<PetitionDocBlock, { type: 'signatures' }>
): string {
  const signers = block.signers.filter((s) => s.name?.trim());
  if (signers.length === 0) return '';

  const totalWidth = 8504;
  const colW = Math.floor(totalWidth / signers.length);
  const noBorders =
    '<w:tcBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/></w:tcBorders>';

  const cellsXml = signers
    .map((signer) => {
      const linePara = `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="0" w:after="60" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr>${FONT_RPR}<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr><w:t>______________________________</w:t></w:r></w:p>`;
      const namePara = `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="0" w:after="40" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr>${FONT_RPR}<w:b/><w:bCs/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr><w:t xml:space="preserve">${escapeXml(
        signer.name.toUpperCase()
      )}</w:t></w:r></w:p>`;
      const oabPara = `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr>${FONT_RPR}<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t xml:space="preserve">${escapeXml(
        signer.oab
      )}</w:t></w:r></w:p>`;
      return `<w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/>${noBorders}<w:tcMar><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr>${linePara}${namePara}${oabPara}</w:tc>`;
    })
    .join('');

  const gridCols = signers.map(() => `<w:gridCol w:w="${colW}"/>`).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tblGrid>${gridCols}</w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>${cellsXml}</w:tr></w:tbl>`;
}

/**
 * Converte o AST estruturado (`PetitionDocBlock[]`) em OOXML fiel ao padrão
 * Torres & Silva (margens 2,5cm / 3,0cm, entrelinha 1,5 no corpo e 1,0 em citações,
 * negritos inline preservados, títulos centralizados e tabela de cálculo nativa).
 */
export function buildStructuredBlocksXml(
  blocks: PetitionDocBlock[],
  options?: { cleanExport?: boolean }
): string {
  const cleanExport = options?.cleanExport !== false;
  const parts: string[] = [];

  for (const block of blocks) {
    switch (block.type) {
      case 'addressing': {
        const after = ptToTwips(block.spaceAfterPt ?? 60);
        const runs = buildInlineRunsXml(block.text.toUpperCase(), {
          bold: true,
          sizeHalfPt: 24,
          cleanExport,
        });
        parts.push(
          `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="0" w:after="${after}" w:line="360" w:lineRule="auto"/><w:jc w:val="both"/><w:rPr>${FONT_RPR}<w:b/><w:bCs/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:pPr>${runs}</w:p>`
        );
        break;
      }

      case 'meta_line': {
        const after = ptToTwips(block.spaceAfterPt ?? 6);
        const txt = block.uppercase ? block.text.toUpperCase() : block.text;
        const runs = buildInlineRunsXml(txt, {
          bold: block.bold ?? true,
          sizeHalfPt: 24,
          cleanExport,
        });
        parts.push(
          `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="0" w:after="${after}" w:line="360" w:lineRule="auto"/><w:jc w:val="left"/><w:rPr>${FONT_RPR}${
            block.bold ?? true ? '<w:b/><w:bCs/>' : ''
          }<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:pPr>${runs}</w:p>`
        );
        break;
      }

      case 'action_title':
      case 'section_heading': {
        parts.push(buildGoldFramedHeadingXml(block.text, cleanExport));
        break;
      }

      case 'paragraph': {
        // 1 linha de respiro entre parágrafos (14pt = 280 twips)
        const after = ptToTwips(block.spaceAfterPt ?? 14);
        const indent = block.noFirstLineIndent ? '' : '<w:ind w:firstLine="1701"/>';
        const runs = buildInlineRunsXml(block.markdown, { sizeHalfPt: 24, cleanExport });
        parts.push(
          `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="0" w:after="${after}" w:line="360" w:lineRule="auto"/>${indent}<w:jc w:val="both"/><w:rPr>${FONT_RPR}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:pPr>${runs}</w:p>`
        );
        break;
      }

      case 'quote': {
        // Recuo esquerdo 4,0 cm (2268 twips), espaçamento simples (1,0 = 240), parágrafo próprio por item!
        block.paragraphs.forEach((pMd, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === block.paragraphs.length - 1;
          const before = isFirst ? 80 : 40;
          const after = isLast ? 260 : 160;
          const runs = buildInlineRunsXml(pMd, {
            italic: Boolean(block.italic),
            sizeHalfPt: 20,
            cleanExport,
          });
          parts.push(
            `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="${before}" w:after="${after}" w:line="240" w:lineRule="auto"/><w:ind w:left="2268"/><w:jc w:val="both"/><w:rPr>${FONT_RPR}${
              block.italic ? '<w:i/><w:iCs/>' : ''
            }<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:pPr>${runs}</w:p>`
          );
        });
        break;
      }

      case 'calc_table': {
        parts.push(buildCalcTableXml(block));
        break;
      }

      case 'pedido_item': {
        // Recuo esquerdo fixo 1,0 cm (567 twips), SEM recuo de primeira linha, 1 linha (12pt = 240 twips) entre alíneas
        const runs = buildInlineRunsXml(block.markdown, { sizeHalfPt: 24, cleanExport });
        parts.push(
          `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="0" w:after="240" w:line="360" w:lineRule="auto"/><w:ind w:left="567"/><w:jc w:val="both"/><w:rPr>${FONT_RPR}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:pPr>${runs}</w:p>`
        );
        break;
      }

      case 'closing_line': {
        const before = ptToTwips(block.spaceBeforePt ?? 0);
        const after = ptToTwips(block.spaceAfterPt ?? 6);
        const runs = buildInlineRunsXml(block.text, { sizeHalfPt: 24, cleanExport });
        parts.push(
          `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="${before}" w:after="${after}" w:line="360" w:lineRule="auto"/><w:jc w:val="center"/><w:rPr>${FONT_RPR}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:pPr>${runs}</w:p>`
        );
        break;
      }

      case 'signatures': {
        parts.push(buildSignaturesXml(block));
        break;
      }
    }
  }

  return parts.join('');
}

/**
 * Gera .docx timbrado oficial 2027 diretamente a partir do AST (`PetitionDocBlock[]`),
 * preservando 100% do cabeçalho (logo), marca d'água e rodapé mármore/dourado,
 * aplicando margens exatas de 2,5 cm (sup/inf) e 3,0 cm (esq/dir) e saída limpa para protocolo.
 */
export function generateStructuredDocxFromOfficialTemplate(
  blocks: PetitionDocBlock[],
  options?: { cleanExport?: boolean }
): Buffer {
  const cleanExport = options?.cleanExport !== false;
  const templatePath = resolveTemplatePath();
  const templateBytes = fs.readFileSync(templatePath);
  const entries = parseZipEntries(templateBytes);

  const docIdx = entries.findIndex((e) => e.name === 'word/document.xml');
  if (docIdx < 0) {
    throw new Error('word/document.xml não encontrado dentro do template .docx.');
  }

  let docXml = readEntryText(entries[docIdx]);
  const bodyStartMatch = docXml.indexOf('<w:body>');
  const bodyEndMatch = docXml.lastIndexOf('</w:body>');

  if (bodyStartMatch < 0 || bodyEndMatch <= bodyStartMatch) {
    throw new Error('Estrutura <w:body> inválida dentro do template .docx.');
  }

  const headerRefMatch = docXml.match(/<w:headerReference[^>]*\/>/);
  const footerRefMatch = docXml.match(/<w:footerReference[^>]*\/>/);
  const headerRef = headerRefMatch
    ? headerRefMatch[0]
    : '<w:headerReference w:type="default" r:id="rId8"/>';
  const footerRef = footerRefMatch
    ? footerRefMatch[0]
    : '<w:footerReference w:type="default" r:id="rId9"/>';

  // Margens oficiais: 2,5 cm sup/inf (1417 twips) e 3,0 cm esq/dir (1701 twips)
  const cleanSectPr = `<w:sectPr>${headerRef}${footerRef}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1701" w:header="0" w:footer="283" w:gutter="0"/><w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr>`;

  let injectedXml = buildStructuredBlocksXml(blocks, { cleanExport });
  if (cleanExport) {
    // Garantia absoluta de saída limpa para protocolo: sem marca-texto amarelo residual
    injectedXml = injectedXml.replace(/<w:highlight[^>]*\/>/g, '');
  }
  docXml = `${docXml.slice(0, bodyStartMatch + '<w:body>'.length)}${injectedXml}${cleanSectPr}${docXml.slice(bodyEndMatch)}`;

  entries[docIdx] = replaceEntryText(entries[docIdx], docXml);
  return buildZipBuffer(entries);
}

function makeParagraphXml(text: string): string {
  const trimmed = text.trim();

  // Linha divisória (ex: entre folha de rosto e razões recursais) -> quebra de página limpa!
  if (/^-{6,}$/.test(trimmed)) {
    return `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
  }

  // Detecta estilo ideal do parágrafo mantendo fidelidade absoluta ao padrão jurídico T&S
  const isEnderecamento = /^(AO JU[ÍI]ZO|EXCELENT[ÍI]SSIMO|ILUSTR[ÍI]SSIMO|EGR[ÉE]GI[OA]|COLEND[OA])/i.test(trimmed);
  const isCenteredTitle =
    /^(EXECU[ÇC][ÃA]O\s+POR\s+T[ÍI]TULO|A[ÇC][ÃA]O\s+DE\s+EXECU[ÇC][ÃA]O|CONTRATO\s+DE\s+PRESTA[ÇC][ÃA]O|PROCURA[ÇC][ÃA]O\s+AD\s+JUDICIA|DECLARA[ÇC][ÃA]O\s+DE\s+HIPOSSUFICI|RECURSO\s+INOMINADO|RAZ[ÕO]ES\s+DE\s+|CONTESTA[ÇC][ÃA]O|R[ÉE]PLICA|APELA[ÇC][ÃA]O|AGRAVO\s+DE\s+INSTRUMENTO|EMBARGOS\s+|PETI[ÇC][ÃA]O\s+INICIAL|MANIFESTA[ÇC][ÃA]O|CONTRARRAZ[ÕO]ES|CHECKLIST\s+OBRIGAT[ÓO]RIO)/i.test(
      trimmed
    ) && trimmed.length <= 125;
  const isCalcBox = /^DEMONSTRATIVO\s+DISCRIMINADO\s+E\s+ATUALIZADO\s+DO\s+D[ÉE]BITO/i.test(trimmed);
  const isLegalQuote =
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 60) ||
    /^["“](Art\.\s+\d+|PROCESSUAL\s+CIVIL|4\.\s+DA\s+MULTA)/i.test(trimmed);
  const isSignatureLine =
    /^_{6,}$/.test(trimmed) ||
    /^\((Contratante|Contratada|Outorgante|Declarante)/i.test(trimmed) ||
    /^(CONTRATANTE|CONTRATADO|CONTRATADA|OUTORGANTE|DECLARANTE)\b/.test(trimmed) && trimmed.length <= 60;
  const isPixLine = /^(Chave\s+Pix|Titular\s*:|Institui[çc][ãa]o\s*:|Ag[êe]ncia\s*:|Conta\s+Corrente\s*:)/i.test(
    trimmed
  );
  const isMetaLine = /^(Processo\s+n|PROCEDIMENTO\s+DO\s+JUIZADO|Classe\s*:|RECORRENTE\s*:|RECORRID[OA]\s*:|PROCESSO\s+DE\s+ORIGEM\s*:|AUTOR\s*:|R[ÉE]U\s*:)/i.test(
    trimmed
  );
  const isSectionHeading =
    /^(CL[ÁA]USULA\s+(\d|PRIMEIRA|SEGUNDA|TERCEIRA|QUARTA|QUINTA|SEXTA|S[ÉE]TIMA|OITAVA|NONA|D[ÉE]CIMA)|PODERES\s*:|\d+\.\s+|[IVXLCDM]+\.\s+|DA\s+|DO\s+|DOS\s+|DAS\s+)/.test(
      trimmed
    ) &&
    trimmed.length <= 115 &&
    trimmed === trimmed.toLocaleUpperCase('pt-BR');
  const isChecklistLine = /^\[[ xX]?\]/.test(trimmed);

  // Quadro de Cálculo Discriminado formatado com borda dourada/azul-marinho e fundo suave no Word
  if (isCalcBox) {
    const calcLines = trimmed.split('\n');
    const runs = calcLines
      .map((line, idx) => {
        const escaped = escapeXml(line);
        const breakXml = idx > 0 ? '<w:br/>' : '';
        const isBoldLine = idx === 0 || /^TOTAL\s+DEVIDO/i.test(line.trim());
        const rPr = `${FONT_RPR}<w:sz w:val="20"/><w:szCs w:val="20"/>${isBoldLine ? '<w:b/><w:bCs/>' : ''}`;
        return `<w:r><w:rPr>${rPr}</w:rPr>${breakXml}<w:t xml:space="preserve">${escaped}</w:t></w:r>`;
      })
      .join('');
    return `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:pBdr><w:top w:val="single" w:sz="8" w:space="6" w:color="0F172A"/><w:left w:val="single" w:sz="18" w:space="8" w:color="B8975A"/><w:bottom w:val="single" w:sz="8" w:space="6" w:color="0F172A"/><w:right w:val="single" w:sz="4" w:space="8" w:color="CBD5E1"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/><w:spacing w:before="140" w:after="160" w:line="276" w:lineRule="auto"/><w:ind w:left="283" w:right="283"/><w:jc w:val="left"/></w:pPr>${runs}</w:p>`;
  }

  // Citação jurídica / cláusula contratual com recuo ABNT (4 cm = 2268 twips) e fonte menor
  if (isLegalQuote) {
    const quoteLines = trimmed.split('\n');
    const rPr = `${FONT_RPR}<w:i/><w:iCs/><w:sz w:val="20"/><w:szCs w:val="20"/>`;
    const runs = quoteLines
      .map((line, idx) => {
        const escaped = escapeXml(line);
        const breakXml = idx > 0 ? '<w:br/>' : '';
        return `<w:r><w:rPr>${rPr}</w:rPr>${breakXml}<w:t xml:space="preserve">${escaped}</w:t></w:r>`;
      })
      .join('');
    return `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:before="80" w:after="140" w:line="240" w:lineRule="auto"/><w:ind w:left="2268"/><w:jc w:val="both"/><w:rPr>${rPr}</w:rPr></w:pPr>${runs}</w:p>`;
  }

  const lines = trimmed.split('\n');
  const bold = isEnderecamento || isCenteredTitle || isSectionHeading;
  const jc =
    isCenteredTitle || isSignatureLine
      ? 'center'
      : isEnderecamento || isMetaLine || isChecklistLine || isPixLine
        ? 'left'
        : 'both';
  const indentXml =
    !bold && !isMetaLine && !isChecklistLine && !isSignatureLine && !isPixLine && jc === 'both'
      ? '<w:ind w:firstLine="1701"/>'
      : isPixLine
        ? '<w:ind w:left="567"/>'
        : '';
  const spacingAfter = isSectionHeading || isEnderecamento || isCenteredTitle ? '160' : '120';

  const rPrInner = `${FONT_RPR}${bold ? '<w:b/><w:bCs/>' : ''}`;
  const runs = lines
    .map((line, idx) => {
      const escaped = escapeXml(line);
      const breakXml = idx > 0 ? '<w:br/>' : '';
      return `<w:r><w:rPr>${rPrInner}</w:rPr>${breakXml}<w:t xml:space="preserve">${escaped}</w:t></w:r>`;
    })
    .join('');

  return `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:after="${spacingAfter}" w:line="360" w:lineRule="auto"/>${indentXml}<w:jc w:val="${jc}"/><w:rPr>${rPrInner}</w:rPr></w:pPr>${runs}</w:p>`;
}

function buildBodyParagraphsXml(contentText: string, stripClosing: boolean): string {
  const body = stripClosing
    ? stripTrailingOfficialClosing(contentText)
    : contentText.replace(/\r\n/g, '\n').trim();
  if (!body) return '';

  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const paragraphsXml = blocks.map(makeParagraphXml).join('');
  if (!stripClosing) return paragraphsXml;

  // Espaço respirável antes do "Termos em que,"
  const spacer = `<w:p><w:pPr><w:pStyle w:val="SemEspaamento"/><w:spacing w:line="360" w:lineRule="auto"/><w:rPr>${FONT_RPR}</w:rPr></w:pPr></w:p>`;
  return paragraphsXml + spacer;
}

function resolveTemplatePath(): string {
  const templatePath = path.join(
    process.cwd(),
    'public',
    'templates',
    'TORRES_SILVA_TEMPLATE_2027.docx'
  );
  if (fs.existsSync(templatePath)) return templatePath;
  throw new Error('Template oficial TORRES_SILVA_TEMPLATE_2027.docx não encontrado em public/templates.');
}

/**
 * Gera um arquivo .docx nativo baseado diretamente no arquivo original
 * "TORRES & SILVA - TEMPLATE - 2027.docx", preservando 100% da logo,
 * marca d'água em alta resolução, rodapé mármore/dourado e (quando petição)
 * as assinaturas lado a lado.
 */
export function generateDocxFromOfficialTemplate(
  contentText: string,
  options?: { includePetitionClosing?: boolean }
): Buffer {
  const includePetitionClosing = options?.includePetitionClosing ?? true;
  const templatePath = resolveTemplatePath();
  const templateBytes = fs.readFileSync(templatePath);
  const entries = parseZipEntries(templateBytes);

  const docIdx = entries.findIndex((e) => e.name === 'word/document.xml');
  if (docIdx < 0) {
    throw new Error('word/document.xml não encontrado dentro do template .docx.');
  }

  let docXml = readEntryText(entries[docIdx]);

  // 1. Atualiza o texto de exibição do campo de data (mantendo o campo Word TIME dinâmico)
  const todayLong = formatPortugueseLongDate(new Date());
  docXml = docXml.replace(
    /(<w:fldChar w:fldCharType="separate"\/>[\s\S]*?<w:t(?:\s+xml:space="preserve")?>)([^<]+)(<\/w:t>)/,
    `$1${escapeXml(todayLong)}$3`
  );

  const bodyStartMatch = docXml.indexOf('<w:body>');
  const bodyEndMatch = docXml.lastIndexOf('</w:body>');

  if (!includePetitionClosing && bodyStartMatch >= 0 && bodyEndMatch > bodyStartMatch) {
    // Modo Contrato / Procuração: mantém 100% do cabeçalho (rId8), marca d'água e rodapé (rId9),
    // mas usa o próprio fecho e assinaturas do Contrato/Procuração em vez de "Termos em que, Pede deferimento."
    const injectedXml = buildBodyParagraphsXml(contentText, false);
    const headerRefMatch = docXml.match(/<w:headerReference[^>]*\/>/);
    const footerRefMatch = docXml.match(/<w:footerReference[^>]*\/>/);
    const headerRef = headerRefMatch ? headerRefMatch[0] : '<w:headerReference w:type="default" r:id="rId8"/>';
    const footerRef = footerRefMatch ? footerRefMatch[0] : '<w:footerReference w:type="default" r:id="rId9"/>';

    const cleanSectPr = `<w:sectPr>${headerRef}${footerRef}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1701" w:header="0" w:footer="283" w:gutter="0"/><w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr>`;
    docXml = `${docXml.slice(0, bodyStartMatch + '<w:body>'.length)}${injectedXml}${cleanSectPr}${docXml.slice(bodyEndMatch)}`;
  } else {
    // Modo Petição: injeta o corpo logo acima de "Termos em que," preservando o fecho oficial T&S 2 colunas
    const injectedXml = buildBodyParagraphsXml(contentText, true);
    const termosTextPos = docXml.indexOf('Termos em que,');

    if (bodyStartMatch >= 0 && termosTextPos > bodyStartMatch) {
      const termosParaStart = docXml.lastIndexOf('<w:p ', termosTextPos);
      if (termosParaStart > bodyStartMatch) {
        const beforeBodyContent = docXml.slice(0, bodyStartMatch + '<w:body>'.length);
        const fromTermosOnward = docXml.slice(termosParaStart);
        docXml = `${beforeBodyContent}${injectedXml}${fromTermosOnward}`;
      }
    } else if (bodyStartMatch >= 0) {
      const sectPrIdx = docXml.lastIndexOf('<w:sectPr');
      if (sectPrIdx > bodyStartMatch) {
        docXml = `${docXml.slice(0, sectPrIdx)}${injectedXml}${docXml.slice(sectPrIdx)}`;
      }
    }
  }

  entries[docIdx] = replaceEntryText(entries[docIdx], docXml);
  return buildZipBuffer(entries);
}
