import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CivelCopilotPlanSchema,
  applyCopilotPlanToCivelState,
  buildEmptyCivelFormState,
  type CivelCopilotPlan,
  type CivelFormState,
} from '../schema';
import {
  applyPctCents,
  buildCivelPetitionSummary,
  calculateCivelExecution,
  computeTaxaLegalMonthlyPct,
  computeTextSha256,
  toCents,
} from '../calculatorEngine';
import { buildCivelReportHtml } from '../civelPdfReport';
import { generateCivelNativePdfBuffer } from '../civelNativePdf';

// ============================================================================
// 1. MULTA CONTRATUAL SOBRE VALOR DA CAUSA COM MARCO NA DATA DA AUDIÊNCIA
// ============================================================================

test('Multa contratual 15% sobre valor da causa com marco na data da audiência + Art. 523 §1º CPC', () => {
  // Cenário real Costa & Fonseca: Valor da causa R$ 59.769,53 -> Multa 15% = R$ 8.965,43
  // Marco inicial na data da audiência (02/12/2025) até liquidação em 02/04/2026
  const state: CivelFormState = {
    ...buildEmptyCivelFormState('2026-04-02'),
    label: 'COSTA & FONSECA x GILSON DOS SANTOS ROCHA',
    titleType: 'contrato_honorarios',
    baseAmount: 59769.53,
    contractualPenaltyPct: 15,
    penaltyBaseMode: 'valor_base_causa',
    penaltySubstitutesPrincipal: true,
    correctionStartDate: '2025-12-02',
    interestStartDate: '2025-12-02',
    liquidationDate: '2026-04-02',
    indexMode: 'manual',
    monthlyFallbackRatePct: 0.5,
    interestRatePct: 1.0,
    capitalization: 'simples',
    applyArt523Fine: true,
    applyArt523Fees: true,
    contractFeePct: 20,
    succumbenceFeePct: 0,
  };

  const result = calculateCivelExecution(state);

  assert.equal(result.hasInput, true);
  assert.equal(result.rawBaseCents, toCents(59769.53));
  // 15% de R$ 59.769,53 = R$ 8.965,4295 -> 896543 centavos (R$ 8.965,43) como principal exequendo (sem duplicidade)
  assert.equal(result.effectivePrincipalCents, 896543);
  assert.equal(result.contractualPenaltyCents, 0);

  // Correção positiva entre 02/12/2025 e 02/04/2026
  assert.ok(result.correctionAmountCents > 0, 'Deve apurar correção monetária positiva');
  assert.equal(
    result.correctedPrincipalCents,
    result.effectivePrincipalCents + result.correctionAmountCents
  );

  // Juros de mora simples ~ 4 meses * 1% a.m.
  assert.ok(result.interestMonths >= 3.9 && result.interestMonths <= 4.15);
  assert.ok(result.interestAmountCents > 0);

  // Subtotal = principal corrigido + juros (sem abatimentos)
  const expectedSubtotal = result.correctedPrincipalCents + result.interestAmountCents;
  assert.equal(result.subtotalBeforeDeductionsCents, expectedSubtotal);
  assert.equal(result.subtotalAfterDeductionsCents, expectedSubtotal);

  // Art. 523 §1º CPC: 10% multa + 10% honorários sobre subtotal pós-abatimentos
  assert.equal(result.art523FineCents, applyPctCents(expectedSubtotal, 10));
  assert.equal(result.art523FeesCents, applyPctCents(expectedSubtotal, 10));

  // Total devido e reconciliação matemática exata (delta = 0)
  assert.equal(
    result.totalDueCents,
    expectedSubtotal + result.art523FineCents + result.art523FeesCents
  );
  assert.equal(result.reconciliationDeltaCents, 0);

  // Crédito do cliente inclui subtotal + multa 523; honorários 523 são do advogado (art. 23 EOAB)
  assert.equal(result.clientCreditCents, expectedSubtotal + result.art523FineCents);
  assert.equal(result.contractFeesCents, applyPctCents(result.clientCreditCents, 20));
  assert.equal(result.clientNetCents, result.clientCreditCents - result.contractFeesCents);
  assert.equal(result.officeTotalCents, result.contractFeesCents + result.art523FeesCents);
  assert.equal(result.clientNetCents + result.officeTotalCents, result.totalDueCents);

  // Verifica marco inicial da audiência nas linhas da memória
  const principalLine = result.lines.find((l) => l.id === 'principal-multa-contratual');
  assert.ok(principalLine, 'Deve conter linha do principal (multa contratual substitutiva)');
  assert.equal(principalLine.referenceDate, '02/12/2025');
  assert.equal(result.art413Warning, null);
});

