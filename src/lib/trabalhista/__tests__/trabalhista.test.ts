import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FGTS_RESCISORIO_DEFAULT_LINE_IDS,
  RESCISORIA_LINE_IDS,
  TRABALHISTA_PROMPT_VERSION,
  TrabalhistaFormSchema,
  buildDefaultTrabalhistaForm,
  type ExtractionAuditLog,
} from '../schema';
import {
  acceptAllAiFields,
  acceptSingleAiField,
  applyPdfAutofillToSections,
  clearAiAutofill,
  getPendingCriticalReviewFields,
  recordManualFieldOverride,
} from '../autofillAdapter';
import {
  applyPctCents,
  calculateFullYears,
  calculateNightHoursAssistant,
  calculateNightHoursByCompetence,
  calculatePeriodCompetenceUnits,
  calculateProgressiveInssCents,
  calculateProportionalNoticeDays,
  calculateProportionalVacationAvos,
  calculateThirteenthAvos,
  calculateThirteenthByCivilYear,
  calculateTrabalhistaLiquidation,
  formatBaseAuditTooltip,
  formatLiquidationForPetition,
  fromCents,
  mulRatioCents,
  toCents,
  type LiquidationGroup,
} from '../calculatorEngine';
import {
  buildPjeCalcPrintableHtml,
  buildPjeCalcSummaryData,
} from '../pjeCalcReport';

// ============================================================================
// 1. TESTES DO PARSER / ADAPTER DE AUTOFILL PDF -> 5 LEQUES
// ============================================================================

test('Autofill PDF Completo: preenche os 5 leques, metadados, Aceitar Tudo e Limpar IA', () => {
  const baseline = buildDefaultTrabalhistaForm('2026-10-15');

  const fullPayload = {
    tipoDocumento: 'sentenca_acordao',
    verbasDeferidas: ['Horas extras', 'Adicional noturno', 'Insalubridade 20%', 'Acúmulo de função'],
    verbasIndeferidas: [],
    contratoRescisao: {
      identificacao: {
        value: 'Maria Oliveira x Indústria Modelo Ltda',
        confidence: 0.96,
        source_quote: 'Reclamante: Maria Oliveira | Reclamada: Indústria Modelo Ltda (fl. 1)',
        needs_review: false,
      },
      dataAdmissao: {
        value: '2022-03-01',
        confidence: 0.98,
        source_quote: 'Admissão em 01/03/2022 conforme CTPS (fl. 2)',
        needs_review: false,
      },
      dataDemissao: {
        value: '2026-06-15',
        confidence: 0.97,
        source_quote: 'Dispensa imotivada em 15/06/2026 (fl. 2)',
        needs_review: false,
      },
      motivoDesligamento: {
        value: 'sem_justa_causa',
        confidence: 0.95,
        source_quote: 'Dispensa sem justa causa por iniciativa do empregador',
        needs_review: false,
      },
      salarioBase: {
        value: 4500.5,
        confidence: 0.94,
        source_quote: 'Última remuneração: R$ 4.500,50 (TRCT campo 23)',
        needs_review: false,
      },
      avisoPrevioIndenizado: {
        value: true,
        confidence: 0.92,
        source_quote: 'Aviso prévio indenizado proporcional',
        needs_review: false,
      },
      projetarAvisoPrevio: {
        value: true,
        confidence: 0.9,
        source_quote: 'Projeção do aviso prévio conforme OJ 82',
        needs_review: false,
      },
      feriasVencidasPeriodos: {
        value: 1,
        confidence: 0.88,
        source_quote: '1 período de férias vencidas não gozadas (2024/2025)',
        needs_review: false,
      },
      saldoFgtsInformado: {
        value: 18420.75,
        confidence: 0.91,
        source_quote: 'Extrato analítico FGTS: R$ 18.420,75',
        needs_review: false,
      },
    },
    jornadaAdicionais: {
      mesesApuracao: { value: 36, confidence: 0.89, source_quote: 'Período imprescrito: 36 meses', needs_review: false },
      divisorMensal: { value: 220, confidence: 0.95, source_quote: 'Jornada de 44h semanais (divisor 220)', needs_review: false },
      horasExtras50Mensais: { value: 25, confidence: 0.84, source_quote: 'Deferidas 25h extras mensais a 50%', needs_review: false },
      horasExtras100Mensais: { value: 8, confidence: 0.82, source_quote: '8h mensais em domingos/feriados (100%)', needs_review: false },
      adicionalNoturnoHorasMensais: { value: 20, confidence: 0.86, source_quote: '20 horas noturnas por mês', needs_review: false },
      adicionalNoturnoPercentual: { value: 20, confidence: 0.93, source_quote: 'Adicional noturno legal de 20%', needs_review: false },
      aplicarHoraNoturnaReduzida: { value: true, confidence: 0.91, source_quote: 'Observada a hora reduzida de 52min30s', needs_review: false },
      incluirReflexosDsr: { value: true, confidence: 0.9, source_quote: 'Reflexos em DSR, 13º, férias e FGTS', needs_review: false },
      adicionalRisco: { value: 'insalubridade_20', confidence: 0.87, source_quote: 'Laudo pericial: insalubridade grau médio 20%', needs_review: false },
      acumuloDesvioAtivo: { value: true, confidence: 0.8, source_quote: 'Plus salarial de 15% por acúmulo de função', needs_review: false },
      acumuloDesvioPercentual: { value: 15, confidence: 0.8, source_quote: 'Plus de 15%', needs_review: false },
      acumuloDesvioMeses: { value: 18, confidence: 0.78, source_quote: 'Durante os últimos 18 meses', needs_review: false },
      acumuloCompoeBaseRescisoria: { value: true, confidence: 0.85, source_quote: 'Com reflexos em verbas rescisórias', needs_review: false },
    },
    diferencasAbatimentos: {
      itens: [
        {
          competencia: '2026-04',
          descricao: 'Diferença de comissões abril/2026',
          valorDevido: 1200,
          valorAbatido: 350,
          incideFgts: true,
          confidence: 0.9,
          source_quote: 'Planilha de comissões fl. 42',
          needs_review: false,
        },
        {
          competencia: '2026-05',
          descricao: 'Diferença de comissões maio/2026',
          valorDevido: 980,
          valorAbatido: 0,
          incideFgts: true,
          confidence: 0.85,
          source_quote: 'Planilha de comissões fl. 43',
          needs_review: false,
        },
      ],
    },
    indenizacoesMultas: {
      seguroDesempregoIndenizado: { value: true, confidence: 0.88, source_quote: 'Indenização substitutiva seguro-desemprego', needs_review: false },
      seguroDesempregoParcelas: { value: 5, confidence: 0.88, source_quote: '5 parcelas', needs_review: false },
      seguroDesempregoValorParcela: { value: 2313.74, confidence: 0.85, source_quote: 'Teto R$ 2.313,74', needs_review: false },
      multaArt477: { value: true, confidence: 0.96, source_quote: 'Condeno na multa do art. 477 §8º da CLT', needs_review: false },
      multaArt467: { value: true, confidence: 0.93, source_quote: 'Aplica-se multa do art. 467 CLT', needs_review: false },
      baseIncontroversaArt467: { value: 6000, confidence: 0.89, source_quote: 'Parcelas incontroversas fixadas em R$ 6.000,00', needs_review: false },
      danosMorais: { value: 15000, confidence: 0.95, source_quote: 'Arbitro danos morais em R$ 15.000,00 (fl. 12)', needs_review: false },
      outrasIndenizacoes: { value: 1800, confidence: 0.82, source_quote: 'Ressarcimento de despesas com uniforme R$ 1.800,00', needs_review: false },
      outrasIndenizacoesDescricao: { value: 'Ressarcimento de despesas', confidence: 0.82, source_quote: 'fl. 13', needs_review: false },
    },
    liquidacaoHonorarios: {
      dataBaseLiquidacao: { value: '2026-07-01', confidence: 0.92, source_quote: 'Liquidação atualizada até 01/07/2026', needs_review: false },
      indiceCorrecao: { value: 'IPCA-E', confidence: 0.94, source_quote: 'ADC 58 STF: IPCA-E fase pré-judicial', needs_review: false },
      honorariosSucumbenciaPct: { value: 10, confidence: 0.97, source_quote: 'Honorários advocatícios de 10% (art. 791-A CLT)', needs_review: false },
      incluirHonorariosSucumbencia: { value: true, confidence: 0.97, source_quote: 'Honorários devidos pela reclamada', needs_review: false },
    },
    resumoDocumento: 'Sentença trabalhista líquida de 1º grau com deferimento parcial.',
    conflitosDetectados: [],
  };

  const result = applyPdfAutofillToSections(baseline, fullPayload);
  assert.equal(result.valid, true);
  assert.deepEqual(result.validationErrors, []);
  assert.equal(result.conflictPaths.length, 0);
  assert.equal(result.pendingCriticalPaths.length, 0);
  assert.equal(result.alertasLequeB.length, 0);

  // Valida que o formulário resultante adere integralmente ao Zod schema único
  assert.equal(TrabalhistaFormSchema.safeParse(result.nextForm).success, true);

  // Leque A
  assert.equal(result.nextForm.contratoRescisao.salarioBase, 4500.5);
  assert.equal(result.nextForm.contratoRescisao.dataAdmissao, '2022-03-01');
  assert.equal(result.nextForm.contratoRescisao.saldoFgtsInformado, 18420.75);
  // Leque B
  assert.equal(result.nextForm.jornadaAdicionais.horasExtras50Mensais, 25);
  assert.equal(result.nextForm.jornadaAdicionais.adicionalRisco, 'insalubridade_20');
  assert.equal(result.nextForm.jornadaAdicionais.acumuloDesvioAtivo, true);
  assert.equal(result.nextForm.jornadaAdicionais.acumuloCompoeBaseRescisoria, true);
  // Leque C
  assert.equal(result.nextForm.diferencasAbatimentos.itens.length, 2);
  assert.equal(result.nextForm.diferencasAbatimentos.itens[0].valorAbatido, 350);
  // Leque D
  assert.equal(result.nextForm.indenizacoesMultas.danosMorais, 15000);
  assert.equal(result.nextForm.indenizacoesMultas.baseIncontroversaArt467, 6000);
  // Leque E
  assert.equal(result.nextForm.liquidacaoHonorarios.honorariosSucumbenciaPct, 10);
  assert.equal(result.nextForm.liquidacaoHonorarios.indiceCorrecao, 'IPCA-E');

  // Aceitar tudo marca todos como accepted
  const allAccepted = acceptAllAiFields(result.fieldStates);
  assert.ok(Object.values(allAccepted).every((st) => st.status === 'accepted' && !st.needs_review));

  // Limpar IA restaura baseline exato sem mutar original
  const cleared = clearAiAutofill(baseline);
  assert.deepEqual(cleared.nextForm, baseline);
  assert.deepEqual(cleared.fieldStates, {});
});

