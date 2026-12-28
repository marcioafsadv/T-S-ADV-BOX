import {
  CRITICAL_FIELD_PATHS,
  FIELD_FRIENDLY_LABELS,
  TrabalhistaPdfAutofillPayloadSchema,
  type AiFieldMeta,
  type CompetenciaDiferenca,
  type ExtractionAuditLog,
  type TipoDocumentoClt,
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
  badgeOverride?: string | null;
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
  tipoDocumento: TipoDocumentoClt;
  verbasDeferidas: string[];
  verbasIndeferidas: string[];
  alertasLequeB: string[];
  resumoDocumento: string | null;
  conflitosDetectados: string[];
}

function cloneForm(form: TrabalhistaFormValues): TrabalhistaFormValues {
  return {
    dadosProcessuais: {
      reclamante: form.dadosProcessuais?.reclamante ?? '',
      reclamada: form.dadosProcessuais?.reclamada ?? '',
      numeroProcesso: form.dadosProcessuais?.numeroProcesso ?? '',
      comarca: form.dadosProcessuais?.comarca ?? '',
      vara: form.dadosProcessuais?.vara ?? '',
      advogados: form.dadosProcessuais?.advogados ?? '',
      valorCausa: form.dadosProcessuais?.valorCausa ?? null,
      linkedClientId: form.dadosProcessuais?.linkedClientId ?? null,
      linkedFolderId: form.dadosProcessuais?.linkedFolderId ?? null,
      linkedLawsuitId: form.dadosProcessuais?.linkedLawsuitId ?? null,
    },
    contratoRescisao: { ...form.contratoRescisao },
    jornadaAdicionais: {
      ...form.jornadaAdicionais,
      adicionalNoturnoDatasExcluidas: [...(form.jornadaAdicionais.adicionalNoturnoDatasExcluidas || [])],
    },
    diferencasAbatimentos: {
      itens: form.diferencasAbatimentos.itens.map((it) => ({ ...it })),
    },
    indenizacoesMultas: {
      ...form.indenizacoesMultas,
      linhasIncontroversasArt467: [...form.indenizacoesMultas.linhasIncontroversasArt467],
      obrigacoesFazerAlvara: { ...form.indenizacoesMultas.obrigacoesFazerAlvara },
    },
    liquidacaoHonorarios: {
      ...form.liquidacaoHonorarios,
      linhasBaseFgtsRescisorio: [...form.liquidacaoHonorarios.linhasBaseFgtsRescisorio],
    },
  };
}

function normalizeMatchText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function listMatchesAny(list: string[], pattern: RegExp): boolean {
  return list.some((item) => pattern.test(normalizeMatchText(item)));
}

/**
 * Detecta se uma verba aparece como deferida no dispositivo/resumo da IA
 * (sem ter sido listada como indeferida nem precedida por negativa de improcedência).
 */
function isVerbaDeferidaInDecision(
  verbasDeferidas: string[],
  verbasIndeferidas: string[],
  resumoDocumento: string | null,
  pattern: RegExp
): boolean {
  if (listMatchesAny(verbasIndeferidas, pattern)) return false;
  if (listMatchesAny(verbasDeferidas, pattern)) return true;
  if (!resumoDocumento) return false;

  const normResumo = normalizeMatchText(resumoDocumento);
  if (!pattern.test(normResumo)) return false;

  // Verifica se a menção no resumo não está em cláusula de indeferimento
  const clauses = normResumo.split(/[.;,\n]/);
  return clauses.some(
    (clause) =>
      pattern.test(clause) &&
      !/(indeferid|improcedent|rejeitad|nao devid|afastad|excluid|sem condenacao)/.test(clause)
  );
}

