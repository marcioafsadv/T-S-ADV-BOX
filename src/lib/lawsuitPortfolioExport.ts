import { readOfficeConfigLocal } from '@/lib/officeConfig';
import type { OfficeSettings, ProcessoAtivo } from '@/lib/types';

export interface PortfolioExportOptions {
  /** Nome do cliente selecionado no filtro (ou null/all se geral) */
  clientFilter?: string | null;
  /** Filtro de status selecionado */
  statusFilter?: string | null;
  /** Filtro de tribunal/comarca selecionado */
  tribunalFilter?: string | null;
  /** Termo de busca livre ativo */
  searchQuery?: string | null;
  /** Nome do advogado emissor */
  lawyerName?: string | null;
  /** Configuração opcional do escritório (fallback: readOfficeConfigLocal) */
  officeConfig?: OfficeSettings;
}

export function parsePortfolioCurrency(raw?: string | null): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return 0;
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '');
  }
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

export function formatPortfolioDateBr(raw?: string | null): string {
  if (!raw || !raw.trim()) return '';
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const br = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[1]}/${br[2]}/${br[3]}`;
  return raw.trim();
}

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeFileSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function colLetter(colIndex1Based: number): string {
  let n = colIndex1Based;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/**
 * ============================================================================
 * CRC-32 & Empacotador ZIP (PKZIP 2.0 Store — método 0, sem dependências)
 * Gera arquivos .xlsx (Office Open XML) 100% válidos no Excel, Calc e Sheets.
 * ============================================================================
 */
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

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(entries: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = encoder.encode(entry.content);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed 2.0
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // method 0 (stored)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central Directory Header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((acc, p) => acc + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);
  return output;
}

interface PortfolioMetrics {
  total: number;
  active: number;
  suspended: number;
  archived: number;
  totalValueCents: number;
  byStatus: Array<{ label: string; count: number; pct: number; valueCents: number }>;
  byClient: Array<{ label: string; count: number; valueCents: number }>;
  byTribunal: Array<{ label: string; count: number; pct: number; valueCents: number }>;
}

function computePortfolioMetrics(lawsuits: ProcessoAtivo[]): PortfolioMetrics {
  const total = lawsuits.length;
  const active = lawsuits.filter((l) => l.status === 'Ativo').length;
  const suspended = lawsuits.filter((l) => l.status === 'Suspenso').length;
  const archived = lawsuits.filter((l) => l.status === 'Arquivado').length;

  let totalValueCents = 0;
  const statusMap = new Map<string, { count: number; valueCents: number }>();
  const clientMap = new Map<string, { count: number; valueCents: number }>();
  const tribunalMap = new Map<string, { count: number; valueCents: number }>();

  for (const l of lawsuits) {
    const cents = Math.round(parsePortfolioCurrency(l.value_of_cause) * 100);
    totalValueCents += cents;

    const st = l.status || 'Ativo';
    const curSt = statusMap.get(st) || { count: 0, valueCents: 0 };
    statusMap.set(st, { count: curSt.count + 1, valueCents: curSt.valueCents + cents });

    const cl = (l.client_name || 'Cliente Geral').trim();
    const curCl = clientMap.get(cl) || { count: 0, valueCents: 0 };
    clientMap.set(cl, { count: curCl.count + 1, valueCents: curCl.valueCents + cents });

    const tr = (l.comarca || 'Não informado').trim();
    const curTr = tribunalMap.get(tr) || { count: 0, valueCents: 0 };
    tribunalMap.set(tr, { count: curTr.count + 1, valueCents: curTr.valueCents + cents });
  }

  const orderedStatuses = ['Ativo', 'Suspenso', 'Arquivado'];
  const byStatus = orderedStatuses
    .map((label) => {
      const item = statusMap.get(label) || { count: 0, valueCents: 0 };
      return {
        label,
        count: item.count,
        pct: total > 0 ? Math.round((item.count / total) * 1000) / 10 : 0,
        valueCents: item.valueCents,
      };
    })
    .filter((s) => s.count > 0 || total === 0);

  const byClient = Array.from(clientMap.entries())
    .map(([label, v]) => ({ label, count: v.count, valueCents: v.valueCents }))
    .sort((a, b) => b.valueCents - a.valueCents || b.count - a.count);

  const byTribunal = Array.from(tribunalMap.entries())
    .map(([label, v]) => ({
      label,
      count: v.count,
      pct: total > 0 ? Math.round((v.count / total) * 1000) / 10 : 0,
      valueCents: v.valueCents,
    }))
    .sort((a, b) => b.count - a.count || b.valueCents - a.valueCents);

  return {
    total,
    active,
    suspended,
    archived,
    totalValueCents,
    byStatus,
    byClient,
    byTribunal,
  };
}

function buildFilterSummary(options: PortfolioExportOptions): string {
  const parts: string[] = [];
  if (options.clientFilter && options.clientFilter !== 'all') {
    parts.push(`Cliente: ${options.clientFilter}`);
  }
  if (options.statusFilter && options.statusFilter !== 'all') {
    parts.push(`Status: ${options.statusFilter}`);
  }
  if (options.tribunalFilter && options.tribunalFilter !== 'all') {
    parts.push(`Tribunal/Comarca: ${options.tribunalFilter}`);
  }
  if (options.searchQuery && options.searchQuery.trim()) {
    parts.push(`Busca: "${options.searchQuery.trim()}"`);
  }
  return parts.length > 0 ? parts.join('  •  ') : 'Carteira Completa (Todos os processos)';
}

function buildStrCell(ref: string, text: string, styleIdx: number): string {
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

function buildNumCell(ref: string, num: number, styleIdx: number): string {
  const safe = Number.isFinite(num) ? num : 0;
  return `<c r="${ref}" s="${styleIdx}"><v>${safe}</v></c>`;
}

function buildFormulaCell(ref: string, formula: string, cachedValue: number, styleIdx: number): string {
  const safe = Number.isFinite(cachedValue) ? cachedValue : 0;
  return `<c r="${ref}" s="${styleIdx}"><f>${escapeXml(formula)}</f><v>${safe}</v></c>`;
}

/**
 * Gera um arquivo .xlsx genuíno (Office Open XML) com 2 abas:
 *  - Aba 1: "Carteira de Processos" (tabela completa formatada, autoFilter, soma com =SUM)
 *  - Aba 2: "Resumo Executivo" (KPIs, distribuição por Status, por Cliente e por Tribunal)
 */
export function buildLawsuitPortfolioXlsx(
  lawsuits: ProcessoAtivo[],
  options: PortfolioExportOptions = {}
): Uint8Array {
  const office = options.officeConfig || readOfficeConfigLocal();
  const metrics = computePortfolioMetrics(lawsuits);
  const nowStr = new Date().toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
  const filterSummary = buildFilterSummary(options);
  const isSingleClient = Boolean(options.clientFilter && options.clientFilter !== 'all');
  const reportTitle = isSingleClient
    ? `RELATÓRIO DA CARTEIRA DE PROCESSOS — ${String(options.clientFilter).toUpperCase()}`
    : 'RELATÓRIO EXECUTIVO — CARTEIRA DE PROCESSOS JUDICIAIS';

  /*
   * Estilos (xl/styles.xml):
   * 0: Default
   * 1: Banner título (Navy #0F172A, texto branco negrito 13pt)
   * 2: Subtítulo institucional (Fundo claro #F8FAFC, texto #475569 itálico 10pt)
   * 3: Cabeçalho da tabela (Navy #0F172A, texto dourado #E2C690 negrito 10pt, centralizado)
   * 4: Célula texto normal (branco, borda fina)
   * 5: Célula texto zebra (#F8FAFC, borda fina)
   * 6: Célula moeda BRL normal ("R$ "#,##0.00, branco, borda fina, alinhado direita)
   * 7: Célula moeda BRL zebra ("R$ "#,##0.00, #F8FAFC, borda fina, alinhado direita)
   * 8: Linha de TOTAL texto (Fundo dourado suave #FEF3C7, negrito, borda superior dupla/grossa)
   * 9: Linha de TOTAL moeda BRL (Fundo dourado suave #FEF3C7, negrito, "R$ "#,##0.00)
   * 10: Célula centralizada normal (Status / Data)
   * 11: Célula centralizada zebra (Status / Data)
   * 12: Inteiro normal (Resumo)
   * 13: Percentual normal ("0.0%")
   * 14: Título de seção no Resumo (Dourado suave #F5EFE0, texto #0F172A negrito 11pt)
   */
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="&quot;R$ &quot;#,##0.00"/>
    <numFmt numFmtId="165" formatCode="0.0&quot;%&quot;"/>
  </numFmts>
  <fonts count="7">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><i/><sz val="10"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFE2C690"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF065F46"/><name val="Calibri"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF3ECE0"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFB8975A"/></left>
      <right style="thin"><color rgb="FFB8975A"/></right>
      <top style="medium"><color rgb="FF0F172A"/></top>
      <bottom style="double"><color rgb="FF0F172A"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="15">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="6" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="6" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="4" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

  // ==================== ABA 1: CARTEIRA DE PROCESSOS ====================
  const headers1 = [
    'Nº do Processo (CNJ)',
    'Cliente',
    'Polo Ativo (Autor)',
    'Polo Passivo (Réu)',
    'Classe Processual',
    'Fórum / Tribunal',
    'Comarca / UF',
    'Distribuição',
    'Status',
    'Valor da Causa (R$)',
  ];

  const sheet1Rows: string[] = [];
  // Linha 1: Banner escritório
  sheet1Rows.push(
    `<row r="1" ht="28" customHeight="1">${buildStrCell('A1', `${office.office_name} — ${reportTitle}`, 1)}</row>`
  );
  // Linha 2: Metadados / Filtros
  sheet1Rows.push(
    `<row r="2" ht="20" customHeight="1">${buildStrCell(
      'A2',
      `Filtros: ${filterSummary}  |  Emissão: ${nowStr}  |  Processos: ${metrics.total} (${metrics.active} ativo(s))  |  Valor Total: ${formatCurrencyBRL(metrics.totalValueCents / 100)}`,
      2
    )}</row>`
  );
  // Linha 3: Espaço em branco
  sheet1Rows.push(`<row r="3" ht="8" customHeight="1"/>`);
  // Linha 4: Cabeçalho da tabela
  const headerCells1 = headers1
    .map((h, idx) => buildStrCell(`${colLetter(idx + 1)}4`, h, 3))
    .join('');
  sheet1Rows.push(`<row r="4" ht="24" customHeight="1">${headerCells1}</row>`);

  // Linhas de dados (iniciando na linha 5)
  const firstDataRow = 5;
  lawsuits.forEach((l, idx) => {
    const r = firstDataRow + idx;
    const isAlt = idx % 2 === 1;
    const sText = isAlt ? 5 : 4;
    const sCenter = isAlt ? 11 : 10;
    const sMoney = isAlt ? 7 : 6;
    const numVal = parsePortfolioCurrency(l.value_of_cause);
    const distBr = formatPortfolioDateBr(l.distribution_date) || '—';

    const cells = [
      buildStrCell(`A${r}`, l.process_number || '', sText),
      buildStrCell(`B${r}`, l.client_name || 'Cliente Geral', sText),
      buildStrCell(`C${r}`, l.active_parties || 'Não informado', sText),
      buildStrCell(`D${r}`, l.passive_parties || 'Não informado', sText),
      buildStrCell(`E${r}`, l.lawsuit_class || '', sText),
      buildStrCell(`F${r}`, l.court || '', sText),
      buildStrCell(`G${r}`, l.comarca || '', sCenter),
      buildStrCell(`H${r}`, distBr, sCenter),
      buildStrCell(`I${r}`, l.status || 'Ativo', sCenter),
      numVal > 0 ? buildNumCell(`J${r}`, numVal, sMoney) : buildStrCell(`J${r}`, '—', sCenter),
    ].join('');

    sheet1Rows.push(`<row r="${r}" ht="22" customHeight="1">${cells}</row>`);
  });

  const lastDataRow = Math.max(firstDataRow, firstDataRow + lawsuits.length - 1);
  const totalRow = firstDataRow + lawsuits.length;
  const totalValueNum = metrics.totalValueCents / 100;
  const totalCells = [
    buildStrCell(`A${totalRow}`, `TOTAL CONSOLIDADO (${metrics.total} processo(s))`, 8),
    buildStrCell(`B${totalRow}`, '', 8),
    buildStrCell(`C${totalRow}`, '', 8),
    buildStrCell(`D${totalRow}`, '', 8),
    buildStrCell(`E${totalRow}`, '', 8),
    buildStrCell(`F${totalRow}`, '', 8),
    buildStrCell(`G${totalRow}`, '', 8),
    buildStrCell(`H${totalRow}`, '', 8),
    buildStrCell(`I${totalRow}`, `${metrics.active} Ativo(s)`, 8),
    lawsuits.length > 0
      ? buildFormulaCell(`J${totalRow}`, `SUM(J${firstDataRow}:J${lastDataRow})`, totalValueNum, 9)
      : buildNumCell(`J${totalRow}`, 0, 9),
  ].join('');
  sheet1Rows.push(`<row r="${totalRow}" ht="25" customHeight="1">${totalCells}</row>`);

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>
    <col min="1" max="1" width="27" customWidth="1"/>
    <col min="2" max="2" width="26" customWidth="1"/>
    <col min="3" max="3" width="32" customWidth="1"/>
    <col min="4" max="4" width="32" customWidth="1"/>
    <col min="5" max="5" width="30" customWidth="1"/>
    <col min="6" max="6" width="36" customWidth="1"/>
    <col min="7" max="7" width="18" customWidth="1"/>
    <col min="8" max="8" width="14" customWidth="1"/>
    <col min="9" max="9" width="13" customWidth="1"/>
    <col min="10" max="10" width="20" customWidth="1"/>
  </cols>
  <sheetData>${sheet1Rows.join('')}</sheetData>
  <autoFilter ref="A4:J${lastDataRow}"/>
  <mergeCells count="2">
    <mergeCell ref="A1:J1"/>
    <mergeCell ref="A2:J2"/>
  </mergeCells>
  <pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

  // ==================== ABA 2: RESUMO EXECUTIVO ====================
  const s2Rows: string[] = [];
  const s2Merges: string[] = [];
  let r2 = 1;

  s2Rows.push(
    `<row r="${r2}" ht="28" customHeight="1">${buildStrCell(`A${r2}`, `${office.office_name} — RESUMO EXECUTIVO DA CARTEIRA`, 1)}</row>`
  );
  s2Merges.push(`A${r2}:D${r2}`);
  r2++;

  s2Rows.push(
    `<row r="${r2}" ht="20" customHeight="1">${buildStrCell(`A${r2}`, `${filterSummary}  |  Gerado em ${nowStr}`, 2)}</row>`
  );
  s2Merges.push(`A${r2}:D${r2}`);
  r2 += 2;

  // Bloco 1: Indicadores Gerais
  s2Rows.push(`<row r="${r2}" ht="22" customHeight="1">${buildStrCell(`A${r2}`, '1. INDICADORES CONSOLIDADOS', 14)}</row>`);
  s2Merges.push(`A${r2}:D${r2}`);
  r2++;
  s2Rows.push(
    `<row r="${r2}" ht="22" customHeight="1">${buildStrCell(`A${r2}`, 'Indicador', 3)}${buildStrCell(`B${r2}`, 'Quantidade / Valor', 3)}${buildStrCell(`C${r2}`, 'Observação', 3)}${buildStrCell(`D${r2}`, 'Participação', 3)}</row>`
  );
  r2++;

  const kpiEntries: Array<[string, number | string, string, number | null, boolean]> = [
    ['Total de Processos na Carteira', metrics.total, 'Processos considerados neste relatório', 100, false],
    [
      'Em Tramitação (Ativos)',
      metrics.active,
      'Processos com acompanhamento ativo',
      metrics.total > 0 ? (metrics.active / metrics.total) * 100 : 0,
      false,
    ],
    [
      'Suspensos',
      metrics.suspended,
      'Aguardando evento externo ou acordo',
      metrics.total > 0 ? (metrics.suspended / metrics.total) * 100 : 0,
      false,
    ],
    [
      'Arquivados',
      metrics.archived,
      'Encerrados / baixados',
      metrics.total > 0 ? (metrics.archived / metrics.total) * 100 : 0,
      false,
    ],
    ['Valor Total em Carteira (Soma dos Valores da Causa)', metrics.totalValueCents / 100, 'Valor consolidado dos processos listados', null, true],
  ];

  kpiEntries.forEach(([label, val, obs, pct, isMoney]) => {
    const c2 = isMoney
      ? buildNumCell(`B${r2}`, Number(val), 9)
      : buildNumCell(`B${r2}`, Number(val), 12);
    const c4 = pct !== null ? buildNumCell(`D${r2}`, pct, 13) : buildStrCell(`D${r2}`, '—', 10);
    s2Rows.push(
      `<row r="${r2}" ht="20" customHeight="1">${buildStrCell(`A${r2}`, label, isMoney ? 8 : 4)}${c2}${buildStrCell(`C${r2}`, obs, isMoney ? 8 : 4)}${c4}</row>`
    );
    r2++;
  });
  r2++;

  // Bloco 2: Por Tribunal / Comarca
  s2Rows.push(`<row r="${r2}" ht="22" customHeight="1">${buildStrCell(`A${r2}`, '2. DISTRIBUIÇÃO POR TRIBUNAL / COMARCA', 14)}</row>`);
  s2Merges.push(`A${r2}:D${r2}`);
  r2++;
  s2Rows.push(
    `<row r="${r2}" ht="22" customHeight="1">${buildStrCell(`A${r2}`, 'Tribunal / Comarca', 3)}${buildStrCell(`B${r2}`, 'Qtd. Processos', 3)}${buildStrCell(`C${r2}`, '% da Carteira', 3)}${buildStrCell(`D${r2}`, 'Valor da Causa (R$)', 3)}</row>`
  );
  r2++;
  metrics.byTribunal.forEach((t, idx) => {
    const sTxt = idx % 2 === 1 ? 5 : 4;
    const sMon = idx % 2 === 1 ? 7 : 6;
    s2Rows.push(
      `<row r="${r2}" ht="20" customHeight="1">${buildStrCell(`A${r2}`, t.label, sTxt)}${buildNumCell(`B${r2}`, t.count, 12)}${buildNumCell(`C${r2}`, t.pct, 13)}${buildNumCell(`D${r2}`, t.valueCents / 100, sMon)}</row>`
    );
    r2++;
  });
  r2++;

  // Bloco 3: Por Cliente
  s2Rows.push(`<row r="${r2}" ht="22" customHeight="1">${buildStrCell(`A${r2}`, '3. DISTRIBUIÇÃO POR CLIENTE', 14)}</row>`);
  s2Merges.push(`A${r2}:D${r2}`);
  r2++;
  s2Rows.push(
    `<row r="${r2}" ht="22" customHeight="1">${buildStrCell(`A${r2}`, 'Cliente', 3)}${buildStrCell(`B${r2}`, 'Qtd. Processos', 3)}${buildStrCell(`C${r2}`, '% da Carteira', 3)}${buildStrCell(`D${r2}`, 'Valor da Causa (R$)', 3)}</row>`
  );
  r2++;
  metrics.byClient.forEach((c, idx) => {
    const sTxt = idx % 2 === 1 ? 5 : 4;
    const sMon = idx % 2 === 1 ? 7 : 6;
    const pct = metrics.total > 0 ? Math.round((c.count / metrics.total) * 1000) / 10 : 0;
    s2Rows.push(
      `<row r="${r2}" ht="20" customHeight="1">${buildStrCell(`A${r2}`, c.label, sTxt)}${buildNumCell(`B${r2}`, c.count, 12)}${buildNumCell(`C${r2}`, pct, 13)}${buildNumCell(`D${r2}`, c.valueCents / 100, sMon)}</row>`
    );
    r2++;
  });

  const sheet2Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>
    <col min="1" max="1" width="44" customWidth="1"/>
    <col min="2" max="2" width="22" customWidth="1"/>
    <col min="3" max="3" width="38" customWidth="1"/>
    <col min="4" max="4" width="22" customWidth="1"/>
  </cols>
  <sheetData>${s2Rows.join('')}</sheetData>
  <mergeCells count="${s2Merges.length}">${s2Merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>
  <pageSetup orientation="portrait" paperSize="9" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Carteira de Processos" sheetId="1" r:id="rId1"/>
    <sheet name="Resumo Executivo" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildStoredZip([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: relsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml },
  ]);
}

export function downloadLawsuitPortfolioExcel(
  lawsuits: ProcessoAtivo[],
  options: PortfolioExportOptions = {}
): void {
  const bytes = buildLawsuitPortfolioXlsx(lawsuits, options);
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const scopeSlug =
    options.clientFilter && options.clientFilter !== 'all'
      ? sanitizeFileSlug(options.clientFilter)
      : 'Carteira_Completa';

  const link = document.createElement('a');
  link.href = url;
  link.download = `Relatorio_Processos_${scopeSlug}_${dateStamp}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Gera o HTML completo do Relatório Executivo em PDF (A4 Paisagem),
 * com timbrado do escritório, KPIs, gráficos de barras proporcionais e tabela detalhada.
 */
