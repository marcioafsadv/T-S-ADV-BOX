import { z } from 'zod';
import {
  buildEmptyCivelFormState,
  type CivelFormState,
  type CivelIndexMode,
  type CivelInterestRegime,
  type CivelTitleType,
} from '../civel/schema';
import {
  calculateCivelExecution,
  formatCentsBRL,
  formatInterestRegimeLabel,
  formatIsoDateBr,
  type CivelCalculationResult,
} from '../civel/calculatorEngine';
import {
  renderAstToPlainText,
  type CalcTableRow,
  type PetitionDocBlock,
  type StructuredPetitionDocument,
} from './documentAst';
import type { ClientFolder, FolderFileItem, ProcessoAtivo } from '../types';

export const CUMPRIMENTO_HISTORY_STORAGE_KEY = 'ts_advbox_cumprimento_prazos_v1';

const AiBlockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('addressing'),
    text: z.string().min(1),
    spaceAfterPt: z.number().optional(),
  }),
  z.object({
    type: z.literal('meta_line'),
    text: z.string().min(1),
    bold: z.boolean().optional(),
    uppercase: z.boolean().optional(),
    spaceAfterPt: z.number().optional(),
  }),
  z.object({
    type: z.literal('action_title'),
    text: z.string().min(1),
  }),
  z.object({
    type: z.literal('section_heading'),
    text: z.string().min(1),
  }),
  z.object({
    type: z.literal('paragraph'),
    markdown: z.string().min(1),
    noFirstLineIndent: z.boolean().optional(),
    spaceAfterPt: z.number().optional(),
  }),
  z.object({
    type: z.literal('quote'),
    paragraphs: z.array(z.string().min(1)).min(1),
    italic: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('calc_table_placeholder'),
    title: z.string().optional(),
  }),
  z.object({
    type: z.literal('pedido_item'),
    markdown: z.string().min(1),
  }),
  z.object({
    type: z.literal('closing_line'),
    text: z.string().min(1),
    spaceBeforePt: z.number().optional(),
    spaceAfterPt: z.number().optional(),
  }),
  z.object({
    type: z.literal('signatures'),
    signers: z
      .array(
        z.object({
          name: z.string().min(1),
          oab: z.string().min(1),
        })
      )
      .min(1),
  }),
]);

export type CumprimentoAiBlock = z.infer<typeof AiBlockSchema>;

export const CumprimentoCalcPlanSchema = z.object({
  label: z.string().nullable().optional(),
  titleType: z
    .enum(['judicial', 'extrajudicial', 'contrato_honorarios'])
    .nullable()
    .optional(),
  baseAmount: z.number().nonnegative().nullable().optional(),
  correctionStartDate: z.string().nullable().optional(),
  interestStartDate: z.string().nullable().optional(),
  liquidationDate: z.string().nullable().optional(),
  indexMode: z.enum(['IPCA', 'IPCA-E', 'INPC', 'IGP-M', 'SELIC', 'manual']).nullable().optional(),
  monthlyFallbackRatePct: z.number().nonnegative().nullable().optional(),
  interestRatePct: z.number().nonnegative().nullable().optional(),
  interestRegime: z
    .enum(['taxa_legal_tema_1368', 'taxa_legal_transicao', 'simples', 'composta'])
    .nullable()
    .optional(),
  contractualPenaltyPct: z.number().nonnegative().nullable().optional(),
  penaltySubstitutesPrincipal: z.boolean().nullable().optional(),
  moratoryPenaltyPct: z.number().nonnegative().nullable().optional(),
  applyArt523Fine: z.boolean().nullable().optional(),
  applyArt523Fees: z.boolean().nullable().optional(),
  courtCosts: z.number().nonnegative().nullable().optional(),
  contractFeePct: z.number().nonnegative().nullable().optional(),
  succumbenceFeePct: z.number().nonnegative().nullable().optional(),
  payments: z
    .array(
      z.object({
        date: z.string(),
        amount: z.number().nonnegative(),
        description: z.string().optional().default('Pagamento parcial'),
      })
    )
    .optional()
    .default([]),
  assumptions: z.array(z.string()).optional().default([]),
});

export type CumprimentoCalcPlan = z.infer<typeof CumprimentoCalcPlanSchema>;

