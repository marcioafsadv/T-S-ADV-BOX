import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { formatPortugueseLongDate } from '@/lib/gedTemplates';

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

const FONT_RPR = '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi" w:cstheme="majorHAnsi"/>';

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
