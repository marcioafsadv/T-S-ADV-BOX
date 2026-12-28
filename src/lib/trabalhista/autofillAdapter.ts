import {
  CRITICAL_FIELD_PATHS,
  FIELD_FRIENDLY_LABELS,
  TrabalhistaPdfAutofillPayloadSchema,
  type AiFieldMeta,
  type CompetenciaDiferenca,
  type ExtractionAuditLog,
  type TrabalhistaFormValues,
  type TrabalhistaPdfAutofillPayload,
} from './schema';

export type AiFieldReviewStatus =
  | 'ai_applied'
  | 'needs_review'
  | 'accepted'
  | 'manual_override';

export interface AiAppliedFieldState {
  fieldPath: string;
  label: string;
  status: AiFieldReviewStatus;
  confidence: number;
  source_quote: string | null;
  needs_review: boolean;
  conflict: boolean;
  conflict_note: string | null;
  isCritical: boolean;
  aiValue: unknown;
}

export interface AutofillApplyResult {
  valid: boolean;
  validationErrors: string[];
  nextForm: TrabalhistaFormValues;
  fieldStates: Record<string, AiAppliedFieldState>;
  appliedPaths: string[];
  missingPaths: string[];
  conflictPaths: string[];
  pendingCriticalPaths: string[];
  resumoDocumento: string | null;
  conflitosDetectados: string[];
}

function cloneForm(form: TrabalhistaFormValues): TrabalhistaFormValues {
  return {
    contratoRescisao: { ...form.contratoRescisao },
    jornadaAdicionais: { ...form.jornadaAdicionais },
    diferencasAbatimentos: {
      itens: form.diferencasAbatimentos.itens.map((it) => ({ ...it })),
    },
    indenizacoesMultas: { ...form.indenizacoesMultas },
    liquidacaoHonorarios: { ...form.liquidacaoHonorarios },
  };
}

/**
 * Aplica o payload JSON validado da extração PDF em TODOS os 5 leques de uma vez.
 * - Valida estritamente via Zod.
 * - Nunca inventa valores ausentes: se `value === null/undefined`, preserva o valor anterior e lista em `missingPaths`.
 * - Marca `needs_review` automaticamente para confiança < 0.75 ou quando há `conflict: true`.
 */