test('Bloqueio de valores inventados (PDF parcial): campos ausentes no JSON nunca são fabricados', () => {
  const baseline = buildDefaultTrabalhistaForm('2026-08-20');
  baseline.contratoRescisao.salarioBase = 3200;
  baseline.indenizacoesMultas.multaArt477 = false;
  baseline.indenizacoesMultas.danosMorais = 0;

  const partialPayload = {
    tipoDocumento: 'trct_holerite',
    contratoRescisao: {
      dataAdmissao: {
        value: '2024-01-10',
        confidence: 0.95,
        source_quote: 'Admissão: 10/01/2024',
        needs_review: false,
      },
      dataDemissao: {
        value: null, // Ausente no PDF — NÃO pode ser inventado
        confidence: 0,
        source_quote: null,
        needs_review: true,
      },
      salarioBase: {
        value: 3850,
        confidence: 0.62, // Confiança < 0.75 -> força needs_review = true mesmo que IA mande false
        source_quote: 'Holerite parcialmente legível: R$ 3.850,00',
        needs_review: false,
      },
      saldoFgtsInformado: {
        value: null,
        confidence: 0,
        source_quote: null,
        needs_review: true,
      },
    },
    indenizacoesMultas: {
      multaArt477: {
        value: null,
        confidence: 0,
        source_quote: null,
        needs_review: true,
      },
      danosMorais: {
        value: null,
        confidence: 0,
        source_quote: null,
        needs_review: false,
      },
    },
    resumoDocumento: 'Documento parcial (apenas CTPS e um holerite).',
    conflitosDetectados: [],
  };

  const result = applyPdfAutofillToSections(baseline, partialPayload);
  assert.equal(result.valid, true);

  // Campos presentes aplicados
  assert.equal(result.nextForm.contratoRescisao.dataAdmissao, '2024-01-10');
  assert.equal(result.nextForm.contratoRescisao.salarioBase, 3850);

  // Campos ausentes preservados intactos (nunca inventados)
  assert.equal(result.nextForm.contratoRescisao.dataDemissao, baseline.contratoRescisao.dataDemissao);
  assert.equal(result.nextForm.contratoRescisao.saldoFgtsInformado, null);
  assert.equal(result.nextForm.indenizacoesMultas.multaArt477, false);
  assert.equal(result.nextForm.indenizacoesMultas.danosMorais, 0);
  assert.ok(result.missingPaths.includes('contratoRescisao.dataDemissao'));
  assert.ok(result.missingPaths.includes('indenizacoesMultas.multaArt477'));
  assert.ok(result.missingPaths.includes('indenizacoesMultas.danosMorais'));

  // Salário com baixa confiança (<0.75) vira pendente crítico
  assert.equal(result.fieldStates['contratoRescisao.salarioBase'].needs_review, true);
  assert.ok(result.pendingCriticalPaths.includes('contratoRescisao.salarioBase'));
  assert.ok(result.pendingCriticalPaths.includes('contratoRescisao.dataDemissao'));

  // Aceitar campo a campo remove apenas o campo aceito da lista crítica
  const afterAcceptSalary = acceptSingleAiField(result.fieldStates, 'contratoRescisao.salarioBase');
  const remainingCritical = getPendingCriticalReviewFields(afterAcceptSalary).map((f) => f.fieldPath);
  assert.ok(!remainingCritical.includes('contratoRescisao.salarioBase'));
  assert.ok(remainingCritical.includes('contratoRescisao.dataDemissao'));
});

test('Sentença/Acórdão (prioridade ao dispositivo): exclui verbas indeferidas, separa obrigações de fazer e alerta adicional noturno com 0h', () => {
  const baseline = buildDefaultTrabalhistaForm('2026-09-15');
  baseline.indenizacoesMultas.danosMorais = 5000; // Mesmo que houvesse valor anterior, dispositivo indeferiu!

  const sentencaPayload = {
    tipoDocumento: 'sentenca_acordao',
    verbasDeferidas: ['Adicional noturno', 'Acúmulo de função 30%'],
    verbasIndeferidas: ['Diferenças salariais', 'Danos morais'],
    contratoRescisao: {
      dataAdmissao: { value: '2024-01-15', confidence: 0.96, source_quote: 'Admissão 15/01/2024', needs_review: false },
      dataDemissao: { value: '2026-06-20', confidence: 0.96, source_quote: 'Dispensa 20/06/2026', needs_review: false },
      motivoDesligamento: { value: 'sem_justa_causa', confidence: 0.95, source_quote: 'Sem justa causa', needs_review: false },
      salarioBase: { value: 3000, confidence: 0.95, source_quote: 'R$ 3.000,00', needs_review: false },
    },
    jornadaAdicionais: {
      // IA deixou adicionalNoturnoHorasMensais como 0 / null apesar de constar como deferido!
      adicionalNoturnoHorasMensais: { value: 0, confidence: 0.4, source_quote: 'A apurar em liquidação', needs_review: false },
      acumuloDesvioAtivo: { value: true, confidence: 0.92, source_quote: 'Plus de 30%', needs_review: false },
      acumuloDesvioPercentual: { value: 30, confidence: 0.92, source_quote: '30% sobre salário-base', needs_review: false },
      acumuloDesvioMeses: { value: 24, confidence: 0.9, source_quote: 'Todo contrato', needs_review: false },
      acumuloCompoeBaseRescisoria: { value: true, confidence: 0.9, source_quote: 'Com reflexos nas rescisórias', needs_review: false },
    },
    diferencasAbatimentos: {
      // Mesmo se LLM enviar itens de diferenças salariais, o guardrail do dispositivo bloqueia porque está em verbasIndeferidas!
      itens: [
        {
          competencia: '2025-10',
          descricao: 'Diferença salarial pleiteada na inicial',
          valorDevido: 800,
          valorAbatido: 0,
          incideFgts: true,
          confidence: 0.6,
          source_quote: 'Inicial fl. 4',
          needs_review: true,
        },
      ],
    },
    indenizacoesMultas: {
      danosMorais: { value: 10000, confidence: 0.5, source_quote: 'Pedido inicial', needs_review: true },
      seguroDesempregoIndenizado: { value: false, confidence: 0.9, source_quote: 'Entrega de guias apenas', needs_review: false },
      obrigacoesFazerAlvara: {
        anotacaoCtps: { value: true, confidence: 0.94, source_quote: 'Retificar CTPS em 5 dias', needs_review: false },
        fgtsDepositoAlvara: { value: true, confidence: 0.94, source_quote: 'Expeça-se alvará para saque do FGTS', needs_review: false },
        seguroDesempregoGuias: { value: true, confidence: 0.94, source_quote: 'Fornecer guias de seguro-desemprego', needs_review: false },
      },
    },
    resumoDocumento: 'Dispositivo: defere adicional noturno e acúmulo de função 30%; indefere diferenças salariais e danos morais; determina retificação de CTPS e alvará de FGTS/seguro-desemprego.',
    conflitosDetectados: [],
  };

  const applied = applyPdfAutofillToSections(baseline, sentencaPayload);
  assert.equal(applied.valid, true);
  assert.equal(applied.tipoDocumento, 'sentenca_acordao');

  // (a) Verbas indeferidas excluídas deterministicamente
  assert.equal(applied.nextForm.diferencasAbatimentos.itens.length, 0);
  assert.equal(applied.nextForm.indenizacoesMultas.danosMorais, 0);

  // (b) Obrigações de fazer/alvará ligadas em flag separada, fora do líquido direto
  assert.equal(applied.nextForm.indenizacoesMultas.obrigacoesFazerAlvara.anotacaoCtps, true);
  assert.equal(applied.nextForm.indenizacoesMultas.obrigacoesFazerAlvara.fgtsDepositoAlvara, true);
  assert.equal(applied.nextForm.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias, true);
  assert.equal(applied.nextForm.indenizacoesMultas.seguroDesempregoIndenizado, false);
  assert.equal(applied.nextForm.liquidacaoHonorarios.isolarFgtsDepositado, true);

  // (c) Adicional noturno deferido com horas = 0 NÃO pode passar silenciosamente!
  const noturnoState = applied.fieldStates['jornadaAdicionais.adicionalNoturnoHorasMensais'];
  assert.ok(noturnoState);
  assert.equal(noturnoState.needs_review, true);
  assert.equal(noturnoState.conflict, true);
  assert.ok(applied.pendingCriticalPaths.includes('jornadaAdicionais.adicionalNoturnoHorasMensais'));
  assert.ok(applied.alertasLequeB.some((a) => /adicional noturno/i.test(a)));

  // Ao calcular, obrigações de fazer aparecem listadas à parte e não somam R$ no líquido
  const calc = calculateTrabalhistaLiquidation(applied.nextForm);
  assert.equal(calc.obrigacoesFazerAtivas.length, 3);
  assert.equal(calc.linhas.find((l) => l.id === 'ind-seguro-desemprego'), undefined);
  assert.equal(calc.linhas.find((l) => l.id === 'ind-danos-morais'), undefined);
  assert.equal(calc.fgtsIsoladoDoLiquido, true);
});