// ============================================================================
// 2. ABATIMENTO PARCIAL (AMORTIZAÇÃO DE PAGAMENTOS COMPROVADOS)
// ============================================================================

test('Abatimento parcial deduz pagamentos comprovados antes do Art. 523 CPC mantendo reconciliação exata', () => {
  const baseState: CivelFormState = {
    ...buildEmptyCivelFormState('2026-06-01'),
    label: 'Execução com Pagamento Parcial',
    titleType: 'extrajudicial',
    baseAmount: 10000,
    correctionStartDate: '2026-01-01',
    interestStartDate: '2026-01-01',
    liquidationDate: '2026-06-01',
    indexMode: 'manual',
    monthlyFallbackRatePct: 0.5,
    interestRatePct: 1.0,
    capitalization: 'simples',
    applyArt523Fine: true,
    applyArt523Fees: true,
    contractFeePct: 30,
    payments: [],
  };

  const withoutPayment = calculateCivelExecution(baseState);
  const withPayment = calculateCivelExecution({
    ...baseState,
    payments: [
      {
        id: 'pay-1',
        date: '2026-03-15',
        amount: 2500,
        description: 'Depósito Pix comprovado',
        origin: 'manual',
      },
      {
        id: 'pay-2',
        date: '2026-04-20',
        amount: 500,
        description: 'Transferência parcial',
        origin: 'ia',
      },
    ],
  });

  assert.equal(withPayment.totalDeductionsCents, toCents(3000));
  assert.equal(
    withPayment.subtotalAfterDeductionsCents,
    withoutPayment.subtotalBeforeDeductionsCents - toCents(3000)
  );
  // Art. 523 incide sobre o saldo remanescente após abatimentos
  assert.equal(
    withPayment.art523FineCents,
    applyPctCents(withPayment.subtotalAfterDeductionsCents, 10)
  );
  assert.equal(
    withPayment.art523FeesCents,
    applyPctCents(withPayment.subtotalAfterDeductionsCents, 10)
  );
  assert.ok(withPayment.totalDueCents < withoutPayment.totalDueCents);
  assert.equal(withPayment.reconciliationDeltaCents, 0);

  // Linhas de abatimento registradas na memória
  const deductionLines = withPayment.lines.filter((l) => l.category === 'abatimento');
  assert.equal(deductionLines.length, 2);
  assert.equal(deductionLines[0].deductionCents, toCents(2500));
  assert.equal(deductionLines[0].subtotalCents, -toCents(2500));
  assert.equal(deductionLines[1].deductionCents, toCents(500));
});

// ============================================================================
// 3. BLOQUEIO DE APLICAÇÃO AUTOMÁTICA QUANDO HÁ CONFLITO ENTRE ANEXOS
// ============================================================================