export function applyPdfAutofillToSections(
  currentForm: TrabalhistaFormValues,
  rawPayload: unknown
): AutofillApplyResult {
  const parsed = TrabalhistaPdfAutofillPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return {
      valid: false,
      validationErrors: parsed.error.issues.map(
        (iss) => `${iss.path.join('.') || 'root'}: ${iss.message}`
      ),
      nextForm: currentForm,
      fieldStates: {},
      appliedPaths: [],
      missingPaths: [],
      conflictPaths: [],
      pendingCriticalPaths: [],
      resumoDocumento: null,
      conflitosDetectados: [],
    };
  }

  const payload: TrabalhistaPdfAutofillPayload = parsed.data;
  const nextForm = cloneForm(currentForm);
  const fieldStates: Record<string, AiAppliedFieldState> = {};
  const appliedPaths: string[] = [];
  const missingPaths: string[] = [];
  const conflictPaths: string[] = [];

  const processField = <T,>(
    section: keyof TrabalhistaFormValues,
    key: string,
    meta: AiFieldMeta<T> | undefined,
    assign: (val: T) => void
  ) => {
    const fieldPath = `${section}.${key}`;
    if (!meta) return;

    const isCritical = CRITICAL_FIELD_PATHS.has(fieldPath);
    const label = FIELD_FRIENDLY_LABELS[fieldPath] || fieldPath;

    // Nunca inventar valor ausente: null/undefined fica intacto e sinalizado como ausente
    if (meta.value === null || meta.value === undefined) {
      missingPaths.push(fieldPath);
      if (meta.conflict || meta.needs_review) {
        fieldStates[fieldPath] = {
          fieldPath,
          label,
          status: 'needs_review',
          confidence: meta.confidence ?? 0,
          source_quote: meta.source_quote ?? null,
          needs_review: true,
          conflict: Boolean(meta.conflict),
          conflict_note: meta.conflict_note ?? null,
          isCritical,
          aiValue: null,
        };
        if (meta.conflict) conflictPaths.push(fieldPath);
      }
      return;
    }

    assign(meta.value);
    appliedPaths.push(fieldPath);

    const lowConfidence = (meta.confidence ?? 0) < 0.75;
    const hasConflict = Boolean(meta.conflict);
    const needsReview = Boolean(meta.needs_review) || lowConfidence || hasConflict;

    if (hasConflict) conflictPaths.push(fieldPath);

    fieldStates[fieldPath] = {
      fieldPath,
      label,
      status: needsReview ? 'needs_review' : 'ai_applied',
      confidence: meta.confidence ?? 0,
      source_quote: meta.source_quote ?? null,
      needs_review: needsReview,
      conflict: hasConflict,
      conflict_note: meta.conflict_note ?? null,
      isCritical,
      aiValue: meta.value,
    };
  };

  // Leque (a): Contrato e Rescisão
  const a = payload.contratoRescisao;
  if (a) {
    processField('contratoRescisao', 'identificacao', a.identificacao, (v) => {
      nextForm.contratoRescisao.identificacao = v;
    });
    processField('contratoRescisao', 'dataAdmissao', a.dataAdmissao, (v) => {
      nextForm.contratoRescisao.dataAdmissao = v;
    });
    processField('contratoRescisao', 'dataDemissao', a.dataDemissao, (v) => {
      nextForm.contratoRescisao.dataDemissao = v;
    });
    processField('contratoRescisao', 'motivoDesligamento', a.motivoDesligamento, (v) => {
      nextForm.contratoRescisao.motivoDesligamento = v;
    });
    processField('contratoRescisao', 'salarioBase', a.salarioBase, (v) => {
      nextForm.contratoRescisao.salarioBase = v;
    });
    processField('contratoRescisao', 'avisoPrevioIndenizado', a.avisoPrevioIndenizado, (v) => {
      nextForm.contratoRescisao.avisoPrevioIndenizado = v;
    });
    processField('contratoRescisao', 'projetarAvisoPrevio', a.projetarAvisoPrevio, (v) => {
      nextForm.contratoRescisao.projetarAvisoPrevio = v;
    });
    processField('contratoRescisao', 'feriasVencidasPeriodos', a.feriasVencidasPeriodos, (v) => {
      nextForm.contratoRescisao.feriasVencidasPeriodos = v;
    });
    processField('contratoRescisao', 'saldoFgtsInformado', a.saldoFgtsInformado, (v) => {
      nextForm.contratoRescisao.saldoFgtsInformado = v;
    });
  }

  // Leque (b): Jornada e Adicionais
  const b = payload.jornadaAdicionais;
  if (b) {
    processField('jornadaAdicionais', 'mesesApuracao', b.mesesApuracao, (v) => {
      nextForm.jornadaAdicionais.mesesApuracao = v;
    });
    processField('jornadaAdicionais', 'divisorMensal', b.divisorMensal, (v) => {
      nextForm.jornadaAdicionais.divisorMensal = v;
    });
    processField('jornadaAdicionais', 'horasExtras50Mensais', b.horasExtras50Mensais, (v) => {
      nextForm.jornadaAdicionais.horasExtras50Mensais = v;
      if (v > 0) nextForm.jornadaAdicionais.incluirVerbasMerito = true;
    });
    processField('jornadaAdicionais', 'horasExtras100Mensais', b.horasExtras100Mensais, (v) => {
      nextForm.jornadaAdicionais.horasExtras100Mensais = v;
      if (v > 0) nextForm.jornadaAdicionais.incluirVerbasMerito = true;
    });
    processField(
      'jornadaAdicionais',
      'adicionalNoturnoHorasMensais',
      b.adicionalNoturnoHorasMensais,
      (v) => {
        nextForm.jornadaAdicionais.adicionalNoturnoHorasMensais = v;
        if (v > 0) nextForm.jornadaAdicionais.incluirVerbasMerito = true;
      }
    );
    processField(
      'jornadaAdicionais',
      'adicionalNoturnoPercentual',
      b.adicionalNoturnoPercentual,
      (v) => {
        nextForm.jornadaAdicionais.adicionalNoturnoPercentual = v;
      }
    );
    processField(
      'jornadaAdicionais',
      'aplicarHoraNoturnaReduzida',
      b.aplicarHoraNoturnaReduzida,
      (v) => {
        nextForm.jornadaAdicionais.aplicarHoraNoturnaReduzida = v;
      }
    );
    processField('jornadaAdicionais', 'incluirReflexosDsr', b.incluirReflexosDsr, (v) => {
      nextForm.jornadaAdicionais.incluirReflexosDsr = v;
    });
    processField('jornadaAdicionais', 'adicionalRisco', b.adicionalRisco, (v) => {
      nextForm.jornadaAdicionais.adicionalRisco = v;
      if (v !== 'nenhum') nextForm.jornadaAdicionais.incluirVerbasMerito = true;
    });
    processField('jornadaAdicionais', 'acumuloDesvioAtivo', b.acumuloDesvioAtivo, (v) => {
      nextForm.jornadaAdicionais.acumuloDesvioAtivo = v;
      if (v) nextForm.jornadaAdicionais.incluirVerbasMerito = true;
    });
    processField(
      'jornadaAdicionais',
      'acumuloDesvioPercentual',
      b.acumuloDesvioPercentual,
      (v) => {
        nextForm.jornadaAdicionais.acumuloDesvioPercentual = v;
      }
    );
    processField('jornadaAdicionais', 'acumuloDesvioMeses', b.acumuloDesvioMeses, (v) => {
      nextForm.jornadaAdicionais.acumuloDesvioMeses = v;
    });
  }

  // Leque (c): Diferenças e Abatimentos por Competência
  const cItens = payload.diferencasAbatimentos?.itens;
  if (Array.isArray(cItens) && cItens.length > 0) {
    const mappedItens: CompetenciaDiferenca[] = cItens.map((it, idx) => ({
      id: `ai-comp-${it.competencia}-${idx}`,
      competencia: it.competencia,
      descricao: it.descricao || 'Diferença salarial',
      valorDevido: it.valorDevido,
      valorAbatido: it.valorAbatido ?? 0,
      incideFgts: it.incideFgts ?? true,
    }));
    nextForm.diferencasAbatimentos.itens = mappedItens;
    const minConf = Math.min(...cItens.map((i) => i.confidence ?? 0.7));
    const anyReview = cItens.some((i) => i.needs_review) || minConf < 0.75;
    const fieldPath = 'diferencasAbatimentos.itens';
    appliedPaths.push(fieldPath);
    fieldStates[fieldPath] = {
      fieldPath,
      label: FIELD_FRIENDLY_LABELS[fieldPath] || 'Diferenças e Abatimentos',
      status: anyReview ? 'needs_review' : 'ai_applied',
      confidence: minConf,
      source_quote: cItens.find((i) => i.source_quote)?.source_quote ?? null,
      needs_review: anyReview,
      conflict: false,
      conflict_note: null,
      isCritical: false,
      aiValue: mappedItens.length,
    };
  }

  // Leque (d): Indenizações e Multas
  const d = payload.indenizacoesMultas;
  if (d) {
    processField(
      'indenizacoesMultas',
      'seguroDesempregoIndenizado',
      d.seguroDesempregoIndenizado,
      (v) => {
        nextForm.indenizacoesMultas.seguroDesempregoIndenizado = v;
      }
    );
    processField(
      'indenizacoesMultas',
      'seguroDesempregoParcelas',
      d.seguroDesempregoParcelas,
      (v) => {
        nextForm.indenizacoesMultas.seguroDesempregoParcelas = v;
      }
    );
    processField(
      'indenizacoesMultas',
      'seguroDesempregoValorParcela',
      d.seguroDesempregoValorParcela,
      (v) => {
        nextForm.indenizacoesMultas.seguroDesempregoValorParcela = v;
      }
    );
    processField('indenizacoesMultas', 'multaArt477', d.multaArt477, (v) => {
      nextForm.indenizacoesMultas.multaArt477 = v;
    });
    processField('indenizacoesMultas', 'multaArt467', d.multaArt467, (v) => {
      nextForm.indenizacoesMultas.multaArt467 = v;
    });
    processField('indenizacoesMultas', 'baseIncontroversaArt467', d.baseIncontroversaArt467, (v) => {
      nextForm.indenizacoesMultas.baseIncontroversaArt467 = v;
    });
    processField('indenizacoesMultas', 'danosMorais', d.danosMorais, (v) => {
      nextForm.indenizacoesMultas.danosMorais = v;
    });
    processField('indenizacoesMultas', 'outrasIndenizacoes', d.outrasIndenizacoes, (v) => {
      nextForm.indenizacoesMultas.outrasIndenizacoes = v;
    });
    processField(
      'indenizacoesMultas',
      'outrasIndenizacoesDescricao',
      d.outrasIndenizacoesDescricao,
      (v) => {
        nextForm.indenizacoesMultas.outrasIndenizacoesDescricao = v;
      }
    );
  }

  // Leque (e): Parâmetros de Liquidação e Honorários
  const e = payload.liquidacaoHonorarios;
  if (e) {
    processField('liquidacaoHonorarios', 'dataBaseLiquidacao', e.dataBaseLiquidacao, (v) => {
      nextForm.liquidacaoHonorarios.dataBaseLiquidacao = v;
    });
    processField('liquidacaoHonorarios', 'indiceCorrecao', e.indiceCorrecao, (v) => {
      nextForm.liquidacaoHonorarios.indiceCorrecao = v;
    });
    processField(
      'liquidacaoHonorarios',
      'honorariosSucumbenciaPct',
      e.honorariosSucumbenciaPct,
      (v) => {
        nextForm.liquidacaoHonorarios.honorariosSucumbenciaPct = v;
      }
    );
    processField(
      'liquidacaoHonorarios',
      'incluirHonorariosSucumbencia',
      e.incluirHonorariosSucumbencia,
      (v) => {
        nextForm.liquidacaoHonorarios.incluirHonorariosSucumbencia = v;
      }
    );
  }

  // Validação lógica cruzada: demissão anterior à admissão gera alerta de conflito crítico
  if (nextForm.contratoRescisao.dataDemissao < nextForm.contratoRescisao.dataAdmissao) {
    const path = 'contratoRescisao.dataDemissao';
    const prev = fieldStates[path];
    fieldStates[path] = {
      fieldPath: path,
      label: FIELD_FRIENDLY_LABELS[path],
      status: 'needs_review',
      confidence: prev?.confidence ?? 0,
      source_quote: prev?.source_quote ?? null,
      needs_review: true,
      conflict: true,
      conflict_note: 'Data de demissão extraída é anterior à data de admissão.',
      isCritical: true,
      aiValue: nextForm.contratoRescisao.dataDemissao,
    };
    if (!conflictPaths.includes(path)) conflictPaths.push(path);
  }

  const pendingCriticalPaths = getPendingCriticalReviewFields(fieldStates).map((f) => f.fieldPath);

  return {
    valid: true,
    validationErrors: [],
    nextForm,
    fieldStates,
    appliedPaths,
    missingPaths,
    conflictPaths,
    pendingCriticalPaths,
    resumoDocumento: payload.resumoDocumento ?? null,
    conflitosDetectados: payload.conflitosDetectados ?? [],
  };
}