test('Autofill PDF com Conflito de Valores: detecta conflito explícito e cronológico, bloqueia exportação e registra override manual no audit log', () => {
  const baseline = buildDefaultTrabalhistaForm('2026-09-01');

  const conflictingPayload = {
    contratoRescisao: {
      dataAdmissao: {
        value: '2025-10-01',
        confidence: 0.9,
        source_quote: 'Admissão em 01/10/2025 (fl. 3)',
        needs_review: false,
      },
      dataDemissao: {
        value: '2025-05-10', // Erro cronológico: anterior à admissão!
        confidence: 0.88,
        source_quote: 'Baixa em 10/05/2025 (fl. 4)',
        needs_review: false,
      },
      salarioBase: {
        value: 5200,
        confidence: 0.72,
        source_quote: 'Petição inicial cita R$ 5.200,00; TRCT cita R$ 4.800,00',
        needs_review: true,
        conflict: true,
        conflict_note: 'Divergência entre inicial (R$ 5.200,00) e TRCT (R$ 4.800,00).',
      },
    },
    resumoDocumento: 'Documento com divergência salarial e erro de datas.',
    conflitosDetectados: ['Salário divergente entre inicial e TRCT'],
  };

  const result = applyPdfAutofillToSections(baseline, conflictingPayload);
  assert.equal(result.valid, true);
  assert.ok(result.conflictPaths.includes('contratoRescisao.salarioBase'));
  assert.ok(result.conflictPaths.includes('contratoRescisao.dataDemissao'));
  assert.ok(result.pendingCriticalPaths.includes('contratoRescisao.salarioBase'));
  assert.ok(result.pendingCriticalPaths.includes('contratoRescisao.dataDemissao'));
  assert.equal(result.fieldStates['contratoRescisao.dataDemissao'].conflict, true);

  // Advogado revisa manualmente o salário e registra no Audit Log
  const initialAuditLog: ExtractionAuditLog = {
    id: 'audit-test-1',
    fileHashSha256: 'a'.repeat(64),
    fileName: 'sentenca_conflito.pdf',
    fileSizeBytes: 245120,
    promptVersion: TRABALHISTA_PROMPT_VERSION,
    engine: 'gemini',
    modelUsed: 'gemini-3.5-flash-lite',
    extractedAt: '2026-09-01T12:00:00.000Z',
    fieldsExtractedCount: result.appliedPaths.length,
    fieldsNeedsReviewCount: result.pendingCriticalPaths.length,
    conflictsCount: result.conflictPaths.length,
    manualOverrides: [],
  };

  const override = recordManualFieldOverride({
    fieldStates: result.fieldStates,
    auditLog: initialAuditLog,
    fieldPath: 'contratoRescisao.salarioBase',
    previousValue: 5200,
    newValue: 4800,
  });

  assert.equal(override.fieldStates['contratoRescisao.salarioBase'].status, 'manual_override');
  assert.equal(override.fieldStates['contratoRescisao.salarioBase'].conflict, false);
  assert.equal(override.auditLog?.manualOverrides.length, 1);
  assert.equal(override.auditLog?.manualOverrides[0].previousValue, 5200);
  assert.equal(override.auditLog?.manualOverrides[0].newValue, 4800);
});

test('Autofill Payload Inválido: rejeita schema malformado via Zod sem corromper formulário atual', () => {
  const baseline = buildDefaultTrabalhistaForm('2026-09-01');
  const invalidPayload = {
    contratoRescisao: {
      dataAdmissao: { value: '10/01/2024', confidence: 0.9, source_quote: null, needs_review: false },
      salarioBase: { value: -500, confidence: 0.9, source_quote: null, needs_review: false },
    },
    liquidacaoHonorarios: {
      honorariosSucumbenciaPct: { value: 30, confidence: 0.9, source_quote: null, needs_review: false },
    },
  };

  const result = applyPdfAutofillToSections(baseline, invalidPayload);
  assert.equal(result.valid, false);
  assert.ok(result.validationErrors.length >= 3);
  assert.deepEqual(result.nextForm, baseline);
});

// ============================================================================
// 2. TESTES DO MOTOR DETERMINÍSTICO EM CENTAVOS INTEIROS (REGRAS CLT / PJe-CALC)
// ============================================================================

test('Aritmética exata em centavos: elimina imprecisão de ponto flutuante IEEE-754', () => {
  assert.equal(toCents(0.1) + toCents(0.2), 30);
  assert.equal(fromCents(toCents(0.1) + toCents(0.2)), 0.3);
  assert.equal(applyPctCents(toCents(1621.0), 8), 12968);
  assert.equal(mulRatioCents(toCents(3000.0), 1, 3), 100000);
});

test('Base composta (acúmulo 30% integrando rescisórias): exibe base real na coluna BASE e reflete em saldo, aviso, 13º e férias + 1/3', () => {
  const form = buildDefaultTrabalhistaForm('2026-06-15');
  form.contratoRescisao = {
    ...form.contratoRescisao,
    identificacao: 'Base Composta Acúmulo 30%',
    dataAdmissao: '2024-03-01',
    dataDemissao: '2026-06-15',
    motivoDesligamento: 'sem_justa_causa',
    salarioBase: 3000,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    feriasVencidasPeriodos: 1,
    saldoFgtsInformado: 6000,
  };
  form.jornadaAdicionais.incluirVerbasMerito = true;
  form.jornadaAdicionais.acumuloDesvioAtivo = true;
  form.jornadaAdicionais.acumuloDesvioPercentual = 30; // + R$ 900,00 -> base composta R$ 3.900,00
  form.jornadaAdicionais.acumuloDesvioMeses = 24;
  form.jornadaAdicionais.acumuloCompoeBaseRescisoria = true;

  const res = calculateTrabalhistaLiquidation(form);

  // Base composta exata: 3000 + 900 = 3900,00 (390000 cents)
  assert.equal(res.salarioBaseCents, 300000);
  assert.equal(res.plusAcumuloBaseRescisoriaCents, 90000);
  assert.equal(res.remuneracaoBaseRescisoriaCents, 390000);

  // Coluna BASE de todas as verbas rescisórias exibe exatamente a base composta real!
  const saldo = res.linhas.find((l) => l.id === 'res-saldo-salario');
  const aviso = res.linhas.find((l) => l.id === 'res-aviso-previo');
  const decimo = res.linhas.find((l) => l.id === 'res-13-proporcional');
  const feriasVenc = res.linhas.find((l) => l.id === 'res-ferias-vencidas');
  const feriasProp = res.linhas.find((l) => l.id === 'res-ferias-proporcionais');

  assert.equal(saldo?.baseCents, 390000);
  assert.equal(saldo?.subtotalCents, mulRatioCents(390000, 15, 30)); // R$ 1.950,00
  assert.equal(aviso?.baseCents, 390000);
  assert.equal(aviso?.subtotalCents, mulRatioCents(390000, 36, 30)); // 36d (2 anos) = R$ 4.680,00
  assert.equal(decimo?.baseCents, 390000);
  assert.equal(feriasVenc?.baseCents, 390000);
  assert.equal(feriasVenc?.subtotalCents, 390000 + mulRatioCents(390000, 1, 3)); // R$ 5.200,00
  assert.equal(feriasProp?.baseCents, 390000);
});