/**
 * Aplica o payload JSON validado da extração PDF em TODOS os 5 leques de uma vez.
 * - Valida estritamente via Zod.
 * - Em sentença/acórdão, prioriza o dispositivo: bloqueia inclusão de verbas indeferidas
 *   e separa obrigações de fazer/alvará do crédito líquido direto.
 * - Nunca inventa valores ausentes: `value === null/undefined` preserva o valor anterior e registra em `missingPaths`.
 * - Se uma verba de jornada constar como deferida (ex.: adicional noturno) mas horas = 0,
 *   força `needs_review = true`, `conflict = true` e gera alerta explícito no Leque B.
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
      tipoDocumento: 'outro',
      verbasDeferidas: [],
      verbasIndeferidas: [],
      alertasLequeB: [],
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
  const alertasLequeB: string[] = [];

  const isSentencaOuAcordao = payload.tipoDocumento === 'sentenca_acordao';
  const verbasDeferidas = payload.verbasDeferidas ?? [];
  const verbasIndeferidas = payload.verbasIndeferidas ?? [];
  const resumoDocumento = payload.resumoDocumento ?? null;

  // Guardrails de indeferimento quando o documento é Sentença / Acórdão
  const danosMoraisIndeferidos =
    isSentencaOuAcordao && listMatchesAny(verbasIndeferidas, /dano[s]?\s*mora|extrapatrimoni/);
  const diferencasIndeferidas =
    isSentencaOuAcordao && listMatchesAny(verbasIndeferidas, /diferenca[s]?\s*salaria|equiparacao/);
  const multa477Indeferida =
    isSentencaOuAcordao && listMatchesAny(verbasIndeferidas, /477/);
  const multa467Indeferida =
    isSentencaOuAcordao && listMatchesAny(verbasIndeferidas, /467/);
  const heIndeferidas =
    isSentencaOuAcordao && listMatchesAny(verbasIndeferidas, /hora[s]?\s*extra/);
  const noturnoIndeferido =
    isSentencaOuAcordao && listMatchesAny(verbasIndeferidas, /adicional\s*noturno|noturno/);
  const riscoIndeferido =
    isSentencaOuAcordao && listMatchesAny(verbasIndeferidas, /insalubridade|periculosidade/);
  const acumuloIndeferido =
    isSentencaOuAcordao && listMatchesAny(verbasIndeferidas, /acumulo|desvio\s*de\s*funcao/);

  const processField = <T,>(
    fieldPath: string,
    meta: AiFieldMeta<T> | undefined,
    assign: (val: T) => void
  ) => {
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
        if (meta.conflict && !conflictPaths.includes(fieldPath)) conflictPaths.push(fieldPath);
      }
      return;
    }

    assign(meta.value);
    appliedPaths.push(fieldPath);

    const lowConfidence = (meta.confidence ?? 0) < 0.75;
    const hasConflict = Boolean(meta.conflict);
    const needsReview = Boolean(meta.needs_review) || lowConfidence || hasConflict;

    if (hasConflict && !conflictPaths.includes(fieldPath)) conflictPaths.push(fieldPath);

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

  // Dados Processuais (Reclamante, Reclamada, Processo, Comarca, Vara, Advogados, Valor da Causa)
  const dp = payload.dadosProcessuais;
  if (dp) {
    processField('dadosProcessuais.reclamante', dp.reclamante, (v) => {
      nextForm.dadosProcessuais.reclamante = v;
    });
    processField('dadosProcessuais.reclamada', dp.reclamada, (v) => {
      nextForm.dadosProcessuais.reclamada = v;
    });
    processField('dadosProcessuais.numeroProcesso', dp.numeroProcesso, (v) => {
      nextForm.dadosProcessuais.numeroProcesso = v;
    });
    processField('dadosProcessuais.comarca', dp.comarca, (v) => {
      nextForm.dadosProcessuais.comarca = v;
    });
    processField('dadosProcessuais.vara', dp.vara, (v) => {
      nextForm.dadosProcessuais.vara = v;
    });
    processField('dadosProcessuais.advogados', dp.advogados, (v) => {
      nextForm.dadosProcessuais.advogados = v;
    });
    processField('dadosProcessuais.valorCausa', dp.valorCausa, (v) => {
      nextForm.dadosProcessuais.valorCausa = v;
    });
  }

  // Leque (a): Contrato e Rescisão
  const a = payload.contratoRescisao;
  if (a) {
    processField('contratoRescisao.identificacao', a.identificacao, (v) => {
      nextForm.contratoRescisao.identificacao = v;
      // Fallback: se numeroProcesso não veio separado mas existe CNJ em identificacao, preenche automaticamente
      if (!nextForm.dadosProcessuais.numeroProcesso) {
        const cnj = v.match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/)?.[0];
        if (cnj) nextForm.dadosProcessuais.numeroProcesso = cnj;
      }
    });
    processField('contratoRescisao.dataAdmissao', a.dataAdmissao, (v) => {
      nextForm.contratoRescisao.dataAdmissao = v;
    });
    processField('contratoRescisao.dataDemissao', a.dataDemissao, (v) => {
      nextForm.contratoRescisao.dataDemissao = v;
    });
    processField('contratoRescisao.motivoDesligamento', a.motivoDesligamento, (v) => {
      nextForm.contratoRescisao.motivoDesligamento = v;
    });

    // Normalização obrigatória de salário-base (diário -> mensal = salarioDia * 30)
    const dailyVal =
      a.salarioDiario?.value !== null && a.salarioDiario?.value !== undefined && a.salarioDiario.value > 0
        ? a.salarioDiario.value
        : null;
    const isDailySalary = dailyVal !== null || a.salarioUnidade?.value === 'diario';

    if (isDailySalary && dailyVal !== null) {
      const salarioMensalReferencia = Math.round(dailyVal * 30 * 100) / 100;
      const monthlyRaw =
        a.salarioBase?.value !== null && a.salarioBase?.value !== undefined ? a.salarioBase.value : null;
      const hasDivergentMonthly =
        monthlyRaw !== null && Math.abs(monthlyRaw - salarioMensalReferencia) >= 0.01;

      nextForm.contratoRescisao.salarioUnidade = 'diario';
      nextForm.contratoRescisao.salarioDiarioInformado = dailyVal;
      nextForm.contratoRescisao.salarioBase = salarioMensalReferencia;

      const path = 'contratoRescisao.salarioBase';
      appliedPaths.push(path);
      if (hasDivergentMonthly && !conflictPaths.includes(path)) {
        conflictPaths.push(path);
      }

      const formattedDaily = dailyVal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      const formattedMonthly = salarioMensalReferencia.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
      });
      const note = hasDivergentMonthly
        ? `Salário diário (${formattedDaily}/dia × 30 = ${formattedMonthly}/mês) definido como base primária. Valor mensal divergente (${monthlyRaw.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}) descartado.`
        : `Normalizado automaticamente de diário (${formattedDaily}/dia × 30 = ${formattedMonthly}/mês). Confira a base mensal de referência.`;

      fieldStates[path] = {
        fieldPath: path,
        label: FIELD_FRIENDLY_LABELS[path] || path,
        status: 'needs_review',
        confidence: a.salarioDiario?.confidence ?? 0.85,
        source_quote: a.salarioDiario?.source_quote ?? a.salarioBase?.source_quote ?? null,
        needs_review: true,
        conflict: hasDivergentMonthly,
        conflict_note: note,
        badgeOverride: 'Revisão IA (diário → mensal)',
        isCritical: true,
        aiValue: salarioMensalReferencia,
      };
    } else {
      processField('contratoRescisao.salarioBase', a.salarioBase, (v) => {
        nextForm.contratoRescisao.salarioUnidade = 'mensal';
        nextForm.contratoRescisao.salarioDiarioInformado = null;
        nextForm.contratoRescisao.salarioBase = v;
      });
    }
    processField('contratoRescisao.avisoPrevioIndenizado', a.avisoPrevioIndenizado, (v) => {
      nextForm.contratoRescisao.avisoPrevioIndenizado = v;
    });
    processField('contratoRescisao.projetarAvisoPrevio', a.projetarAvisoPrevio, (v) => {
      nextForm.contratoRescisao.projetarAvisoPrevio = v;
    });

    // Reconhecimento de vínculo sem registro em CTPS -> 13º de anos anteriores NÃO quitado por padrão
    const vinculoSemCtps =
      a.vinculoSemRegistroCtps?.value === true ||
      isVerbaDeferidaInDecision(
        verbasDeferidas,
        verbasIndeferidas,
        resumoDocumento,
        /reconhecimento\s+de\s+vinculo|vinculo\s+sem\s+registro|ctps\s+nao\s+anotada|13[ºo]?\s*(?:salario\s*)?(?:de\s*)?20\d{2}/
      );

    if (a.decimoTerceiroAnosAnterioresQuitado?.value !== null && a.decimoTerceiroAnosAnterioresQuitado?.value !== undefined) {
      processField(
        'contratoRescisao.decimoTerceiroAnosAnterioresQuitado',
        a.decimoTerceiroAnosAnterioresQuitado,
        (v) => {
          nextForm.contratoRescisao.decimoTerceiroAnosAnterioresQuitado = v;
        }
      );
    } else if (vinculoSemCtps) {
      nextForm.contratoRescisao.decimoTerceiroAnosAnterioresQuitado = false;
      const path = 'contratoRescisao.decimoTerceiroAnosAnterioresQuitado';
      appliedPaths.push(path);
      fieldStates[path] = {
        fieldPath: path,
        label: FIELD_FRIENDLY_LABELS[path] || path,
        status: 'ai_applied',
        confidence: a.vinculoSemRegistroCtps?.confidence ?? 0.85,
        source_quote:
          a.vinculoSemRegistroCtps?.source_quote ??
          'Reconhecimento de vínculo sem registro em CTPS — 13º de anos anteriores computado.',
        needs_review: false,
        conflict: false,
        conflict_note: null,
        isCritical: false,
        aiValue: false,
      };
    }

    processField('contratoRescisao.feriasVencidasPeriodos', a.feriasVencidasPeriodos, (v) => {
      nextForm.contratoRescisao.feriasVencidasPeriodos = v;
    });
    processField('contratoRescisao.saldoFgtsInformado', a.saldoFgtsInformado, (v) => {
      nextForm.contratoRescisao.saldoFgtsInformado = v;
    });
  }

  // Leque (b): Jornada e Adicionais
  const b = payload.jornadaAdicionais;
  if (b) {
    processField('jornadaAdicionais.mesesApuracao', b.mesesApuracao, (v) => {
      nextForm.jornadaAdicionais.mesesApuracao = v;
    });
    processField('jornadaAdicionais.divisorMensal', b.divisorMensal, (v) => {
      nextForm.jornadaAdicionais.divisorMensal = v;
    });

    if (!heIndeferidas) {
      processField('jornadaAdicionais.horasExtras50Mensais', b.horasExtras50Mensais, (v) => {
        nextForm.jornadaAdicionais.horasExtras50Mensais = v;
        if (v > 0) nextForm.jornadaAdicionais.incluirVerbasMerito = true;
      });
      processField('jornadaAdicionais.horasExtras100Mensais', b.horasExtras100Mensais, (v) => {
        nextForm.jornadaAdicionais.horasExtras100Mensais = v;
        if (v > 0) nextForm.jornadaAdicionais.incluirVerbasMerito = true;
      });
    } else {
      nextForm.jornadaAdicionais.horasExtras50Mensais = 0;
      nextForm.jornadaAdicionais.horasExtras100Mensais = 0;
    }

    if (!noturnoIndeferido) {
      processField(
        'jornadaAdicionais.adicionalNoturnoHorasMensais',
        b.adicionalNoturnoHorasMensais,
        (v) => {
          nextForm.jornadaAdicionais.adicionalNoturnoHorasMensais = v;
          if (v > 0) nextForm.jornadaAdicionais.incluirVerbasMerito = true;
        }
      );
      processField(
        'jornadaAdicionais.adicionalNoturnoPercentual',
        b.adicionalNoturnoPercentual,
        (v) => {
          nextForm.jornadaAdicionais.adicionalNoturnoPercentual = v;
        }
      );
      processField(
        'jornadaAdicionais.aplicarHoraNoturnaReduzida',
        b.aplicarHoraNoturnaReduzida,
        (v) => {
          nextForm.jornadaAdicionais.aplicarHoraNoturnaReduzida = v;
        }
      );
    } else {
      nextForm.jornadaAdicionais.adicionalNoturnoHorasMensais = 0;
    }

    processField('jornadaAdicionais.incluirReflexosDsr', b.incluirReflexosDsr, (v) => {
      nextForm.jornadaAdicionais.incluirReflexosDsr = v;
    });

    if (!riscoIndeferido) {
      processField('jornadaAdicionais.adicionalRisco', b.adicionalRisco, (v) => {
        nextForm.jornadaAdicionais.adicionalRisco = v;
        if (v !== 'nenhum') nextForm.jornadaAdicionais.incluirVerbasMerito = true;
      });
      processField(
        'jornadaAdicionais.adicionalRiscoCompoeBaseRescisoria',
        b.adicionalRiscoCompoeBaseRescisoria,
        (v) => {
          nextForm.jornadaAdicionais.adicionalRiscoCompoeBaseRescisoria = v;
        }
      );
    } else {
      nextForm.jornadaAdicionais.adicionalRisco = 'nenhum';
      nextForm.jornadaAdicionais.adicionalRiscoCompoeBaseRescisoria = false;
    }

    if (!acumuloIndeferido) {
      processField('jornadaAdicionais.acumuloDesvioAtivo', b.acumuloDesvioAtivo, (v) => {
        nextForm.jornadaAdicionais.acumuloDesvioAtivo = v;
        if (v) nextForm.jornadaAdicionais.incluirVerbasMerito = true;
      });
      processField('jornadaAdicionais.acumuloDesvioPercentual', b.acumuloDesvioPercentual, (v) => {
        nextForm.jornadaAdicionais.acumuloDesvioPercentual = v;
      });
      processField('jornadaAdicionais.acumuloDesvioMeses', b.acumuloDesvioMeses, (v) => {
        nextForm.jornadaAdicionais.acumuloDesvioMeses = v;
      });
      processField('jornadaAdicionais.acumuloPeriodoInicio', b.acumuloPeriodoInicio, (v) => {
        nextForm.jornadaAdicionais.acumuloPeriodoInicio = v;
      });
      processField('jornadaAdicionais.acumuloPeriodoFim', b.acumuloPeriodoFim, (v) => {
        nextForm.jornadaAdicionais.acumuloPeriodoFim = v;
      });
      processField(
        'jornadaAdicionais.acumuloCompoeBaseRescisoria',
        b.acumuloCompoeBaseRescisoria,
        (v) => {
          nextForm.jornadaAdicionais.acumuloCompoeBaseRescisoria = v;
        }
      );
    } else {
      nextForm.jornadaAdicionais.acumuloDesvioAtivo = false;
      nextForm.jornadaAdicionais.acumuloPeriodoInicio = null;
      nextForm.jornadaAdicionais.acumuloPeriodoFim = null;
      nextForm.jornadaAdicionais.acumuloCompoeBaseRescisoria = false;
    }
  }

  // Leque (c): Diferenças e Abatimentos por Competência
  const cItens = payload.diferencasAbatimentos?.itens;
  if (diferencasIndeferidas) {
    // Dispositivo indeferiu diferenças salariais: nunca incluir itens indevidamente
    nextForm.diferencasAbatimentos.itens = [];
  } else if (Array.isArray(cItens) && cItens.length > 0) {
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

  // Leque (d): Indenizações, Multas e Obrigações de Fazer / Alvará
  const d = payload.indenizacoesMultas;
  if (d) {
    // Obrigações de Fazer / Alvará (separadas do crédito líquido direto)
    const obr = d.obrigacoesFazerAlvara;
    if (obr) {
      processField(
        'indenizacoesMultas.obrigacoesFazerAlvara.anotacaoCtps',
        obr.anotacaoCtps,
        (v) => {
          nextForm.indenizacoesMultas.obrigacoesFazerAlvara.anotacaoCtps = v;
        }
      );
      processField(
        'indenizacoesMultas.obrigacoesFazerAlvara.fgtsDepositoAlvara',
        obr.fgtsDepositoAlvara,
        (v) => {
          nextForm.indenizacoesMultas.obrigacoesFazerAlvara.fgtsDepositoAlvara = v;
          if (v) nextForm.liquidacaoHonorarios.isolarFgtsDepositado = true;
        }
      );
      processField(
        'indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias',
        obr.seguroDesempregoGuias,
        (v) => {
          nextForm.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias = v;
        }
      );
      processField(
        'indenizacoesMultas.obrigacoesFazerAlvara.observacao',
        obr.observacao,
        (v) => {
          nextForm.indenizacoesMultas.obrigacoesFazerAlvara.observacao = v;
        }
      );
    }

    // Exclusividade Seguro-Desemprego (Modo A: Alvará/Guias vs. Modo B: Indenização Substitutiva):
    // Se a decisão determinou expedição de alvará/guias, ativa APENAS o Modo A e mantém Modo B desmarcado (R$ 0 no líquido),
    // salvo se o dispositivo deferiu explicitamente indenização substitutiva (Súmula 389) sem alvará.
    const hasAlvaraSeguro = nextForm.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias;
    const deferiuIndenizacaoSubstitutivaSeguro = isVerbaDeferidaInDecision(
      verbasDeferidas,
      verbasIndeferidas,
      resumoDocumento,
      /indenizacao\s+substitutiva.{0,30}seguro|sumula\s*389/
    );

    if (hasAlvaraSeguro && !deferiuIndenizacaoSubstitutivaSeguro) {
      nextForm.indenizacoesMultas.seguroDesempregoIndenizado = false;
    } else {
      processField(
        'indenizacoesMultas.seguroDesempregoIndenizado',
        d.seguroDesempregoIndenizado,
        (v) => {
          nextForm.indenizacoesMultas.seguroDesempregoIndenizado = v;
          if (v && !deferiuIndenizacaoSubstitutivaSeguro) {
            nextForm.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias = false;
          }
        }
      );
    }

    processField(
      'indenizacoesMultas.seguroDesempregoParcelas',
      d.seguroDesempregoParcelas,
      (v) => {
        nextForm.indenizacoesMultas.seguroDesempregoParcelas = v;
      }
    );
    processField(
      'indenizacoesMultas.seguroDesempregoValorParcela',
      d.seguroDesempregoValorParcela,
      (v) => {
        nextForm.indenizacoesMultas.seguroDesempregoValorParcela = v;
      }
    );

    if (!multa477Indeferida) {
      processField('indenizacoesMultas.multaArt477', d.multaArt477, (v) => {
        nextForm.indenizacoesMultas.multaArt477 = v;
      });
    } else {
      nextForm.indenizacoesMultas.multaArt477 = false;
    }

    if (!multa467Indeferida) {
      processField('indenizacoesMultas.multaArt467', d.multaArt467, (v) => {
        nextForm.indenizacoesMultas.multaArt467 = v;
      });
      processField(
        'indenizacoesMultas.baseIncontroversaArt467',
        d.baseIncontroversaArt467,
        (v) => {
          nextForm.indenizacoesMultas.baseIncontroversaArt467 = v;
        }
      );
    } else {
      nextForm.indenizacoesMultas.multaArt467 = false;
      nextForm.indenizacoesMultas.baseIncontroversaArt467 = null;
    }

    if (danosMoraisIndeferidos) {
      // Dispositivo indeferiu danos morais: garante 0 e não inventa valor
      nextForm.indenizacoesMultas.danosMorais = 0;
    } else {
      processField('indenizacoesMultas.danosMorais', d.danosMorais, (v) => {
        nextForm.indenizacoesMultas.danosMorais = v;
      });
    }

    processField('indenizacoesMultas.outrasIndenizacoes', d.outrasIndenizacoes, (v) => {
      nextForm.indenizacoesMultas.outrasIndenizacoes = v;
    });
    processField(
      'indenizacoesMultas.outrasIndenizacoesDescricao',
      d.outrasIndenizacoesDescricao,
      (v) => {
        nextForm.indenizacoesMultas.outrasIndenizacoesDescricao = v;
      }
    );
  }

  // Leque (e): Parâmetros de Liquidação e Honorários
  const e = payload.liquidacaoHonorarios;
  if (e) {
    processField('liquidacaoHonorarios.dataBaseLiquidacao', e.dataBaseLiquidacao, (v) => {
      nextForm.liquidacaoHonorarios.dataBaseLiquidacao = v;
    });
    processField('liquidacaoHonorarios.indiceCorrecao', e.indiceCorrecao, (v) => {
      nextForm.liquidacaoHonorarios.indiceCorrecao = v;
    });
    processField(
      'liquidacaoHonorarios.honorariosSucumbenciaPct',
      e.honorariosSucumbenciaPct,
      (v) => {
        nextForm.liquidacaoHonorarios.honorariosSucumbenciaPct = v;
      }
    );
    processField(
      'liquidacaoHonorarios.incluirHonorariosSucumbencia',
      e.incluirHonorariosSucumbencia,
      (v) => {
        nextForm.liquidacaoHonorarios.incluirHonorariosSucumbencia = v;
      }
    );
  }

  // ============================================================================
  // GUARDRAILS DE CONSISTÊNCIA — PROIBIR VERBA DEFERIDA COM HORAS = 0 SILENCIOSA
  // ============================================================================
  const flagLequeBZeroWarning = (fieldPath: string, message: string) => {
    const prev = fieldStates[fieldPath];
    fieldStates[fieldPath] = {
      fieldPath,
      label: FIELD_FRIENDLY_LABELS[fieldPath] || fieldPath,
      status: 'needs_review',
      confidence: prev?.confidence ?? 0,
      source_quote: prev?.source_quote ?? resumoDocumento,
      needs_review: true,
      conflict: true,
      conflict_note: message,
      isCritical: true,
      aiValue: prev?.aiValue ?? 0,
    };
    if (!conflictPaths.includes(fieldPath)) conflictPaths.push(fieldPath);
    alertasLequeB.push(message);
  };

  if (
    isVerbaDeferidaInDecision(
      verbasDeferidas,
      verbasIndeferidas,
      resumoDocumento,
      /adicional\s*noturno|horas?\s*noturnas?/
    ) &&
    nextForm.jornadaAdicionais.adicionalNoturnoHorasMensais <= 0
  ) {
    flagLequeBZeroWarning(
      'jornadaAdicionais.adicionalNoturnoHorasMensais',
      'Adicional noturno consta como deferido, mas as horas noturnas mensais estão em 0h. Preencha a quantidade apurada no Leque B antes de exportar.'
    );
  }

  if (
    isVerbaDeferidaInDecision(
      verbasDeferidas,
      verbasIndeferidas,
      resumoDocumento,
      /horas?\s*extras?/
    ) &&
    nextForm.jornadaAdicionais.horasExtras50Mensais <= 0 &&
    nextForm.jornadaAdicionais.horasExtras100Mensais <= 0
  ) {
    flagLequeBZeroWarning(
      'jornadaAdicionais.horasExtras50Mensais',
      'Horas extras constam como deferidas, mas HE 50% e HE 100% estão em 0h/mês. Informe a quantidade apurada no Leque B.'
    );
  }

  if (
    isVerbaDeferidaInDecision(
      verbasDeferidas,
      verbasIndeferidas,
      resumoDocumento,
      /insalubridade|periculosidade/
    ) &&
    nextForm.jornadaAdicionais.adicionalRisco === 'nenhum'
  ) {
    flagLequeBZeroWarning(
      'jornadaAdicionais.adicionalRisco',
      'Insalubridade ou periculosidade consta como deferida, mas o adicional está em "Nenhum" no Leque B.'
    );
  }

  if (
    isVerbaDeferidaInDecision(
      verbasDeferidas,
      verbasIndeferidas,
      resumoDocumento,
      /acumulo\s*de\s*funcao|desvio\s*de\s*funcao|plus\s*salarial/
    ) &&
    (!nextForm.jornadaAdicionais.acumuloDesvioAtivo ||
      nextForm.jornadaAdicionais.acumuloDesvioPercentual <= 0)
  ) {
    flagLequeBZeroWarning(
      'jornadaAdicionais.acumuloDesvioAtivo',
      'Acúmulo ou desvio de função consta como deferido, mas está desativado ou com 0% no Leque B.'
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
    tipoDocumento: payload.tipoDocumento ?? 'outro',
    verbasDeferidas,
    verbasIndeferidas,
    alertasLequeB,
    resumoDocumento,
    conflitosDetectados: [
      ...(payload.conflitosDetectados ?? []),
      ...alertasLequeB,
    ],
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
