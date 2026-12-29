import type { OfficeSettings } from '../types';
import {
  parseInlineMarkdown,
  type PetitionDocBlock,
  type StructuredPetitionDocument,
} from './documentAst';

export interface ExecucaoPetitionPdfOptions {
  doc: StructuredPetitionDocument;
  office: OfficeSettings;
  assetBaseUrl?: string;
  /** Por padrão true na exportação final de protocolo: remove marca-texto amarelo e sublinhado de placeholder */
  cleanExport?: boolean;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveAssetUrl(url: string | undefined | null, baseUrl?: string): string {
  const clean = (url || '').trim();
  if (!clean) return '';
  if (/^(https?:|data:|blob:)/i.test(clean)) return clean;
  if (!baseUrl) return clean;
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = clean.startsWith('/') ? clean : `/${clean}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function renderInlineMarkdownToHtml(
  markdown: string,
  defaults?: { bold?: boolean; italic?: boolean; underline?: boolean; cleanExport?: boolean }
): string {
  const cleanExport = defaults?.cleanExport !== false;
  const runs = parseInlineMarkdown(markdown, defaults);
  return runs
    .map((run) => {
      let html = escapeHtml(run.text).replace(/\n/g, '<br/>');
      if (run.underline && !(cleanExport && run.isPlaceholder)) html = `<u>${html}</u>`;
      if (run.italic) html = `<em>${html}</em>`;
      if (run.bold) html = `<strong>${html}</strong>`;
      if (!cleanExport && run.isPlaceholder) html = `<mark class="ph-mark">${html}</mark>`;
      return html;
    })
    .join('');
}

function renderBlockToHtml(block: PetitionDocBlock, cleanExport = true): string {
  switch (block.type) {
    case 'addressing':
      return `<p class="blk-addressing" style="margin-bottom:${block.spaceAfterPt ?? 60}pt;">${renderInlineMarkdownToHtml(
        block.text.toUpperCase(),
        { bold: true, cleanExport }
      )}</p>`;

    case 'meta_line': {
      const txt = block.uppercase ? block.text.toUpperCase() : block.text;
      return `<p class="blk-meta" style="margin-bottom:${block.spaceAfterPt ?? 6}pt;">${renderInlineMarkdownToHtml(
        txt,
        { bold: block.bold ?? true, cleanExport }
      )}</p>`;
    }

    case 'action_title':
      return `<div class="blk-topic-frame"><p class="blk-action-title">${renderInlineMarkdownToHtml(
        block.text.toUpperCase(),
        { bold: true, cleanExport }
      )}</p></div>`;

    case 'section_heading':
      return `<div class="blk-topic-frame"><h2 class="blk-section-heading">${renderInlineMarkdownToHtml(
        block.text.toUpperCase(),
        { bold: true, cleanExport }
      )}</h2></div>`;

    case 'paragraph':
      return `<p class="blk-paragraph${block.noFirstLineIndent ? ' no-indent' : ''}" style="margin-bottom:${
        block.spaceAfterPt ?? 14
      }pt;">${renderInlineMarkdownToHtml(block.markdown, { cleanExport })}</p>`;

    case 'quote':
      return `<div class="blk-quote${block.italic ? ' is-italic' : ''}">${block.paragraphs
        .map(
          (p) =>
            `<p class="blk-quote-p">${renderInlineMarkdownToHtml(p, {
              italic: Boolean(block.italic),
              cleanExport,
            })}</p>`
        )
        .join('')}</div>`;