test('Multa Art. 467 dinâmica pelas linhas marcadas e bloqueio sem atualização monetária', () => {
  const form = buildDefaultTrabalhistaForm('2026-06-15');
  form.contratoRescisao = {
    ...form.contratoRescisao,
    identificacao: 'Art. 467 Dinâmico',
    dataAdmissao: '2024-01-10',
    dataDemissao: '2026-06-15',
    motivoDesligamento: 'sem_justa_causa',
    salarioBase: 3000,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    feriasVencidasPeriodos: 0,
    saldoFgtsInformado: 5000,
  };
  form.jornadaAdicionais.incluirVerbasMerito = false;
  form.indenizacoesMultas.multaArt467 = true;
  form.indenizacoesMultas.baseIncontroversaArt467 = null; // usa linhas marcadas dinamicamente
  form.indenizacoesMultas.linhasIncontroversasArt467 = ['res-saldo-salario', 'res-13-proporcional'];

  // Liquidação posterior à demissão sem atualização monetária -> semAtualizacaoMonetaria = true
  form.liquidacaoHonorarios.dataBaseLiquidacao = '2026-10-01';
  form.liquidacaoHonorarios.correcaoAcumuladaPct = 0;

  const res = calculateTrabalhistaLiquidation(form);
  const saldoCents = res.linhas.find((l) => l.id === 'res-saldo-salario')?.subtotalCents ?? 0;
  const decimoCents = res.linhas.find((l) => l.id === 'res-13-proporcional')?.subtotalCents ?? 0;

  assert.equal(res.baseIncontroversaArt467ComputadaCents, saldoCents + decimoCents);
  assert.equal(
    res.linhas.find((l) => l.id === 'multa-art-467')?.subtotalCents,
    applyPctCents(saldoCents + decimoCents, 50)
  );
  assert.equal(res.semAtualizacaoMonetaria, true);
  assert.ok(res.avisoAtualizacaoMonetaria?.includes('sem atualização monetária'));

  // Ao informar correção acumulada > 0, desbloqueia
  form.liquidacaoHonorarios.correcaoAcumuladaPct = 4.25;
  const resAtualizado = calculateTrabalhistaLiquidation(form);
  assert.equal(resAtualizado.semAtualizacaoMonetaria, false);
  assert.equal(resAtualizado.avisoAtualizacaoMonetaria, null);
});

test('Regra Rescisória — Dispensa sem Justa Causa + Lei 12.506/2011 (3 anos = 39 dias de aviso)', () => {
  const form = buildDefaultTrabalhistaForm('2026-06-15');
  form.contratoRescisao = {
    ...form.contratoRescisao,
    identificacao: 'Caso Padrão SJC',
    dataAdmissao: '2023-03-01',
    dataDemissao: '2026-06-15',
    motivoDesligamento: 'sem_justa_causa',
    salarioBase: 3000,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    feriasVencidasPeriodos: 1,
    saldoFgtsInformado: 10000,
  };
  form.jornadaAdicionais.incluirVerbasMerito = false;
  form.liquidacaoHonorarios.incluirHonorariosSucumbencia = true;
  form.liquidacaoHonorarios.honorariosSucumbenciaPct = 15;

  assert.equal(calculateFullYears('2023-03-01', '2026-06-15'), 3);
  assert.equal(calculateProportionalNoticeDays('2023-03-01', '2026-06-15'), 39);

  const res = calculateTrabalhistaLiquidation(form);

  assert.equal(res.linhas.find((l) => l.id === 'res-saldo-salario')?.subtotalCents, 150000);
  assert.equal(res.diasAvisoPrevio, 39);
  assert.equal(res.linhas.find((l) => l.id === 'res-aviso-previo')?.subtotalCents, 390000);
  assert.equal(res.dataFinalProjetada, '2026-07-24');
  assert.equal(calculateThirteenthAvos('2023-03-01', '2026-07-24'), 7);
  assert.equal(res.avos13, 7);
  assert.equal(res.linhas.find((l) => l.id === 'res-13-proporcional')?.subtotalCents, 175000);
  assert.equal(res.linhas.find((l) => l.id === 'res-ferias-vencidas')?.subtotalCents, 400000);
  assert.equal(calculateProportionalVacationAvos('2023-03-01', '2026-07-24'), 5);
  assert.equal(res.linhas.find((l) => l.id === 'res-ferias-proporcionais')?.subtotalCents, 166667);
  assert.equal(res.verbasRescisoriasBrutoCents, 1281667);
  assert.equal(res.linhas.find((l) => l.id === 'fgts-rescisorias')?.subtotalCents, 57200);
  assert.equal(res.linhas.find((l) => l.id === 'fgts-multa')?.subtotalCents, 422880);
  assert.equal(res.fgtsEMultasCents, 57200 + 422880);
  assert.equal(res.honorariosSucumbenciaCents, applyPctCents(res.honorariosBaseComputavelCents, 15));
});

test('Regra Rescisória — Acordo Mútuo (Art. 484-A CLT) e Justa Causa (Art. 482 CLT)', () => {
  const formAcordo = buildDefaultTrabalhistaForm('2026-05-30');
  formAcordo.contratoRescisao = {
    ...formAcordo.contratoRescisao,
    identificacao: 'Acordo 484-A',
    dataAdmissao: '2024-05-01',
    dataDemissao: '2026-05-30',
    motivoDesligamento: 'acordo_484a',
    salarioBase: 3000,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: false,
    feriasVencidasPeriodos: 0,
    saldoFgtsInformado: 5000,
  };
  formAcordo.jornadaAdicionais.incluirVerbasMerito = false;

  const resAcordo = calculateTrabalhistaLiquidation(formAcordo);
  assert.equal(resAcordo.linhas.find((l) => l.id === 'res-aviso-previo')?.subtotalCents, 180000);
  const fgtsResc = resAcordo.linhas.find((l) => l.id === 'fgts-rescisorias')?.subtotalCents ?? 0;
  assert.equal(
    resAcordo.linhas.find((l) => l.id === 'fgts-multa')?.subtotalCents,
    applyPctCents(500000 + fgtsResc, 20)
  );

  const formJc = buildDefaultTrabalhistaForm('2026-04-20');
  formJc.contratoRescisao = {
    ...formJc.contratoRescisao,
    identificacao: 'Justa Causa',
    dataAdmissao: '2023-01-10',
    dataDemissao: '2026-04-20',
    motivoDesligamento: 'justa_causa',
    salarioBase: 3000,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    feriasVencidasPeriodos: 1,
    saldoFgtsInformado: 8000,
  };
  formJc.jornadaAdicionais.incluirVerbasMerito = false;

  const resJc = calculateTrabalhistaLiquidation(formJc);
  assert.equal(resJc.linhas.find((l) => l.id === 'res-saldo-salario')?.subtotalCents, 200000);
  assert.equal(resJc.linhas.find((l) => l.id === 'res-ferias-vencidas')?.subtotalCents, 400000);
  assert.equal(resJc.linhas.find((l) => l.id === 'res-aviso-previo'), undefined);
  assert.equal(resJc.linhas.find((l) => l.id === 'res-13-proporcional'), undefined);
  assert.equal(resJc.linhas.find((l) => l.id === 'res-ferias-proporcionais'), undefined);
  assert.equal(resJc.fgtsEMultasCents, 0);
  assert.equal(resJc.verbasRescisoriasBrutoCents, 600000);
});

