import {
  MOTIVO_DESLIGAMENTO_LABELS,
  type ExtractionAuditLog,
  type TrabalhistaFormValues,
} from './schema';
import {
  LIQUIDATION_GROUP_LABELS,
  applyPctCents,
  formatCentsBRL,
  formatIsoBr,
  fromCents,
  type Cents,
  type TrabalhistaLiquidationResult,
} from './calculatorEngine';

/**
 * ============================================================================
 * GERADOR DE PLANILHA DE CÁLCULO NÍVEL PJe-CALC (A4 PAISAGEM)
 * 100% determinístico em centavos inteiros — rateio sem resíduo de arredondamento
 * ============================================================================
 */

export interface PjeCalcSummaryRow {
  id: string;
  descricao: string;
  valorPrincipalCents: Cents;
  valorCorrigidoCents: Cents;
  jurosCents: Cents;
  totalCents: Cents;
  isRemuneratoriaTributavel: boolean;
}

export interface PjeCalcReportData {
  numeroProcesso: string;
  numeroCalculo: string;
  reclamante: string;
  reclamado: string;
  comarca: string;
  vara: string;
  advogados: string;
  valorCausaCents: Cents | null;
  periodoCalculo: string;
  dataAdmissaoBr: string;
  dataDemissaoBr: string;
  dataLiquidacaoBr: string;

  // Tabela 1: Resumo do Cálculo
  resumoLinhas: PjeCalcSummaryRow[];
  totalValorCorrigidoCents: Cents;
  totalJurosCents: Cents;
  totalBrutoReclamanteCents: Cents;
  percentualRemuneratoriasTributaveis: number; // ex: 79.69

  // Tabela 2A (Esquerda): Créditos e Descontos do Reclamante
  creditosVerbasCents: Cents;
  creditosFgtsCents: Cents;
  creditosIndenizacoesCents: Cents;
  brutoDevidoReclamanteCents: Cents;
  descontoDepositoFgtsCents: Cents;
  descontoInssReclamanteCents: Cents;
  descontoIrpfReclamanteCents: Cents;
  totalDescontosReclamanteCents: Cents;
  liquidoDevidoReclamanteCents: Cents;

  // Tabela 2B (Direita): Débitos do Reclamado por Credor
  debitoLiquidoReclamanteCents: Cents;
  debitoDepositoFgtsCents: Cents;
  debitoContribuicaoSocialTotalCents: Cents; // INSS empregado + INSS patronal
  debitoHonorariosAdvogadoCents: Cents;
  debitoIrrfHonorariosCents: Cents;
  debitoIrpfReclamanteCents: Cents;
  subtotalDebitosReclamadoCents: Cents;
  custasJudiciaisCents: Cents; // 2% Art. 789 CLT (mín. R$ 10,64 se condenação > 0)
  totalDevidoReclamadoCents: Cents;

  // Seção 3: Critério de Cálculo e Fundamentação Legal
  criteriosLegais: string[];
}

