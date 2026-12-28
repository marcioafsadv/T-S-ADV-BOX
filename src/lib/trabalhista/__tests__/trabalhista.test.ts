import test from 'node:test';
import assert from 'node:assert/strict';

import {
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
  calculateProgressiveInssCents,
  calculateProportionalNoticeDays,
  calculateProportionalVacationAvos,
  calculateThirteenthAvos,
  calculateTrabalhistaLiquidation,
  formatLiquidationForPetition,
  fromCents,
  mulRatioCents,
  toCents,
} from '../calculatorEngine';

// ============================================================================
// 1. TESTES DO PARSER / ADAPTER DE AUTOFILL PDF -> 5 LEQUES
// ============================================================================

test('Autofill PDF Completo: preenche os 5 leques, metadados, Aceitar Tudo e Limpar IA', () => {
  const baseline = buildDefaultTrabalhistaForm('2026-10-15');

  const fullPayload = {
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

test('Autofill PDF Parcial: nunca inventa campos ausentes (null) e sinaliza baixa confiança para revisão', () => {
  const baseline = buildDefaultTrabalhistaForm('2026-08-20');
  baseline.contratoRescisao.salarioBase = 3200;
  baseline.indenizacoesMultas.multaArt477 = false;

  const partialPayload = {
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
  assert.ok(result.missingPaths.includes('contratoRescisao.dataDemissao'));
  assert.ok(result.missingPaths.includes('indenizacoesMultas.multaArt477'));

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
  assert.equal(override.auditLog?.manualOverrides[0].fieldPath, 'contratoRescisao.salarioBase');
});

test('Autofill Payload Inválido: rejeita schema malformado via Zod sem corromper formulário atual', () => {
  const baseline = buildDefaultTrabalhistaForm('2026-09-01');
  const invalidPayload = {
    contratoRescisao: {
      dataAdmissao: { value: '10/01/2024', confidence: 0.9, source_quote: null, needs_review: false }, // não é ISO YYYY-MM-DD
      salarioBase: { value: -500, confidence: 0.9, source_quote: null, needs_review: false }, // negativo
    },
    liquidacaoHonorarios: {
      honorariosSucumbenciaPct: { value: 30, confidence: 0.9, source_quote: null, needs_review: false }, // fora de 5%-15%
    },
  };

  const result = applyPdfAutofillToSections(baseline, invalidPayload);
  assert.equal(result.valid, false);
  assert.ok(result.validationErrors.length >= 3);
  assert.deepEqual(result.nextForm, baseline);
});

// ============================================================================
// 2. TESTES DO MOTOR DETERMINÍSTICO EM CENTAVOS INTEIROS (REGRAS CLT)
// ============================================================================

test('Aritmética exata em centavos: elimina imprecisão de ponto flutuante IEEE-754', () => {
  assert.equal(toCents(0.1) + toCents(0.2), 30);
  assert.equal(fromCents(toCents(0.1) + toCents(0.2)), 0.3);
  assert.equal(applyPctCents(toCents(1621.0), 8), 12968); // R$ 129,68 exatos
  assert.equal(mulRatioCents(toCents(3000.0), 1, 3), 100000); // R$ 1.000,00 exatos
});

test('Regra Rescisória — Dispensa sem Justa Causa + Lei 12.506/2011 (3 anos = 39 dias de aviso)', () => {
  const form = buildDefaultTrabalhistaForm('2026-06-15');
  form.contratoRescisao = {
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

  // Saldo de salário: 3000 / 30 * 15 = 1500,00 (150000 cents)
  assert.equal(res.linhas.find((l) => l.id === 'res-saldo-salario')?.subtotalCents, 150000);

  // Aviso prévio proporcional (39d): 3000 / 30 * 39 = 3900,00 (390000 cents)
  assert.equal(res.diasAvisoPrevio, 39);
  assert.equal(res.linhas.find((l) => l.id === 'res-aviso-previo')?.subtotalCents, 390000);

  // Projeção: 2026-06-15 + 39d = 2026-07-24 -> 13º: 7/12 = R$ 1.750,00 (175000 cents)
  assert.equal(res.dataFinalProjetada, '2026-07-24');
  assert.equal(calculateThirteenthAvos('2023-03-01', '2026-07-24'), 7);
  assert.equal(res.avos13, 7);
  assert.equal(res.linhas.find((l) => l.id === 'res-13-proporcional')?.subtotalCents, 175000);

  // Férias vencidas (1 período + 1/3): 3000 + 1000 = 4000,00 (400000 cents)
  assert.equal(res.linhas.find((l) => l.id === 'res-ferias-vencidas')?.subtotalCents, 400000);

  // Férias proporcionais (01/03/2026 -> 24/07/2026 = 5/12): 1250 + 416,67 = 1666,67 (166667 cents)
  assert.equal(calculateProportionalVacationAvos('2023-03-01', '2026-07-24'), 5);
  assert.equal(res.linhas.find((l) => l.id === 'res-ferias-proporcionais')?.subtotalCents, 166667);

  // Total Rescisórias Bruto: 150000 + 390000 + 175000 + 400000 + 166667 = 1281667
  assert.equal(res.verbasRescisoriasBrutoCents, 1281667);

  // FGTS 8% s/ (saldo 1500 + aviso 3900 + 13º 1750 = 7150) = 572,00 (57200 cents)
  assert.equal(res.linhas.find((l) => l.id === 'fgts-rescisorias')?.subtotalCents, 57200);

  // Multa FGTS 40% s/ (10000 + 572 = 10572) = 4228,80 (422880 cents)
  assert.equal(res.linhas.find((l) => l.id === 'fgts-multa')?.subtotalCents, 422880);
  assert.equal(res.fgtsEMultasCents, 57200 + 422880);

  // Honorários 15% sobre totalAtualizado
  assert.equal(res.honorariosSucumbenciaCents, applyPctCents(res.totalAtualizadoCents, 15));
});

test('Regra Rescisória — Acordo Mútuo (Art. 484-A CLT): 50% aviso prévio e 20% multa FGTS', () => {
  const form = buildDefaultTrabalhistaForm('2026-05-30');
  form.contratoRescisao = {
    identificacao: 'Acordo 484-A',
    dataAdmissao: '2024-05-01', // 2 anos completos -> 36 dias aviso
    dataDemissao: '2026-05-30',
    motivoDesligamento: 'acordo_484a',
    salarioBase: 3000,
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: false,
    feriasVencidasPeriodos: 0,
    saldoFgtsInformado: 5000,
  };
  form.jornadaAdicionais.incluirVerbasMerito = false;

  const res = calculateTrabalhistaLiquidation(form);
  // Aviso integral = 3000 / 30 * 36 = 3600 -> 50% no acordo = 1800,00 (180000 cents)
  assert.equal(res.linhas.find((l) => l.id === 'res-aviso-previo')?.subtotalCents, 180000);

  // Multa FGTS = 20% sobre (5000 + fgts rescisório)
  const fgtsResc = res.linhas.find((l) => l.id === 'fgts-rescisorias')?.subtotalCents ?? 0;
  assert.equal(
    res.linhas.find((l) => l.id === 'fgts-multa')?.subtotalCents,
    applyPctCents(500000 + fgtsResc, 20)
  );
});

test('Regra Rescisória — Justa Causa (Art. 482 CLT): zera aviso, 13º, férias prop. e multa FGTS, mantendo saldo e férias vencidas', () => {
  const form = buildDefaultTrabalhistaForm('2026-04-20');
  form.contratoRescisao = {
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
  form.jornadaAdicionais.incluirVerbasMerito = false;

  const res = calculateTrabalhistaLiquidation(form);
  assert.equal(res.linhas.find((l) => l.id === 'res-saldo-salario')?.subtotalCents, 200000); // 20/30
  assert.equal(res.linhas.find((l) => l.id === 'res-ferias-vencidas')?.subtotalCents, 400000);
  assert.equal(res.linhas.find((l) => l.id === 'res-aviso-previo'), undefined);
  assert.equal(res.linhas.find((l) => l.id === 'res-13-proporcional'), undefined);
  assert.equal(res.linhas.find((l) => l.id === 'res-ferias-proporcionais'), undefined);
  assert.equal(res.linhas.find((l) => l.id === 'fgts-multa'), undefined);
  assert.equal(res.fgtsEMultasCents, 0);
  assert.equal(res.verbasRescisoriasBrutoCents, 600000);
});

test('Leques B, C, D e E: Jornada, Noturno 52m30s, Abatimentos OJ 415, Multas 477/467, Isolamento de Encargos e Memória para Petição', () => {
  const form = buildDefaultTrabalhistaForm('2026-08-10');
  form.contratoRescisao = {
    identificacao: 'Liquidação Completa 5 Leques',
    dataAdmissao: '2024-08-10',
    dataDemissao: '2026-08-10',
    motivoDesligamento: 'sem_justa_causa',
    salarioBase: 4400, // R$ 20,00/hora no divisor 220!
    avisoPrevioIndenizado: true,
    projetarAvisoPrevio: true,
    feriasVencidasPeriodos: 0,
    saldoFgtsInformado: 9000,
  };
  form.jornadaAdicionais = {
    incluirVerbasMerito: true,
    mesesApuracao: 12,
    divisorMensal: 220,
    horasExtras50Mensais: 10, // R$ 20 * 1.5 * 10 * 12 = R$ 3.600,00 principal
    horasExtras100Mensais: 5, // R$ 20 * 2.0 * 5 * 12 = R$ 2.400,00 principal
    adicionalNoturnoHorasMensais: 10,
    adicionalNoturnoPercentual: 20,
    aplicarHoraNoturnaReduzida: true, // fator 60/52.5 -> maior que sem redução
    incluirReflexosDsr: true,
    dsrPercentual: 16.67,
    adicionalRisco: 'periculosidade_30', // 30% de R$ 4.400 = R$ 1.320/mês * 12 = R$ 15.840 principal
    salarioMinimoReferencia: 1621,
    acumuloDesvioAtivo: true,
    acumuloDesvioPercentual: 10, // R$ 440/mês * 10m = R$ 4.400 principal
    acumuloDesvioMeses: 10,
  };
  form.diferencasAbatimentos = {
    itens: [
      {
        id: 'c1',
        competencia: '2026-01',
        descricao: 'Diferença salarial piso CCT',
        valorDevido: 1000,
        valorAbatido: 400, // líquido esperado: R$ 600,00
        incideFgts: true,
      },
      {
        id: 'c2',
        competencia: '2026-02',
        descricao: 'Adiantamento quitado a maior',
        valorDevido: 500,
        valorAbatido: 800, // abatimento limitado ao devido -> líquido R$ 0,00 (nunca negativo)
        incideFgts: true,
      },
    ],
  };
  form.indenizacoesMultas = {
    seguroDesempregoIndenizado: true,
    seguroDesempregoParcelas: 4,
    seguroDesempregoValorParcela: 2000, // R$ 8.000,00
    multaArt477: true, // R$ 4.400,00
    multaArt467: true,
    baseIncontroversaArt467: 5000, // 50% = R$ 2.500,00
    danosMorais: 10000,
    outrasIndenizacoes: 1500,
    outrasIndenizacoesDescricao: 'Indenização de estabilidade',
  };
  form.liquidacaoHonorarios = {
    dataBaseLiquidacao: '2026-08-10',
    indiceCorrecao: 'IPCA-E',
    correcaoAcumuladaPct: 5,
    jurosMoraMensalPct: 1,
    mesesJurosMora: 6,
    incluirHonorariosSucumbencia: true,
    honorariosSucumbenciaPct: 10,
    isolarInssPatronal: true,
    isolarFgtsDepositado: true,
  };

  const res = calculateTrabalhistaLiquidation(form);

  // Verifica bases exatas do Leque B
  assert.equal(res.linhas.find((l) => l.id === 'mer-he-50')?.baseCents, 360000);
  assert.equal(res.linhas.find((l) => l.id === 'mer-he-100')?.baseCents, 240000);
  assert.equal(res.linhas.find((l) => l.id === 'mer-adicional-risco')?.baseCents, 1584000);
  assert.equal(res.linhas.find((l) => l.id === 'mer-acumulo-desvio')?.baseCents, 440000);

  // Hora noturna reduzida (52m30s) deve produzir base maior que sem redução
  const formSemReducao = {
    ...form,
    jornadaAdicionais: { ...form.jornadaAdicionais, aplicarHoraNoturnaReduzida: false },
  };
  const resSemReducao = calculateTrabalhistaLiquidation(formSemReducao);
  const noturnoCom = res.linhas.find((l) => l.id === 'mer-adicional-noturno')?.baseCents ?? 0;
  const noturnoSem = resSemReducao.linhas.find((l) => l.id === 'mer-adicional-noturno')?.baseCents ?? 0;
  assert.ok(noturnoCom > noturnoSem);

  // Verifica Leque C (Abatimentos OJ 415)
  assert.equal(res.linhas.find((l) => l.id === 'dif-c1')?.subtotalCents, 60000);
  assert.equal(res.linhas.find((l) => l.id === 'dif-c1')?.abatimentoCents, 40000);
  assert.equal(res.linhas.find((l) => l.id === 'dif-c2')?.subtotalCents, 0);
  assert.equal(res.linhas.find((l) => l.id === 'dif-c2')?.abatimentoCents, 50000);

  // Verifica Leque D (Indenizações e Multas)
  assert.equal(res.linhas.find((l) => l.id === 'ind-seguro-desemprego')?.subtotalCents, 800000);
  assert.equal(res.linhas.find((l) => l.id === 'multa-art-477')?.subtotalCents, 440000);
  assert.equal(res.linhas.find((l) => l.id === 'multa-art-467')?.subtotalCents, 250000);
  assert.equal(res.linhas.find((l) => l.id === 'ind-danos-morais')?.subtotalCents, 1000000);

  // Verifica Isolamento de Encargos (INSS patronal isolado não soma no totalGeralLiquidado; FGTS vinculado abatido do líquido)
  assert.ok(res.encargosInssPatronalCents > 0);
  assert.ok(res.encargosFgtsIsoladoCents > 0);
  assert.equal(res.totalGeralLiquidadoCents, res.totalAtualizadoCents + res.honorariosSucumbenciaCents);

  // Sem isolamento, INSS patronal entra no totalGeralLiquidado e FGTS não é abatido do líquido direto
  const formSemIsolamento = {
    ...form,
    liquidacaoHonorarios: {
      ...form.liquidacaoHonorarios,
      isolarInssPatronal: false,
      isolarFgtsDepositado: false,
    },
  };
  const resSemIso = calculateTrabalhistaLiquidation(formSemIsolamento);
  assert.equal(
    resSemIso.totalGeralLiquidadoCents,
    res.totalGeralLiquidadoCents + res.encargosInssPatronalCents
  );
  assert.equal(
    resSemIso.creditoLiquidoReclamanteCents,
    res.creditoLiquidoReclamanteCents + res.encargosFgtsIsoladoCents
  );

  // Verifica INSS progressivo (sanidade)
  assert.equal(calculateProgressiveInssCents(0), 0);
  assert.ok(calculateProgressiveInssCents(300000) > 0);

  // Verifica exportação pronta para petição incluindo auditoria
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
    manualOverrides: [
      {
        fieldPath: 'contratoRescisao.salarioBase',
        fieldLabel: 'Salário-Base',
        previousValue: 4000,
        newValue: 4400,
        changedAt: '2026-08-10T10:05:00.000Z',
      },
    ],
  };

  const textoPeticao = formatLiquidationForPetition(form, res, audit);
  assert.ok(textoPeticao.includes('MEMÓRIA DE CÁLCULO TRABALHISTA'));
  assert.ok(textoPeticao.includes('TRILHA DE AUDITORIA DA EXTRAÇÃO'));
  assert.ok(textoPeticao.includes('b'.repeat(64)));
  assert.ok(textoPeticao.includes(TRABALHISTA_PROMPT_VERSION));
  assert.ok(textoPeticao.includes('Salário-Base'));
});