test('Invariantes PJe-Calc: (i) soma das linhas === subtotal por grupo e (ii) base dos honorários === base exibida', () => {
  const form = buildDefaultTrabalhistaForm('2026-08-10');
  form.contratoRescisao = {
    ...form.contratoRescisao,
    identificacao: 'Invariantes Completas',
    dataAdmissao: '2024-08-10',
    dataDemissao: '2026-08-10',
    motivoDesligamento: 'sem_justa_causa',
    salarioBase: 4400,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    feriasVencidasPeriodos: 1,
    saldoFgtsInformado: 9000,
  };
  form.jornadaAdicionais = {
    ...form.jornadaAdicionais,
    incluirVerbasMerito: true,
    mesesApuracao: 12,
    divisorMensal: 220,
    horasExtras50Mensais: 10,
    horasExtras100Mensais: 5,
    adicionalNoturnoHorasMensais: 10,
    adicionalNoturnoPercentual: 20,
    aplicarHoraNoturnaReduzida: true,
    incluirReflexosDsr: true,
    dsrPercentual: 16.67,
    adicionalRisco: 'periculosidade_30',
    adicionalRiscoCompoeBaseRescisoria: false,
    salarioMinimoReferencia: 1621,
    acumuloDesvioAtivo: true,
    acumuloDesvioPercentual: 10,
    acumuloDesvioMeses: 10,
    acumuloCompoeBaseRescisoria: false,
  };
  form.diferencasAbatimentos = {
    itens: [
      {
        id: 'c1',
        competencia: '2026-01',
        descricao: 'Diferença salarial piso CCT',
        valorDevido: 1000,
        valorAbatido: 400,
        incideFgts: true,
      },
      {
        id: 'c2',
        competencia: '2026-02',
        descricao: 'Adiantamento quitado a maior',
        valorDevido: 500,
        valorAbatido: 800, // limitado ao devido -> 0
        incideFgts: true,
      },
    ],
  };
  form.indenizacoesMultas = {
    seguroDesempregoIndenizado: true,
    seguroDesempregoParcelas: 4,
    seguroDesempregoValorParcela: 2000,
    multaArt477: true,
    multaArt467: true,
    linhasIncontroversasArt467: [...RESCISORIA_LINE_IDS],
    baseIncontroversaArt467: null,
    danosMorais: 10000,
    outrasIndenizacoes: 1500,
    outrasIndenizacoesDescricao: 'Indenização de estabilidade',
    obrigacoesFazerAlvara: {
      anotacaoCtps: true,
      fgtsDepositoAlvara: false,
      seguroDesempregoGuias: false,
      observacao: '',
    },
  };
  form.liquidacaoHonorarios = {
    ...form.liquidacaoHonorarios,
    dataBaseLiquidacao: '2026-09-10',
    indiceCorrecao: 'IPCA-E',
    correcaoAcumuladaPct: 5,
    jurosMoraMensalPct: 1,
    mesesJurosMora: 6,
    incluirHonorariosSucumbencia: true,
    honorariosSucumbenciaPct: 10,
    linhasBaseFgtsRescisorio: [...FGTS_RESCISORIO_DEFAULT_LINE_IDS],
    isolarInssPatronal: true,
    isolarFgtsDepositado: true,
  };

  for (const isolar of [true, false]) {
    const testForm = {
      ...form,
      liquidacaoHonorarios: {
        ...form.liquidacaoHonorarios,
        isolarInssPatronal: isolar,
        isolarFgtsDepositado: isolar,
      },
    };
    const res = calculateTrabalhistaLiquidation(testForm);

    // (i) INVARIANTE: soma exata das linhas === subtotal de CADA um dos 5 grupos
    const groups: LiquidationGroup[] = ['rescisoria', 'fgts_multas', 'merito', 'encargos', 'honorarios'];
    for (const g of groups) {
      const somaLinhasGrupo = res.linhas
        .filter((l) => l.grupo === g)
        .reduce((acc, l) => acc + l.subtotalCents, 0);
      assert.equal(somaLinhasGrupo, res.totaisPorGrupoCents[g]);
    }
    assert.equal(res.verbasRescisoriasBrutoCents, res.totaisPorGrupoCents.rescisoria);
    assert.equal(res.fgtsEMultasCents, res.totaisPorGrupoCents.fgts_multas);
    assert.equal(res.verbasMeritoReclamacaoCents, res.totaisPorGrupoCents.merito);
    assert.equal(res.encargosTotaisCents, res.totaisPorGrupoCents.encargos);
    assert.equal(res.honorariosSucumbenciaCents, res.totaisPorGrupoCents.honorarios);

    // (ii) INVARIANTE: base dos honorários === base exibida na linha === soma(linhas computáveis) + correção + juros
    const somaLinhasHonorarios = res.honorariosBaseLinhas.reduce((acc, l) => acc + l.subtotalCents, 0);
    assert.equal(somaLinhasHonorarios, res.principalBrutoCents);
    const baseEsperadaHonorarios =
      somaLinhasHonorarios + res.correcaoMonetariaCents + res.jurosMoraCents;
    assert.equal(res.honorariosBaseComputavelCents, baseEsperadaHonorarios);

    const linhaHonorarios = res.linhas.find((l) => l.id === 'hon-sucumbencia');
    assert.ok(linhaHonorarios);
    assert.equal(linhaHonorarios.baseCents, res.honorariosBaseComputavelCents);
    assert.equal(
      linhaHonorarios.subtotalCents,
      applyPctCents(res.honorariosBaseComputavelCents, testForm.liquidacaoHonorarios.honorariosSucumbenciaPct)
    );
    assert.equal(res.honorariosSucumbenciaCents, linhaHonorarios.subtotalCents);
  }

  // Sanidade INSS e texto de exportação com auditoria
  assert.equal(calculateProgressiveInssCents(0), 0);
  const resFinal = calculateTrabalhistaLiquidation(form);
  const audit: ExtractionAuditLog = {
    id: 'audit-pet-1',
    fileHashSha256: 'b'.repeat(64),
    fileName: 'sentenca_teste.pdf',
    fileSizeBytes: 102400,
    promptVersion: TRABALHISTA_PROMPT_VERSION,
    engine: 'gemini',
    modelUsed: 'gemini-3.5-flash-lite',
    extractedAt: '2026-08-10T10:00:00.000Z',
    fieldsExtractedCount: 14,
    fieldsNeedsReviewCount: 0,
    conflictsCount: 0,
    manualOverrides: [],
  };
  const texto = formatLiquidationForPetition(form, resFinal, audit);
  assert.ok(texto.includes('OBRIGAÇÕES DE FAZER / ALVARÁ'));
  assert.ok(texto.includes('TRILHA DE AUDITORIA DA EXTRAÇÃO'));
  assert.ok(texto.includes('b'.repeat(64)));
});

// ============================================================================
// 3. TESTES DE REGRESSÃO — DIÁRIO->MENSAL, PERÍODO DO PLUS, BASES E RECONCILIAÇÃO
// ============================================================================

test('Normalização salário diário -> mensal (R$ 130/dia × 30 = R$ 3.900): descarta inicial divergente, gera badge Revisão IA e unifica base do acúmulo', () => {
  const baseline = buildDefaultTrabalhistaForm('2024-01-15');
  baseline.contratoRescisao.salarioBase = 3200; // valor default/inicial que NÃO pode vazar silenciosamente

  const payloadDiario = {
    tipoDocumento: 'sentenca_acordao',
    verbasDeferidas: ['Acúmulo de função 30%'],
    verbasIndeferidas: [],
    contratoRescisao: {
      dataAdmissao: { value: '2023-08-01', confidence: 0.95, source_quote: 'Admissão 01/08/2023', needs_review: false },
      dataDemissao: { value: '2024-01-15', confidence: 0.95, source_quote: 'Dispensa 15/01/2024', needs_review: false },
      motivoDesligamento: { value: 'sem_justa_causa', confidence: 0.95, source_quote: 'Sem justa causa', needs_review: false },
      salarioUnidade: { value: 'diario', confidence: 0.95, source_quote: 'diária de R$ 130,00', needs_review: true },
      salarioDiario: { value: 130, confidence: 0.95, source_quote: 'R$ 130,00/dia', needs_review: true },
      salarioBase: { value: 3200, confidence: 0.6, source_quote: 'Inicial mencionava R$ 3.200,00', needs_review: true },
    },
    jornadaAdicionais: {
      acumuloDesvioAtivo: { value: true, confidence: 0.92, source_quote: 'Acúmulo de função 30%', needs_review: false },
      acumuloDesvioPercentual: { value: 30, confidence: 0.92, source_quote: '30% sobre o salário', needs_review: false },
      acumuloPeriodoInicio: { value: '2023-08', confidence: 0.9, source_quote: 'De 08/2023 a 01/2024', needs_review: false },
      acumuloPeriodoFim: { value: '2024-01', confidence: 0.9, source_quote: 'De 08/2023 a 01/2024', needs_review: false },
      acumuloCompoeBaseRescisoria: { value: false, confidence: 0.9, source_quote: 'Sem reflexo composto', needs_review: false },
    },
    resumoDocumento: 'Sentença fixou salário diário de R$ 130,00 e acúmulo de 30% de 08/2023 a 01/2024.',
    conflitosDetectados: [],
  };

  const applied = applyPdfAutofillToSections(baseline, payloadDiario);
  assert.equal(applied.valid, true);
  assert.equal(applied.nextForm.contratoRescisao.salarioUnidade, 'diario');
  assert.equal(applied.nextForm.contratoRescisao.salarioDiarioInformado, 130);
  assert.equal(applied.nextForm.contratoRescisao.salarioBase, 3900); // 130 * 30, descartou 3200

  const salState = applied.fieldStates['contratoRescisao.salarioBase'];
  assert.equal(salState.badgeOverride, 'Revisão IA (diário → mensal)');
  assert.equal(salState.needs_review, true);
  assert.equal(salState.conflict, true); // detectou divergência vs 3200 da inicial

  const calc = calculateTrabalhistaLiquidation(applied.nextForm);
  assert.equal(calc.salarioMensalReferenciaCents, 390000);
  assert.equal(calc.linhas.find((l) => l.id === 'res-saldo-salario')?.baseCents, 390000);

  // Plus salarial 30% sobre R$ 3.900,00 = R$ 1.170,00/mês (NUNCA sobre R$ 3.200!)
  // Período 08/2023 a 01/2024 com rescisão em 15/01/2024:
  // 5 competências integrais (08,09,10,11,12/2023) = R$ 5.850,00 + 15/30 em 01/2024 = R$ 585,00 -> R$ 6.435,00 exatos!
  const periodCheck = calculatePeriodCompetenceUnits({
    startYm: '2023-08',
    endYm: '2024-01',
    dismissalIso: '2024-01-15',
    mensalCents: 117000,
  });
  assert.equal(periodCheck.competenciasIntegrais, 5);
  assert.equal(periodCheck.diasProporcionaisRescisao, 15);
  assert.equal(periodCheck.principalCents, 643500);

  const acumuloLine = calc.linhas.find((l) => l.id === 'mer-acumulo-desvio');
  assert.ok(acumuloLine);
  assert.equal(acumuloLine.baseCents, 643500);
  assert.ok(acumuloLine.competenciaOuAvos.includes('08/2023 a 01/2024 (5m + 15/30d)'));
});