export const CumprimentoPrazoAiResponseSchema = z.object({
  responseMode: z.enum(['chat', 'petition']).optional().default('petition'),
  assistantReply: z.string().min(1),
  petitionTitle: z.string().nullable().optional().default(''),
  petitionType: z.string().nullable().optional().default('Manifestação Processual'),
  blocks: z.array(AiBlockSchema).optional().default([]),
  needsCalculation: z.boolean().optional().default(false),
  calculationPlan: CumprimentoCalcPlanSchema.nullable().optional(),
  citations: z
    .array(
      z.object({
        field: z.string(),
        fileName: z.string(),
        page: z.string().nullable().optional(),
        quote: z.string(),
        confidence: z.number().min(0).max(1).optional().default(0.85),
      })
    )
    .optional()
    .default([]),
  missingItems: z
    .array(
      z.object({
        label: z.string(),
        reason: z.string(),
      })
    )
    .optional()
    .default([]),
});

export type CumprimentoPrazoAiResponse = z.infer<typeof CumprimentoPrazoAiResponseSchema>;

export interface CumprimentoChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  model?: string;
  analyzedFiles?: string[];
  hadCalculation?: boolean;
  hadPetition?: boolean;
}

export interface CumprimentoElaboratedRecord {
  prazoId: string;
  processNumber: string;
  clientName: string;
  petitionTitle: string;
  petitionType: string;
  updatedAt: string;
  savedToDrive?: boolean;
  savedFolderUrl?: string;
  hasCalculation?: boolean;
  totalDueFormatted?: string;
  messages: CumprimentoChatMessage[];
  aiBlocks: CumprimentoAiBlock[];
  includeCalculation: boolean;
  calcState: CivelFormState;
  assumptions: string[];
}

export function normalizeProcessDigits(raw?: string | null): string {
  return String(raw || '').replace(/\D/g, '');
}

/**
 * Localiza automaticamente todos os arquivos do GED vinculados ao processo de um prazo.
 * Prioriza "Cópia Integral", "Sentença / Decisão", "Petição Inicial", "Planilha / Cálculo" e "Título Executivo".
 */
export function findProcessGedFiles(params: {
  folders: ClientFolder[];
  lawsuit?: ProcessoAtivo | null;
  processNumber?: string | null;
}): {
  folder: ClientFolder | null;
  files: FolderFileItem[];
} {
  const { folders, lawsuit, processNumber } = params;
  const targetDigits = normalizeProcessDigits(lawsuit?.process_number || processNumber);
  const targetLawsuitId = lawsuit?.id || '';

  const matchedFiles: FolderFileItem[] = [];
  let matchedFolder: ClientFolder | null = null;

  for (const folder of folders) {
    const items = Array.isArray(folder.files) ? folder.files : [];
    for (const file of items) {
      if (file.kind === 'pre_lawsuit_case') continue;

      const byLawsuitId = Boolean(targetLawsuitId && file.lawsuitId && file.lawsuitId === targetLawsuitId);
      const fileDigits = normalizeProcessDigits(file.lawsuitNumber || file.standardName || file.originalName);
      const byDigits = Boolean(targetDigits.length >= 12 && fileDigits.includes(targetDigits));

      if (byLawsuitId || byDigits) {
        matchedFiles.push(file);
        if (!matchedFolder) matchedFolder = folder;
      }
    }
  }

  // Fallback: localizar pasta do cliente mesmo se ainda não houver arquivos do processo
  if (!matchedFolder && (lawsuit?.client_name || lawsuit?.active_parties)) {
    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const targetName = norm((lawsuit.client_name || lawsuit.active_parties || '').split(',')[0] || '');
    if (targetName.length >= 3) {
      matchedFolder =
        folders.find((f) => {
          const fn = norm(f.client_name || '');
          return fn === targetName || fn.includes(targetName) || targetName.includes(fn);
        }) || null;
    }
  }

  const priorityScore = (file: FolderFileItem): number => {
    const hay = `${file.docTag || ''} ${file.standardName || ''} ${file.originalName || ''}`.toLowerCase();
    if (hay.includes('copia integral') || hay.includes('cópia integral')) return 100;
    if (hay.includes('senten') || hay.includes('decis') || hay.includes('acord') || hay.includes('despacho')) return 85;
    if (hay.includes('planilha') || hay.includes('calculo') || hay.includes('cálculo')) return 80;
    if (hay.includes('inicial') || hay.includes('titulo') || hay.includes('título') || hay.includes('contrato')) return 75;
    if (hay.includes('ata') || hay.includes('acordo')) return 70;
    return 50;
  };

  matchedFiles.sort((a, b) => priorityScore(b) - priorityScore(a));

  return { folder: matchedFolder, files: matchedFiles };
}