test('Bloqueia aplicação automática quando há conflito entre anexos e libera somente após confirmação explícita', () => {
  const initialState = buildEmptyCivelFormState('2026-12-29');
  const initialOrigins = {};

  const planWithConflict: CivelCopilotPlan = {
    assistantReply:
      'Detectei divergência no valor da causa entre a petição inicial e a ata de audiência.',
    detectedBasis: {
      titleType: 'contrato_honorarios',
      label: 'COSTA & FONSECA x DEVEDOR TESTE',
      baseAmount: 59769.53,
      confidence: 0.92,
      fileName: 'Peticao_Inicial.pdf',
      page: 'fl. 1',
      sourceQuote: 'Dá-se à causa o valor de R$ 59.769,53',
    },
    contractualPenalties: {
      contractualPenaltyPct: 15,
      penaltyBaseMode: 'valor_base_causa',
      penaltySubstitutesPrincipal: true,
      confidence: 0.95,
      fileName: 'Contrato_Honorarios.pdf',
      page: 'Cláusula 4ª',
      sourceQuote: 'Multa rescisória de 15% sobre o valor atribuído à causa.',
    },
    dates: {
      correctionStartDate: '2026-12-02',
      interestStartDate: '2026-12-02',
      liquidationDate: '2026-12-29',
      confidence: 0.9,
      fileName: 'Ata_Audiencia.pdf',
      page: 'fl. 1',
      sourceQuote: 'Audiência realizada em 02/12/2026 — arquivamento por ausência.',
    },
    indexAndInterest: {
      indexMode: 'IPCA-E',
      interestRatePct: 1,
      capitalization: 'simples',
      confidence: 0.85,
    },
    executionRules: {
      applyArt523Fine: false,
      applyArt523Fees: false,
      partialPayments: [],
      confidence: 0.88,
    },
    ambiguousFields: [
      {
        fieldPath: 'baseAmount',
        label: 'Valor da causa divergente entre anexos',
        reason: 'Inicial informa R$ 59.769,53 mas Ata menciona custas sobre R$ 62.000,00.',
        candidates: ['R$ 59.769,53 (Inicial)', 'R$ 62.000,00 (Ata)'],
        severity: 'conflict',
      },
    ],
    assumptions: ['Marco inicial fixado na data da audiência em que houve o arquivamento.'],
  };

  // Validação Zod estrita deve aceitar o plano bem formado
  const parsed = CivelCopilotPlanSchema.safeParse(planWithConflict);
  assert.equal(parsed.success, true);

  // Tentativa 1: SEM confirmação explícita -> DEVE BLOQUEAR e preservar estado intacto
  const blocked = applyCopilotPlanToCivelState(initialState, initialOrigins, planWithConflict, {
    forceApplyAfterReview: false,
  });

  assert.equal(blocked.applied, false);
  assert.equal(blocked.blockedByConflict, true);
  assert.equal(blocked.conflicts.length, 1);
  assert.equal(blocked.nextState.baseAmount, 0);
  assert.equal(blocked.nextState.contractualPenaltyPct, 0);
  assert.equal(blocked.changedFields.length, 0);

  // Tentativa 2: COM confirmação explícita do advogado -> aplica e marca campo conflitante como 'revisar'
  const confirmed = applyCopilotPlanToCivelState(initialState, initialOrigins, planWithConflict, {
    forceApplyAfterReview: true,
  });

  assert.equal(confirmed.applied, true);
  assert.equal(confirmed.blockedByConflict, false);
  assert.equal(confirmed.nextState.baseAmount, 59769.53);
  assert.equal(confirmed.nextState.contractualPenaltyPct, 15);
  assert.equal(confirmed.nextState.penaltySubstitutesPrincipal, true);
  assert.equal(confirmed.nextState.correctionStartDate, '2026-12-02');
  assert.equal(confirmed.nextOrigins.baseAmount, 'revisar');
  assert.equal(confirmed.nextOrigins.contractualPenaltyPct, 'ia');
});

// ============================================================================
// 4. ALERTA ART. 413 CC, TETO ART. 412 CC, RESUMO DE PEÇA E HASH SHA-256
// ============================================================================