export function buildLawsuitPortfolioPdfHtml(
  lawsuits: ProcessoAtivo[],
  options: PortfolioExportOptions = {}
): string {
  const office = options.officeConfig || readOfficeConfigLocal();
  const metrics = computePortfolioMetrics(lawsuits);
  const nowStr = new Date().toLocaleString('pt-BR', {
    dateStyle: 'long',
    timeStyle: 'short',
  });
  const filterSummary = buildFilterSummary(options);
  const isSingleClient = Boolean(options.clientFilter && options.clientFilter !== 'all');
  const titleMain = isSingleClient
    ? `Relatório Executivo da Carteira Processual`
    : `Relatório Executivo — Carteira de Processos Judiciais`;
  const clientBadge = isSingleClient ? String(options.clientFilter) : null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const resolveAssetUrl = (path?: string | null): string => {
    if (!path) return '';
    if (/^(https?:|data:|blob:)/i.test(path)) return path;
    return origin ? `${origin}${path.startsWith('/') ? '' : '/'}${path}` : path;
  };
  const logoSrc = resolveAssetUrl(office.logo_url || '/logo-torres-silva.jpg');

  const topTribunals = metrics.byTribunal.slice(0, 5);
  const maxTribunalCount = Math.max(1, ...topTribunals.map((t) => t.count));

  const statusColorMap: Record<string, { bg: string; border: string; text: string; bar: string }> = {
    Ativo: { bg: '#ecfdf5', border: '#a7f3d0', text: '#047857', bar: '#10b981' },
    Suspenso: { bg: '#fffbeb', border: '#fde68a', text: '#b45309', bar: '#f59e0b' },
    Arquivado: { bg: '#f1f5f9', border: '#cbd5e1', text: '#475569', bar: '#64748b' },
  };

  const rowsHtml = lawsuits
    .map((l, idx) => {
      const valNum = parsePortfolioCurrency(l.value_of_cause);
      const valFmt = valNum > 0 ? formatCurrencyBRL(valNum) : '—';
      const distBr = formatPortfolioDateBr(l.distribution_date);
      const stStyle = statusColorMap[l.status] || statusColorMap.Ativo;

      const partiesHtml =
        l.active_parties || l.passive_parties
          ? `
            ${
              l.active_parties
                ? `<div class="party-row"><span class="tag tag-autor">AUTOR</span><span class="party-name">${escapeHtml(l.active_parties)}</span></div>`
                : ''
            }
            ${
              l.passive_parties
                ? `<div class="party-row"><span class="tag tag-reu">RÉU</span><span class="party-name">${escapeHtml(l.passive_parties)}</span></div>`
                : ''
            }
          `
          : `<span class="muted-italic">Não informadas</span>`;

      return `
        <tr class="${idx % 2 === 1 ? 'zebra' : ''}">
          <td class="col-cnj">
            <div class="cnj-num">${escapeHtml(l.process_number || '')}</div>
            ${distBr ? `<div class="sub-meta">Dist.: ${escapeHtml(distBr)}</div>` : ''}
          </td>
          <td class="col-client">${escapeHtml(l.client_name || 'Cliente Geral')}</td>
          <td class="col-parties">${partiesHtml}</td>
          <td class="col-class">${escapeHtml(l.lawsuit_class || '—')}</td>
          <td class="col-court">
            <div class="court-main">${escapeHtml(l.court || '—')}</div>
            <div class="sub-meta">${escapeHtml(l.comarca || '')}</div>
          </td>
          <td class="col-status">
            <span class="status-pill" style="background:${stStyle.bg};border-color:${stStyle.border};color:${stStyle.text};">${escapeHtml(l.status || 'Ativo')}</span>
          </td>
          <td class="col-value">${escapeHtml(valFmt)}</td>
        </tr>
      `;
    })
    .join('');

  const statusBarsHtml = metrics.byStatus
    .map((s) => {
      const st = statusColorMap[s.label] || statusColorMap.Ativo;
      return `
        <div class="bar-item">
          <div class="bar-head">
            <span><strong>${escapeHtml(s.label)}</strong> (${s.count})</span>
            <span>${s.pct.toFixed(1)}% · ${escapeHtml(formatCurrencyBRL(s.valueCents / 100))}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max(3, s.pct)}%;background:${st.bar};"></div></div>
        </div>
      `;
    })
    .join('');

  const tribunalBarsHtml = topTribunals
    .map((t) => {
      const widthPct = Math.max(6, Math.round((t.count / maxTribunalCount) * 100));
      return `
        <div class="bar-item">
          <div class="bar-head">
            <span><strong>${escapeHtml(t.label)}</strong> (${t.count})</span>
            <span>${t.pct.toFixed(1)}% · ${escapeHtml(formatCurrencyBRL(t.valueCents / 100))}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${widthPct}%;background:#b8975a;"></div></div>
        </div>
      `;
    })
    .join('');

  const docTitle = clientBadge
    ? `Relatorio_Processos_${clientBadge}`
    : `Relatorio_Carteira_Processos_${office.office_name}`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 11mm 12mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      background: #f1f5f9;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .print-toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: #0f172a;
      color: #f8fafc;
      padding: 10px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 2px solid #b8975a;
      box-shadow: 0 4px 12px rgba(0,0,0,0.2);
    }
    .toolbar-info {
      font-size: 13px;
      font-weight: 600;
      color: #e2c690;
    }
    .toolbar-actions {
      display: flex;
      gap: 8px;
    }
    .btn {
      border: none;
      border-radius: 8px;
      padding: 8px 16px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-primary {
      background: #b8975a;
      color: #111111;
    }
    .btn-secondary {
      background: #334155;
      color: #ffffff;
    }
    .sheet {
      max-width: 1120px;
      margin: 18px auto 28px;
      background: #ffffff;
      border-radius: 14px;
      padding: 24px 28px;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
      padding-bottom: 14px;
      border-bottom: 2px solid #0f172a;
      margin-bottom: 16px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .brand img {
      height: 54px;
      width: auto;
      max-width: 160px;
      object-fit: contain;
      border-radius: 8px;
    }
    .office-name {
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 0.4px;
      color: #0f172a;
    }
    .office-meta {
      font-size: 10.5px;
      color: #475569;
      margin-top: 2px;
      line-height: 1.4;
    }
    .report-title-box {
      text-align: right;
    }
    .report-kicker {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 1px;
      color: #8c6b39;
    }
    .report-title {
      font-size: 17px;
      font-weight: 800;
      color: #0f172a;
      margin: 2px 0 4px;
    }
    .client-highlight {
      display: inline-block;
      background: #0f172a;
      color: #e2c690;
      font-size: 11px;
      font-weight: 700;
      padding: 3px 10px;
      border-radius: 999px;
      margin-bottom: 4px;
    }
    .report-meta {
      font-size: 10px;
      color: #64748b;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin-bottom: 14px;
    }
    .kpi {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px 14px;
      background: #f8fafc;
    }
    .kpi.kpi-gold {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
      border-color: #b8975a;
      color: #ffffff;
    }
    .kpi-label {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #64748b;
    }
    .kpi.kpi-gold .kpi-label {
      color: #e2c690;
    }
    .kpi-val {
      font-size: 20px;
      font-weight: 800;
      margin-top: 3px;
      font-variant-numeric: tabular-nums;
    }
    .kpi-sub {
      font-size: 9.5px;
      color: #64748b;
      margin-top: 2px;
    }
    .kpi.kpi-gold .kpi-sub {
      color: #cbd5e1;
    }
    .charts-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
    }
    .chart-box {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px 14px;
      background: #ffffff;
    }
    .chart-title {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #0f172a;
      margin-bottom: 8px;
      border-bottom: 1px solid #f1f5f9;
      padding-bottom: 5px;
    }
    .bar-item { margin-bottom: 6px; }
    .bar-item:last-child { margin-bottom: 0; }
    .bar-head {
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: #334155;
      margin-bottom: 3px;
    }
    .bar-track {
      height: 6px;
      background: #e2e8f0;
      border-radius: 999px;
      overflow: hidden;
    }
    .bar-fill {
      height: 100%;
      border-radius: 999px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10.5px;
    }
    thead {
      display: table-header-group;
    }
    thead th {
      background: #0f172a;
      color: #e2c690;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      padding: 8px 8px;
      text-align: left;
      border: 1px solid #1e293b;
    }
    thead th.th-right { text-align: right; }
    thead th.th-center { text-align: center; }
    tbody tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    tbody tr.zebra { background: #f8fafc; }
    tbody td {
      padding: 7px 8px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      color: #1e293b;
    }
    .col-cnj { width: 17%; white-space: nowrap; }
    .cnj-num { font-family: Consolas, "Courier New", monospace; font-weight: 700; font-size: 10px; color: #0f172a; }
    .sub-meta { font-size: 9px; color: #64748b; margin-top: 2px; }
    .col-client { width: 14%; font-weight: 700; font-size: 10px; }
    .col-parties { width: 25%; }
    .party-row { display: flex; align-items: flex-start; gap: 4px; margin-bottom: 3px; }
    .party-row:last-child { margin-bottom: 0; }
    .tag {
      display: inline-block;
      font-size: 8px;
      font-weight: 800;
      padding: 1px 4px;
      border-radius: 4px;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .tag-autor { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
    .tag-reu { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }
    .party-name { font-size: 9.8px; line-height: 1.25; }
    .col-class { width: 13%; font-size: 9.8px; }
    .col-court { width: 15%; }
    .court-main { font-weight: 600; font-size: 9.8px; line-height: 1.25; }
    .col-status { width: 6%; text-align: center; white-space: nowrap; }
    .status-pill {
      display: inline-block;
      font-size: 8.5px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid;
    }
    .col-value {
      width: 10%;
      text-align: right;
      white-space: nowrap;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: #8c6b39;
    }
    .muted-italic { color: #94a3b8; font-style: italic; font-size: 9.5px; }
    tfoot td {
      background: #fef3c7;
      border-top: 2px solid #0f172a;
      border-bottom: 2px solid #0f172a;
      padding: 8px 8px;
      font-weight: 800;
      color: #0f172a;
      font-size: 11px;
    }
    tfoot td.total-val {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .footer {
      margin-top: 16px;
      padding-top: 10px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 9px;
      color: #64748b;
      gap: 12px;
    }
    @media print {
      body { background: #ffffff; }
      .print-toolbar { display: none !important; }
      .sheet {
        max-width: none;
        margin: 0;
        padding: 0;
        border-radius: 0;
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <div class="toolbar-info">
      Prévia do Relatório Executivo (${metrics.total} processo(s) · ${escapeHtml(formatCurrencyBRL(metrics.totalValueCents / 100))})
    </div>
    <div class="toolbar-actions">
      <button class="btn btn-primary" onclick="window.print()">Salvar em PDF / Imprimir</button>
      <button class="btn btn-secondary" onclick="window.close()">Fechar</button>
    </div>
  </div>

  <div class="sheet">
    <div class="header">
      <div class="brand">
        ${logoSrc ? `<img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(office.office_name)}" onerror="this.style.display='none'" />` : ''}
        <div>
          <div class="office-name">${escapeHtml(office.office_name)}</div>
          <div class="office-meta">
            ${office.oab_society_number ? `OAB Sociedade nº ${escapeHtml(office.oab_society_number)} · ` : ''}${office.cnpj ? `CNPJ ${escapeHtml(office.cnpj)}` : ''}<br/>
            ${escapeHtml(office.address || '')}<br/>
            ${escapeHtml([office.phone, office.email, office.website].filter(Boolean).join('  ·  '))}
          </div>
        </div>
      </div>
      <div class="report-title-box">
        <div class="report-kicker">Apresentação de Carteira Jurídica</div>
        <div class="report-title">${escapeHtml(titleMain)}</div>
        ${clientBadge ? `<div class="client-highlight">Cliente: ${escapeHtml(clientBadge)}</div>` : ''}
        <div class="report-meta">
          ${escapeHtml(filterSummary)}<br/>
          Emitido em ${escapeHtml(nowStr)}${options.lawyerName ? ` · Responsável: ${escapeHtml(options.lawyerName)}` : ''}
        </div>
      </div>
    </div>

    <div class="kpis">
      <div class="kpi">
        <div class="kpi-label">Total de Processos</div>
        <div class="kpi-val">${metrics.total}</div>
        <div class="kpi-sub">${metrics.byClient.length} cliente(s) nesta visão</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Em Tramitação (Ativos)</div>
        <div class="kpi-val" style="color:#059669;">${metrics.active}</div>
        <div class="kpi-sub">${metrics.total > 0 ? ((metrics.active / metrics.total) * 100).toFixed(1) : '0.0'}% da carteira</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Suspensos / Arquivados</div>
        <div class="kpi-val" style="color:#d97706;">${metrics.suspended + metrics.archived}</div>
        <div class="kpi-sub">${metrics.suspended} suspenso(s) · ${metrics.archived} arquivado(s)</div>
      </div>
      <div class="kpi kpi-gold">
        <div class="kpi-label">Valor Total em Carteira</div>
        <div class="kpi-val">${escapeHtml(formatCurrencyBRL(metrics.totalValueCents / 100))}</div>
        <div class="kpi-sub">Soma consolidada dos valores da causa</div>
      </div>
    </div>

    <div class="charts-grid">
      <div class="chart-box">
        <div class="chart-title">Distribuição por Situação Processual</div>
        ${statusBarsHtml || '<span class="muted-italic">Sem dados</span>'}
      </div>
      <div class="chart-box">
        <div class="chart-title">Principais Tribunais / Comarcas</div>
        ${tribunalBarsHtml || '<span class="muted-italic">Sem dados</span>'}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Nº do Processo</th>
          <th>Cliente</th>
          <th>Partes (Autor × Réu)</th>
          <th>Classe Processual</th>
          <th>Fórum / Tribunal</th>
          <th class="th-center">Status</th>
          <th class="th-right">Valor da Causa</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="7" style="text-align:center;padding:18px;color:#64748b;">Nenhum processo encontrado para os filtros aplicados.</td></tr>'}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="6">TOTAL CONSOLIDADO — ${metrics.total} PROCESSO(S) (${metrics.active} ATIVO(S))</td>
          <td class="total-val">${escapeHtml(formatCurrencyBRL(metrics.totalValueCents / 100))}</td>
        </tr>
      </tfoot>
    </table>

    <div class="footer">
      <div>
        <strong>${escapeHtml(office.office_name)}</strong>${office.partners_representation ? ` · ${escapeHtml(office.partners_representation)}` : ''}
      </div>
      <div>Documento confidencial para uso exclusivo na apresentação ao cliente · Gerado via T&amp;S ADV BOX</div>
    </div>
  </div>

  <script>
    window.addEventListener('load', function() {
      setTimeout(function() {
        try { window.print(); } catch (e) {}
      }, 350);
    });
  </script>
</body>
</html>`;
}

export function openLawsuitPortfolioPdfReport(
  lawsuits: ProcessoAtivo[],
  options: PortfolioExportOptions = {}
): void {
  const html = buildLawsuitPortfolioPdfHtml(lawsuits, options);
  const win = window.open('', '_blank', 'width=1200,height=840');
  if (!win) {
    // Fallback se o navegador bloqueou pop-up: baixa o HTML pronto para abrir/imprimir em PDF
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Relatorio_Processos_${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    alert(
      'Seu navegador bloqueou a janela de impressão em PDF. Baixamos o relatório pronto — basta abrir o arquivo baixado e pressionar Ctrl + P para salvar em PDF (ou permitir pop-ups neste site).'
    );
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}