export function formatNumberPje(cents: Cents): string {
  return fromCents(cents).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatNegativePje(cents: Cents): string {
  const abs = Math.abs(Math.round(cents));
  if (abs === 0) return '0,00';
  return `(${formatNumberPje(abs)})`;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseIdentificacaoPartes(identificacao: string): {
  numeroProcesso: string;
  reclamante: string;
  reclamado: string;
} {
  const raw = (identificacao || '').trim();
  const cnjMatch = raw.match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/);
  const numeroProcesso = cnjMatch ? cnjMatch[0] : '—';
  const withoutCnj = raw
    .replace(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/g, '')
    .replace(/processo\s*:?/i, '')
    .replace(/^[\s\-–—|]+|[\s\-–—|]+$/g, '')
    .trim();

  if (withoutCnj) {
    const parts = withoutCnj.split(/\s+(?:x|vs\.?|contra)\s+/i);
    if (parts.length >= 2) {
      return {
        numeroProcesso,
        reclamante: parts[0].trim().toUpperCase(),
        reclamado: parts.slice(1).join(' ').trim().toUpperCase(),
      };
    }
    return {
      numeroProcesso,
      reclamante: withoutCnj.toUpperCase(),
      reclamado: 'CONFORME AUTOS',
    };
  }

  return {
    numeroProcesso,
    reclamante: 'RECLAMANTE (NÃO INFORMADO)',
    reclamado: 'RECLAMADO (NÃO INFORMADO)',
  };
}

/**
 * Rateia um valor total (ex.: correção ou juros) proporcionalmente aos pesos
 * garantindo fechamento exato no centavo (soma dos itens === totalTargetCents).
 */
function distributeProportionallyCents(weights: Cents[], totalTargetCents: Cents): Cents[] {
  if (weights.length === 0) return [];
  const sumWeights = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (totalTargetCents === 0 || sumWeights === 0) {
    return weights.map(() => 0);
  }

  const shares = weights.map((w) => Math.round((totalTargetCents * Math.max(0, w)) / sumWeights));
  const diff = totalTargetCents - shares.reduce((acc, s) => acc + s, 0);
  if (diff !== 0) {
    // Ajusta centavo residual no item de maior peso para manter invariante exata
    let maxIdx = 0;
    for (let i = 1; i < weights.length; i++) {
      if (weights[i] > weights[maxIdx]) maxIdx = i;
    }
    shares[maxIdx] += diff;
  }
  return shares;
}

const INDEMNITY_ONLY_IDS = new Set([
  'ind-danos-morais',
  'ind-outras',
  'ind-seguro-desemprego',
  'multa-art-477',
  'multa-art-467',
]);

const FGTS_LINE_IDS = new Set(['fgts-rescisorias', 'fgts-merito', 'fgts-multa']);

const NON_TRIBUTAVEL_IDS = new Set([
  'res-ferias-vencidas',
  'res-ferias-proporcionais',
  'fgts-rescisorias',
  'fgts-merito',
  'fgts-multa',
  'multa-art-477',
  'multa-art-467',
  'ind-danos-morais',
  'ind-outras',
  'ind-seguro-desemprego',
]);

/**
 * Constrói a estrutura determinística da Planilha de Cálculo PJe-Calc
 * com fechamento exato no centavo em todas as tabelas.
 */
export function buildPjeCalcSummaryData(
  form: TrabalhistaFormValues,
  result: TrabalhistaLiquidationResult
): PjeCalcReportData {
  const { dadosProcessuais: dp, contratoRescisao: a, liquidacaoHonorarios: e } = form;
  const parsed = parseIdentificacaoPartes(a.identificacao);
  const numeroProcesso = dp?.numeroProcesso?.trim() || parsed.numeroProcesso;
  const reclamante = dp?.reclamante?.trim()
    ? dp.reclamante.trim().toUpperCase()
    : parsed.reclamante;
  const reclamado = dp?.reclamada?.trim()
    ? dp.reclamada.trim().toUpperCase()
    : parsed.reclamado;
  const comarca = dp?.comarca?.trim() || '';
  const vara = dp?.vara?.trim() || '';
  const advogados = dp?.advogados?.trim() || '';
  const valorCausaCents =
    dp?.valorCausa !== null && dp?.valorCausa !== undefined && dp.valorCausa > 0
      ? Math.round(dp.valorCausa * 100)
      : null;

  const principalLines = result.linhas.filter(
    (l) => l.grupo === 'rescisoria' || l.grupo === 'fgts_multas' || l.grupo === 'merito'
  );
  const weights = principalLines.map((l) => l.subtotalCents);
  const correcaoShares = distributeProportionallyCents(weights, result.correcaoMonetariaCents);
  const jurosShares = distributeProportionallyCents(weights, result.jurosMoraCents);

  const resumoLinhas: PjeCalcSummaryRow[] = principalLines.map((l, idx) => {
    const valorCorrigidoCents = l.subtotalCents + correcaoShares[idx];
    const jurosCents = jurosShares[idx];
    const totalCents = valorCorrigidoCents + jurosCents;
    return {
      id: l.id,
      descricao: l.verba.toUpperCase(),
      valorPrincipalCents: l.subtotalCents,
      valorCorrigidoCents,
      jurosCents,
      totalCents,
      isRemuneratoriaTributavel: !NON_TRIBUTAVEL_IDS.has(l.id),
    };
  });

  const totalValorCorrigidoCents = resumoLinhas.reduce((acc, r) => acc + r.valorCorrigidoCents, 0);
  const totalJurosCents = resumoLinhas.reduce((acc, r) => acc + r.jurosCents, 0);
  const totalBrutoReclamanteCents = resumoLinhas.reduce((acc, r) => acc + r.totalCents, 0);

  // Percentual de parcelas remuneratórias e tributáveis (sobre o principal bruto atualizado)
  const totalRemuneratoriasCents = resumoLinhas
    .filter((r) => r.isRemuneratoriaTributavel)
    .reduce((acc, r) => acc + r.totalCents, 0);
  const percentualRemuneratoriasTributaveis =
    totalBrutoReclamanteCents > 0
      ? Math.round((totalRemuneratoriasCents / totalBrutoReclamanteCents) * 10000) / 100
      : 0;

  // Tabela 2A (Esquerda): Créditos e Descontos do Reclamante
  const creditosFgtsCents = resumoLinhas
    .filter((r) => FGTS_LINE_IDS.has(r.id))
    .reduce((acc, r) => acc + r.totalCents, 0);
  const creditosIndenizacoesCents = resumoLinhas
    .filter((r) => INDEMNITY_ONLY_IDS.has(r.id))
    .reduce((acc, r) => acc + r.totalCents, 0);
  const creditosVerbasCents =
    totalBrutoReclamanteCents - creditosFgtsCents - creditosIndenizacoesCents;

  const descontoDepositoFgtsCents = result.reconciliacao.deducaoFgtsVinculadoCents;
  const descontoInssReclamanteCents = result.reconciliacao.deducaoInssEmpregadoCents;
  const descontoIrpfReclamanteCents = 0;
  const totalDescontosReclamanteCents =
    descontoDepositoFgtsCents + descontoInssReclamanteCents + descontoIrpfReclamanteCents;
  const liquidoDevidoReclamanteCents = totalBrutoReclamanteCents - totalDescontosReclamanteCents;

  // Tabela 2B (Direita): Débitos do Reclamado por Credor
  const debitoLiquidoReclamanteCents = liquidoDevidoReclamanteCents;
  const debitoDepositoFgtsCents = descontoDepositoFgtsCents;
  const debitoContribuicaoSocialTotalCents =
    descontoInssReclamanteCents + result.encargosInssPatronalCents;
  const debitoHonorariosAdvogadoCents = result.honorariosSucumbenciaCents;
  const debitoIrrfHonorariosCents = 0;
  const debitoIrpfReclamanteCents = 0;

  const subtotalDebitosReclamadoCents =
    debitoLiquidoReclamanteCents +
    debitoDepositoFgtsCents +
    debitoContribuicaoSocialTotalCents +
    debitoHonorariosAdvogadoCents +
    debitoIrrfHonorariosCents +
    debitoIrpfReclamanteCents;

  // Custas Judiciais (Art. 789 CLT: 2% sobre o valor da condenação, mínimo R$ 10,64)
  const custasRawCents =
    subtotalDebitosReclamadoCents > 0 ? applyPctCents(subtotalDebitosReclamadoCents, 2) : 0;
  const custasJudiciaisCents =
    subtotalDebitosReclamadoCents > 0 ? Math.max(1064, custasRawCents) : 0;
  const totalDevidoReclamadoCents = subtotalDebitosReclamadoCents + custasJudiciaisCents;

  // Seção 3: Critério de Cálculo e Fundamentação Legal
  const criteriosLegais: string[] = [
    `Motivo do desligamento: ${MOTIVO_DESLIGAMENTO_LABELS[a.motivoDesligamento]}. Base remuneratória de apuração: ${result.baseCompostaDescricao}.`,
    `Prazo do aviso prévio proporcional apurado segundo a Lei nº 12.506/2011: ${result.diasAvisoPrevio} dia(s) (${result.anosCompletos} ano(s) completo(s)).`,
    `Avos de 13º salário (${result.avos13Detalhe}) e férias proporcionais (${result.avosFeriasProporcionais}/12) apurados ${result.avisoProjetadoAplicado ? `com projeção do aviso prévio até ${formatIsoBr(result.dataFinalProjetada)} (OJ 82 SDI-1 TST)` : 'sem projeção de aviso prévio'}.`,
    `Atualização monetária pelo regime ${e.regimeAtualizacao === 'adc58_stf' ? 'ADC 58/59 STF' : e.regimeAtualizacao === 'clt_classico' ? 'Clássico CLT' : 'Manual'} (índice '${e.indiceCorrecao}', correção acumulada de ${e.correcaoAcumuladaPct}%${e.jurosMoraMensalPct > 0 && e.mesesJurosMora > 0 ? ` + juros de ${e.jurosMoraMensalPct}% a.m. × ${e.mesesJurosMora}m` : ''}) até a data-base ${formatIsoBr(e.dataBaseLiquidacao)}.`,
    `Contribuição previdenciária apurada pela tabela progressiva (Súmula 368 TST) + cota patronal de 20% (Art. 22, I, Lei 8.212/1991). Honorários advocatícios sucumbenciais de ${e.honorariosSucumbenciaPct}% sobre a base computável de ${formatCentsBRL(result.honorariosBaseComputavelCents)} (Art. 791-A CLT). Custas processuais estimadas em 2% (Art. 789 CLT).`,
  ];

  if (result.adicionalNoturnoCompetenciasAudit) {
    criteriosLegais.push(
      `Adicional noturno apurado por competência (Art. 73 §1º CLT e Súmula 60 TST): ${result.adicionalNoturnoCompetenciasAudit.resumoAuditoria}.`
    );
  }
  if (result.obrigacoesFazerAtivas.length > 0) {
    criteriosLegais.push(
      `Obrigações de fazer / alvará (fora do crédito líquido direto): ${result.obrigacoesFazerAtivas.join('; ')}.`
    );
  }

  return {
    numeroProcesso,
    numeroCalculo: String(
      Math.abs(
        `${a.dataAdmissao}${a.dataDemissao}${result.totalGeralLiquidadoCents}`
          .split('')
          .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 9999, 100)
      )
    ),
    reclamante,
    reclamado,
    comarca,
    vara,
    advogados,
    valorCausaCents,
    periodoCalculo: `${formatIsoBr(a.dataAdmissao)} a ${formatIsoBr(a.dataDemissao)}`,
    dataAdmissaoBr: formatIsoBr(a.dataAdmissao),
    dataDemissaoBr: formatIsoBr(a.dataDemissao),
    dataLiquidacaoBr: formatIsoBr(e.dataBaseLiquidacao),
    resumoLinhas,
    totalValorCorrigidoCents,
    totalJurosCents,
    totalBrutoReclamanteCents,
    percentualRemuneratoriasTributaveis,
    creditosVerbasCents,
    creditosFgtsCents,
    creditosIndenizacoesCents,
    brutoDevidoReclamanteCents: totalBrutoReclamanteCents,
    descontoDepositoFgtsCents,
    descontoInssReclamanteCents,
    descontoIrpfReclamanteCents,
    totalDescontosReclamanteCents,
    liquidoDevidoReclamanteCents,
    debitoLiquidoReclamanteCents,
    debitoDepositoFgtsCents,
    debitoContribuicaoSocialTotalCents,
    debitoHonorariosAdvogadoCents,
    debitoIrrfHonorariosCents,
    debitoIrpfReclamanteCents,
    subtotalDebitosReclamadoCents,
    custasJudiciaisCents,
    totalDevidoReclamadoCents,
    criteriosLegais,
  };
}