test('Alerta Art. 413 CC (>20%), teto legal Art. 412 CC e geração de resumo com selo SHA-256', async () => {
  const state: CivelFormState = {
    ...buildEmptyCivelFormState('2026-05-01'),
    label: 'Cláusula Penal Elevada',
    titleType: 'contrato_honorarios',
    baseAmount: 20000,
    contractualPenaltyPct: 30, // > 20% dispara alerta Art. 413 CC
    penaltyBaseMode: 'valor_base_causa',
    penaltySubstitutesPrincipal: false,
    penaltyCapLegal: 5000, // Teto limita multa de R$ 6.000 para R$ 5.000
    correctionStartDate: '2026-01-01',
    interestStartDate: '2026-01-01',
    liquidationDate: '2026-05-01',
    indexMode: 'manual',
    monthlyFallbackRatePct: 0.4,
    interestRatePct: 1,
    applyArt523Fine: false,
    applyArt523Fees: false,
  };

  const result = calculateCivelExecution(state);

  assert.ok(
    result.art413Warning && /art\.\s*413/i.test(result.art413Warning),
    'Deve exibir alerta de redução equitativa (art. 413 CC)'
  );
  // 30% de 20.000 = 6.000, limitado pelo teto de 5.000
  assert.equal(result.contractualPenaltyCents, toCents(5000));
  assert.equal(result.reconciliationDeltaCents, 0);

  const hash = await computeTextSha256(JSON.stringify({ state, total: result.totalDueCents }));
  assert.match(hash, /^[a-f0-9]{64}$/);

  const petitionText = buildCivelPetitionSummary({
    state,
    result,
    assumptions: ['Teto contratual aplicado nos termos do art. 412 do CC.'],
    chatInstructions: ['Aplicar multa contratual de 30% com teto de R$ 5.000,00'],
    auditHash: hash,
  });

  assert.ok(petitionText.includes('MEMÓRIA DE CÁLCULO CÍVEL / EXECUÇÃO'));
  assert.ok(petitionText.includes(hash));
  assert.ok(petitionText.includes('Teto contratual aplicado'));
  assert.ok(petitionText.includes('Aplicar multa contratual de 30%'));
});

// ============================================================================
// 5. SCHEMA ZOD ESTRITO REJEITA PAYLOAD MALFORMADO
// ============================================================================

test('Schema Zod rejeita confidence fora de [0,1] e formato de data inválido', () => {
  const invalidPayload = {
    assistantReply: 'Teste inválido',
    dates: {
      correctionStartDate: '02/12/2026', // formato BR inválido (deve ser YYYY-MM-DD)
      confidence: 1.5, // fora de [0,1]
    },
    ambiguousFields: [],
    assumptions: [],
  };

  const parsed = CivelCopilotPlanSchema.safeParse(invalidPayload);
  assert.equal(parsed.success, false);
});

// ============================================================================
// 6. RELATÓRIO PERICIAL EM PDF TIMBRADO (LOGO, TIMBRE, ART. 524/798 CPC, SHA-256)
// ============================================================================