test('Auditoria completa de bases (FGTS, Art. 467 e Honorários) e Reconciliação Matemática Exata (residual === 0)', () => {
  const form = buildDefaultTrabalhistaForm('2026-08-15');
  form.contratoRescisao = {
    ...form.contratoRescisao,
    dataAdmissao: '2024-02-01',
    dataDemissao: '2026-08-15',
    motivoDesligamento: 'sem_justa_causa',
    salarioUnidade: 'mensal',
    salarioDiarioInformado: null,
    salarioBase: 4000,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    feriasVencidasPeriodos: 1,
    saldoFgtsInformado: 8000,
  };
  form.indenizacoesMultas.multaArt467 = true;
  form.indenizacoesMultas.baseIncontroversaArt467 = null;
  form.indenizacoesMultas.linhasIncontroversasArt467 = ['res-saldo-salario', 'res-aviso-previo'];
  form.liquidacaoHonorarios.linhasBaseFgtsRescisorio = [
    'res-saldo-salario',
    'res-aviso-previo',
    'res-13-proporcional',
  ];
  form.liquidacaoHonorarios.dataBaseLiquidacao = '2026-10-15';
  form.liquidacaoHonorarios.correcaoAcumuladaPct = 3.5;
  form.liquidacaoHonorarios.jurosMoraMensalPct = 1;
  form.liquidacaoHonorarios.mesesJurosMora = 2;
  form.liquidacaoHonorarios.honorariosSucumbenciaPct = 12;

  for (const isolar of [true, false]) {
    const scenario = {
      ...form,
      liquidacaoHonorarios: {
        ...form.liquidacaoHonorarios,
        isolarInssPatronal: isolar,
        isolarFgtsDepositado: isolar,
      },
    };
    const res = calculateTrabalhistaLiquidation(scenario);

    // 1. baseFGTSRescisorio derivada exatamente das linhas marcadas
    const expectedFgtsBase = res.baseFgtsRescisorioAudit.linhas.reduce(
      (acc, l) => acc + l.subtotalCents,
      0
    );
    assert.equal(res.baseFgtsRescisorioAudit.totalBaseCents, expectedFgtsBase);
    assert.deepEqual(
      res.baseFgtsRescisorioAudit.linhas.map((l) => l.id),
      ['res-saldo-salario', 'res-aviso-previo', 'res-13-proporcional']
    );
    assert.equal(res.linhas.find((l) => l.id === 'fgts-rescisorias')?.baseCents, expectedFgtsBase);
    assert.ok(formatBaseAuditTooltip('FGTS', res.baseFgtsRescisorioAudit).includes('[res-saldo-salario]'));

    // 2. baseMulta467 derivada exatamente das linhas marcadas
    const expected467Base = res.baseMulta467Audit.linhas.reduce((acc, l) => acc + l.subtotalCents, 0);
    assert.equal(res.baseMulta467Audit.totalBaseCents, expected467Base);
    assert.deepEqual(
      res.baseMulta467Audit.linhas.map((l) => l.id),
      ['res-saldo-salario', 'res-aviso-previo']
    );
    assert.equal(res.linhas.find((l) => l.id === 'multa-art-467')?.baseCents, expected467Base);

    // 3. baseHonorarios derivada exatamente das linhas computáveis + correção + juros
    const expectedHonBase =
      res.baseHonorariosAudit.linhas.reduce((acc, l) => acc + l.subtotalCents, 0) +
      res.baseHonorariosAudit.extraCents.reduce((acc, ex) => acc + ex.cents, 0);
    assert.equal(res.baseHonorariosAudit.totalBaseCents, expectedHonBase);
    assert.equal(res.linhas.find((l) => l.id === 'hon-sucumbencia')?.baseCents, expectedHonBase);

    // 4. Reconciliação matemática exata (ZERO diferença residual)
    assert.equal(res.reconciliacao.diferencaResidualTotalGeralCents, 0);
    assert.equal(res.reconciliacao.diferencaResidualLiquidoCents, 0);
    assert.equal(
      res.reconciliacao.totalGeralLiquidadoCents,
      res.reconciliacao.principalBrutoCents +
        res.reconciliacao.correcaoMonetariaCents +
        res.reconciliacao.jurosMoraCents +
        res.reconciliacao.honorariosSucumbenciaCents +
        res.reconciliacao.inssPatronalIntegradoCents
    );
    assert.equal(
      res.reconciliacao.creditoLiquidoReclamanteCents +
        res.reconciliacao.deducaoInssEmpregadoCents +
        res.reconciliacao.deducaoFgtsVinculadoCents,
      res.reconciliacao.totalAtualizadoCents
    );
  }
});

test('Adicional noturno com Estimativa rápida exibe tag explícita [Estimativa] na linha e na exportação', () => {
  const form = buildDefaultTrabalhistaForm('2026-08-15');
  form.jornadaAdicionais.incluirVerbasMerito = true;
  form.jornadaAdicionais.adicionalNoturnoHorasMensais = 44;
  form.jornadaAdicionais.adicionalNoturnoEstimativaAtiva = true;
  form.jornadaAdicionais.adicionalNoturnoEstimativaLabel = '2h/dia × 22d';

  const res = calculateTrabalhistaLiquidation(form);
  const noturnoLine = res.linhas.find((l) => l.id === 'mer-adicional-noturno');
  assert.ok(noturnoLine);
  assert.equal(noturnoLine.isEstimativa, true);
  assert.ok(noturnoLine.verba.includes('[Estimativa: 2h/dia × 22d]'));

  const texto = formatLiquidationForPetition(form, res, null);
  assert.ok(texto.includes('[Estimativa: 2h/dia × 22d]'));
});

// ============================================================================
// 4. CENÁRIOS OBRIGATÓRIOS — 13º POR ANO CIVIL, EXCLUSIVIDADE ALVARÁ E RECONCILIAÇÃO
// ============================================================================

test('Cenário 1: vínculo 01/07/2023 a 10/01/2024 com aviso projetado até 09/02/2024 -> 13º por ano civil (2023 + 2024 c/ proj., nunca apenas 1/12)', () => {
  const form = buildDefaultTrabalhistaForm('2024-01-10');
  form.contratoRescisao = {
    ...form.contratoRescisao,
    identificacao: 'Vínculo sem CTPS 01/07/2023 a 10/01/2024',
    dataAdmissao: '2023-07-01',
    dataDemissao: '2024-01-10',
    motivoDesligamento: 'sem_justa_causa',
    salarioUnidade: 'mensal',
    salarioDiarioInformado: null,
    salarioBase: 3600,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    decimoTerceiroAnosAnterioresQuitado: false, // 2023 não quitado (ex.: vínculo sem CTPS)
    feriasVencidasPeriodos: 0,
    saldoFgtsInformado: null,
  };
  form.jornadaAdicionais.incluirVerbasMerito = false;

  const res = calculateTrabalhistaLiquidation(form);

  // Aviso prévio de 30 dias projeta 10/01/2024 -> 09/02/2024
  assert.equal(res.diasAvisoPrevio, 30);
  assert.equal(res.dataFinalProjetada, '2024-02-09');

  // 2023 (01/07 a 31/12): 6/12 avos + 2024 (01/01 a 09/02 c/ proj.): 1/12 avo = 7/12 avos (NUNCA apenas 1/12!)
  assert.equal(res.avos13PorAno.length, 2);
  assert.deepEqual(res.avos13PorAno[0], { ano: 2023, avos: 6, incluiProjecao: false });
  assert.deepEqual(res.avos13PorAno[1], { ano: 2024, avos: 1, incluiProjecao: true });
  assert.equal(res.avos13, 7);
  assert.ok(res.avos13Detalhe.includes('6/12 (2023)'));
  assert.ok(res.avos13Detalhe.includes('1/12 (2024 c/ proj.)'));
  assert.ok(res.avos13Detalhe.includes('7/12 avos'));

  // Linha da memória sincronizada com o card (3600 / 12 * 7 = R$ 2.100,00 = 210000 cents)
  const linha13 = res.linhas.find((l) => l.id === 'res-13-proporcional');
  assert.ok(linha13);
  assert.equal(linha13.competenciaOuAvos, res.avos13Detalhe);
  assert.equal(linha13.subtotalCents, 210000);

  // Quando projeção alcança >= 15/02/2024 (ex.: demissão 16/01/2024 -> proj. 15/02/2024), conta 2/12 em 2024 = 8/12 total
  const res8 = calculateThirteenthByCivilYear({
    admissionIso: '2023-07-01',
    dismissalIso: '2024-01-16',
    effectiveEndIso: '2024-02-15',
    avisoProjetadoAplicado: true,
    anosAnterioresQuitados: false,
  });
  assert.equal(res8.totalAvos, 8);
  assert.equal(res8.detalhe, '6/12 (2023) + 2/12 (2024 c/ proj.) = 8/12 avos');

  // E via autofill de sentença com reconhecimento de vínculo sem CTPS, desmarca automaticamente 13º quitado
  const baseline = buildDefaultTrabalhistaForm('2024-01-10');
  const applied = applyPdfAutofillToSections(baseline, {
    tipoDocumento: 'sentenca_acordao',
    verbasDeferidas: ['Reconhecimento de vínculo sem registro em CTPS', '13º salário'],
    verbasIndeferidas: [],
    contratoRescisao: {
      dataAdmissao: { value: '2023-07-01', confidence: 0.96, source_quote: '01/07/2023', needs_review: false },
      dataDemissao: { value: '2024-01-10', confidence: 0.96, source_quote: '10/01/2024', needs_review: false },
      vinculoSemRegistroCtps: { value: true, confidence: 0.95, source_quote: 'Vínculo sem registro em CTPS', needs_review: false },
    },
    resumoDocumento: 'Sentença reconhece vínculo sem registro em CTPS de 01/07/2023 a 10/01/2024.',
  });
  assert.equal(applied.valid, true);
  assert.equal(applied.nextForm.contratoRescisao.decimoTerceiroAnosAnterioresQuitado, false);
});