/**
 * Gera o documento HTML completo no formato visual oficial de Planilha de Cálculo PJe-Calc
 * pronto para impressão em A4 Paisagem (Página 1: Resumo Oficial | Página 2: Memória Analítica + SHA-256).
 */
export function buildPjeCalcPrintableHtml(
  form: TrabalhistaFormValues,
  result: TrabalhistaLiquidationResult,
  auditLog?: ExtractionAuditLog | null
): string {
  const data = buildPjeCalcSummaryData(form, result);
  const now = new Date();
  const stampDate = now.toLocaleDateString('pt-BR');
  const stampTime = now.toLocaleTimeString('pt-BR');

  const resumoRowsHtml = data.resumoLinhas
    .map(
      (r) => `
      <tr>
        <td class="left">${escapeHtml(r.descricao)}</td>
        <td class="right num">${formatNumberPje(r.valorCorrigidoCents)}</td>
        <td class="right num">${formatNumberPje(r.jurosCents)}</td>
        <td class="right num">${formatNumberPje(r.totalCents)}</td>
      </tr>`
    )
    .join('');

  const memoriaRowsHtml = result.linhas
    .map(
      (l, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td class="left">
          <strong>${escapeHtml(l.verba)}</strong>
          <div class="sub">${escapeHtml(LIQUIDATION_GROUP_LABELS[l.grupo])} • ${escapeHtml(l.formula)} • <em>${escapeHtml(l.fundamentoLegal)}</em></div>
        </td>
        <td class="center mono">${escapeHtml(l.competenciaOuAvos)}</td>
        <td class="right num">${formatNumberPje(l.baseCents)}</td>
        <td class="right num">${l.abatimentoCents > 0 ? formatNegativePje(l.abatimentoCents) : '0,00'}</td>
        <td class="right num bold">${formatNumberPje(l.subtotalCents)}</td>
      </tr>`
    )
    .join('');

  const auditSectionHtml = auditLog
    ? `
      <div class="audit-box">
        <div class="audit-title">Trilha de Auditoria da Extração IA (Governança Documental)</div>
        <div><strong>Arquivo:</strong> ${escapeHtml(auditLog.fileName)} (${Math.round(auditLog.fileSizeBytes / 1024)} KB) &nbsp;|&nbsp; <strong>Prompt:</strong> ${escapeHtml(auditLog.promptVersion)} &nbsp;|&nbsp; <strong>Motor:</strong> ${escapeHtml(auditLog.engine)} (${escapeHtml(auditLog.modelUsed)})</div>
        <div class="mono"><strong>SHA-256:</strong> ${escapeHtml(auditLog.fileHashSha256)}</div>
        <div><strong>Alterações manuais registradas pelo advogado:</strong> ${auditLog.manualOverrides.length}</div>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Planilha de Cálculo Trabalhista — Torres & Silva Advogados</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 10mm 11mm 10mm 11mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: Arial, Helvetica, sans-serif;
      color: #111;
      background: #fff;
      font-size: 9.5pt;
      line-height: 1.3;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page {
      width: 100%;
      page-break-after: always;
    }
    .page:last-child {
      page-break-after: auto;
    }
    /* Cabeçalho estilo PJe-Calc Cidadão */
    .header-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 4px;
    }
    .brand-title {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 18pt;
      font-weight: 700;
      color: #1b365d;
      letter-spacing: -0.3px;
      line-height: 1.05;
    }
    .brand-sub {
      font-size: 8.5pt;
      font-style: italic;
      color: #2f5c8f;
      margin-top: 2px;
    }
    .proc-meta {
      text-align: right;
      font-size: 9pt;
    }
    .proc-meta table {
      border: none;
      width: auto;
      margin-left: auto;
    }
    .proc-meta td {
      border: none;
      padding: 1px 4px;
    }
    .proc-meta .lbl {
      font-weight: 700;
      text-align: right;
    }
    .doc-title {
      text-align: center;
      font-size: 12pt;
      font-weight: 700;
      letter-spacing: 0.4px;
      margin: 2px 0 6px 0;
    }
    .party-meta {
      width: 100%;
      font-size: 8.8pt;
      border-bottom: 1.2px solid #222;
      padding-bottom: 5px;
      margin-bottom: 8px;
    }
    .party-row {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 2px;
    }
    .party-row span strong {
      font-weight: 700;
    }
    .section-title {
      text-align: center;
      font-size: 10.5pt;
      font-weight: 700;
      margin: 6px 0 5px 0;
    }
    /* Tabelas PJe-Calc */
    table.pje {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.4pt;
    }
    table.pje th,
    table.pje td {
      border: 0.9px solid #333;
      padding: 3px 6px;
    }
    table.pje thead th {
      background: #cfcfcf;
      font-weight: 700;
      text-align: center;
      color: #111;
    }
    table.pje tr.total-row td {
      background: #cfcfcf;
      font-weight: 700;
    }
    table.pje tr.subtotal-row td {
      background: #dcdcdc;
      font-weight: 700;
    }
    .left { text-align: left; }
    .center { text-align: center; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bold { font-weight: 700; }
    .mono { font-family: "Courier New", Courier, monospace; font-size: 7.8pt; }
    .sub { font-size: 7.2pt; color: #444; margin-top: 1px; }
    .pct-line {
      text-align: right;
      font-size: 8.6pt;
      margin: 4px 0 8px 0;
    }
    /* Grid 2 colunas lado a lado */
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      align-items: start;
      margin-bottom: 10px;
    }
    /* Critérios Legais */
    .criterios-box {
      margin-top: 8px;
    }
    .criterios-list {
      margin: 4px 0 0 18px;
      padding: 0;
      font-size: 8.3pt;
    }
    .criterios-list li {
      margin-bottom: 2.5px;
    }
    .audit-box {
      margin-top: 10px;
      padding: 6px 8px;
      border: 0.9px solid #555;
      background: #f6f6f6;
      font-size: 7.8pt;
      line-height: 1.4;
    }
    .audit-title {
      font-weight: 700;
      margin-bottom: 2px;
      text-transform: uppercase;
      font-size: 7.6pt;
    }
    .footer-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-top: 0.8px solid #888;
      margin-top: 10px;
      padding-top: 4px;
      font-size: 7.6pt;
      color: #333;
    }
  </style>
</head>
<body>
  <!-- ==================== PÁGINA 1: PLANILHA DE CÁLCULO (RESUMO PJe-CALC) ==================== -->
  <div class="page">
    <div class="header-top">
      <div>
        <div class="brand-title">Torres &amp; Silva • PJe-Calc</div>
        <div class="brand-sub">Sistema de Cálculos Trabalhistas — Torres &amp; Silva Advogados Associados</div>
      </div>
      <div class="proc-meta">
        <table>
          <tr>
            <td class="lbl">Processo:</td>
            <td class="num">${escapeHtml(data.numeroProcesso)}</td>
          </tr>
          <tr>
            <td class="lbl">Cálculo:</td>
            <td class="num">${escapeHtml(data.numeroCalculo)}</td>
          </tr>
        </table>
      </div>
    </div>

    <div class="doc-title">PLANILHA DE CÁLCULO</div>

    <div class="party-meta">
      <div class="party-row">
        <span>Reclamante: <strong>${escapeHtml(data.reclamante)}</strong></span>
        ${data.vara ? `<span>Vara: <strong>${escapeHtml(data.vara)}</strong></span>` : ''}
      </div>
      <div class="party-row">
        <span>Reclamado: <strong>${escapeHtml(data.reclamado)}</strong></span>
        ${data.comarca ? `<span>Comarca: <strong>${escapeHtml(data.comarca)}</strong></span>` : ''}
      </div>
      ${
        data.advogados || data.valorCausaCents !== null
          ? `<div class="party-row">
        ${data.advogados ? `<span>Advogado(s): <strong>${escapeHtml(data.advogados)}</strong></span>` : '<span></span>'}
        ${data.valorCausaCents !== null ? `<span>Valor da Causa: <strong>R$ ${formatNumberPje(data.valorCausaCents)}</strong></span>` : ''}
      </div>`
          : ''
      }
      <div class="party-row">
        <span>Período do Cálculo: <strong>${escapeHtml(data.periodoCalculo)}</strong></span>
        <span>Projeção Aviso: <strong>${escapeHtml(formatIsoBr(result.dataFinalProjetada))}</strong></span>
        <span>Data Liquidação: <strong>${escapeHtml(data.dataLiquidacaoBr)}</strong></span>
      </div>
    </div>

    <div class="section-title">Resumo do Cálculo</div>

    <table class="pje">
      <thead>
        <tr>
          <th style="width: 55%;">Descrição do Bruto Devido ao Reclamante</th>
          <th style="width: 15%;">Valor Corrigido</th>
          <th style="width: 15%;">Juros</th>
          <th style="width: 15%;">Total</th>
        </tr>
      </thead>
      <tbody>
        ${resumoRowsHtml}
        <tr class="total-row">
          <td class="right">Total</td>
          <td class="right num">${formatNumberPje(data.totalValorCorrigidoCents)}</td>
          <td class="right num">${formatNumberPje(data.totalJurosCents)}</td>
          <td class="right num">${formatNumberPje(data.totalBrutoReclamanteCents)}</td>
        </tr>
      </tbody>
    </table>

    <div class="pct-line">
      Percentual de Parcelas Remuneratórias e Tributáveis: <strong>${data.percentualRemuneratoriasTributaveis.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%</strong>
    </div>

    <div class="two-col">
      <!-- Esquerda: Créditos e Descontos do Reclamante -->
      <table class="pje">
        <thead>
          <tr>
            <th>Descrição de Créditos e Descontos do Reclamante</th>
            <th style="width: 26%;">Valor</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="center">VERBAS</td>
            <td class="right num">${formatNumberPje(data.creditosVerbasCents)}</td>
          </tr>
          <tr>
            <td class="center">FGTS</td>
            <td class="right num">${formatNumberPje(data.creditosFgtsCents)}</td>
          </tr>
          ${
            data.creditosIndenizacoesCents > 0
              ? `<tr>
            <td class="center">INDENIZAÇÕES / MULTAS / DANOS</td>
            <td class="right num">${formatNumberPje(data.creditosIndenizacoesCents)}</td>
          </tr>`
              : ''
          }
          <tr class="subtotal-row">
            <td class="right">Bruto Devido ao Reclamante</td>
            <td class="right num">${formatNumberPje(data.brutoDevidoReclamanteCents)}</td>
          </tr>
          <tr>
            <td class="center">DEPÓSITO FGTS</td>
            <td class="right num">${formatNegativePje(data.descontoDepositoFgtsCents)}</td>
          </tr>
          <tr>
            <td class="center">DEDUÇÃO DE CONTRIBUIÇÃO SOCIAL</td>
            <td class="right num">${formatNegativePje(data.descontoInssReclamanteCents)}</td>
          </tr>
          <tr>
            <td class="center">IRPF DEVIDO PELO RECLAMANTE</td>
            <td class="right num">${formatNumberPje(data.descontoIrpfReclamanteCents)}</td>
          </tr>
          <tr class="subtotal-row">
            <td class="right">Total de Descontos</td>
            <td class="right num">${formatNegativePje(data.totalDescontosReclamanteCents)}</td>
          </tr>
          <tr class="total-row">
            <td class="right">Líquido Devido ao Reclamante</td>
            <td class="right num">${formatNumberPje(data.liquidoDevidoReclamanteCents)}</td>
          </tr>
        </tbody>
      </table>

      <!-- Direita: Débitos do Reclamado por Credor -->
      <table class="pje">
        <thead>
          <tr>
            <th>Descrição de Débitos do Reclamado por Credor</th>
            <th style="width: 26%;">Valor</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="center">LÍQUIDO DEVIDO AO RECLAMANTE</td>
            <td class="right num">${formatNumberPje(data.debitoLiquidoReclamanteCents)}</td>
          </tr>
          <tr>
            <td class="center">DEPÓSITO FGTS</td>
            <td class="right num">${formatNumberPje(data.debitoDepositoFgtsCents)}</td>
          </tr>
          <tr>
            <td class="center">CONTRIBUIÇÃO SOCIAL SOBRE SALÁRIOS DEVIDOS</td>
            <td class="right num">${formatNumberPje(data.debitoContribuicaoSocialTotalCents)}</td>
          </tr>
          <tr>
            <td class="center">HONORÁRIOS LÍQUIDOS PARA ADVOGADO DO RECLAMANTE</td>
            <td class="right num">${formatNumberPje(data.debitoHonorariosAdvogadoCents)}</td>
          </tr>
          <tr>
            <td class="center">IRRF SOBRE HONORÁRIOS</td>
            <td class="right num">${formatNumberPje(data.debitoIrrfHonorariosCents)}</td>
          </tr>
          <tr>
            <td class="center">IRPF DEVIDO PELO RECLAMANTE</td>
            <td class="right num">${formatNumberPje(data.debitoIrpfReclamanteCents)}</td>
          </tr>
          <tr class="subtotal-row">
            <td class="right">Subtotal</td>
            <td class="right num">${formatNumberPje(data.subtotalDebitosReclamadoCents)}</td>
          </tr>
          <tr>
            <td class="center">CUSTAS JUDICIAIS DEVIDAS PELO RECLAMADO (2%)</td>
            <td class="right num">${formatNumberPje(data.custasJudiciaisCents)}</td>
          </tr>
          <tr class="total-row">
            <td class="right">Total Devido pelo Reclamado</td>
            <td class="right num">${formatNumberPje(data.totalDevidoReclamadoCents)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="criterios-box">
      <div class="section-title">Critério de Cálculo e Fundamentação Legal</div>
      <ol class="criterios-list">
        ${data.criteriosLegais.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
      </ol>
    </div>

    <div class="footer-bar">
      <span>Cálculo liquidado no T&amp;S ADV BOX (Motor Determinístico CLT em centavos) em ${stampDate} às ${stampTime}.</span>
      <span>Pág. 1 de 2</span>
    </div>
  </div>

  <!-- ==================== PÁGINA 2: ANEXO ANALÍTICO AUDITÁVEL + SHA-256 ==================== -->
  <div class="page">
    <div class="header-top">
      <div>
        <div class="brand-title">Torres &amp; Silva • PJe-Calc</div>
        <div class="brand-sub">Anexo — Memória Analítica Auditável por Linha</div>
      </div>
      <div class="proc-meta">
        <table>
          <tr>
            <td class="lbl">Processo:</td>
            <td class="num">${escapeHtml(data.numeroProcesso)}</td>
          </tr>
          <tr>
            <td class="lbl">Liquidação:</td>
            <td class="num">${escapeHtml(data.dataLiquidacaoBr)}</td>
          </tr>
        </table>
      </div>
    </div>

    <div class="doc-title">MEMÓRIA ANALÍTICA DE CÁLCULO</div>

    <table class="pje">
      <thead>
        <tr>
          <th style="width: 4%;">#</th>
          <th style="width: 46%;">Verba / Fórmula / Fundamento Legal</th>
          <th style="width: 17%;">Comp. / Avos</th>
          <th style="width: 11%;">Base</th>
          <th style="width: 10%;">Abat.</th>
          <th style="width: 12%;">Subtotal</th>
        </tr>
      </thead>
      <tbody>
        ${memoriaRowsHtml}
      </tbody>
    </table>

    ${auditSectionHtml}

    <div class="footer-bar">
      <span>Reconciliação verificada: Δ Total Geral = R$ ${formatNumberPje(result.reconciliacao.diferencaResidualTotalGeralCents)} | Δ Líquido = R$ ${formatNumberPje(result.reconciliacao.diferencaResidualLiquidoCents)}</span>
      <span>Pág. 2 de 2</span>
    </div>
  </div>
</body>
</html>`;
}
