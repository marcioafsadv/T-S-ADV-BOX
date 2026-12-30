import type { OfficeSettings } from '../types';
import type { CivelFormState } from './schema';
import {
  formatCentsBRL,
  formatInterestRegimeLabel,
  formatIsoDateBr,
  resolveInterestRegime,
  type CivelCalculationResult,
} from './calculatorEngine';

export interface CivelReportAttachmentHash {
  fileName: string;
  sha256: string;
}

export interface CivelPdfReportOptions {
  state: CivelFormState;
  result: CivelCalculationResult;
  office: OfficeSettings;
  assumptions?: string[];
  chatInstructions?: string[];
  attachmentHashes?: CivelReportAttachmentHash[];
  auditHash?: string | null;
  auditTimestamp?: string | null;
  /** Por padrão false na versão judicial para não expor honorários internos ao juiz/parte contrária */
  includeClientStatementDefault?: boolean;
  /** Origem (ex.: window.location.origin) para resolver caminhos relativos da logo/marca d'água */
  assetBaseUrl?: string;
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

export function buildCivelReportHtml(options: CivelPdfReportOptions): string {
  const {
    state,
    result,
    office,
    assumptions = [],
    chatInstructions = [],
    attachmentHashes = [],
    auditHash,
    auditTimestamp,
    includeClientStatementDefault = false,
    assetBaseUrl = '',
  } = options;

  const logoSrc = resolveAssetUrl(office.logo_url || '/logo-torres-silva.jpg', assetBaseUrl);
  const watermarkSrc = resolveAssetUrl(office.watermark_image_url || '', assetBaseUrl);
  const titleMeta = getTitleTypeMeta(state.titleType);
  const indexDesc = getIndexDescription(state);
  const generatedDateLong = formatLongDatePtBr(state.liquidationDate);
  const cityUf = office.city_uf || 'Itu/SP';
  const docTitle = state.label?.trim()
    ? `Demonstrativo de Débito — ${state.label.trim()}`
    : 'Demonstrativo Discriminado e Atualizado do Débito';

  const partners =
    Array.isArray(office.partners) && office.partners.length > 0
      ? office.partners.filter((p) => p.name?.trim())
      : [];

  // Linhas da Memória de Cálculo
  const memoryRowsHtml = result.lines
    .map((line, idx) => {
      const isDeduction = line.category === 'abatimento';
      const isHighlight = line.category === 'principal';
      const formattedSubtotal =
        line.subtotalCents < 0
          ? `- ${formatCentsBRL(Math.abs(line.subtotalCents))}`
          : formatCentsBRL(line.subtotalCents);
      return `
        <tr class="${idx % 2 === 1 ? 'zebra' : ''} ${isDeduction ? 'row-deduction' : ''} ${isHighlight ? 'row-principal' : ''}">
          <td>
            <div class="rubrica-title">${escapeHtml(line.label)}</div>
            <div class="rubrica-formula">${escapeHtml(line.formula)}</div>
          </td>
          <td class="td-center td-mono">${escapeHtml(line.referenceDate)}</td>
          <td class="td-right td-mono">${line.baseCents > 0 ? escapeHtml(formatCentsBRL(line.baseCents)) : '—'}</td>
          <td class="td-right td-mono ${isDeduction ? 'text-rose' : ''}">${
            line.deductionCents > 0 ? `- ${escapeHtml(formatCentsBRL(line.deductionCents))}` : '—'
          }</td>
          <td class="td-right td-mono td-strong ${isDeduction ? 'text-rose' : ''}">${escapeHtml(formattedSubtotal)}</td>
        </tr>
      `;
    })
    .join('');

  // Tabela de Abatimentos (quando existir)
  const paymentsSectionHtml =
    state.payments.length > 0
      ? `
      <section class="section">
        <div class="section-header">
          <span class="section-num">03</span>
          <h2>Demonstrativo de Abatimentos e Pagamentos Parciais (Art. 524, IV, CPC)</h2>
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:16%;">Data do Pagamento</th>
              <th>Descrição / Comprovante</th>
              <th class="th-right" style="width:20%;">Valor Abatido (R$)</th>
            </tr>
          </thead>
          <tbody>
            ${state.payments
              .map(
                (p, i) => `
              <tr class="${i % 2 === 1 ? 'zebra' : ''}">
                <td class="td-mono">${escapeHtml(formatIsoDateBr(p.date))}</td>
                <td>${escapeHtml(p.description || 'Pagamento parcial comprovado')}</td>
                <td class="td-right td-mono td-strong text-rose">- ${escapeHtml(formatCentsBRL(Math.round(p.amount * 100)))}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2">TOTAL DE ABATIMENTOS COMPUTADOS</td>
              <td class="td-right td-mono text-rose">- ${escapeHtml(formatCentsBRL(result.totalDeductionsCents))}</td>
            </tr>
          </tfoot>
        </table>
      </section>
      `
      : '';

  // Evolução Mês a Mês
  const monthlySectionNum = state.payments.length > 0 ? '04' : '03';
  const auditSectionNum = state.payments.length > 0 ? '05' : '04';
  const statementSectionNum = state.payments.length > 0 ? '06' : '05';

  const monthlyRowsHtml = result.monthlyRows
    .map(
      (row, i) => `
      <tr class="${i % 2 === 1 ? 'zebra' : ''}">
        <td class="td-mono td-strong">${escapeHtml(row.competence)}</td>
        <td class="td-center">${
          row.source === 'base'
            ? '<span class="pill pill-slate">Marco Inicial</span>'
            : row.source === 'bcb'
              ? '<span class="pill pill-emerald">BCB Oficial</span>'
              : '<span class="pill pill-amber">Manual</span>'
        }</td>
        <td class="td-right td-mono">${
          row.ratePct === null ? '—' : `${row.ratePct.toFixed(4).replace('.', ',')}%`
        }</td>
        <td class="td-right td-mono">${row.factor.toFixed(6).replace('.', ',')}</td>
        <td class="td-right td-mono">${escapeHtml(formatCentsBRL(row.correctedPrincipalCents))}</td>
        <td class="td-right td-mono">${escapeHtml(formatCentsBRL(row.interestValueCents))}</td>
        <td class="td-right td-mono td-strong">${escapeHtml(formatCentsBRL(row.subtotalCents))}</td>
      </tr>
    `
    )
    .join('');

  const effRegime = resolveInterestRegime(state);
  const interestSummary =
    state.indexMode === 'SELIC'
      ? 'Juros moratórios: já englobados pela Taxa SELIC conforme critério selecionado.'
      : effRegime === 'taxa_legal_tema_1368'
        ? `Juros moratórios: Taxa Legal — Art. 406 do CC / Lei nº 14.905/2024 + STJ Tema 1368 (SELIC − IPCA, Res. CMN nº 5.171/2024, regime simples com piso 0% a.m.), apurados de ${formatIsoDateBr(state.interestStartDate || state.correctionStartDate)} até ${formatIsoDateBr(state.liquidationDate)} (${result.interestMonths.toFixed(2).replace('.', ',')} meses → ${result.interestPct.toFixed(4).replace('.', ',')}%).`
        : effRegime === 'taxa_legal_transicao'
          ? `Juros moratórios: Taxa Legal Híbrida (Art. 406 CC / Lei nº 14.905/2024: 6% a.a. antes de 12/01/2003; 12% a.a. até 29/08/2024; SELIC − IPCA a partir de 30/08/2024), apurados de ${formatIsoDateBr(state.interestStartDate || state.correctionStartDate)} até ${formatIsoDateBr(state.liquidationDate)} (${result.interestMonths.toFixed(2).replace('.', ',')} meses → ${result.interestPct.toFixed(4).replace('.', ',')}%).`
          : state.interestRatePct > 0
            ? `Juros moratórios: ${state.interestRatePct.toFixed(2).replace('.', ',')}% ao mês (${state.capitalization === 'composta' ? 'capitalização composta' : 'capitalização simples — art. 406 CC / art. 161 § 1º CTN'}), apurados de ${formatIsoDateBr(state.interestStartDate || state.correctionStartDate)} até ${formatIsoDateBr(state.liquidationDate)} (${result.interestMonths.toFixed(2).replace('.', ',')} meses → ${result.interestPct.toFixed(2).replace('.', ',')}%).`
            : 'Juros moratórios: 0,00% a.m.';

  // Critérios & Premissas consolidados
  const criteriaItems: string[] = [
    `Critério aritmético determinístico em centavos inteiros, sem resíduo de arredondamento (Δ de reconciliação = ${formatCentsBRL(result.reconciliationDeltaCents)}).`,
    `Atualização monetária: ${indexDesc}, aplicada de ${formatIsoDateBr(state.correctionStartDate)} até ${formatIsoDateBr(state.liquidationDate)} (fator acumulado ${result.correctionFactor.toFixed(6).replace('.', ',')} | variação ${result.correctionPct >= 0 ? '+' : ''}${result.correctionPct.toFixed(2).replace('.', ',')}%).`,
    interestSummary,
  ];

  if (state.contractualPenaltyPct > 0) {
    criteriaItems.push(
      state.penaltySubstitutesPrincipal
        ? `Cláusula penal substitutiva: multa contratual de ${state.contractualPenaltyPct.toFixed(2).replace('.', ',')}% sobre o valor base (${formatCentsBRL(result.rawBaseCents)}), compondo diretamente o principal exequendo de ${formatCentsBRL(result.effectivePrincipalCents)} (sem cumulação em duplicidade).`
        : `Cláusula penal aditiva: multa contratual de ${state.contractualPenaltyPct.toFixed(2).replace('.', ',')}% (${formatCentsBRL(result.contractualPenaltyCents)}).`
    );
  }
  if (state.applyArt523Fine || state.applyArt523Fees) {
    criteriaItems.push(
      `Cumprimento definitivo de sentença (Art. 523, § 1º do CPC): ${[
        state.applyArt523Fine ? 'multa legal de 10%' : null,
        state.applyArt523Fees ? 'honorários advocatícios de 10%' : null,
      ]
        .filter(Boolean)
        .join(' e ')} incidentes sobre o débito atualizado após eventuais abatimentos.`
    );
  }
  if (result.art413Warning) {
    criteriaItems.push(result.art413Warning);
  }
  for (const a of assumptions) {
    if (a?.trim()) criteriaItems.push(a.trim());
  }

  const officeContactParts = [
    office.address,
    office.phone ? `Tel.: ${office.phone}` : '',
    office.email ? `E-mail: ${office.email}` : '',
    office.website ? office.website : '',
  ].filter(Boolean);

  const officeRegParts = [
    office.oab_society_number ? `Sociedade de Advogados OAB/SP nº ${office.oab_society_number}` : '',
    office.cnpj ? `CNPJ: ${office.cnpj}` : '',
  ].filter(Boolean);

  const partnersSignatureHtml =
    partners.length > 0
      ? partners
          .map(
            (p) => `
          <div class="sig-block">
            <div class="sig-line"></div>
            <div class="sig-name">${escapeHtml(p.name)}</div>
            <div class="sig-oab">${escapeHtml(p.oab || '')}${p.role ? ` · ${escapeHtml(p.role)}` : ''}</div>
          </div>
        `
          )
          .join('')
      : `
        <div class="sig-block">
          <div class="sig-line"></div>
          <div class="sig-name">${escapeHtml(office.lawyer_name || office.office_name)}</div>
          <div class="sig-oab">${escapeHtml(office.oab_number || '')}</div>
        </div>
      `;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(docTitle)} — ${escapeHtml(office.office_name)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 14mm 14mm 18mm 14mm;
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    body {
      margin: 0;
      padding: 0;
      font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
      background: #e2e8f0;
      font-size: 10.5px;
      line-height: 1.45;
    }

    /* Barra de controle interativa (somente tela) */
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
      flex-wrap: wrap;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.25);
    }
    .toolbar-left {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .toolbar-badge {
      background: rgba(184, 151, 90, 0.2);
      border: 1px solid rgba(226, 198, 144, 0.45);
      color: #e2c690;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.6px;
      text-transform: uppercase;
      padding: 3px 9px;
      border-radius: 999px;
    }
    .toolbar-toggle {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 12px;
      color: #e2e8f0;
      cursor: pointer;
      user-select: none;
      background: rgba(255, 255, 255, 0.07);
      padding: 5px 11px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.14);
    }
    .toolbar-toggle input {
      accent-color: #b8975a;
      width: 14px;
      height: 14px;
      cursor: pointer;
    }
    .toolbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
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
      box-shadow: 0 2px 8px rgba(184, 151, 90, 0.35);
    }
    .btn-print:hover {
      filter: brightness(1.06);
    }
    .btn-close {
      background: transparent;
      color: #cbd5e1;
      border: 1px solid rgba(203, 213, 225, 0.3);
      font-weight: 600;
      font-size: 12px;
      padding: 8px 12px;
      border-radius: 8px;
      cursor: pointer;
    }

    /* Folha A4 */
    .sheet {
      position: relative;
      max-width: 210mm;
      min-height: 297mm;
      margin: 18px auto 32px;
      background: #ffffff;
      padding: 16mm 15mm 18mm;
      box-shadow: 0 12px 40px rgba(15, 23, 42, 0.18);
      border-radius: 4px;
      overflow: hidden;
    }

    /* Marca d'água institucional muito sutil */
    .watermark {
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 340px;
      opacity: 0.045;
      pointer-events: none;
      z-index: 0;
    }

    .sheet-content {
      position: relative;
      z-index: 1;
    }

    /* TIMBRE / CABEÇALHO DO ESCRITÓRIO */
    .letterhead {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 12px;
      border-bottom: 2.5px solid #0f172a;
      position: relative;
    }
    .letterhead::after {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      bottom: -5px;
      height: 1.5px;
      background: #b8975a;
    }
    .brand-left {
      display: flex;
      align-items: center;
      gap: 13px;
    }
    .logo-frame {
      width: 62px;
      height: 62px;
      border-radius: 10px;
      border: 1.5px solid #b8975a;
      background: #0f172a;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .logo-frame img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .office-name {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 15.5px;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: #0f172a;
      margin: 0;
      line-height: 1.2;
    }
    .office-reg {
      font-size: 9.5px;
      font-weight: 700;
      color: #8c6b39;
      margin-top: 3px;
      letter-spacing: 0.2px;
    }
    .office-contact {
      font-size: 8.8px;
      color: #475569;
      margin-top: 3px;
      line-height: 1.35;
    }
    .doc-badge-box {
      text-align: right;
      flex-shrink: 0;
    }
    .doc-tag {
      display: inline-block;
      background: #0f172a;
      color: #e2c690;
      font-size: 8.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.9px;
      padding: 4px 10px;
      border-radius: 4px;
      border: 1px solid #b8975a;
    }
    .doc-emitted {
      font-size: 8.8px;
      color: #64748b;
      margin-top: 5px;
    }

    /* TÍTULO JUDICIAL OFICIAL */
    .title-banner {
      margin-top: 16px;
      padding: 12px 15px;
      background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
      border: 1px solid #cbd5e1;
      border-left: 4px solid #b8975a;
      border-radius: 6px;
    }
    .title-banner h1 {
      margin: 0;
      font-family: Georgia, "Times New Roman", serif;
      font-size: 14.5px;
      font-weight: 700;
      color: #0f172a;
      letter-spacing: 0.3px;
      text-transform: uppercase;
    }
    .title-legal {
      margin-top: 3px;
      font-size: 9.5px;
      color: #475569;
      font-weight: 500;
    }
    .title-ref {
      margin-top: 7px;
      padding-top: 6px;
      border-top: 1px dashed #cbd5e1;
      font-size: 11px;
      font-weight: 700;
      color: #0f172a;
    }

    /* CARDS DE RESUMO */
    .kpi-grid {
      display: grid;
      grid-template-columns: 1.35fr 1fr 1fr 1fr;
      gap: 9px;
      margin-top: 13px;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      border-radius: 7px;
      padding: 9px 11px;
      background: #ffffff;
    }
    .kpi-card.kpi-primary {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
      border: 1.5px solid #b8975a;
      color: #ffffff;
    }
    .kpi-label {
      font-size: 8px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #64748b;
    }
    .kpi-card.kpi-primary .kpi-label {
      color: #e2c690;
    }
    .kpi-value {
      font-size: 15px;
      font-weight: 800;
      margin-top: 3px;
      font-variant-numeric: tabular-nums;
      color: #0f172a;
    }
    .kpi-card.kpi-primary .kpi-value {
      font-size: 17px;
      color: #ffffff;
    }
    .kpi-sub {
      font-size: 8.3px;
      color: #64748b;
      margin-top: 2px;
    }
    .kpi-card.kpi-primary .kpi-sub {
      color: #cbd5e1;
    }

    /* SEÇÕES */
    .section {
      margin-top: 15px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .section-allow-break {
      margin-top: 15px;
    }
    .section-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 7px;
      padding-bottom: 4px;
      border-bottom: 1px solid #cbd5e1;
    }
    .section-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border-radius: 4px;
      background: #0f172a;
      color: #e2c690;
      font-size: 9px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .section-header h2 {
      margin: 0;
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.45px;
      color: #0f172a;
    }

    /* GRADE DE PARÂMETROS (ART. 524 CPC) */
    .params-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 7px;
    }
    .param-cell {
      border: 1px solid #e2e8f0;
      border-radius: 5px;
      padding: 6px 9px;
      background: #f8fafc;
    }
    .param-cell.span-2 {
      grid-column: span 2;
    }
    .param-cell.span-3 {
      grid-column: span 3;
    }
    .param-k {
      font-size: 7.8px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: #64748b;
    }
    .param-v {
      font-size: 10px;
      font-weight: 700;
      color: #0f172a;
      margin-top: 2px;
    }

    /* TABELAS PERICIAIS */
    table.data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5px;
      border: 1px solid #cbd5e1;
    }
    table.data-table thead {
      display: table-header-group;
    }
    table.data-table thead th {
      background: #0f172a;
      color: #e2c690;
      font-size: 8.3px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.45px;
      padding: 7px 8px;
      text-align: left;
      border: 1px solid #1e293b;
    }
    table.data-table th.th-right,
    table.data-table td.td-right {
      text-align: right;
    }
    table.data-table th.th-center,
    table.data-table td.td-center {
      text-align: center;
    }
    table.data-table tbody tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    table.data-table tbody tr.zebra {
      background: #f8fafc;
    }
    table.data-table tbody tr.row-principal {
      background: #fdfbf6;
    }
    table.data-table tbody tr.row-deduction {
      background: #fff1f2;
    }
    table.data-table tbody td {
      padding: 6.5px 8px;
      border-bottom: 1px solid #e2e8f0;
      border-right: 1px solid #f1f5f9;
      vertical-align: top;
      color: #1e293b;
    }
    table.data-table tfoot td {
      background: #0f172a;
      color: #ffffff;
      font-weight: 800;
      font-size: 10.5px;
      padding: 8px 8px;
      border-top: 2px solid #b8975a;
    }
    table.data-table tfoot td.tfoot-gold {
      color: #e2c690;
      font-size: 11.5px;
    }
    .rubrica-title {
      font-weight: 700;
      color: #0f172a;
      font-size: 9.8px;
    }
    .rubrica-formula {
      font-size: 8.5px;
      color: #64748b;
      margin-top: 1.5px;
      font-family: Consolas, "Courier New", monospace;
    }
    .td-mono {
      font-family: Consolas, "Courier New", monospace;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .td-strong {
      font-weight: 700;
      color: #0f172a;
    }
    .text-rose {
      color: #be123c !important;
    }
    .text-emerald {
      color: #047857 !important;
    }

    .pill {
      display: inline-block;
      font-size: 7.8px;
      font-weight: 700;
      padding: 1.5px 6px;
      border-radius: 999px;
      text-transform: uppercase;
    }
    .pill-slate {
      background: #e2e8f0;
      color: #334155;
    }
    .pill-emerald {
      background: #d1fae5;
      color: #065f46;
    }
    .pill-amber {
      background: #fef3c7;
      color: #92400e;
    }

    /* CRITÉRIOS & AUDITORIA */
    .criteria-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 9px 12px;
      background: #f8fafc;
    }
    .criteria-list {
      margin: 0;
      padding-left: 16px;
      font-size: 9.2px;
      color: #334155;
    }
    .criteria-list li {
      margin-bottom: 3.5px;
    }
    .criteria-list li:last-child {
      margin-bottom: 0;
    }

    .audit-box {
      margin-top: 8px;
      border: 1px solid #cbd5e1;
      border-left: 3px solid #0f172a;
      border-radius: 6px;
      padding: 8px 11px;
      background: #ffffff;
      font-family: Consolas, "Courier New", monospace;
      font-size: 8.3px;
      color: #334155;
    }
    .audit-title {
      font-family: "Segoe UI", Arial, sans-serif;
      font-size: 8.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #0f172a;
      margin-bottom: 4px;
    }
    .audit-row {
      margin-top: 2px;
      word-break: break-all;
    }

    /* PRESTAÇÃO DE CONTAS (OPCIONAL) */
    .statement-section.hidden-statement {
      display: none !important;
    }
    .statement-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 12px;
      background: #f8fafc;
    }
    .st-row {
      display: flex;
      justify-content: space-between;
      padding: 3.5px 0;
      border-bottom: 1px dashed #e2e8f0;
      font-size: 9.5px;
    }
    .st-row:last-child {
      border-bottom: none;
    }
    .st-row.st-total {
      font-weight: 800;
      font-size: 10.5px;
      padding-top: 6px;
      margin-top: 4px;
      border-top: 1.5px solid #0f172a;
      border-bottom: none;
    }

    /* ASSINATURA & RODAPÉ */
    .signature-area {
      margin-top: 22px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sig-date {
      text-align: center;
      font-size: 10px;
      color: #334155;
      margin-bottom: 24px;
    }
    .sig-grid {
      display: flex;
      justify-content: center;
      gap: 36px;
      flex-wrap: wrap;
    }
    .sig-block {
      min-width: 210px;
      text-align: center;
    }
    .sig-line {
      border-top: 1px solid #0f172a;
      margin-bottom: 5px;
    }
    .sig-name {
      font-size: 9.5px;
      font-weight: 800;
      color: #0f172a;
      text-transform: uppercase;
    }
    .sig-oab {
      font-size: 8.5px;
      font-weight: 600;
      color: #8c6b39;
      margin-top: 1px;
    }

    .footer {
      margin-top: 20px;
      padding-top: 8px;
      border-top: 1.5px solid #b8975a;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      font-size: 8.2px;
      color: #64748b;
    }
    .footer strong {
      color: #0f172a;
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
        border-radius: 0;
      }
    }
  </style>
</head>
<body>
  <!-- Barra superior de impressão (oculta no PDF) -->
  <div class="toolbar no-print">
    <div class="toolbar-left">
      <span class="toolbar-badge">Relatório Pericial · Art. 524 / 798 CPC</span>
      <label class="toolbar-toggle" title="Desmarque ao protocolar nos autos para não exibir honorários contratuais internos ao juiz">
        <input
          type="checkbox"
          id="toggleStatement"
          ${includeClientStatementDefault ? 'checked' : ''}
        />
        <span>Incluir Prestação de Contas / Repasse ao Cliente</span>
      </label>
    </div>
    <div class="toolbar-actions">
      <button type="button" class="btn-print" onclick="window.print()">
        Imprimir / Salvar em PDF
      </button>
      <button type="button" class="btn-close" onclick="window.close()">
        Fechar
      </button>
    </div>
  </div>

  <div class="sheet">
    ${watermarkSrc ? `<img class="watermark" src="${escapeHtml(watermarkSrc)}" alt="" />` : ''}

    <div class="sheet-content">
      <!-- TIMBRE DO ESCRITÓRIO -->
      <header class="letterhead">
        <div class="brand-left">
          ${
            logoSrc
              ? `<div class="logo-frame"><img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(office.office_name)}" /></div>`
              : ''
          }
          <div>
            <h2 class="office-name">${escapeHtml(office.office_name)}</h2>
            ${
              officeRegParts.length > 0
                ? `<div class="office-reg">${escapeHtml(officeRegParts.join('  ·  '))}</div>`
                : ''
            }
            <div class="office-contact">
              ${escapeHtml(officeContactParts.join('  |  '))}
            </div>
          </div>
        </div>
        <div class="doc-badge-box">
          <div class="doc-tag">Demonstrativo Judicial</div>
          <div class="doc-emitted">
            Data-base: <strong>${escapeHtml(formatIsoDateBr(state.liquidationDate))}</strong><br />
            Emissão: ${escapeHtml(auditTimestamp || new Date().toLocaleString('pt-BR'))}
          </div>
        </div>
      </header>

      <!-- TÍTULO OFICIAL -->
      <div class="title-banner">
        <h1>Demonstrativo Discriminado e Atualizado do Débito</h1>
        <div class="title-legal">${escapeHtml(titleMeta.legalBasis)}</div>
        ${
          state.label?.trim()
            ? `<div class="title-ref">Referência / Processo: ${escapeHtml(state.label.trim())}</div>`
            : ''
        }
      </div>

      <!-- CARDS DE SÍNTESE -->
      <div class="kpi-grid">
        <div class="kpi-card kpi-primary">
          <div class="kpi-label">Total Geral Atualizado</div>
          <div class="kpi-value">${escapeHtml(formatCentsBRL(result.totalDueCents))}</div>
          <div class="kpi-sub">Atualizado até ${escapeHtml(formatIsoDateBr(state.liquidationDate))} · Δ ${escapeHtml(formatCentsBRL(result.reconciliationDeltaCents))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Principal Corrigido</div>
          <div class="kpi-value">${escapeHtml(formatCentsBRL(result.correctedPrincipalCents))}</div>
          <div class="kpi-sub">Fator ${result.correctionFactor.toFixed(6).replace('.', ',')} (${result.correctionPct >= 0 ? '+' : ''}${result.correctionPct.toFixed(2).replace('.', ',')}%)</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Juros de Mora</div>
          <div class="kpi-value">${escapeHtml(formatCentsBRL(result.interestAmountCents))}</div>
          <div class="kpi-sub">${result.interestPct.toFixed(2).replace('.', ',')}% em ${result.interestMonths.toFixed(2).replace('.', ',')} meses</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">${result.totalDeductionsCents > 0 ? 'Encargos / Abatimentos' : 'Multas, Custas & Encargos'}</div>
          <div class="kpi-value">${escapeHtml(formatCentsBRL(result.penaltiesAndChargesTotalCents))}</div>
          <div class="kpi-sub">${
            result.totalDeductionsCents > 0
              ? `Abatimentos: -${escapeHtml(formatCentsBRL(result.totalDeductionsCents))}`
              : state.applyArt523Fine || state.applyArt523Fees
                ? 'Inclui Art. 523 § 1º CPC'
                : 'Sem encargos adicionais'
          }</div>
        </div>
      </div>

      <!-- SEÇÃO 01: PARÂMETROS METODOLÓGICOS -->
      <section class="section">
        <div class="section-header">
          <span class="section-num">01</span>
          <h2>Parâmetros Técnicos e Marcos Temporais (Art. 524, I a V, CPC)</h2>
        </div>
        <div class="params-grid">
          <div class="param-cell span-2">
            <div class="param-k">Natureza do Título</div>
            <div class="param-v">${escapeHtml(titleMeta.name)}</div>
          </div>
          <div class="param-cell">
            <div class="param-k">Valor Base / Causa Original</div>
            <div class="param-v td-mono">${escapeHtml(formatCentsBRL(result.rawBaseCents))}</div>
          </div>
          <div class="param-cell">
            <div class="param-k">Marco Inicial — Correção</div>
            <div class="param-v td-mono">${escapeHtml(formatIsoDateBr(state.correctionStartDate))}</div>
          </div>
          <div class="param-cell">
            <div class="param-k">Marco Inicial — Juros</div>
            <div class="param-v td-mono">${escapeHtml(formatIsoDateBr(state.interestStartDate || state.correctionStartDate))}</div>
          </div>
          <div class="param-cell">
            <div class="param-k">Data-Base da Liquidação</div>
            <div class="param-v td-mono">${escapeHtml(formatIsoDateBr(state.liquidationDate))}</div>
          </div>
          <div class="param-cell span-2">
            <div class="param-k">Índice de Correção Monetária</div>
            <div class="param-v">${escapeHtml(indexDesc)}</div>
          </div>
          <div class="param-cell">
            <div class="param-k">Juros de Mora / Regime</div>
            <div class="param-v">${escapeHtml(formatInterestRegimeLabel(state))}</div>
          </div>
        </div>
      </section>

      <!-- SEÇÃO 02: MEMÓRIA DE CÁLCULO DISCRIMINADA -->
      <section class="section">
        <div class="section-header">
          <span class="section-num">02</span>
          <h2>Memória de Cálculo Discriminada</h2>
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th>Rubrica / Fórmula Aplicada</th>
              <th class="th-center" style="width:18%;">Marco / Período</th>
              <th class="th-right" style="width:14%;">Valor Base</th>
              <th class="th-right" style="width:13%;">Abatimento</th>
              <th class="th-right" style="width:15%;">Subtotal (R$)</th>
            </tr>
          </thead>
          <tbody>
            ${
              memoryRowsHtml ||
              '<tr><td colspan="5" style="text-align:center;padding:14px;color:#64748b;">Nenhuma rubrica apurada.</td></tr>'
            }
          </tbody>
          <tfoot>
            <tr>
              <td colspan="4">TOTAL DEVIDO ATUALIZADO ATÉ ${escapeHtml(formatIsoDateBr(state.liquidationDate))}</td>
              <td class="td-right td-mono tfoot-gold">${escapeHtml(formatCentsBRL(result.totalDueCents))}</td>
            </tr>
          </tfoot>
        </table>
      </section>

      ${paymentsSectionHtml}

      <!-- SEÇÃO 03/04: EVOLUÇÃO MÊS A MÊS -->
      ${
        result.monthlyRows.length > 0
          ? `
      <section class="section-allow-break">
        <div class="section-header">
          <span class="section-num">${monthlySectionNum}</span>
          <h2>Evolução Mensal da Correção Monetária e Juros (${result.monthlyRows.length} competência${result.monthlyRows.length === 1 ? '' : 's'})</h2>
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:11%;">Comp.</th>
              <th class="th-center" style="width:13%;">Fonte</th>
              <th class="th-right" style="width:11%;">Índice (%)</th>
              <th class="th-right" style="width:13%;">Fator Acum.</th>
              <th class="th-right" style="width:17%;">Principal Corrigido</th>
              <th class="th-right" style="width:16%;">Juros Acum.</th>
              <th class="th-right" style="width:19%;">Subtotal (R$)</th>
            </tr>
          </thead>
          <tbody>
            ${monthlyRowsHtml}
          </tbody>
        </table>
      </section>
      `
          : ''
      }

      <!-- SEÇÃO CRITÉRIOS, PREMISSAS & AUDITORIA SHA-256 -->
      <section class="section">
        <div class="section-header">
          <span class="section-num">${auditSectionNum}</span>
          <h2>Critérios Jurídicos, Premissas e Rastreabilidade Pericial</h2>
        </div>
        <div class="criteria-box">
          <ul class="criteria-list">
            ${criteriaItems.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>
        ${
          auditHash || attachmentHashes.length > 0 || chatInstructions.length > 0
            ? `
        <div class="audit-box">
          <div class="audit-title">Selo de Integridade &amp; Auditoria Criptográfica (SHA-256)</div>
          ${auditHash ? `<div class="audit-row"><strong>Hash do Cálculo:</strong> ${escapeHtml(auditHash)}</div>` : ''}
          ${
            attachmentHashes.length > 0
              ? attachmentHashes
                  .map(
                    (f) =>
                      `<div class="audit-row"><strong>Documento-base:</strong> ${escapeHtml(f.fileName)} — SHA-256: ${escapeHtml(f.sha256)}</div>`
                  )
                  .join('')
              : ''
          }
          ${
            chatInstructions.length > 0
              ? `<div class="audit-row" style="margin-top:4px;"><strong>Parâmetros solicitados:</strong> ${escapeHtml(chatInstructions.join(' | '))}</div>`
              : ''
          }
        </div>
        `
            : ''
        }
      </section>

      <!-- SEÇÃO OPCIONAL: PRESTAÇÃO DE CONTAS / REPASSE AO CLIENTE -->
      <section
        id="clientStatementSection"
        class="section statement-section ${includeClientStatementDefault ? '' : 'hidden-statement'}"
      >
        <div class="section-header">
          <span class="section-num">${statementSectionNum}</span>
          <h2>Prestação de Contas e Repasse Líquido ao Cliente (Uso Interno / Cliente)</h2>
        </div>
        <div class="statement-grid">
          <div>
            <div class="st-row">
              <span>Crédito bruto do cliente (subtotal + multa 523)</span>
              <strong class="td-mono">${escapeHtml(formatCentsBRL(result.clientCreditCents))}</strong>
            </div>
            <div class="st-row">
              <span>Honorários contratuais (${state.contractFeePct.toFixed(2).replace('.', ',')}%)</span>
              <strong class="td-mono text-rose">- ${escapeHtml(formatCentsBRL(result.contractFeesCents))}</strong>
            </div>
            <div class="st-row st-total">
              <span>REPASSE LÍQUIDO AO CLIENTE</span>
              <span class="td-mono text-emerald">${escapeHtml(formatCentsBRL(result.clientNetCents))}</span>
            </div>
          </div>
          <div>
            <div class="st-row">
              <span>Honorários contratuais</span>
              <strong class="td-mono">${escapeHtml(formatCentsBRL(result.contractFeesCents))}</strong>
            </div>
            <div class="st-row">
              <span>Honorários Art. 523 § 1º CPC (Art. 23 EOAB)</span>
              <strong class="td-mono">${escapeHtml(formatCentsBRL(result.art523FeesCents))}</strong>
            </div>
            <div class="st-row">
              <span>Honorários sucumbenciais (${state.succumbenceFeePct.toFixed(2).replace('.', ',')}%)</span>
              <strong class="td-mono">${escapeHtml(formatCentsBRL(result.succumbenceFeesCents))}</strong>
            </div>
            <div class="st-row st-total">
              <span>TOTAL DO ESCRITÓRIO</span>
              <span class="td-mono">${escapeHtml(formatCentsBRL(result.officeTotalCents))}</span>
            </div>
          </div>
        </div>
      </section>

      <!-- LOCAL, DATA E ASSINATURA DOS SÓCIOS -->
      <div class="signature-area">
        <div class="sig-date">
          ${escapeHtml(cityUf)}, ${escapeHtml(generatedDateLong)}.
        </div>
        <div class="sig-grid">
          ${partnersSignatureHtml}
        </div>
      </div>

      <!-- RODAPÉ TIMBRADO -->
      <footer class="footer">
        <div>
          <strong>${escapeHtml(office.office_name)}</strong>
          ${office.address ? ` · ${escapeHtml(office.address)}` : ''}
        </div>
        <div>
          ${escapeHtml([office.phone, office.email, office.website].filter(Boolean).join(' · '))}
        </div>
      </footer>
    </div>
  </div>

  <script>
    (function() {
      var chk = document.getElementById('toggleStatement');
      var sec = document.getElementById('clientStatementSection');
      if (chk && sec) {
        chk.addEventListener('change', function() {
          if (chk.checked) {
            sec.classList.remove('hidden-statement');
          } else {
            sec.classList.add('hidden-statement');
          }
        });
      }
    })();
  </script>
</body>
</html>`;
}

export function openCivelPdfReport(options: Omit<CivelPdfReportOptions, 'assetBaseUrl'>): void {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const html = buildCivelReportHtml({ ...options, assetBaseUrl: origin });
  const win = window.open('', '_blank', 'width=1024,height=860');

  if (!win) {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Demonstrativo_Debito_${options.state.liquidationDate || new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    alert(
      'Seu navegador bloqueou a janela do relatório PDF. Baixamos o relatório timbrado pronto — abra o arquivo baixado e pressione Ctrl + P para salvar em PDF (ou permita pop-ups neste site).'
    );
    return;
  }

  win.document.open();
  win.document.write(html);
  win.document.close();
}