export function getPendingCriticalReviewFields(
  fieldStates: Record<string, AiAppliedFieldState>
): AiAppliedFieldState[] {
  return Object.values(fieldStates).filter(
    (st) => (st.isCritical || st.conflict) && st.status === 'needs_review'
  );
}

export function acceptSingleAiField(
  fieldStates: Record<string, AiAppliedFieldState>,
  fieldPath: string
): Record<string, AiAppliedFieldState> {
  const target = fieldStates[fieldPath];
  if (!target) return fieldStates;
  return {
    ...fieldStates,
    [fieldPath]: {
      ...target,
      status: 'accepted',
      needs_review: false,
      conflict: false,
    },
  };
}

export function acceptAllAiFields(
  fieldStates: Record<string, AiAppliedFieldState>
): Record<string, AiAppliedFieldState> {
  const next: Record<string, AiAppliedFieldState> = {};
  for (const [k, st] of Object.entries(fieldStates)) {
    next[k] = {
      ...st,
      status: st.status === 'manual_override' ? 'manual_override' : 'accepted',
      needs_review: false,
      conflict: false,
    };
  }
  return next;
}

export function clearAiAutofill(baselineForm: TrabalhistaFormValues): {
  nextForm: TrabalhistaFormValues;
  fieldStates: Record<string, AiAppliedFieldState>;
} {
  return {
    nextForm: cloneForm(baselineForm),
    fieldStates: {},
  };
}