function isValidIsoDate(value?: string | null): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value.trim()));
}

export function buildCivelStateFromCalcPlan(
  plan: CumprimentoCalcPlan | null | undefined,
  fallback?: {
    processNumber?: string;
    defaultLabel?: string;
    todayIso?: string;
  }
): CivelFormState {
  const todayIso = fallback?.todayIso || new Date().toISOString().slice(0, 10);
  const base = buildEmptyCivelFormState(todayIso);

  if (!plan) {
    return {
      ...base,
      label:
        fallback?.defaultLabel ||
        (fallback?.processNumber
          ? `Débito Atualizado — Processo ${fallback.processNumber}`
          : 'Débito Processual Atualizado'),
      indexMode: 'IPCA-E',
      interestRatePct: 1.0,
      contractFeePct: 0,
    };
  }

  const validIndexModes: CivelIndexMode[] = ['IPCA', 'IPCA-E', 'INPC', 'IGP-M', 'SELIC', 'manual'];
  const validTitleTypes: CivelTitleType[] = ['judicial', 'extrajudicial', 'contrato_honorarios'];
  const validRegimes: CivelInterestRegime[] = [
    'taxa_legal_tema_1368',
    'taxa_legal_transicao',
    'simples',
    'composta',
  ];

  const indexMode: CivelIndexMode =
    plan.indexMode && validIndexModes.includes(plan.indexMode) ? plan.indexMode : 'IPCA';
  const titleType: CivelTitleType =
    plan.titleType && validTitleTypes.includes(plan.titleType) ? plan.titleType : 'extrajudicial';
  const interestRegime: CivelInterestRegime =
    plan.interestRegime && validRegimes.includes(plan.interestRegime)
      ? plan.interestRegime
      : 'taxa_legal_tema_1368';

  const startCorr = isValidIsoDate(plan.correctionStartDate)
    ? plan.correctionStartDate.trim()
    : '';
  const startInt = isValidIsoDate(plan.interestStartDate)
    ? plan.interestStartDate.trim()
    : startCorr;
  const liqDate = isValidIsoDate(plan.liquidationDate)
    ? plan.liquidationDate.trim()
    : todayIso;

  return {
    ...base,
    label:
      plan.label?.trim() ||
      fallback?.defaultLabel ||
      (fallback?.processNumber
        ? `Débito Atualizado — Processo ${fallback.processNumber}`
        : 'Débito Processual Atualizado'),
    titleType,
    baseAmount: typeof plan.baseAmount === 'number' && plan.baseAmount > 0 ? plan.baseAmount : 0,
    contractualPenaltyPct:
      typeof plan.contractualPenaltyPct === 'number' && plan.contractualPenaltyPct >= 0
        ? plan.contractualPenaltyPct
        : 0,
    penaltyBaseMode: 'valor_base_causa',
    penaltySubstitutesPrincipal: Boolean(plan.penaltySubstitutesPrincipal),
    moratoryPenaltyPct:
      typeof plan.moratoryPenaltyPct === 'number' && plan.moratoryPenaltyPct >= 0
        ? plan.moratoryPenaltyPct
        : 0,
    correctionStartDate: startCorr,
    interestStartDate: startInt,
    liquidationDate: liqDate,
    indexMode,
    monthlyFallbackRatePct:
      typeof plan.monthlyFallbackRatePct === 'number' && plan.monthlyFallbackRatePct >= 0
        ? plan.monthlyFallbackRatePct
        : 0,
    interestRatePct:
      typeof plan.interestRatePct === 'number' && plan.interestRatePct >= 0
        ? plan.interestRatePct
        : indexMode === 'SELIC'
          ? 0
          : 1.0,
    capitalization: interestRegime === 'composta' ? 'composta' : 'simples',
    interestRegime,
    payments: Array.isArray(plan.payments)
      ? plan.payments
          .filter((p) => isValidIsoDate(p.date) && p.amount > 0)
          .map((p, idx) => ({
            id: `pay-ai-${idx}-${Date.now()}`,
            date: p.date.trim(),
            amount: p.amount,
            description: p.description?.trim() || 'Pagamento / bloqueio parcial',
            origin: 'ia' as const,
          }))
      : [],
    applyArt523Fine: Boolean(plan.applyArt523Fine),
    applyArt523Fees: Boolean(plan.applyArt523Fees),
    courtCosts: typeof plan.courtCosts === 'number' && plan.courtCosts > 0 ? plan.courtCosts : 0,
    contractFeePct:
      typeof plan.contractFeePct === 'number' && plan.contractFeePct >= 0
        ? plan.contractFeePct
        : 0,
    succumbenceFeePct:
      typeof plan.succumbenceFeePct === 'number' && plan.succumbenceFeePct >= 0
        ? plan.succumbenceFeePct
        : 0,
  };
}