test('Cenário 2: sentença com alvará de seguro-desemprego -> Modo A ativo e indenização substitutiva desmarcada (R$ 0,00 no líquido)', () => {
  const baseline = buildDefaultTrabalhistaForm('2024-01-10');
  baseline.indenizacoesMultas.seguroDesempregoIndenizado = true; // mesmo que estivesse ligado antes!

  const payloadAlvaraSeguro = {
    tipoDocumento: 'sentenca_acordao',
    verbasDeferidas: ['Expedição de alvará para habilitação no seguro-desemprego'],
    verbasIndeferidas: [],
    contratoRescisao: {
      dataAdmissao: { value: '2023-07-01', confidence: 0.95, source_quote: '01/07/2023', needs_review: false },
      dataDemissao: { value: '2024-01-10', confidence: 0.95, source_quote: '10/01/2024', needs_review: false },
      salarioBase: { value: 3000, confidence: 0.95, source_quote: 'R$ 3.000,00', needs_review: false },
    },
    indenizacoesMultas: {
      // Mesmo se LLM enviar seguroDesempregoIndenizado: true junto com alvará, o guardrail impõe exclusividade!
      seguroDesempregoIndenizado: { value: true, confidence: 0.5, source_quote: 'menção geral', needs_review: true },
      obrigacoesFazerAlvara: {
        seguroDesempregoGuias: { value: true, confidence: 0.96, source_quote: 'Expeça-se alvará para seguro-desemprego', needs_review: false },
      },
    },
    resumoDocumento: 'Dispositivo: determina expedição de alvará judicial para habilitação no seguro-desemprego.',
    conflitosDetectados: [],
  };

  const applied = applyPdfAutofillToSections(baseline, payloadAlvaraSeguro);
  assert.equal(applied.valid, true);
  assert.equal(applied.nextForm.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias, true);
  assert.equal(applied.nextForm.indenizacoesMultas.seguroDesempregoIndenizado, false);

  const res = calculateTrabalhistaLiquidation(applied.nextForm);
  assert.equal(res.seguroDesempregoDuplicado, false);
  assert.equal(res.linhas.find((l) => l.id === 'ind-seguro-desemprego'), undefined);
  assert.ok(res.obrigacoesFazerAtivas.some((ob) => /Seguro-Desemprego/i.test(ob)));

  // Se o advogado ativar ambos manualmente, sinaliza duplicidade explícita
  applied.nextForm.indenizacoesMultas.seguroDesempregoIndenizado = true;
  const resDuplicado = calculateTrabalhistaLiquidation(applied.nextForm);
  assert.equal(resDuplicado.seguroDesempregoDuplicado, true);
});

test('Cenário 3: reconciliação matemática exata (soma das linhas === subtotal do grupo e Δ = R$ 0,00 no líquido) + Assistente Noturno Súmula 60', () => {
  // Assistente noturno: turno 22:00 às 07:00, 5d/sem, Súmula 60 TST -> 7h (22h-05h) + 2h prorrogadas = 9h relógio/turno
  const night = calculateNightHoursAssistant({
    horaEntrada: '22:00',
    horaSaida: '07:00',
    diasPorSemana: 5,
    excecoesMes: 0,
    aplicarProrrogacaoSumula60: true,
  });
  assert.equal(night.horasRelogioPorTurno, 9);
  assert.equal(night.incluiProrrogacaoSumula60, true);
  assert.ok(night.horasComputadasReduzidasMensais > night.horasRelogioMensais);
  assert.ok(night.resumoLabel.includes('Estimativa assistida'));

  const form = buildDefaultTrabalhistaForm('2024-01-10');
  form.contratoRescisao = {
    ...form.contratoRescisao,
    dataAdmissao: '2023-07-01',
    dataDemissao: '2024-01-10',
    motivoDesligamento: 'sem_justa_causa',
    salarioBase: 3900,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    decimoTerceiroAnosAnterioresQuitado: false,
  };
  form.jornadaAdicionais = {
    ...form.jornadaAdicionais,
    incluirVerbasMerito: true,
    mesesApuracao: 6,
    adicionalNoturnoHorasMensais: night.horasRelogioMensais,
    adicionalNoturnoEstimativaAtiva: true,
    adicionalNoturnoEstimativaLabel: night.resumoLabel,
    aplicarHoraNoturnaReduzida: true,
  };
  form.indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias = true;
  form.indenizacoesMultas.seguroDesempregoIndenizado = false;
  form.liquidacaoHonorarios = {
    ...form.liquidacaoHonorarios,
    dataBaseLiquidacao: '2024-06-10',
    regimeAtualizacao: 'adc58_stf',
    indiceCorrecao: 'SELIC',
    correcaoAcumuladaPct: 4.25,
    honorariosSucumbenciaPct: 10,
  };

  const res = calculateTrabalhistaLiquidation(form);

  // Soma das linhas === subtotal de CADA um dos 5 grupos
  const groups: LiquidationGroup[] = ['rescisoria', 'fgts_multas', 'merito', 'encargos', 'honorarios'];
  for (const g of groups) {
    const soma = res.linhas
      .filter((l) => l.grupo === g)
      .reduce((acc, l) => acc + l.subtotalCents, 0);
    assert.equal(soma, res.totaisPorGrupoCents[g]);
  }

  // Δ = R$ 0,00 tanto no Total Geral Liquidado quanto no Crédito Líquido Direto
  assert.equal(res.reconciliacao.diferencaResidualTotalGeralCents, 0);
  assert.equal(res.reconciliacao.diferencaResidualLiquidoCents, 0);
  assert.equal(
    res.reconciliacao.creditoLiquidoReclamanteCents +
      res.reconciliacao.deducaoInssEmpregadoCents +
      res.reconciliacao.deducaoFgtsVinculadoCents,
    res.reconciliacao.totalAtualizadoCents
  );
});

test('Assistente Noturno por competência: data excluída específica (2023-11-01) reduz 1 dia apenas em 11/2023 e alternância Média vs Override preserva Δ = R$ 0,00', () => {
  const compResult = calculateNightHoursByCompetence({
    horaEntrada: '22:00',
    horaSaida: '06:00', // 8h relógio/turno (7h 22h-05h + 1h prorrogada Súmula 60)
    diasPorSemana: 5,
    aplicarProrrogacaoSumula60: true,
    startYm: '2023-10',
    endYm: '2023-12',
    admissionIso: '2023-07-01',
    dismissalIso: '2024-01-10',
    datasExcluidas: ['2023-11-01', '2024-02-15'], // 2024-02-15 fora do período -> não pode descontar de nenhum mês!
  });

  assert.equal(compResult.totalCompetencias, 3);
  assert.equal(compResult.totalDatasExcluidasAplicadas, 1);
  assert.deepEqual(compResult.datasExcluidasForaPeriodo, ['2024-02-15']);

  const out = compResult.competencias.find((r) => r.competencia === '2023-10')!;
  const nov = compResult.competencias.find((r) => r.competencia === '2023-11')!;
  const dez = compResult.competencias.find((r) => r.competencia === '2023-12')!;

  // 10/2023 e 12/2023 permanecem intactos; apenas 11/2023 sofre desconto exato de 1 turno (8h relógio)
  assert.deepEqual(out.datasExcluidas, []);
  assert.equal(out.turnosEfetivos, out.turnosBase);
  assert.deepEqual(nov.datasExcluidas, ['2023-11-01']);
  assert.equal(nov.turnosEfetivos, Math.round((nov.turnosBase - 1) * 10) / 10);
  assert.equal(Math.round((out.horasRelogio - nov.horasRelogio) * 100) / 100, 8);
  assert.deepEqual(dez.datasExcluidas, []);
  assert.equal(dez.turnosEfetivos, dez.turnosBase);

  // Modo Média automática por competência no motor completo
  const formMedia = buildDefaultTrabalhistaForm('2024-01-10');
  formMedia.contratoRescisao = {
    ...formMedia.contratoRescisao,
    dataAdmissao: '2023-07-01',
    dataDemissao: '2024-01-10',
    salarioBase: 3900,
  };
  formMedia.jornadaAdicionais = {
    ...formMedia.jornadaAdicionais,
    incluirVerbasMerito: true,
    adicionalNoturnoModo: 'media_competencia',
    adicionalNoturnoPeriodoInicio: '2023-10',
    adicionalNoturnoPeriodoFim: '2023-12',
    adicionalNoturnoHoraEntrada: '22:00',
    adicionalNoturnoHoraSaida: '06:00',
    adicionalNoturnoDiasSemana: 5,
    adicionalNoturnoProrrogacaoSumula60: true,
    adicionalNoturnoDatasExcluidas: ['2023-11-01'],
    aplicarHoraNoturnaReduzida: true,
  };

  const resMedia = calculateTrabalhistaLiquidation(formMedia);
  const lineMedia = resMedia.linhas.find((l) => l.id === 'mer-adicional-noturno');
  assert.ok(lineMedia);
  assert.ok(lineMedia.auditBadge?.includes('-1 data(s) excl.'));
  assert.equal(resMedia.reconciliacao.diferencaResidualTotalGeralCents, 0);
  assert.equal(resMedia.reconciliacao.diferencaResidualLiquidoCents, 0);

  // Alternando para Override manual (h/mês) -> exibe badge Override manual e preserva Δ = 0
  const formOverride = {
    ...formMedia,
    jornadaAdicionais: {
      ...formMedia.jornadaAdicionais,
      adicionalNoturnoModo: 'override_manual' as const,
      adicionalNoturnoHorasMensais: 150,
    },
  };
  const resOverride = calculateTrabalhistaLiquidation(formOverride);
  const lineOverride = resOverride.linhas.find((l) => l.id === 'mer-adicional-noturno');
  assert.ok(lineOverride);
  assert.equal(lineOverride.auditBadge, 'Override manual (h/mês)');
  assert.equal(resOverride.reconciliacao.diferencaResidualTotalGeralCents, 0);
  assert.equal(resOverride.reconciliacao.diferencaResidualLiquidoCents, 0);
});

