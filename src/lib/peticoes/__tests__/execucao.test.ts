import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ExecucaoExtractionSchema,
  buildDefaultExecucaoFormState,
  buildExecucaoPetitionText,
  computeExecucaoCalculation,
  mergeExtractionIntoExecucaoForm,
} from '../execucaoExtrajudicial';
import type { OfficeSettings } from '../../types';

const MOCK_OFFICE: OfficeSettings = {
  office_name: 'TORRES & SILVA ADVOGADOS ASSOCIADOS',
  lawyer_name: 'ANTONIO WASHINGTON DE SOUZA TORRES e MARCIO AUGUSTO FERREIRA DA SILVA',
  oab_number: 'OAB/SP 432.030 e OAB/SP 385.787',
  oab_society_number: '54.315',
  cnpj: '55.698.582/0001-13',
  address: 'Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131',
  email: 'contato@torressilvaadvocacia.com.br',
  phone: '(11) 99559-6194',
  city_uf: 'Itu/SP',
  petition_city_uf: 'Osasco/SP',
  partners: [
    { id: '1', name: 'ANTONIO WASHINGTON DE SOUZA TORRES', oab: 'OAB/SP 432.030', role: 'Sócio' },
    { id: '2', name: 'MARCIO AUGUSTO FERREIRA DA SILVA', oab: 'OAB/SP 385.787', role: 'Sócio' },
  ],
};

test('Fluxo completo Costa & Fonseca x Gilson dos Santos Rocha: extração Zod + cálculo + petição sem pendências', () => {
  const aiJson = {
    assistantSummary:
      'Arquivamento da reclamação trabalhista por ausência injustificada do reclamante na audiência de 02/12/2026 (art. 844 CLT). Multa contratual de 15% sobre R$ 59.769,54.',
    comarcaForo: 'Buritis',
    ufForo: 'MG',
    executadoNome: 'Gilson dos Santos Rocha',
    executadoGenero: 'M' as const,
    executadoEstadoCivil: 'solteiro',
    executadoProfissao: 'trabalhador rural',
    executadoDataNascimento: '15/05/2002',
    executadoCpf: '182.469.966-22',
    executadoEndereco: 'Rua Barriguda, nº 07, Bairro Extrema, Buritis/MG, CEP 38660-000',
    dataAssinaturaContrato: '10/08/2026',
    numeroProcessoOrigem: '0011275-32.2026.5.03.0096',
    varaTrabalhoOrigem: 'Vara do Trabalho de Unaí',
    comarcaTrabalhoOrigem: 'Unaí/MG',
    nomeReclamadaOrigem: 'ANTONIO VICENTE DE SOUZA E OUTROS',
    percentualHonorariosExito: 15,
    percentualMultaContratual: 15,
    motivoInadimplemento: 'ausencia_audiencia' as const,
    dataAudienciaOuEventoIso: '2026-12-02',
    valorCausaOriginal: 59769.54,
    citations: [
      {
        field: 'valorCausaOriginal',
        fileName: 'ATA DE AUDIÊNCIA.pdf',
        page: 'pág. 2',
        quote: 'Custas calculadas sobre o valor de R$ 59.769,54 atribuído à causa',
        confidence: 0.98,
      },
    ],
    missingFields: [],
  };

  const parsed = ExecucaoExtractionSchema.safeParse(aiJson);
  assert.equal(parsed.success, true);

  const initial = buildDefaultExecucaoFormState('2026-12-29');
  const { nextState, aiFilledFields } = mergeExtractionIntoExecucaoForm(
    { ...initial, indexMode: 'manual', monthlyFallbackRatePct: 0 },
    parsed.data!
  );

  assert.ok(aiFilledFields.includes('executadoNome'));
  assert.ok(aiFilledFields.includes('valorCausaOriginal'));
  assert.equal(nextState.comarcaForo, 'Buritis');
  assert.equal(nextState.ufForo, 'MG');

  const { calcResult, usedMinimumWageFloor } = computeExecucaoCalculation(nextState);
  assert.equal(usedMinimumWageFloor, false);
  // 15% de R$ 59.769,54 = R$ 8.965,43 -> 896543 centavos
  assert.equal(calcResult.effectivePrincipalCents, 896543);
  // Juros de mora simples de 02/12 a 29/12 (27/30 = 0,90%): R$ 80,69 -> Total R$ 9.046,12
  assert.equal(calcResult.interestAmountCents, 8069);
  assert.equal(calcResult.totalDueCents, 904612);
  assert.equal(calcResult.reconciliationDeltaCents, 0);

  const { fullText, pendingPlaceholders } = buildExecucaoPetitionText({
    form: nextState,
    calcResult,
    usedMinimumWageFloor,
    office: MOCK_OFFICE,
    auditHash: '9289543cd15bcf7de296cb228a5f77',
  });

  assert.equal(pendingPlaceholders.length, 0);
  assert.ok(fullText.includes('COMARCA DE BURITIS – MG'));
  assert.ok(fullText.includes('GILSON DOS SANTOS ROCHA, brasileiro, solteiro'));
  assert.ok(fullText.includes('Rua Carlos Scalet, 58, Presidente Médici - Itu/SP'));
  assert.ok(fullText.includes('0011275-32.2026.5.03.0096'));
  assert.ok(fullText.includes('art. 844 da CLT'));
  assert.ok(fullText.includes('9.046,12'));
  assert.ok(fullText.includes('DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO'));
});

test('Piso contratual de 1 salário-mínimo é aplicado quando 15% da causa for inferior ao mínimo', () => {
  const form = {
    ...buildDefaultExecucaoFormState('2026-12-29'),
    executadoNome: 'Maria Teste',
    executadoGenero: 'F' as const,
    valorCausaOriginal: 5000, // 15% = R$ 750 < R$ 1.621,00
    percentualMultaContratual: 15,
    aplicarPisoSalarioMinimo: true,
    salarioMinimoReferencia: 1621,
    dataEventoIso: '2026-12-01',
    indexMode: 'manual' as const,
    monthlyFallbackRatePct: 0,
    interestRatePct: 0,
  };

  const { calcResult, usedMinimumWageFloor } = computeExecucaoCalculation(form);
  assert.equal(usedMinimumWageFloor, true);
  assert.equal(calcResult.effectivePrincipalCents, 162100);
  assert.equal(calcResult.totalDueCents, 162100);

  const { fullText, pendingPlaceholders } = buildExecucaoPetitionText({
    form,
    calcResult,
    usedMinimumWageFloor,
    office: MOCK_OFFICE,
  });

  assert.ok(fullText.includes('MARIA TESTE, brasileira'));
  assert.ok(fullText.includes('piso contratual de 01 salário-mínimo'));
  assert.ok(pendingPlaceholders.length > 0, 'Deve sinalizar campos faltantes para revisão');
});