function formatDatePtBrLong(dateIso?: string): string {
  const MONTHS = [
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
  const dt = dateIso ? new Date(`${dateIso}T12:00:00`) : new Date();
  if (Number.isNaN(dt.getTime())) {
    const now = new Date();
    return `${now.getDate()} de ${MONTHS[now.getMonth()]} de ${now.getFullYear()}`;
  }
  return `${dt.getDate()} de ${MONTHS[dt.getMonth()]} de ${dt.getFullYear()}`;
}

export function buildCalcTableBlock(params: {
  title?: string;
  calcState: CivelFormState;
  calcResult: CivelCalculationResult;
  auditHash?: string | null;
}): Extract<PetitionDocBlock, { type: 'calc_table' }> {
  const { title, calcState, calcResult, auditHash } = params;
  const rows: CalcTableRow[] = calcResult.lines.map((line) => ({
    rubrica: line.label,
    formula: line.formula,
    marco: line.referenceDate,
    base: formatCentsBRL(line.baseCents),
    abatimento: line.deductionCents > 0 ? `-${formatCentsBRL(line.deductionCents)}` : '—',
    subtotal: `${line.subtotalCents < 0 ? '-' : ''}${formatCentsBRL(Math.abs(line.subtotalCents))}`,
    isDeduction: line.category === 'abatimento' || line.subtotalCents < 0,
  }));

  const subtitleLines: string[] = [
    `Índice de Atualização: **${calcState.indexMode}** | Juros Moratórios: **${formatInterestRegimeLabel(calcState)}**`,
  ];
  if (calcState.correctionStartDate) {
    subtitleLines.push(
      `Marco Inicial: **${formatIsoDateBr(calcState.correctionStartDate)}** | Data-base da Liquidação: **${formatIsoDateBr(calcState.liquidationDate)}**`
    );
  } else {
    subtitleLines.push(`Data-base da Liquidação: **${formatIsoDateBr(calcState.liquidationDate)}**`);
  }

  return {
    type: 'calc_table',
    title: title?.trim() || 'DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO',
    subtitleLines,
    rows,
    totalLabel: 'TOTAL DEVIDO ATUALIZADO',
    totalValue: formatCentsBRL(calcResult.totalDueCents),
    auditFooter: auditHash
      ? `Motor Determinístico Torres & Silva (centavos inteiros) • SHA-256: ${auditHash.slice(0, 16).toUpperCase()}`
      : 'Motor Determinístico Torres & Silva (aritmética exata em centavos inteiros)',
  };
}

/**
 * Monta o documento AST oficial da Torres & Silva a partir dos blocos da IA,
 * injetando o Demonstrativo Determinístico de Cálculo (quando habilitado) e
 * garantindo fechamento + assinaturas dos sócios.
 */
export function buildCumprimentoPetitionDocument(params: {
  petitionTitle: string;
  aiBlocks: CumprimentoAiBlock[];
  includeCalculation: boolean;
  calcState: CivelFormState;
  bcbRates?: Record<string, number>;
  taxaLegalRates?: Record<string, number>;
  auditHash?: string | null;
  cityLabel?: string;
}): {
  doc: StructuredPetitionDocument;
  calcResult: CivelCalculationResult | null;
} {
  const {
    petitionTitle,
    aiBlocks,
    includeCalculation,
    calcState,
    bcbRates = {},
    taxaLegalRates = {},
    auditHash,
    cityLabel = 'Itu/SP',
  } = params;

  const hasValidCalc = includeCalculation && calcState.baseAmount > 0;
  const calcResult = hasValidCalc
    ? calculateCivelExecution(calcState, bcbRates, taxaLegalRates)
    : null;
  const totalFormatted = calcResult ? formatCentsBRL(calcResult.totalDueCents) : '';

  const replaceTokens = (txt: string): string => {
    if (!totalFormatted) return txt;
    return txt.replace(/\{\{\s*TOTAL_ATUALIZADO\s*\}\}/gi, totalFormatted);
  };

  const outBlocks: PetitionDocBlock[] = [];
  let insertedCalcTable = false;

  for (const blk of aiBlocks) {
    if (blk.type === 'calc_table_placeholder') {
      if (calcResult) {
        outBlocks.push(
          buildCalcTableBlock({
            title: blk.title,
            calcState,
            calcResult,
            auditHash,
          })
        );
        insertedCalcTable = true;
      }
      continue;
    }

    if (blk.type === 'paragraph') {
      outBlocks.push({ ...blk, markdown: replaceTokens(blk.markdown) });
    } else if (blk.type === 'pedido_item') {
      outBlocks.push({ ...blk, markdown: replaceTokens(blk.markdown) });
    } else if (blk.type === 'quote') {
      outBlocks.push({ ...blk, paragraphs: blk.paragraphs.map(replaceTokens) });
    } else if (blk.type === 'meta_line') {
      outBlocks.push({ ...blk, text: replaceTokens(blk.text) });
    } else {
      outBlocks.push(blk);
    }
  }

  // Se o cálculo está ativo mas a IA não emitiu placeholder explícito, insere antes de "DOS PEDIDOS" ou antes do fechamento
  if (calcResult && !insertedCalcTable) {
    const calcBlock = buildCalcTableBlock({
      calcState,
      calcResult,
      auditHash,
    });
    const pedidosIdx = outBlocks.findIndex(
      (b) =>
        b.type === 'section_heading' &&
        /PEDIDO|REQUERIMENTO/i.test(b.text)
    );
    const closingIdx = outBlocks.findIndex(
      (b) => b.type === 'closing_line' || b.type === 'signatures'
    );
    const insertAt = pedidosIdx >= 0 ? pedidosIdx : closingIdx >= 0 ? closingIdx : outBlocks.length;
    outBlocks.splice(insertAt, 0, calcBlock);
  }

  // Garante fechamento e assinaturas padrão Torres & Silva se a IA omitiu
  const hasClosing = outBlocks.some((b) => b.type === 'closing_line');
  const hasSignatures = outBlocks.some((b) => b.type === 'signatures');

  if (!hasClosing) {
    outBlocks.push(
      { type: 'closing_line', text: 'Termos em que,', spaceBeforePt: 18, spaceAfterPt: 4 },
      { type: 'closing_line', text: 'Pede e espera deferimento.', spaceAfterPt: 12 },
      {
        type: 'closing_line',
        text: `${cityLabel}, ${formatDatePtBrLong(calcState.liquidationDate)}.`,
        spaceAfterPt: 20,
      }
    );
  }

  if (!hasSignatures) {
    outBlocks.push({
      type: 'signatures',
      signers: [
        { name: 'ANTONIO WASHINGTON DE SOUZA TORRES', oab: 'OAB/SP nº 432.030' },
        { name: 'MÁRCIO AUGUSTO FERREIRA DA SILVA', oab: 'OAB/SP nº 385.787' },
      ],
    });
  }

  const plainText = renderAstToPlainText(outBlocks);
  const pendingPlaceholders = Array.from(
    new Set(plainText.match(/\[PREENCHER:[^\]]+\]/g) || [])
  );

  return {
    doc: {
      title: petitionTitle || 'Petição de Cumprimento de Prazo',
      blocks: outBlocks,
      plainText,
      pendingPlaceholders,
    },
    calcResult,
  };
}