test('Planilha de Impressão PJe-Calc (A4 Paisagem): rateio sem resíduo, fechamento de Créditos/Descontos/Débitos e HTML completo', () => {
  const form = buildDefaultTrabalhistaForm('2026-11-01');
  form.contratoRescisao = {
    ...form.contratoRescisao,
    identificacao: 'Maria Exemplo da Silva x Comércio Fictício Exemplo Ltda — 0001234-98.2025.5.15.0001',
    dataAdmissao: '2023-02-01',
    dataDemissao: '2024-12-20',
    motivoDesligamento: 'sem_justa_causa',
    salarioBase: 3200,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    decimoTerceiroAnosAnterioresQuitado: false,
  };
  form.jornadaAdicionais.incluirVerbasMerito = true;
  form.jornadaAdicionais.adicionalRisco = 'insalubridade_20';
  form.indenizacoesMultas.danosMorais = 5000;
  form.liquidacaoHonorarios = {
    ...form.liquidacaoHonorarios,
    dataBaseLiquidacao: '2026-11-01',
    regimeAtualizacao: 'adc58_stf',
    indiceCorrecao: 'SELIC',
    correcaoAcumuladaPct: 6.73, // número quebrado para estressar rateio sem resíduo!
    jurosMoraMensalPct: 0.5,
    mesesJurosMora: 3,
    honorariosSucumbenciaPct: 10,
    isolarInssPatronal: true,
    isolarFgtsDepositado: true,
  };

  const res = calculateTrabalhistaLiquidation(form);
  const pje = buildPjeCalcSummaryData(form, res);

  // Metadados parseados corretamente
  assert.equal(pje.numeroProcesso, '0001234-98.2025.5.15.0001');
  assert.equal(pje.reclamante, 'MARIA EXEMPLO DA SILVA');
  assert.equal(pje.reclamado, 'COMÉRCIO FICTÍCIO EXEMPLO LTDA');

  // Rateio de correção e juros fecha rigorosamente no centavo (sem resíduo)
  assert.equal(pje.totalValorCorrigidoCents, res.principalBrutoCents + res.correcaoMonetariaCents);
  assert.equal(pje.totalJurosCents, res.jurosMoraCents);
  assert.equal(pje.totalBrutoReclamanteCents, res.totalAtualizadoCents);

  // Quadro Esquerdo (Créditos e Descontos) fecha exatamente no líquido
  assert.equal(
    pje.creditosVerbasCents + pje.creditosFgtsCents + pje.creditosIndenizacoesCents,
    pje.brutoDevidoReclamanteCents
  );
  assert.equal(
    pje.brutoDevidoReclamanteCents - pje.totalDescontosReclamanteCents,
    pje.liquidoDevidoReclamanteCents
  );
  assert.equal(pje.liquidoDevidoReclamanteCents, res.creditoLiquidoReclamanteCents);

  // Quadro Direito (Débitos do Reclamado por Credor + Custas 2%) fecha exatamente
  assert.equal(
    pje.subtotalDebitosReclamadoCents + pje.custasJudiciaisCents,
    pje.totalDevidoReclamadoCents
  );
  assert.ok(pje.percentualRemuneratoriasTributaveis > 0 && pje.percentualRemuneratoriasTributaveis <= 100);

  // HTML pronto para A4 paisagem com todas as seções oficiais
  const html = buildPjeCalcPrintableHtml(form, res, {
    id: 'audit-pje-1',
    fileHashSha256: 'c'.repeat(64),
    fileName: 'sentenca_pje.pdf',
    fileSizeBytes: 120000,
    promptVersion: TRABALHISTA_PROMPT_VERSION,
    engine: 'gemini',
    modelUsed: 'gemini-3.5-flash-lite',
    extractedAt: '2026-11-01T12:00:00.000Z',
    fieldsExtractedCount: 10,
    fieldsNeedsReviewCount: 0,
    conflictsCount: 0,
    manualOverrides: [],
  });
  assert.ok(html.includes('size: A4 landscape'));
  assert.ok(html.includes('PLANILHA DE CÁLCULO'));
  assert.ok(html.includes('Resumo do Cálculo'));
  assert.ok(html.includes('Descrição de Créditos e Descontos do Reclamante'));
  assert.ok(html.includes('Descrição de Débitos do Reclamado por Credor'));
  assert.ok(html.includes('Critério de Cálculo e Fundamentação Legal'));
  assert.ok(html.includes('c'.repeat(64)));
});

test('Dados Processuais via autofill PDF preenchem Reclamante, Reclamada, Processo, Comarca, Vara, Advogados e Valor da Causa na Planilha PJe-Calc', () => {
  const baseline = buildDefaultTrabalhistaForm('2026-12-28');

  const applied = applyPdfAutofillToSections(baseline, {
    tipoDocumento: 'sentenca_acordao',
    verbasDeferidas: ['Saldo de salário', 'Aviso prévio'],
    verbasIndeferidas: [],
    dadosProcessuais: {
      reclamante: { value: 'João da Silva Santos', confidence: 0.98, source_quote: 'Reclamante: João da Silva Santos', needs_review: false },
      reclamada: { value: 'Transportadora Modelo Ltda', confidence: 0.97, source_quote: 'Reclamada: Transportadora Modelo Ltda', needs_review: false },
      numeroProcesso: { value: '0010208-55.2024.5.15.0003', confidence: 0.99, source_quote: 'ATOrd 0010208-55.2024.5.15.0003', needs_review: false },
      comarca: { value: 'Sorocaba/SP — TRT 15ª Região', confidence: 0.95, source_quote: 'Comarca de Sorocaba/SP', needs_review: false },
      vara: { value: '3ª Vara do Trabalho de Sorocaba', confidence: 0.96, source_quote: '3ª Vara do Trabalho de Sorocaba', needs_review: false },
      advogados: { value: 'MARCIO AUGUSTO FERREIRA DA SILVA (OAB/SP 385.787)', confidence: 0.94, source_quote: 'Dr. Márcio Silva', needs_review: false },
      valorCausa: { value: 68469.86, confidence: 0.93, source_quote: 'Valor da causa R$ 68.469,86', needs_review: false },
    },
    contratoRescisao: {
      dataAdmissao: { value: '2023-07-01', confidence: 0.97, source_quote: '01/07/2023', needs_review: false },
      dataDemissao: { value: '2024-01-10', confidence: 0.97, source_quote: '10/01/2024', needs_review: false },
      salarioBase: { value: 3900, confidence: 0.95, source_quote: 'R$ 3.900,00', needs_review: false },
    },
  });

  assert.equal(applied.valid, true);
  assert.equal(applied.nextForm.dadosProcessuais.reclamante, 'João da Silva Santos');
  assert.equal(applied.nextForm.dadosProcessuais.reclamada, 'Transportadora Modelo Ltda');
  assert.equal(applied.nextForm.dadosProcessuais.numeroProcesso, '0010208-55.2024.5.15.0003');
  assert.equal(applied.nextForm.dadosProcessuais.comarca, 'Sorocaba/SP — TRT 15ª Região');
  assert.equal(applied.nextForm.dadosProcessuais.vara, '3ª Vara do Trabalho de Sorocaba');
  assert.equal(applied.nextForm.dadosProcessuais.valorCausa, 68469.86);

  const calc = calculateTrabalhistaLiquidation(applied.nextForm);
  const pje = buildPjeCalcSummaryData(applied.nextForm, calc);
  assert.equal(pje.reclamante, 'JOÃO DA SILVA SANTOS');
  assert.equal(pje.reclamado, 'TRANSPORTADORA MODELO LTDA');
  assert.equal(pje.numeroProcesso, '0010208-55.2024.5.15.0003');
  assert.equal(pje.comarca, 'Sorocaba/SP — TRT 15ª Região');
  assert.equal(pje.vara, '3ª Vara do Trabalho de Sorocaba');
  assert.equal(pje.valorCausaCents, 6846986);

  const html = buildPjeCalcPrintableHtml(applied.nextForm, calc, null);
  assert.ok(html.includes('JOÃO DA SILVA SANTOS'));
  assert.ok(html.includes('TRANSPORTADORA MODELO LTDA'));
  assert.ok(html.includes('3ª Vara do Trabalho de Sorocaba'));
  assert.ok(html.includes('Sorocaba/SP — TRT 15ª Região'));
  assert.ok(html.includes('68.469,86'));
  assert.ok(!html.includes('RECLAMANTE (NÃO INFORMADO)'));
});