export function recordManualFieldOverride(params: {
  fieldStates: Record<string, AiAppliedFieldState>;
  auditLog: ExtractionAuditLog | null;
  fieldPath: string;
  previousValue: unknown;
  newValue: unknown;
}): {
  fieldStates: Record<string, AiAppliedFieldState>;
  auditLog: ExtractionAuditLog | null;
} {
  const { fieldStates, auditLog, fieldPath, previousValue, newValue } = params;
  const existing = fieldStates[fieldPath];

  const nextFieldStates: Record<string, AiAppliedFieldState> = existing
    ? {
        ...fieldStates,
        [fieldPath]: {
          ...existing,
          status: 'manual_override',
          needs_review: false,
          conflict: false,
        },
      }
    : fieldStates;

  if (!auditLog || previousValue === newValue) {
    return { fieldStates: nextFieldStates, auditLog };
  }

  const nextAudit: ExtractionAuditLog = {
    ...auditLog,
    manualOverrides: [
      ...auditLog.manualOverrides,
      {
        fieldPath,
        fieldLabel: FIELD_FRIENDLY_LABELS[fieldPath] || fieldPath,
        previousValue,
        newValue,
        changedAt: new Date().toISOString(),
      },
    ],
  };

  return { fieldStates: nextFieldStates, auditLog: nextAudit };
}
