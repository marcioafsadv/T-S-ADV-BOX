import fs from 'fs';
import path from 'path';
import type { OfficeSettings } from '../types';
import type { CivelFormState } from './schema';
import {
  formatCentsBRL,
  formatInterestRegimeLabel,
  formatIsoDateBr,
  resolveInterestRegime,
  type CivelCalculationResult,
} from './calculatorEngine';

export interface CivelNativePdfOptions {
  state: CivelFormState;
  result: CivelCalculationResult;
  office: OfficeSettings;
  assumptions?: string[];
  attachmentHashes?: Array<{ fileName: string; sha256: string }>;
  auditHash?: string | null;
  auditTimestamp?: string | null;
  logoJpegBytes?: Buffer | null;
}

// Dimensões A4 em pontos PDF (72 dpi)
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const MARGIN_TOP = 34;
const MARGIN_BOTTOM = 44;

// Mapa Unicode -> WinAnsiEncoding (bytes 0x80..0x9F especiais fora do Latin-1)
const WINANSI_SPECIAL: Record<number, number> = {
  0x20ac: 0x80, // €
  0x201a: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02c6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8a, // Š
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x017d: 0x8e, // Ž
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9a, // š
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
  0x017e: 0x9e, // ž
  0x0178: 0x9f, // Ÿ
};

function sanitizePdfText(raw: string): string {
  return String(raw ?? '')
    .replace(/\u2192/g, '->') // →
    .replace(/\u0394/g, 'Delta') // Δ
    .replace(/\u00a0/g, ' ') // NBSP
    .replace(/\r?\n/g, ' ');
}

function encodePdfWinAnsiHex(raw: string): string {
  const clean = sanitizePdfText(raw);
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
    } else if (code >= 0xa0 && code <= 0xff) {
      bytes.push(code);
    } else if (WINANSI_SPECIAL[code] !== undefined) {
      bytes.push(WINANSI_SPECIAL[code]);
    } else {
      bytes.push(0x20);
    }
  }
  return `<${Buffer.from(bytes).toString('hex')}>`;
}

function hexToRgbNorm(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const r = Number.parseInt(h.slice(0, 2), 16) / 255;
  const g = Number.parseInt(h.slice(2, 4), 16) / 255;
  const b = Number.parseInt(h.slice(4, 6), 16) / 255;
  return [
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0,
  ];
}

function fmtNum(n: number): string {
  return Number(n.toFixed(2)).toString();
}

function estimateTextWidth(text: string, fontSize: number, fontKey: PdfFontKey): number {
  const clean = sanitizePdfText(text);
  const isMono = fontKey === 'F5';
  const isBold = fontKey === 'F2' || fontKey === 'F4';
  if (isMono) return clean.length * fontSize * 0.6;
  let units = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if ('ilI.,;:\'|! '.includes(ch)) units += 0.28;
    else if ('fjt()[]-'.includes(ch)) units += 0.34;
    else if ('mwMW@%'.includes(ch)) units += 0.84;
    else if (ch >= 'A' && ch <= 'Z') units += 0.66;
    else if (ch >= '0' && ch <= '9') units += 0.56;
    else units += 0.52;
  }
  return units * fontSize * (isBold ? 1.05 : 1.0);
}

function wrapTextLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  fontKey: PdfFontKey
): string[] {
  const clean = sanitizePdfText(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (estimateTextWidth(candidate, fontSize, fontKey) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Quebra palavra muito longa (ex.: hash SHA-256)
      if (estimateTextWidth(word, fontSize, fontKey) > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (estimateTextWidth(chunk + ch, fontSize, fontKey) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

type PdfFontKey = 'F1' | 'F2' | 'F3' | 'F4' | 'F5';
// F1 = Helvetica, F2 = Helvetica-Bold, F3 = Times-Roman, F4 = Times-Bold, F5 = Courier

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segLen = buf.readUInt16BE(offset + 2);
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      if (width > 0 && height > 0) return { width, height };
    }
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return null;
}

function loadDefaultLogoJpeg(): Buffer | null {
  try {
    const p = path.join(process.cwd(), 'public', 'logo-torres-silva.jpg');
    if (fs.existsSync(p)) {
      return fs.readFileSync(p);
    }
  } catch {
    // ignora
  }
  return null;
}

function formatLongDatePtBr(iso?: string | null): string {
  const months = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ];
  if (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)) {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    if (y && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${d} de ${months[m - 1]} de ${y}`;
    }
  }
  const now = new Date();
  return `${now.getDate()} de ${months[now.getMonth()]} de ${now.getFullYear()}`;
}

function getTitleTypeMeta(titleType: CivelFormState['titleType']): {
  name: string;
  legalBasis: string;
} {
  if (titleType === 'contrato_honorarios') {
    return {
      name: 'Contrato de Honorários Advocatícios / Cláusula Penal',
      legalBasis:
        'Demonstrativo discriminado do débito nos termos do Art. 798, inciso I, alínea "b" do CPC e Art. 24 da Lei nº 8.906/1994',
    };
  }
  if (titleType === 'extrajudicial') {
    return {
      name: 'Título Executivo Extrajudicial',
      legalBasis:
        'Demonstrativo discriminado e atualizado do débito nos termos do Art. 798, inciso I, alínea "b" do Código de Processo Civil',
    };
  }
  return {
    name: 'Título Executivo Judicial / Cumprimento de Sentença',
    legalBasis:
      'Demonstrativo discriminado e atualizado do débito nos termos do Art. 524, incisos I a VII, do Código de Processo Civil',
  };
}

function getIndexDescription(state: CivelFormState): string {
  switch (state.indexMode) {
    case 'IPCA':
      return 'IPCA (IBGE / Série Oficial BCB nº 433 — Art. 389 CC / Lei 14.905/24)';
    case 'IPCA-E':
      return 'IPCA-E (IBGE / Série Oficial BCB nº 10764)';
    case 'INPC':
      return 'INPC (IBGE / Série Oficial BCB nº 188)';
    case 'IGP-M':
      return 'IGP-M (FGV / Série Oficial BCB nº 189)';
    case 'SELIC':
      return 'Taxa SELIC acumulada (Série Oficial BCB nº 4390)';
    default:
      return state.monthlyFallbackRatePct > 0
        ? `Índice manual fixo (${state.monthlyFallbackRatePct.toFixed(2).replace('.', ',')}% a.m.)`
        : 'Sem correção monetária (taxa manual 0,00% a.m.)';
  }
}

class PdfCanvasBuilder {
  private pages: string[][] = [[]];
  private currentPage = 0;

  private cmds(): string[] {
    return this.pages[this.currentPage];
  }

  public addPage(): void {
    this.pages.push([]);
    this.currentPage = this.pages.length - 1;
  }

  public getPageCount(): number {
    return this.pages.length;
  }

  public setPage(idx: number): void {
    this.currentPage = idx;
  }

  /** Converte Y top-down (0 = topo da página) para coordenada PDF bottom-up */
  private pdfY(topY: number): number {
    return PAGE_H - topY;
  }

  public fillRect(x: number, y: number, w: number, h: number, hex: string): void {
    const [r, g, b] = hexToRgbNorm(hex);
    this.cmds().push(
      `q ${fmtNum(r)} ${fmtNum(g)} ${fmtNum(b)} rg ${fmtNum(x)} ${fmtNum(this.pdfY(y + h))} ${fmtNum(w)} ${fmtNum(h)} re f Q`
    );
  }

  public roundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    opts: { fill?: string; stroke?: string; lineWidth?: number }
  ): void {
    const r = Math.min(radius, w / 2, h / 2);
    const k = 0.5522847498 * r;
    const x0 = x;
    const x1 = x + w;
    const yBottom = this.pdfY(y + h);
    const yTop = this.pdfY(y);

    const pathOps = [
      `${fmtNum(x0 + r)} ${fmtNum(yTop)} m`,
      `${fmtNum(x1 - r)} ${fmtNum(yTop)} l`,
      `${fmtNum(x1 - r + k)} ${fmtNum(yTop)} ${fmtNum(x1)} ${fmtNum(yTop - r + k)} ${fmtNum(x1)} ${fmtNum(yTop - r)} c`,
      `${fmtNum(x1)} ${fmtNum(yBottom + r)} l`,
      `${fmtNum(x1)} ${fmtNum(yBottom + r - k)} ${fmtNum(x1 - r + k)} ${fmtNum(yBottom)} ${fmtNum(x1 - r)} ${fmtNum(yBottom)} c`,
      `${fmtNum(x0 + r)} ${fmtNum(yBottom)} l`,
      `${fmtNum(x0 + r - k)} ${fmtNum(yBottom)} ${fmtNum(x0)} ${fmtNum(yBottom + r - k)} ${fmtNum(x0)} ${fmtNum(yBottom + r)} c`,
      `${fmtNum(x0)} ${fmtNum(yTop - r)} l`,
      `${fmtNum(x0)} ${fmtNum(yTop - r + k)} ${fmtNum(x0 + r - k)} ${fmtNum(yTop)} ${fmtNum(x0 + r)} ${fmtNum(yTop)} c`,
      'h',
    ].join(' ');

    const style: string[] = ['q'];
    if (opts.fill) {
      const [fr, fg, fb] = hexToRgbNorm(opts.fill);
      style.push(`${fmtNum(fr)} ${fmtNum(fg)} ${fmtNum(fb)} rg`);
    }
    if (opts.stroke) {
      const [sr, sg, sb] = hexToRgbNorm(opts.stroke);
      style.push(`${fmtNum(opts.lineWidth ?? 0.75)} w ${fmtNum(sr)} ${fmtNum(sg)} ${fmtNum(sb)} RG`);
    }
    const paint = opts.fill && opts.stroke ? 'B' : opts.fill ? 'f' : 'S';
    this.cmds().push(`${style.join(' ')} ${pathOps} ${paint} Q`);
  }

  public line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    hex: string,
    lineWidth = 0.75,
    dashed = false
  ): void {
    const [r, g, b] = hexToRgbNorm(hex);
    const dash = dashed ? '[3 2] 0 d ' : '';
    this.cmds().push(
      `q ${dash}${fmtNum(lineWidth)} w ${fmtNum(r)} ${fmtNum(g)} ${fmtNum(b)} RG ${fmtNum(x1)} ${fmtNum(this.pdfY(y1))} m ${fmtNum(x2)} ${fmtNum(this.pdfY(y2))} l S Q`
    );
  }

  public drawText(
    text: string,
    x: number,
    yBaselineTop: number,
    opts: { font?: PdfFontKey; size?: number; color?: string; align?: 'left' | 'center' | 'right' }
  ): void {
    const font = opts.font || 'F1';
    const size = opts.size || 9;
    const [r, g, b] = hexToRgbNorm(opts.color || '#0F172A');
    const clean = sanitizePdfText(text);
    let drawX = x;
    if (opts.align === 'right') {
      drawX = x - estimateTextWidth(clean, size, font);
    } else if (opts.align === 'center') {
      drawX = x - estimateTextWidth(clean, size, font) / 2;
    }
    const hexStr = encodePdfWinAnsiHex(clean);
    this.cmds().push(
      `q ${fmtNum(r)} ${fmtNum(g)} ${fmtNum(b)} rg BT /${font} ${fmtNum(size)} Tf 1 0 0 1 ${fmtNum(drawX)} ${fmtNum(this.pdfY(yBaselineTop))} Tm ${hexStr} Tj ET Q`
    );
  }

  public drawImage(name: string, x: number, y: number, w: number, h: number): void {
    this.cmds().push(
      `q ${fmtNum(w)} 0 0 ${fmtNum(h)} ${fmtNum(x)} ${fmtNum(this.pdfY(y + h))} cm /${name} Do Q`
    );
  }

  public compilePdf(logoJpeg?: { bytes: Buffer; width: number; height: number } | null): Buffer {
    const objects: Buffer[] = [];
    const addObj = (body: string | Buffer): number => {
      const id = objects.length + 1;
      objects.push(typeof body === 'string' ? Buffer.from(body, 'latin1') : body);
      return id;
    };

    // 1..5: Fontes padrão Type1 com WinAnsiEncoding (suporte total a acentos pt-BR)
    const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const f3Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>');
    const f4Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>');
    const f5Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');

    // Imagem opcional da logo JPEG
    let imgId: number | null = null;
    if (logoJpeg) {
      const header = Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width ${logoJpeg.width} /Height ${logoJpeg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoJpeg.bytes.length} >>\nstream\n`,
        'latin1'
      );
      const footer = Buffer.from('\nendstream', 'latin1');
      imgId = addObj(Buffer.concat([header, logoJpeg.bytes, footer]));
    }

    const resources = `<< /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R /F3 ${f3Id} 0 R /F4 ${f4Id} 0 R /F5 ${f5Id} 0 R >>${
      imgId ? ` /XObject << /Im1 ${imgId} 0 R >>` : ''
    } >>`;

    // Reserva IDs das páginas + Pages root + Catalog
    const pagesRootPlaceholderIdx = objects.length;
    const pagesRootId = addObj('PLACEHOLDER');

    const pageIds: number[] = [];
    for (const pageCmds of this.pages) {
      const streamStr = pageCmds.join('\n');
      const streamBuf = Buffer.from(streamStr, 'latin1');
      const contentId = addObj(
        Buffer.concat([
          Buffer.from(`<< /Length ${streamBuf.length} >>\nstream\n`, 'latin1'),
          streamBuf,
          Buffer.from('\nendstream', 'latin1'),
        ])
      );
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesRootId} 0 R /MediaBox [0 0 ${fmtNum(PAGE_W)} ${fmtNum(PAGE_H)}] /Resources ${resources} /Contents ${contentId} 0 R >>`
      );
      pageIds.push(pageId);
    }

    objects[pagesRootPlaceholderIdx] = Buffer.from(
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
      'latin1'
    );

    const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesRootId} 0 R >>`);

    // Monta arquivo PDF 1.4 com xref válido
    const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xff\xff\xff\xff\n', 'latin1')];
    const offsets: number[] = [0];
    let byteOffset = chunks[0].length;

    for (let i = 0; i < objects.length; i++) {
      offsets.push(byteOffset);
      const head = Buffer.from(`${i + 1} 0 obj\n`, 'latin1');
      const tail = Buffer.from('\nendobj\n', 'latin1');
      chunks.push(head, objects[i], tail);
      byteOffset += head.length + objects[i].length + tail.length;
    }

    const xrefOffset = byteOffset;
    const xrefLines = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `];
    for (let i = 1; i <= objects.length; i++) {
      xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `);
    }
    const trailer = [
      ...xrefLines,
      'trailer',
      `<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>`,
      'startxref',
      String(xrefOffset),
      '%%EOF',
    ].join('\n');
    chunks.push(Buffer.from(trailer, 'latin1'));

    return Buffer.concat(chunks);
  }
}