    case 'calc_table': {
      const subHtml = block.subtitleLines
        .map((l) => `<div class="calc-sub-line">${renderInlineMarkdownToHtml(l, { cleanExport })}</div>`)
        .join('');
      const rowsHtml = block.rows
        .map(
          (r, idx) => `
          <tr class="${r.isDeduction ? 'row-ded' : idx % 2 === 1 ? 'row-zebra' : ''}">
            <td>
              <div class="calc-rubrica">${escapeHtml(r.rubrica)}</div>
              ${r.formula ? `<div class="calc-formula">${escapeHtml(r.formula)}</div>` : ''}
            </td>
            <td class="td-center td-mono">${escapeHtml(r.marco || '—')}</td>
            <td class="td-right td-mono">${escapeHtml(r.base || '—')}</td>
            <td class="td-right td-mono calc-sub-val ${r.isDeduction ? 'text-rose' : ''}">${escapeHtml(r.subtotal)}</td>
          </tr>`
        )
        .join('');

      return `
        <div class="blk-calc-wrap">
          <table class="calc-table">
            <thead>
              <tr class="calc-title-row">
                <th colspan="4">${escapeHtml(block.title.toUpperCase())}</th>
              </tr>
              ${
                subHtml
                  ? `<tr class="calc-meta-row"><td colspan="4">${subHtml}</td></tr>`
                  : ''
              }
              <tr class="calc-cols-row">
                <th>Rubrica / Fórmula</th>
                <th class="th-center" style="width:20%;">Marco / Período</th>
                <th class="th-right" style="width:17%;">Base</th>
                <th class="th-right" style="width:18%;">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
            <tfoot>
              <tr class="calc-total-row">
                <td colspan="3"><strong>${escapeHtml(block.totalLabel.toUpperCase())}</strong></td>
                <td class="td-right td-mono calc-total-val"><strong>${escapeHtml(block.totalValue)}</strong></td>
              </tr>
              ${
                block.auditFooter
                  ? `<tr class="calc-audit-row"><td colspan="4">${escapeHtml(block.auditFooter)}</td></tr>`
                  : ''
              }
            </tfoot>
          </table>
        </div>`;
    }

    case 'pedido_item':
      return `<p class="blk-pedido">${renderInlineMarkdownToHtml(block.markdown, { cleanExport })}</p>`;

    case 'closing_line':
      return `<p class="blk-closing" style="margin-top:${block.spaceBeforePt ?? 0}pt;margin-bottom:${
        block.spaceAfterPt ?? 6
      }pt;">${renderInlineMarkdownToHtml(block.text, { cleanExport })}</p>`;

    case 'signatures':
      return `
        <div class="blk-signatures">
          ${block.signers
            .map(
              (s) => `
            <div class="sig-item">
              <div class="sig-line"></div>
              <div class="sig-name">${escapeHtml(s.name.toUpperCase())}</div>
              <div class="sig-oab">${escapeHtml(s.oab)}</div>
            </div>`
            )
            .join('')}
        </div>`;
  }
}