test('Relatório PDF pericial inclui timbre, logo, dados do escritório, tabela de memória e selo SHA-256', () => {
  const state: CivelFormState = {
    ...buildEmptyCivelFormState('2026-12-29'),
    label: 'Alonso Costa e Fonseca x Gilson dos Santos Rocha',
    titleType: 'contrato_honorarios',
    baseAmount: 59769.54,
    contractualPenaltyPct: 15,
    penaltyBaseMode: 'valor_base_causa',
    penaltySubstitutesPrincipal: true,
    correctionStartDate: '2026-12-02',
    interestStartDate: '2026-12-02',
    liquidationDate: '2026-12-29',
    indexMode: 'manual',
    monthlyFallbackRatePct: 0,
    interestRatePct: 1,
    capitalization: 'simples',
    applyArt523Fine: false,
    applyArt523Fees: false,
    contractFeePct: 0,
  };

  const result = calculateCivelExecution(state);
  const html = buildCivelReportHtml({
    state,
    result,
    office: {
      office_name: 'TORRES & SILVA ADVOGADOS ASSOCIADOS',
      lawyer_name: 'ANTONIO WASHINGTON DE SOUZA TORRES e MARCIO AUGUSTO FERREIRA DA SILVA',
      oab_number: 'OAB/SP 432.030 e OAB/SP 385.787',
      oab_society_number: '54.315',
      cnpj: '55.698.582/0001-13',
      address: 'Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131',
      phone: '(11) 99559-6194',
      email: 'contato@torressilvaadvocacia.com.br',
      website: 'www.torressilvaadvocacia.com.br',
      city_uf: 'Itu/SP',
      logo_url: '/logo-torres-silva.jpg',
      watermark_image_url: '/timbrado-watermark.png',
      partners: [
        { id: '1', name: 'ANTONIO WASHINGTON DE SOUZA TORRES', oab: 'OAB/SP 432.030', role: 'Sócio' },
        { id: '2', name: 'MARCIO AUGUSTO FERREIRA DA SILVA', oab: 'OAB/SP 385.787', role: 'Sócio' },
      ],
    },
    assumptions: ['Cláusula penal de 15% sobre o valor da causa (art. 798, I, b, CPC).'],
    attachmentHashes: [{ fileName: 'Contrato_Honorarios.pdf', sha256: 'abc123def456' }],
    auditHash: '9289543cd15bcf7de296cb228a5f77',
    auditTimestamp: '29/12/2026 15:20:00',
    assetBaseUrl: 'https://t-s-adv-box.vercel.app',
  });

  assert.ok(html.includes('TORRES &amp; SILVA ADVOGADOS ASSOCIADOS'));
  assert.ok(html.includes('https://t-s-adv-box.vercel.app/logo-torres-silva.jpg'));
  assert.ok(html.includes('Rua Carlos Scalet, 58'));
  assert.ok(html.includes('OAB/SP 432.030'));
  assert.ok(html.includes('OAB/SP 385.787'));
  assert.ok(html.includes('Demonstrativo Discriminado e Atualizado do Débito'));
  assert.ok(html.includes('Art. 798, inciso I'));
  assert.ok(html.includes('9289543cd15bcf7de296cb228a5f77'));
  assert.ok(html.includes('Contrato_Honorarios.pdf'));
  assert.ok(html.includes('hidden-statement')); // Prestação interna oculta por padrão na via judicial

  // Verifica também geração de PDF binário nativo (%PDF-1.4 com logo JPEG embutida)
  const pdfBuf = generateCivelNativePdfBuffer({
    state,
    result,
    office: {
      office_name: 'TORRES & SILVA ADVOGADOS ASSOCIADOS',
      lawyer_name: 'ANTONIO WASHINGTON DE SOUZA TORRES e MARCIO AUGUSTO FERREIRA DA SILVA',
      oab_number: 'OAB/SP 432.030 e OAB/SP 385.787',
      oab_society_number: '54.315',
      cnpj: '55.698.582/0001-13',
      address: 'Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131',
      phone: '(11) 99559-6194',
      email: 'contato@torressilvaadvocacia.com.br',
      website: 'www.torressilvaadvocacia.com.br',
      city_uf: 'Itu/SP',
      partners: [
        { id: '1', name: 'ANTONIO WASHINGTON DE SOUZA TORRES', oab: 'OAB/SP 432.030', role: 'Sócio' },
        { id: '2', name: 'MARCIO AUGUSTO FERREIRA DA SILVA', oab: 'OAB/SP 385.787', role: 'Sócio' },
      ],
    },
    assumptions: ['Cláusula penal de 15% sobre o valor da causa.'],
    attachmentHashes: [{ fileName: 'Contrato_Honorarios.pdf', sha256: 'abc123def456' }],
    auditHash: '9289543cd15bcf7de296cb228a5f77',
    auditTimestamp: '29/12/2026 18:20:00',
  });

  const pdfHeader = pdfBuf.subarray(0, 8).toString('latin1');
  const pdfTail = pdfBuf.subarray(pdfBuf.length - 12).toString('latin1');
  assert.ok(pdfHeader.startsWith('%PDF-1.4'), 'Deve iniciar com cabeçalho PDF 1.4 válido');
  assert.ok(pdfTail.includes('%%EOF'), 'Deve encerrar com marcador %%EOF');
  assert.ok(pdfBuf.includes(Buffer.from('/DCTDecode', 'latin1')), 'Deve embutir logo JPEG da Torres & Silva');
  assert.ok(pdfBuf.length > 50000, 'PDF deve conter logo + layout vetorial completo');
});

// ============================================================================
// 6. TAXA LEGAL — ART. 406 CC / LEI 14.905/2024 + STJ TEMA 1368 (SELIC − IPCA)
// ============================================================================