/**
 * Gera um PDF binário vetorial nativo (A4 retrato) espelhando fielmente
 * o Demonstrativo Discriminado e Atualizado do Débito da Calculadora Cível
 * (logo, timbre, 4 cards executivos, grade 01 de parâmetros, tabela 02 de memória,
 * tabela 03 de evolução mensal, critérios + SHA-256 e assinaturas dos sócios).
 */
export function generateCivelNativePdfBuffer(options: CivelNativePdfOptions): Buffer {
  const {
    state,
    result,
    office,
    assumptions = [],
    attachmentHashes = [],
    auditHash,
    auditTimestamp,
    logoJpegBytes,
  } = options;

  const logoBuf = logoJpegBytes !== undefined ? logoJpegBytes : loadDefaultLogoJpeg();
  const logoMeta = logoBuf ? parseJpegDimensions(logoBuf) : null;
  const hasLogo = Boolean(logoBuf && logoMeta);

  const canvas = new PdfCanvasBuilder();
  const titleMeta = getTitleTypeMeta(state.titleType);
  const indexDesc = getIndexDescription(state);
  const emittedStr = auditTimestamp || new Date().toLocaleString('pt-BR');

  let y = MARGIN_TOP;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > PAGE_H - MARGIN_BOTTOM) {
      canvas.addPage();
      y = MARGIN_TOP;
      // Mini cabeçalho institucional nas páginas seguintes
      canvas.drawText(office.office_name.toUpperCase(), MARGIN_X, y + 8, {
        font: 'F4',
        size: 8.5,
        color: '#0F172A',
      });
      canvas.drawText(
        `Demonstrativo Discriminado do Débito · Data-base ${formatIsoDateBr(state.liquidationDate)}`,
        PAGE_W - MARGIN_X,
        y + 8,
        { font: 'F1', size: 7.5, color: '#64748B', align: 'right' }
      );
      canvas.line(MARGIN_X, y + 14, PAGE_W - MARGIN_X, y + 14, '#B8975A', 1);
      y += 26;
    }
  };

  // ============================================================================
  // 1. TIMBRE DO ESCRITÓRIO (LOGO + DADOS + BADGE DEMONSTRATIVO JUDICIAL)
  // ============================================================================
  const logoSize = 46;
  if (hasLogo) {
    canvas.roundedRect(MARGIN_X, y, logoSize, logoSize, 6, {
      fill: '#0F172A',
      stroke: '#B8975A',
      lineWidth: 1.2,
    });
    canvas.drawImage('Im1', MARGIN_X + 1.5, y + 1.5, logoSize - 3, logoSize - 3);
  }

  const brandX = hasLogo ? MARGIN_X + logoSize + 11 : MARGIN_X;
  const officeRegParts = [
    office.oab_society_number ? `Sociedade de Advogados OAB/SP nº ${office.oab_society_number}` : '',
    office.cnpj ? `CNPJ: ${office.cnpj}` : '',
  ].filter(Boolean);
  const contactLine1 = [
    office.address,
    office.phone ? `Tel.: ${office.phone}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  const contactLine2 = [
    office.email ? `E-mail: ${office.email}` : '',
    office.website || '',
  ]
    .filter(Boolean)
    .join(' | ');

  canvas.drawText((office.office_name || 'TORRES & SILVA ADVOGADOS ASSOCIADOS').toUpperCase(), brandX, y + 13, {
    font: 'F4',
    size: 13.5,
    color: '#0F172A',
  });
  if (officeRegParts.length > 0) {
    canvas.drawText(officeRegParts.join(' · '), brandX, y + 24, {
      font: 'F2',
      size: 7.8,
      color: '#8C6B39',
    });
  }
  canvas.drawText(contactLine1, brandX, y + 34, {
    font: 'F1',
    size: 7.2,
    color: '#475569',
  });
  if (contactLine2) {
    canvas.drawText(contactLine2, brandX, y + 43, {
      font: 'F1',
      size: 7.2,
      color: '#475569',
    });
  }

  // Badge "DEMONSTRATIVO JUDICIAL" à direita
  const badgeW = 122;
  const badgeX = PAGE_W - MARGIN_X - badgeW;
  canvas.roundedRect(badgeX, y + 1, badgeW, 17, 3.5, {
    fill: '#0F172A',
    stroke: '#B8975A',
    lineWidth: 0.9,
  });
  canvas.drawText('DEMONSTRATIVO JUDICIAL', badgeX + badgeW / 2, y + 12, {
    font: 'F2',
    size: 7.2,
    color: '#E2C690',
    align: 'center',
  });
  canvas.drawText(`Data-base: ${formatIsoDateBr(state.liquidationDate)}`, PAGE_W - MARGIN_X, y + 29, {
    font: 'F2',
    size: 7.5,
    color: '#334155',
    align: 'right',
  });
  canvas.drawText(`Emissão: ${emittedStr}`, PAGE_W - MARGIN_X, y + 39, {
    font: 'F1',
    size: 7.2,
    color: '#64748B',
    align: 'right',
  });

  y += 54;
  canvas.line(MARGIN_X, y, PAGE_W - MARGIN_X, y, '#0F172A', 1.8);
  canvas.line(MARGIN_X, y + 3, PAGE_W - MARGIN_X, y + 3, '#B8975A', 1.0);
  y += 12;

  // ============================================================================
  // 2. BANNER DO TÍTULO OFICIAL
  // ============================================================================
  const refText = state.label?.trim() ? `Referência / Processo: ${state.label.trim()}` : '';
  const refLines = refText ? wrapTextLines(refText, CONTENT_W - 24, 8.8, 'F2') : [];
  const bannerH = refLines.length > 0 ? 44 + refLines.length * 11 : 38;

  canvas.roundedRect(MARGIN_X, y, CONTENT_W, bannerH, 5, {
    fill: '#F8FAFC',
    stroke: '#CBD5E1',
    lineWidth: 0.8,
  });
  // Barra vertical dourada esquerda
  canvas.fillRect(MARGIN_X, y + 1, 3.5, bannerH - 2, '#B8975A');

  canvas.drawText('DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO', MARGIN_X + 12, y + 15, {
    font: 'F4',
    size: 12,
    color: '#0F172A',
  });
  canvas.drawText(titleMeta.legalBasis, MARGIN_X + 12, y + 27, {
    font: 'F1',
    size: 7.8,
    color: '#475569',
  });

  if (refLines.length > 0) {
    canvas.line(MARGIN_X + 12, y + 33, PAGE_W - MARGIN_X - 10, y + 33, '#CBD5E1', 0.6, true);
    refLines.forEach((ln, idx) => {
      canvas.drawText(ln, MARGIN_X + 12, y + 44 + idx * 11, {
        font: 'F2',
        size: 8.6,
        color: '#0F172A',
      });
    });
  }

  y += bannerH + 11;

  // ============================================================================
  // 3. CARDS DE SÍNTESE (4 CARDS LADO A LADO — IDÊNTICOS AO PRINT I)
  // ============================================================================
  const gap = 8;
  const w1 = 152;
  const wRest = (CONTENT_W - w1 - gap * 3) / 3;
  const cardH = 50;

  // Card 1: TOTAL GERAL ATUALIZADO (marinho + dourado)
  canvas.roundedRect(MARGIN_X, y, w1, cardH, 6, {
    fill: '#0F172A',
    stroke: '#B8975A',
    lineWidth: 1.2,
  });
  canvas.drawText('TOTAL GERAL ATUALIZADO', MARGIN_X + 10, y + 13, {
    font: 'F2',
    size: 6.8,
    color: '#E2C690',
  });
  canvas.drawText(formatCentsBRL(result.totalDueCents), MARGIN_X + 10, y + 30, {
    font: 'F2',
    size: 14,
    color: '#FFFFFF',
  });
  canvas.drawText(
    `Atualizado até ${formatIsoDateBr(state.liquidationDate)} · Delta ${formatCentsBRL(result.reconciliationDeltaCents)}`,
    MARGIN_X + 10,
    y + 42,
    { font: 'F1', size: 6.5, color: '#CBD5E1' }
  );

  // Cards 2, 3 e 4
  const auxCards = [
    {
      label: 'PRINCIPAL CORRIGIDO',
      val: formatCentsBRL(result.correctedPrincipalCents),
      sub: `Fator ${result.correctionFactor.toFixed(6).replace('.', ',')} (${result.correctionPct >= 0 ? '+' : ''}${result.correctionPct.toFixed(2).replace('.', ',')}%)`,
    },
    {
      label: 'JUROS DE MORA',
      val: formatCentsBRL(result.interestAmountCents),
      sub: `${result.interestPct.toFixed(2).replace('.', ',')}% em ${result.interestMonths.toFixed(2).replace('.', ',')} meses`,
    },
    {
      label: result.totalDeductionsCents > 0 ? 'ENCARGOS / ABATIMENTOS' : 'MULTAS, CUSTAS & ENCARGOS',
      val: formatCentsBRL(result.penaltiesAndChargesTotalCents),
      sub:
        result.totalDeductionsCents > 0
          ? `Abatimentos: -${formatCentsBRL(result.totalDeductionsCents)}`
          : state.applyArt523Fine || state.applyArt523Fees
            ? 'Inclui Art. 523 § 1º CPC'
            : 'Sem encargos adicionais',
    },
  ];

  auxCards.forEach((c, idx) => {
    const cx = MARGIN_X + w1 + gap + idx * (wRest + gap);
    canvas.roundedRect(cx, y, wRest, cardH, 6, {
      fill: '#FFFFFF',
      stroke: '#E2E8F0',
      lineWidth: 0.85,
    });
    canvas.drawText(c.label, cx + 9, y + 13, {
      font: 'F2',
      size: 6.5,
      color: '#64748B',
    });
    canvas.drawText(c.val, cx + 9, y + 30, {
      font: 'F2',
      size: 12.2,
      color: '#0F172A',
    });
    canvas.drawText(c.sub, cx + 9, y + 42, {
      font: 'F1',
      size: 6.5,
      color: '#64748B',
    });
  });

  y += cardH + 14;

  // Helper de cabeçalho de seção [01], [02], [03], [04]
  const drawSectionHeader = (num: string, title: string) => {
    ensureSpace(34);
    canvas.roundedRect(MARGIN_X, y, 17, 15, 3, { fill: '#0F172A' });
    canvas.drawText(num, MARGIN_X + 8.5, y + 10.5, {
      font: 'F2',
      size: 7.5,
      color: '#E2C690',
      align: 'center',
    });
    canvas.drawText(title.toUpperCase(), MARGIN_X + 23, y + 10.8, {
      font: 'F2',
      size: 9,
      color: '#0F172A',
    });
    canvas.line(MARGIN_X, y + 19, PAGE_W - MARGIN_X, y + 19, '#CBD5E1', 0.8);
    y += 26;
  };

  // ============================================================================
  // 4. SEÇÃO 01 — PARÂMETROS TÉCNICOS E MARCOS TEMPORAIS
  // ============================================================================
  drawSectionHeader('01', 'Parâmetros Técnicos e Marcos Temporais (Art. 524, I a V, CPC)');

  const pGap = 6;
  const pColW = (CONTENT_W - pGap * 2) / 3;
  const pBoxH = 29;

  const drawParamBox = (x: number, py: number, w: number, k: string, v: string, mono = false) => {
    canvas.roundedRect(x, py, w, pBoxH, 4, {
      fill: '#F8FAFC',
      stroke: '#E2E8F0',
      lineWidth: 0.7,
    });
    canvas.drawText(k.toUpperCase(), x + 8, py + 10, {
      font: 'F2',
      size: 6.3,
      color: '#64748B',
    });
    const maxW = w - 16;
    let displayV = v;
    while (displayV.length > 8 && estimateTextWidth(displayV, 8.2, mono ? 'F5' : 'F2') > maxW) {
      displayV = `${displayV.slice(0, -2)}…`;
    }
    canvas.drawText(displayV, x + 8, py + 22, {
      font: mono ? 'F2' : 'F2',
      size: 8.2,
      color: '#0F172A',
    });
  };

  // Linha 1
  drawParamBox(MARGIN_X, y, pColW * 2 + pGap, 'Natureza do Título', titleMeta.name);
  drawParamBox(
    MARGIN_X + (pColW + pGap) * 2,
    y,
    pColW,
    'Valor Base / Causa Original',
    formatCentsBRL(result.rawBaseCents),
    true
  );
  y += pBoxH + pGap;

  // Linha 2
  drawParamBox(MARGIN_X, y, pColW, 'Marco Inicial — Correção', formatIsoDateBr(state.correctionStartDate), true);
  drawParamBox(
    MARGIN_X + pColW + pGap,
    y,
    pColW,
    'Marco Inicial — Juros',
    formatIsoDateBr(state.interestStartDate || state.correctionStartDate),
    true
  );
  drawParamBox(
    MARGIN_X + (pColW + pGap) * 2,
    y,
    pColW,
    'Data-Base da Liquidação',
    formatIsoDateBr(state.liquidationDate),
    true
  );
  y += pBoxH + pGap;

  // Linha 3
  drawParamBox(MARGIN_X, y, pColW * 2 + pGap, 'Índice de Correção Monetária', indexDesc);
  drawParamBox(
    MARGIN_X + (pColW + pGap) * 2,
    y,
    pColW,
    'Juros de Mora / Regime',
    formatInterestRegimeLabel(state)
  );
  y += pBoxH + 14;

  // ============================================================================
  // 5. SEÇÃO 02 — MEMÓRIA DE CÁLCULO DISCRIMINADA
  // ============================================================================
  drawSectionHeader('02', 'Memória de Cálculo Discriminada');

  const mCols = [218, 92, 74, 65, CONTENT_W - 218 - 92 - 74 - 65]; // total = CONTENT_W
  const mColX = [
    MARGIN_X,
    MARGIN_X + mCols[0],
    MARGIN_X + mCols[0] + mCols[1],
    MARGIN_X + mCols[0] + mCols[1] + mCols[2],
    MARGIN_X + mCols[0] + mCols[1] + mCols[2] + mCols[3],
  ];

  const drawMemoryTableHeader = () => {
    canvas.fillRect(MARGIN_X, y, CONTENT_W, 20, '#0F172A');
    canvas.drawText('RUBRICA / FÓRMULA APLICADA', mColX[0] + 7, y + 12.5, {
      font: 'F2',
      size: 6.8,
      color: '#E2C690',
    });
    canvas.drawText('MARCO / PERÍODO', mColX[1] + mCols[1] / 2, y + 12.5, {
      font: 'F2',
      size: 6.8,
      color: '#E2C690',
      align: 'center',
    });
    canvas.drawText('VALOR BASE', mColX[2] + mCols[2] - 6, y + 12.5, {
      font: 'F2',
      size: 6.8,
      color: '#E2C690',
      align: 'right',
    });
    canvas.drawText('ABATIMENTO', mColX[3] + mCols[3] - 6, y + 12.5, {
      font: 'F2',
      size: 6.8,
      color: '#E2C690',
      align: 'right',
    });
    canvas.drawText('SUBTOTAL (R$)', PAGE_W - MARGIN_X - 7, y + 12.5, {
      font: 'F2',
      size: 6.8,
      color: '#E2C690',
      align: 'right',
    });
    y += 20;
  };

  drawMemoryTableHeader();

  result.lines.forEach((line, idx) => {
    const labelLines = wrapTextLines(line.label, mCols[0] - 14, 8, 'F2');
    const formulaLines = wrapTextLines(line.formula, mCols[0] - 14, 6.8, 'F5');
    const rowH = Math.max(24, labelLines.length * 10 + formulaLines.length * 8.5 + 10);

    if (y + rowH > PAGE_H - MARGIN_BOTTOM) {
      ensureSpace(rowH + 24);
      drawMemoryTableHeader();
    }

    const isDed = line.category === 'abatimento';
    const bg = isDed ? '#FFF1F2' : idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
    canvas.fillRect(MARGIN_X, y, CONTENT_W, rowH, bg);
    canvas.line(MARGIN_X, y + rowH, PAGE_W - MARGIN_X, y + rowH, '#E2E8F0', 0.5);

    let ly = y + 11;
    for (const l of labelLines) {
      canvas.drawText(l, mColX[0] + 7, ly, { font: 'F2', size: 8, color: '#0F172A' });
      ly += 10;
    }
    for (const f of formulaLines) {
      canvas.drawText(f, mColX[0] + 7, ly, { font: 'F5', size: 6.8, color: '#64748B' });
      ly += 8.5;
    }

    const midY = y + 12.5;
    canvas.drawText(line.referenceDate, mColX[1] + mCols[1] / 2, midY, {
      font: 'F1',
      size: 7.4,
      color: '#334155',
      align: 'center',
    });
    canvas.drawText(line.baseCents > 0 ? formatCentsBRL(line.baseCents) : '—', mColX[2] + mCols[2] - 6, midY, {
      font: 'F1',
      size: 7.6,
      color: '#334155',
      align: 'right',
    });
    canvas.drawText(
      line.deductionCents > 0 ? `- ${formatCentsBRL(line.deductionCents)}` : '—',
      mColX[3] + mCols[3] - 6,
      midY,
      {
        font: 'F1',
        size: 7.6,
        color: isDed ? '#BE123C' : '#64748B',
        align: 'right',
      }
    );
    const subStr =
      line.subtotalCents < 0
        ? `- ${formatCentsBRL(Math.abs(line.subtotalCents))}`
        : formatCentsBRL(line.subtotalCents);
    canvas.drawText(subStr, PAGE_W - MARGIN_X - 7, midY, {
      font: 'F2',
      size: 8.2,
      color: isDed ? '#BE123C' : '#0F172A',
      align: 'right',
    });

    y += rowH;
  });

  // Rodapé consolidado da tabela de memória
  ensureSpace(26);
  canvas.fillRect(MARGIN_X, y, CONTENT_W, 23, '#0F172A');
  canvas.line(MARGIN_X, y, PAGE_W - MARGIN_X, y, '#B8975A', 1.4);
  canvas.drawText(
    `TOTAL DEVIDO ATUALIZADO ATÉ ${formatIsoDateBr(state.liquidationDate)}`,
    MARGIN_X + 8,
    y + 14.5,
    { font: 'F2', size: 8.5, color: '#FFFFFF' }
  );
  canvas.drawText(formatCentsBRL(result.totalDueCents), PAGE_W - MARGIN_X - 8, y + 14.8, {
    font: 'F2',
    size: 9.8,
    color: '#E2C690',
    align: 'right',
  });
  y += 35;

  // ============================================================================
  // 6. SEÇÃO 03 — EVOLUÇÃO MENSAL DA CORREÇÃO MONETÁRIA E JUROS
  // ============================================================================
  let nextSecNum = 3;
  if (result.monthlyRows.length > 0) {
    drawSectionHeader(
      String(nextSecNum).padStart(2, '0'),
      `Evolução Mensal da Correção Monetária e Juros (${result.monthlyRows.length} competência${result.monthlyRows.length === 1 ? '' : 's'})`
    );
    nextSecNum++;

    const eCols = [56, 74, 62, 72, 92, 82, CONTENT_W - 56 - 74 - 62 - 72 - 92 - 82];
    const eX = [
      MARGIN_X,
      MARGIN_X + eCols[0],
      MARGIN_X + eCols[0] + eCols[1],
      MARGIN_X + eCols[0] + eCols[1] + eCols[2],
      MARGIN_X + eCols[0] + eCols[1] + eCols[2] + eCols[3],
      MARGIN_X + eCols[0] + eCols[1] + eCols[2] + eCols[3] + eCols[4],
      MARGIN_X + eCols[0] + eCols[1] + eCols[2] + eCols[3] + eCols[4] + eCols[5],
    ];

    const drawMonthlyHeader = () => {
      canvas.fillRect(MARGIN_X, y, CONTENT_W, 20, '#0F172A');
      canvas.drawText('COMP.', eX[0] + 7, y + 12.5, { font: 'F2', size: 6.6, color: '#E2C690' });
      canvas.drawText('FONTE', eX[1] + eCols[1] / 2, y + 12.5, {
        font: 'F2',
        size: 6.6,
        color: '#E2C690',
        align: 'center',
      });
      canvas.drawText('ÍNDICE (%)', eX[2] + eCols[2] - 5, y + 12.5, {
        font: 'F2',
        size: 6.6,
        color: '#E2C690',
        align: 'right',
      });
      canvas.drawText('FATOR ACUM.', eX[3] + eCols[3] - 5, y + 12.5, {
        font: 'F2',
        size: 6.6,
        color: '#E2C690',
        align: 'right',
      });
      canvas.drawText('PRINCIPAL CORR.', eX[4] + eCols[4] - 5, y + 12.5, {
        font: 'F2',
        size: 6.6,
        color: '#E2C690',
        align: 'right',
      });
      canvas.drawText('JUROS ACUM.', eX[5] + eCols[5] - 5, y + 12.5, {
        font: 'F2',
        size: 6.6,
        color: '#E2C690',
        align: 'right',
      });
      canvas.drawText('SUBTOTAL (R$)', PAGE_W - MARGIN_X - 7, y + 12.5, {
        font: 'F2',
        size: 6.6,
        color: '#E2C690',
        align: 'right',
      });
      y += 20;
    };

    drawMonthlyHeader();

    result.monthlyRows.forEach((row, idx) => {
      const rowH = 19;
      if (y + rowH > PAGE_H - MARGIN_BOTTOM) {
        ensureSpace(rowH + 22);
        drawMonthlyHeader();
      }
      canvas.fillRect(MARGIN_X, y, CONTENT_W, rowH, idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF');
      canvas.line(MARGIN_X, y + rowH, PAGE_W - MARGIN_X, y + rowH, '#E2E8F0', 0.5);

      canvas.drawText(row.competence, eX[0] + 7, y + 12.5, {
        font: 'F2',
        size: 7.5,
        color: '#0F172A',
      });

      // Badge fonte
      const srcLabel =
        row.source === 'base' ? 'MARCO INICIAL' : row.source === 'bcb' ? 'BCB OFICIAL' : 'MANUAL';
      const pillBg =
        row.source === 'base' ? '#E2E8F0' : row.source === 'bcb' ? '#D1FAE5' : '#FEF3C7';
      const pillFg =
        row.source === 'base' ? '#334155' : row.source === 'bcb' ? '#065F46' : '#92400E';
      const pillW = 60;
      canvas.roundedRect(eX[1] + (eCols[1] - pillW) / 2, y + 4.5, pillW, 10.5, 5, { fill: pillBg });
      canvas.drawText(srcLabel, eX[1] + eCols[1] / 2, y + 11.8, {
        font: 'F2',
        size: 5.7,
        color: pillFg,
        align: 'center',
      });

      canvas.drawText(
        row.ratePct === null ? '—' : `${row.ratePct.toFixed(4).replace('.', ',')}%`,
        eX[2] + eCols[2] - 5,
        y + 12.5,
        { font: 'F1', size: 7.4, color: '#334155', align: 'right' }
      );
      canvas.drawText(
        row.factor.toFixed(6).replace('.', ','),
        eX[3] + eCols[3] - 5,
        y + 12.5,
        { font: 'F1', size: 7.4, color: '#334155', align: 'right' }
      );
      canvas.drawText(
        formatCentsBRL(row.correctedPrincipalCents),
        eX[4] + eCols[4] - 5,
        y + 12.5,
        { font: 'F1', size: 7.4, color: '#0F172A', align: 'right' }
      );
      canvas.drawText(formatCentsBRL(row.interestValueCents), eX[5] + eCols[5] - 5, y + 12.5, {
        font: 'F1',
        size: 7.4,
        color: '#334155',
        align: 'right',
      });
      canvas.drawText(formatCentsBRL(row.subtotalCents), PAGE_W - MARGIN_X - 7, y + 12.5, {
        font: 'F2',
        size: 7.6,
        color: '#0F172A',
        align: 'right',
      });
      y += rowH;
    });

    y += 14;
  }

  // ============================================================================
  // 7. SEÇÃO 04 — CRITÉRIOS JURÍDICOS, PREMISSAS & SELO SHA-256
  // ============================================================================
  drawSectionHeader(
    String(nextSecNum).padStart(2, '0'),
    'Critérios Jurídicos, Premissas e Rastreabilidade Pericial'
  );

  const effRegime = resolveInterestRegime(state);
  const nativeInterestCriterion =
    state.indexMode === 'SELIC'
      ? 'Juros moratórios: já englobados pela Taxa SELIC.'
      : effRegime === 'taxa_legal_tema_1368'
        ? `Juros moratórios: Taxa Legal — Art. 406 CC / Lei 14.905/24 + STJ Tema 1368 (SELIC - IPCA, Res. CMN 5.171/24), de ${formatIsoDateBr(state.interestStartDate || state.correctionStartDate)} até ${formatIsoDateBr(state.liquidationDate)} (${result.interestMonths.toFixed(2).replace('.', ',')} meses -> ${result.interestPct.toFixed(4).replace('.', ',')}%).`
        : effRegime === 'taxa_legal_transicao'
          ? `Juros moratórios: Taxa Legal Híbrida (Art. 406 CC / Lei 14.905/24: 6% a.a. antes de 12/01/03; 12% a.a. até 29/08/24; SELIC - IPCA desde 30/08/24), de ${formatIsoDateBr(state.interestStartDate || state.correctionStartDate)} até ${formatIsoDateBr(state.liquidationDate)} (${result.interestMonths.toFixed(2).replace('.', ',')} meses -> ${result.interestPct.toFixed(4).replace('.', ',')}%).`
          : state.interestRatePct > 0
            ? `Juros moratórios: ${state.interestRatePct.toFixed(2).replace('.', ',')}% a.m. (${state.capitalization === 'composta' ? 'compostos' : 'simples — art. 406 CC'}), de ${formatIsoDateBr(state.interestStartDate || state.correctionStartDate)} até ${formatIsoDateBr(state.liquidationDate)} (${result.interestMonths.toFixed(2).replace('.', ',')} meses -> ${result.interestPct.toFixed(2).replace('.', ',')}%).`
            : 'Juros moratórios: 0,00% a.m.';

  const criteriaItems: string[] = [
    `Critério aritmético determinístico em centavos inteiros, sem resíduo de arredondamento (Delta de reconciliação = ${formatCentsBRL(result.reconciliationDeltaCents)}).`,
    `Atualização monetária: ${indexDesc}, de ${formatIsoDateBr(state.correctionStartDate)} até ${formatIsoDateBr(state.liquidationDate)} (fator ${result.correctionFactor.toFixed(6).replace('.', ',')} | variação ${result.correctionPct >= 0 ? '+' : ''}${result.correctionPct.toFixed(2).replace('.', ',')}%).`,
    nativeInterestCriterion,
  ];
  for (const a of assumptions) {
    if (a?.trim()) criteriaItems.push(a.trim());
  }

  const wrappedCriteria = criteriaItems.flatMap((item) =>
    wrapTextLines(`• ${item}`, CONTENT_W - 22, 7.6, 'F1')
  );
  const critBoxH = wrappedCriteria.length * 10.5 + 14;
  ensureSpace(critBoxH + 10);
  canvas.roundedRect(MARGIN_X, y, CONTENT_W, critBoxH, 5, {
    fill: '#F8FAFC',
    stroke: '#CBD5E1',
    lineWidth: 0.7,
  });
  let cy = y + 13;
  for (const line of wrappedCriteria) {
    canvas.drawText(line, MARGIN_X + 10, cy, { font: 'F1', size: 7.6, color: '#334155' });
    cy += 10.5;
  }
  y += critBoxH + 8;

  if (auditHash || attachmentHashes.length > 0) {
    const auditLines: string[] = [];
    if (auditHash) auditLines.push(`Hash do Cálculo: ${auditHash}`);
    for (const att of attachmentHashes) {
      auditLines.push(`Documento-base: ${att.fileName} — SHA-256: ${att.sha256}`);
    }
    const wrappedAudit = auditLines.flatMap((l) => wrapTextLines(l, CONTENT_W - 24, 6.7, 'F5'));
    const auditBoxH = wrappedAudit.length * 9.5 + 24;
    ensureSpace(auditBoxH + 10);
    canvas.roundedRect(MARGIN_X, y, CONTENT_W, auditBoxH, 4, {
      fill: '#FFFFFF',
      stroke: '#CBD5E1',
      lineWidth: 0.7,
    });
    canvas.fillRect(MARGIN_X, y + 1, 2.8, auditBoxH - 2, '#0F172A');
    canvas.drawText('SELO DE INTEGRIDADE & AUDITORIA CRIPTOGRÁFICA (SHA-256)', MARGIN_X + 10, y + 12, {
      font: 'F2',
      size: 6.8,
      color: '#0F172A',
    });
    let ay = y + 23;
    for (const line of wrappedAudit) {
      canvas.drawText(line, MARGIN_X + 10, ay, { font: 'F5', size: 6.7, color: '#334155' });
      ay += 9.5;
    }
    y += auditBoxH + 14;
  }

  // ============================================================================
  // 8. LOCAL, DATA E ASSINATURA DOS SÓCIOS
  // ============================================================================
  ensureSpace(78);
  const cityUf = office.city_uf || 'Itu/SP';
  canvas.drawText(`${cityUf}, ${formatLongDatePtBr(state.liquidationDate)}.`, PAGE_W / 2, y + 10, {
    font: 'F1',
    size: 8.8,
    color: '#334155',
    align: 'center',
  });
  y += 38;

  const partners =
    Array.isArray(office.partners) && office.partners.length > 0
      ? office.partners.filter((p) => p.name?.trim())
      : [
          { id: '1', name: 'ANTONIO WASHINGTON DE SOUZA TORRES', oab: 'OAB/SP 432.030', role: 'Sócio' },
          { id: '2', name: 'MARCIO AUGUSTO FERREIRA DA SILVA', oab: 'OAB/SP 385.787', role: 'Sócio' },
        ];

  const sigCount = Math.min(2, partners.length);
  const sigW = 200;
  const sigGap = 36;
  const totalSigW = sigCount * sigW + (sigCount - 1) * sigGap;
  const startSigX = (PAGE_W - totalSigW) / 2;

  partners.slice(0, 2).forEach((p, idx) => {
    const sx = startSigX + idx * (sigW + sigGap);
    canvas.line(sx, y, sx + sigW, y, '#0F172A', 0.8);
    canvas.drawText(p.name.toUpperCase(), sx + sigW / 2, y + 11, {
      font: 'F2',
      size: 7.8,
      color: '#0F172A',
      align: 'center',
    });
    canvas.drawText(`${p.oab}${p.role ? ` · ${p.role}` : ''}`, sx + sigW / 2, y + 20, {
      font: 'F2',
      size: 7,
      color: '#8C6B39',
      align: 'center',
    });
  });

  // ============================================================================
  // 9. RODAPÉ TIMBRADO EM TODAS AS PÁGINAS
  // ============================================================================
  const totalPages = canvas.getPageCount();
  for (let p = 0; p < totalPages; p++) {
    canvas.setPage(p);
    const footY = PAGE_H - 28;
    canvas.line(MARGIN_X, footY, PAGE_W - MARGIN_X, footY, '#B8975A', 1.1);
    canvas.drawText(
      `${office.office_name}${office.address ? ` · ${office.address}` : ''}`,
      MARGIN_X,
      footY + 11,
      { font: 'F1', size: 6.7, color: '#64748B' }
    );
    canvas.drawText(
      `${[office.phone, office.email].filter(Boolean).join(' · ')}${totalPages > 1 ? ` · Pág. ${p + 1}/${totalPages}` : ''}`,
      PAGE_W - MARGIN_X,
      footY + 11,
      { font: 'F1', size: 6.7, color: '#64748B', align: 'right' }
    );
  }

  return canvas.compilePdf(
    hasLogo && logoBuf && logoMeta
      ? { bytes: logoBuf, width: logoMeta.width, height: logoMeta.height }
      : null
  );
}