export function buildExecucaoPetitionPdfHtml(options: ExecucaoPetitionPdfOptions): string {
  const { doc, office, assetBaseUrl = '', cleanExport = true } = options;
  const logoSrc = resolveAssetUrl(office.logo_url || '/logo-torres-silva.jpg', assetBaseUrl);
  const watermarkSrc = resolveAssetUrl(office.watermark_image_url || '', assetBaseUrl);

  const officeRegParts = [
    office.oab_society_number ? `OAB/SP nº ${office.oab_society_number}` : '',
    office.cnpj ? `CNPJ: ${office.cnpj}` : '',
  ].filter(Boolean);

  const officeContactParts = [
    office.address,
    office.phone ? `Tel.: ${office.phone}` : '',
    office.email ? office.email : '',
    office.website ? office.website : '',
  ].filter(Boolean);

  const bodyHtml = doc.blocks.map((b) => renderBlockToHtml(b, cleanExport)).join('\n');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(doc.title)} — ${escapeHtml(office.office_name)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 25mm 30mm 25mm 30mm;
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    body {
      margin: 0;
      padding: 0;
      background: #e2e8f0;
      color: #0f172a;
      font-family: "Calibri", "Segoe UI", Arial, sans-serif;
      font-size: 12pt;
      line-height: 1.5;
    }

    .toolbar {
      position: sticky;
      top: 0;
      z-index: 50;
      background: #0f172a;
      color: #f8fafc;
      border-bottom: 2px solid #b8975a;
      padding: 10px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-family: "Segoe UI", Arial, sans-serif;
      font-size: 12px;
    }
    .toolbar-badge {
      background: rgba(184, 151, 90, 0.2);
      border: 1px solid rgba(226, 198, 144, 0.45);
      color: #e2c690;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      padding: 3px 10px;
      border-radius: 999px;
    }
    .btn-print {
      background: linear-gradient(135deg, #b8975a 0%, #e2c690 100%);
      color: #0f172a;
      border: none;
      font-weight: 800;
      font-size: 12px;
      padding: 8px 16px;
      border-radius: 8px;
      cursor: pointer;
    }
    .btn-close {
      background: transparent;
      color: #cbd5e1;
      border: 1px solid rgba(203, 213, 225, 0.35);
      font-weight: 600;
      font-size: 12px;
      padding: 8px 12px;
      border-radius: 8px;
      cursor: pointer;
    }

    .sheet {
      position: relative;
      max-width: 210mm;
      min-height: 297mm;
      margin: 20px auto 36px;
      padding: 25mm 30mm;
      background: #ffffff;
      box-shadow: 0 12px 38px rgba(15, 23, 42, 0.18);
    }

    .watermark {
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 320px;
      opacity: 0.035;
      pointer-events: none;
      z-index: 0;
    }

    .content {
      position: relative;
      z-index: 1;
    }

    /* Timbre Institucional */
    .letterhead {
      display: flex;
      align-items: center;
      gap: 12px;
      padding-bottom: 10px;
      margin-bottom: 18pt;
      border-bottom: 2px solid #0f172a;
      position: relative;
    }
    .letterhead::after {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      bottom: -4.5px;
      height: 1.5px;
      background: #b8975a;
    }
    .logo-box {
      width: 50px;
      height: 50px;
      border-radius: 8px;
      border: 1.5px solid #b8975a;
      background: #0f172a;
      overflow: hidden;
      flex-shrink: 0;
    }
    .logo-box img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .lh-name {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 13pt;
      font-weight: 700;
      color: #0f172a;
      margin: 0;
      line-height: 1.2;
    }
    .lh-reg {
      font-size: 8.5pt;
      font-weight: 700;
      color: #8c6b39;
      margin-top: 2px;
    }
    .lh-contact {
      font-size: 8pt;
      color: #475569;
      line-height: 1.3;
    }

    /* BLOCOS DO AST (PARIDADE TOTAL COM O DOCX) */
    .blk-addressing {
      margin: 0;
      text-align: justify;
      font-weight: 700;
      text-transform: uppercase;
      line-height: 1.5;
    }

    .blk-meta {
      margin: 0;
      text-align: left;
      font-weight: 700;
      text-transform: uppercase;
      line-height: 1.5;
    }

    .blk-topic-frame {
      margin: 26px 0 18px 0;
      padding: 9px 18px;
      border: 3px double #B8860B;
      background: #fdfbf7;
      text-align: center;
      break-inside: avoid;
      page-break-inside: avoid;
      break-after: avoid;
      page-break-after: avoid;
    }

    .blk-action-title,
    .blk-section-heading {
      margin: 0;
      text-align: center;
      text-indent: 0;
      font-size: 12pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: #0f172a;
      line-height: 1.35;
    }

    .blk-paragraph {
      margin: 0 0 14pt 0;
      text-align: justify;
      text-indent: 30mm;
      line-height: 1.5;
    }
    .blk-paragraph.no-indent {
      text-indent: 0;
    }

    .blk-quote {
      margin: 8pt 0 14pt 40mm;
      line-height: 1.08;
      font-size: 10pt;
      text-align: justify;
    }
    .blk-quote.is-italic {
      font-style: italic;
    }
    .blk-quote-p {
      margin: 0 0 8pt 0;
      text-indent: 0;
    }
    .blk-quote-p:last-child {
      margin-bottom: 0;
    }

    .blk-calc-wrap {
      margin: 10pt 0 12pt 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .calc-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5pt;
      line-height: 1.25;
      border: 1px solid #cbd5e1;
      border-left: 3px solid #b8975a;
    }
    .calc-table th,
    .calc-table td {
      padding: 5.5pt 7pt;
      border: 1px solid #cbd5e1;
      vertical-align: middle;
    }
    .calc-title-row th {
      background: #0f172a;
      color: #e2c690;
      text-align: center;
      font-size: 10pt;
      font-weight: 700;
      letter-spacing: 0.3px;
    }
    .calc-meta-row td {
      background: #f8fafc;
      font-size: 8.8pt;
      color: #1e293b;
    }
    .calc-sub-line {
      margin: 1pt 0;
    }
    .calc-cols-row th {
      background: #e2e8f0;
      color: #0f172a;
      font-size: 8.5pt;
      font-weight: 700;
      text-transform: uppercase;
      text-align: left;
    }
    .calc-cols-row th.th-center,
    .td-center {
      text-align: center !important;
    }
    .calc-cols-row th.th-right,
    .td-right {
      text-align: right !important;
    }
    .row-zebra td {
      background: #f8fafc;
    }
    .row-ded td {
      background: #fff1f2;
    }
    .calc-rubrica {
      font-weight: 700;
      color: #0f172a;
    }
    .calc-formula {
      font-size: 8pt;
      color: #475569;
      font-family: Consolas, "Courier New", monospace;
      margin-top: 1pt;
    }
    .td-mono {
      font-family: Consolas, "Courier New", monospace;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .calc-sub-val {
      font-weight: 700;
    }
    .text-rose {
      color: #be123c;
    }
    .calc-total-row td {
      background: #0f172a;
      color: #ffffff;
      font-size: 10pt;
    }
    .calc-total-val {
      color: #e2c690;
      font-size: 10.5pt;
    }
    .calc-audit-row td {
      background: #f8fafc;
      font-family: Consolas, "Courier New", monospace;
      font-size: 7.5pt;
      color: #64748b;
    }

    .blk-pedido {
      margin: 0 0 12pt 10mm;
      text-indent: 0;
      text-align: justify;
      line-height: 1.5;
    }

    .blk-closing {
      text-align: center;
      text-indent: 0;
      line-height: 1.5;
    }

    .blk-signatures {
      display: flex;
      justify-content: center;
      gap: 28mm;
      flex-wrap: wrap;
      margin-top: 12pt;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sig-item {
      min-width: 58mm;
      text-align: center;
    }
    .sig-line {
      border-top: 1px solid #0f172a;
      margin-bottom: 4pt;
    }
    .sig-name {
      font-weight: 700;
      font-size: 11pt;
      text-transform: uppercase;
      color: #0f172a;
    }
    .sig-oab {
      font-weight: 400;
      font-size: 10pt;
      color: #334155;
      margin-top: 1pt;
    }

    .ph-mark {
      background: #fef08a;
      color: #854d0e;
      padding: 0 3px;
      border-radius: 3px;
      font-weight: 700;
    }

    .doc-footer {
      margin-top: 22pt;
      padding-top: 7pt;
      border-top: 1.5px solid #b8975a;
      display: flex;
      justify-content: space-between;
      gap: 10px;
      font-size: 7.8pt;
      color: #64748b;
    }

    @media print {
      body {
        background: #ffffff;
      }
      .no-print {
        display: none !important;
      }
      .sheet {
        margin: 0;
        padding: 0;
        max-width: none;
        min-height: auto;
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <span class="toolbar-badge">Petição de Execução · Paridade DOCX / PDF (A4 · 2,5cm × 3,0cm)</span>
    <div style="display:flex;gap:8px;">
      <button type="button" class="btn-print" onclick="window.print()">Imprimir / Salvar PDF</button>
      <button type="button" class="btn-close" onclick="window.close()">Fechar</button>
    </div>
  </div>

  <div class="sheet">
    ${watermarkSrc ? `<img class="watermark" src="${escapeHtml(watermarkSrc)}" alt="" />` : ''}
    <div class="content">
      <header class="letterhead">
        ${
          logoSrc
            ? `<div class="logo-box"><img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(office.office_name)}" /></div>`
            : ''
        }
        <div>
          <p class="lh-name">${escapeHtml(office.office_name)}</p>
          ${officeRegParts.length > 0 ? `<div class="lh-reg">${escapeHtml(officeRegParts.join(' · '))}</div>` : ''}
          <div class="lh-contact">${escapeHtml(officeContactParts.join(' | '))}</div>
        </div>
      </header>

      ${bodyHtml}

      <footer class="doc-footer">
        <div><strong>${escapeHtml(office.office_name)}</strong> · ${escapeHtml(office.address || '')}</div>
        <div>${escapeHtml([office.phone, office.email].filter(Boolean).join(' · '))}</div>
      </footer>
    </div>
  </div>
</body>
</html>`;
}

export function openExecucaoPetitionPdfReport(
  options: Omit<ExecucaoPetitionPdfOptions, 'assetBaseUrl'>
): void {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const html = buildExecucaoPetitionPdfHtml({ ...options, assetBaseUrl: origin });
  const win = window.open('', '_blank', 'width=1024,height=880');

  if (!win) {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Peticao_Execucao_Extrajudicial_${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    alert(
      'Seu navegador bloqueou a janela de impressão. Baixamos a petição pronta em HTML — abra e pressione Ctrl + P para salvar em PDF.'
    );
    return;
  }

  win.document.open();
  win.document.write(html);
  win.document.close();
}
