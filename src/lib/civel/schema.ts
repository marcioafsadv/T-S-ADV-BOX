import { z } from 'zod';

export type CivelTitleType = 'judicial' | 'extrajudicial' | 'contrato_honorarios';
export type CivelIndexMode = 'IPCA' | 'IPCA-E' | 'INPC' | 'IGP-M' | 'SELIC' | 'manual';
export type CivelCapitalization = 'simples' | 'composta';
export type CivelInterestRegime =
  | 'taxa_legal_tema_1368'
  | 'taxa_legal_transicao'
  | 'simples'
  | 'composta';
export type CivelPenaltyBaseMode =
  | 'valor_base_causa'
  | 'principal_corrigido'
  | 'subtotal_com_juros';
export type CivelFieldOrigin = 'ia' | 'manual' | 'revisar';

export interface CivelSubItem {
  id: string;
  label: string;
  amount: number;
}

export interface CivelPartialPayment {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  description: string;
  origin?: CivelFieldOrigin;
}

export interface CivelFormState {
  // Seção A — Título e Base
  label: string;
  titleType: CivelTitleType;
  baseAmount: number;
  subItems: CivelSubItem[];

  // Seção B — Multas e Cláusula Penal
  contractualPenaltyPct: number;
  penaltyBaseMode: CivelPenaltyBaseMode;
  /** Quando true (ex.: execução exclusiva de multa contratual de 15% sobre valor da causa), a multa compõe o principal exequendo. */
  penaltySubstitutesPrincipal: boolean;
  penaltyCapLegal: number | null; // Teto máximo em R$ (art. 412 CC), opcional
  moratoryPenaltyPct: number;
  dailyFineAmount: number;
  dailyFineDays: number;

  // Seção C — Atualização e Marcos Temporais
  correctionStartDate: string; // YYYY-MM-DD
  interestStartDate: string; // YYYY-MM-DD
  liquidationDate: string; // YYYY-MM-DD
  indexMode: CivelIndexMode;
  monthlyFallbackRatePct: number;
  interestRatePct: number;
  capitalization: CivelCapitalization;
  /** Regime de juros moratórios (compatível com Dr.Calc): Taxa Legal Art. 406/Lei 14.905/24 + STJ Tema 1368 (SELIC − IPCA), Transição 30/08/2024 ou fixos simples/compostos */
  interestRegime?: CivelInterestRegime;

  // Seção D — Abatimentos e Pagamentos
  payments: CivelPartialPayment[];

  // Seção E — Execução e Repasse
  applyArt523Fine: boolean; // 10%
  applyArt523Fees: boolean; // 10%
  courtCosts: number;
  contractFeePct: number;
  succumbenceFeePct: number;
}

export function buildEmptyCivelFormState(todayIso?: string): CivelFormState {
  const now = todayIso || new Date().toISOString().slice(0, 10);
  return {
    label: '',
    titleType: 'judicial',
    baseAmount: 0,
    subItems: [],

    contractualPenaltyPct: 0,
    penaltyBaseMode: 'valor_base_causa',
    penaltySubstitutesPrincipal: false,
    penaltyCapLegal: null,
    moratoryPenaltyPct: 0,
    dailyFineAmount: 0,
    dailyFineDays: 0,

    correctionStartDate: '',
    interestStartDate: '',
    liquidationDate: now,
    indexMode: 'manual',
    monthlyFallbackRatePct: 0,
    interestRatePct: 1.0,
    capitalization: 'simples',
    interestRegime: 'simples',

    payments: [],

    applyArt523Fine: false,
    applyArt523Fees: false,
    courtCosts: 0,
    contractFeePct: 30,
    succumbenceFeePct: 0,
  };
}

// ============================================================================
// ZOD SCHEMA ESTRITO DO PLANO DE CÁLCULO DO COPILOTO GEMINI
// ============================================================================

const CitationMetaSchema = z.object({
  sourceQuote: z.string().nullable().optional(),
  fileName: z.string().nullable().optional(),
  page: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).default(0.5),
});

export const CivelCopilotPartialPaymentSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.number().nonnegative(),
  description: z.string().min(1),
  sourceQuote: z.string().nullable().optional(),
  fileName: z.string().nullable().optional(),
});

export const CivelCopilotAmbiguousFieldSchema = z.object({
  fieldPath: z.string().min(1),
  label: z.string().min(1),
  reason: z.string().min(1),
  candidates: z.array(z.string()).optional(),
  severity: z.enum(['conflict', 'missing', 'warning']).default('warning'),
});

export const CivelCopilotPlanSchema = z.object({
  assistantReply: z.string().min(1),
  detectedBasis: CitationMetaSchema.extend({
    titleType: z.enum(['judicial', 'extrajudicial', 'contrato_honorarios']).nullable().optional(),
    label: z.string().nullable().optional(),
    baseAmount: z.number().nonnegative().nullable().optional(),
    basisDescription: z.string().nullable().optional(),
  })
    .nullable()
    .optional(),
  contractualPenalties: CitationMetaSchema.extend({
    contractualPenaltyPct: z.number().min(0).max(200).nullable().optional(),
    penaltyBaseMode: z
      .enum(['valor_base_causa', 'principal_corrigido', 'subtotal_com_juros'])
      .nullable()
      .optional(),
    penaltySubstitutesPrincipal: z.boolean().nullable().optional(),
    penaltyCapLegal: z.number().nonnegative().nullable().optional(),
    moratoryPenaltyPct: z.number().min(0).max(100).nullable().optional(),
    dailyFineAmount: z.number().nonnegative().nullable().optional(),
    dailyFineDays: z.number().int().min(0).nullable().optional(),
  })
    .nullable()
    .optional(),
  dates: CitationMetaSchema.extend({
    correctionStartDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    interestStartDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    liquidationDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    eventDescription: z.string().nullable().optional(),
  })
    .nullable()
    .optional(),
  indexAndInterest: CitationMetaSchema.extend({
    indexMode: z.enum(['IPCA', 'IPCA-E', 'INPC', 'IGP-M', 'SELIC', 'manual']).nullable().optional(),
    monthlyFallbackRatePct: z.number().min(0).max(50).nullable().optional(),
    interestRatePct: z.number().min(0).max(50).nullable().optional(),
    capitalization: z.enum(['simples', 'composta']).nullable().optional(),
    interestRegime: z
      .enum(['taxa_legal_tema_1368', 'taxa_legal_transicao', 'simples', 'composta'])
      .nullable()
      .optional(),
  })
    .nullable()
    .optional(),
  executionRules: CitationMetaSchema.extend({
    applyArt523Fine: z.boolean().nullable().optional(),
    applyArt523Fees: z.boolean().nullable().optional(),
    courtCosts: z.number().nonnegative().nullable().optional(),
    contractFeePct: z.number().min(0).max(100).nullable().optional(),
    succumbenceFeePct: z.number().min(0).max(100).nullable().optional(),
    partialPayments: z.array(CivelCopilotPartialPaymentSchema).optional(),
  })
    .nullable()
    .optional(),
  ambiguousFields: z.array(CivelCopilotAmbiguousFieldSchema).default([]),
  assumptions: z.array(z.string()).default([]),
});

export type CivelCopilotPlan = z.infer<typeof CivelCopilotPlanSchema>;
export type CivelAmbiguousField = z.infer<typeof CivelCopilotAmbiguousFieldSchema>;

export interface ApplyCopilotPlanResult {
  applied: boolean;
  blockedByConflict: boolean;
  conflicts: CivelAmbiguousField[];
  nextState: CivelFormState;
  nextOrigins: Record<string, CivelFieldOrigin>;
  changedFields: string[];
}

/**
 * Aplica um plano do Copiloto Cível ao estado estruturado com trava anti-conflito:
 * Se houver qualquer conflito (`severity === 'conflict'`) entre anexos, BLOQUEIA a aplicação
 * automática até confirmação explícita do advogado (`forceApplyAfterReview: true`).
 */