test('Taxa Legal (Res. CMN 5.171/24): aplica fórmula (1+SELIC)/(1+IPCA)-1 com piso 0% quando IPCA > SELIC', () => {
  // SELIC 1,00% e IPCA 0,40% -> (1.01 / 1.004 - 1) * 100 = 0.597610%
  const tlPos = computeTaxaLegalMonthlyPct(1.0, 0.4);
  assert.equal(tlPos, 0.59761);

  // Quando IPCA > SELIC, art. 406 § 3º CC fixa piso em 0,00%
  const tlZero = computeTaxaLegalMonthlyPct(0.5, 0.9);
  assert.equal(tlZero, 0);
});

test('Taxa Legal Art. 406/Lei 14.905/24 + STJ Tema 1368 (SELIC − IPCA) com IPCA BCB 433 e reconciliação exata', () => {
  const state: CivelFormState = {
    ...buildEmptyCivelFormState('2025-03-31'),
    label: 'Execução — Taxa Legal Tema 1368',
    titleType: 'extrajudicial',
    baseAmount: 10000,
    correctionStartDate: '2025-01-01',
    interestStartDate: '2025-01-01',
    liquidationDate: '2025-03-31',
    indexMode: 'IPCA',
    interestRegime: 'taxa_legal_tema_1368',
    capitalization: 'simples',
    interestRatePct: 0,
  };

  const ipcaRates = { '2025-01': 0.16, '2025-02': 1.31, '2025-03': 0.56 };
  const taxaLegalRates = {
    '2025-01': computeTaxaLegalMonthlyPct(1.01, 0.16), // 0.848642%
    '2025-02': computeTaxaLegalMonthlyPct(0.99, 1.31), // 0% (piso legal!)
    '2025-03': computeTaxaLegalMonthlyPct(0.96, 0.56), // 0.397772%
  };

  const res = calculateCivelExecution(state, ipcaRates, taxaLegalRates);
  assert.equal(res.reconciliationDeltaCents, 0);
  assert.ok(res.correctedPrincipalCents > 1000000);
  assert.ok(res.interestAmountCents > 0);
  // Fevereiro teve IPCA > SELIC (piso 0%), então o acumulado deve ser próximo de Jan + Mar (~1.22% em 90 dias)
  assert.ok(res.interestPct > 1.1 && res.interestPct < 1.3);
  assert.ok(
    res.lines.some((l) => l.label.includes('Taxa Legal') && l.label.includes('Tema 1368'))
  );
});

test('Taxa Legal Híbrida (Art. 406 CC): 1% a.m. até 29/08/2024 e SELIC − IPCA a partir de 30/08/2024', () => {
  const state: CivelFormState = {
    ...buildEmptyCivelFormState('2024-09-30'),
    label: 'Transição Lei 14.905/24',
    titleType: 'judicial',
    baseAmount: 10000,
    correctionStartDate: '2024-08-01',
    interestStartDate: '2024-08-01',
    liquidationDate: '2024-09-30',
    indexMode: 'IPCA',
    interestRegime: 'taxa_legal_transicao',
    capitalization: 'simples',
    interestRatePct: 1.0,
  };

  const ipcaRates = { '2024-08': -0.02, '2024-09': 0.44 };
  const taxaLegalRates = {
    '2024-08': computeTaxaLegalMonthlyPct(0.87, -0.02), // 0.890178%
    '2024-09': computeTaxaLegalMonthlyPct(0.84, 0.44),  // 0.398248%
  };

  const res = calculateCivelExecution(state, ipcaRates, taxaLegalRates);
  assert.equal(res.reconciliationDeltaCents, 0);
  // Ago/24 (28 dias a 1% + 2 dias a 0.89% sobre 31 dias ≈ 0.96%) + Set/24 (0.398%) ≈ 1.36%
  assert.ok(res.interestPct > 1.3 && res.interestPct < 1.45);
  assert.ok(
    res.lines.some((l) => l.label.includes('30/08/24'))
  );
});