export function applyCopilotPlanToCivelState(
  currentState: CivelFormState,
  currentOrigins: Record<string, CivelFieldOrigin>,
  plan: CivelCopilotPlan,
  options: { forceApplyAfterReview?: boolean } = {}
): ApplyCopilotPlanResult {
  const conflicts = (plan.ambiguousFields || []).filter((f) => f.severity === 'conflict');
  if (conflicts.length > 0 && !options.forceApplyAfterReview) {
    return {
      applied: false,
      blockedByConflict: true,
      conflicts,
      nextState: currentState,
      nextOrigins: currentOrigins,
      changedFields: [],
    };
  }

  const nextState: CivelFormState = {
    ...currentState,
    subItems: [...currentState.subItems],
    payments: [...currentState.payments],
  };
  const nextOrigins: Record<string, CivelFieldOrigin> = { ...currentOrigins };
  const changedFields: string[] = [];

  const ambiguousPaths = new Set((plan.ambiguousFields || []).map((a) => a.fieldPath));

  const mark = (fieldPath: string, confidence: number) => {
    changedFields.push(fieldPath);
    nextOrigins[fieldPath] =
      ambiguousPaths.has(fieldPath) || confidence < 0.75 ? 'revisar' : 'ia';
  };

  if (plan.detectedBasis) {
    const c = plan.detectedBasis.confidence ?? 0.8;
    if (plan.detectedBasis.titleType) {
      nextState.titleType = plan.detectedBasis.titleType;
      mark('titleType', c);
    }
    if (plan.detectedBasis.label) {
      nextState.label = plan.detectedBasis.label;
      mark('label', c);
    }
    if (typeof plan.detectedBasis.baseAmount === 'number' && plan.detectedBasis.baseAmount > 0) {
      nextState.baseAmount = plan.detectedBasis.baseAmount;
      mark('baseAmount', c);
    }
  }

  if (plan.contractualPenalties) {
    const c = plan.contractualPenalties.confidence ?? 0.8;
    if (typeof plan.contractualPenalties.contractualPenaltyPct === 'number') {
      nextState.contractualPenaltyPct = plan.contractualPenalties.contractualPenaltyPct;
      mark('contractualPenaltyPct', c);
    }
    if (plan.contractualPenalties.penaltyBaseMode) {
      nextState.penaltyBaseMode = plan.contractualPenalties.penaltyBaseMode;
      mark('penaltyBaseMode', c);
    }
    if (typeof plan.contractualPenalties.penaltySubstitutesPrincipal === 'boolean') {
      nextState.penaltySubstitutesPrincipal =
        plan.contractualPenalties.penaltySubstitutesPrincipal;
      mark('penaltySubstitutesPrincipal', c);
    }
    if (typeof plan.contractualPenalties.penaltyCapLegal === 'number') {
      nextState.penaltyCapLegal = plan.contractualPenalties.penaltyCapLegal;
      mark('penaltyCapLegal', c);
    }
    if (typeof plan.contractualPenalties.moratoryPenaltyPct === 'number') {
      nextState.moratoryPenaltyPct = plan.contractualPenalties.moratoryPenaltyPct;
      mark('moratoryPenaltyPct', c);
    }
    if (typeof plan.contractualPenalties.dailyFineAmount === 'number') {
      nextState.dailyFineAmount = plan.contractualPenalties.dailyFineAmount;
      mark('dailyFineAmount', c);
    }
    if (typeof plan.contractualPenalties.dailyFineDays === 'number') {
      nextState.dailyFineDays = plan.contractualPenalties.dailyFineDays;
      mark('dailyFineDays', c);
    }
  }

  if (plan.dates) {
    const c = plan.dates.confidence ?? 0.8;
    if (plan.dates.correctionStartDate) {
      nextState.correctionStartDate = plan.dates.correctionStartDate;
      mark('correctionStartDate', c);
    }
    if (plan.dates.interestStartDate) {
      nextState.interestStartDate = plan.dates.interestStartDate;
      mark('interestStartDate', c);
    } else if (plan.dates.correctionStartDate && !nextState.interestStartDate) {
      nextState.interestStartDate = plan.dates.correctionStartDate;
      mark('interestStartDate', c);
    }
    if (plan.dates.liquidationDate) {
      nextState.liquidationDate = plan.dates.liquidationDate;
      mark('liquidationDate', c);
    }
  }

  if (plan.indexAndInterest) {
    const c = plan.indexAndInterest.confidence ?? 0.8;
    if (plan.indexAndInterest.indexMode) {
      nextState.indexMode = plan.indexAndInterest.indexMode;
      mark('indexMode', c);
    }
    if (typeof plan.indexAndInterest.monthlyFallbackRatePct === 'number') {
      nextState.monthlyFallbackRatePct = plan.indexAndInterest.monthlyFallbackRatePct;
      mark('monthlyFallbackRatePct', c);
    }
    if (typeof plan.indexAndInterest.interestRatePct === 'number') {
      nextState.interestRatePct = plan.indexAndInterest.interestRatePct;
      mark('interestRatePct', c);
    }
    if (plan.indexAndInterest.capitalization) {
      nextState.capitalization = plan.indexAndInterest.capitalization;
      if (!plan.indexAndInterest.interestRegime) {
        nextState.interestRegime = plan.indexAndInterest.capitalization;
      }
      mark('capitalization', c);
    }
    if (plan.indexAndInterest.interestRegime) {
      nextState.interestRegime = plan.indexAndInterest.interestRegime;
      if (
        plan.indexAndInterest.interestRegime === 'simples' ||
        plan.indexAndInterest.interestRegime === 'composta'
      ) {
        nextState.capitalization = plan.indexAndInterest.interestRegime;
      } else {
        nextState.capitalization = 'simples';
      }
      mark('interestRegime', c);
    }
  }

  if (plan.executionRules) {
    const c = plan.executionRules.confidence ?? 0.8;
    if (typeof plan.executionRules.applyArt523Fine === 'boolean') {
      nextState.applyArt523Fine = plan.executionRules.applyArt523Fine;
      mark('applyArt523Fine', c);
    }
    if (typeof plan.executionRules.applyArt523Fees === 'boolean') {
      nextState.applyArt523Fees = plan.executionRules.applyArt523Fees;
      mark('applyArt523Fees', c);
    }
    if (typeof plan.executionRules.courtCosts === 'number') {
      nextState.courtCosts = plan.executionRules.courtCosts;
      mark('courtCosts', c);
    }
    if (typeof plan.executionRules.contractFeePct === 'number') {
      nextState.contractFeePct = plan.executionRules.contractFeePct;
      mark('contractFeePct', c);
    }
    if (typeof plan.executionRules.succumbenceFeePct === 'number') {
      nextState.succumbenceFeePct = plan.executionRules.succumbenceFeePct;
      mark('succumbenceFeePct', c);
    }
    if (
      Array.isArray(plan.executionRules.partialPayments) &&
      plan.executionRules.partialPayments.length > 0
    ) {
      const existingKeys = new Set(
        nextState.payments.map((p) => `${p.date}|${Math.round(p.amount * 100)}`)
      );
      plan.executionRules.partialPayments.forEach((pp, idx) => {
        const key = `${pp.date}|${Math.round(pp.amount * 100)}`;
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          nextState.payments.push({
            id: `pay-ai-${Date.now()}-${idx}`,
            date: pp.date,
            amount: pp.amount,
            description: pp.description,
            origin: c < 0.75 ? 'revisar' : 'ia',
          });
        }
      });
      mark('payments', c);
    }
  }

  for (const amb of plan.ambiguousFields || []) {
    nextOrigins[amb.fieldPath] = 'revisar';
  }

  return {
    applied: true,
    blockedByConflict: false,
    conflicts,
    nextState,
    nextOrigins,
    changedFields,
  };
}
