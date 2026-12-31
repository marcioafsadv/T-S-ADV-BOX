import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCivelStateFromCalcPlan,
  buildCumprimentoPetitionDocument,
  CumprimentoPrazoAiResponseSchema,
  findProcessGedFiles,
} from '../cumprimentoPrazo';
import type { ClientFolder, ProcessoAtivo } from '../../types';

test('findProcessGedFiles prioriza Cópia Integral ao localizar documentos do GED pelo número CNJ', () => {
  const lawsuit: ProcessoAtivo = {
    id: 'lw-1',
    process_number: '1001063-79.2025.8.26.0127',
    court: 'UPJ da 1ª a 5ª Varas Cíveis da Comarca de Carapicuíba',
    comarca: 'Carapicuíba/SP',
    lawsuit_class: 'EXECUÇÃO DE TÍTULO EXTRAJUDICIAL',
    status: 'Ativo',
    client_id: 'cli-1',
    client_name: 'COSTA & FONSECA',
    active_parties: 'CARLOS AUGUSTO DA FONSECA JUNIOR',
    passive_parties: 'IGOR DO NASCIMENTO',
  };

  const folders: ClientFolder[] = [
    {
      id: 'folder-1',
      client_name: 'COSTA & FONSECA',
      client_whatsapp: '',
      case_type: 'Cível',
      checklist: [],
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-12-30T00:00:00Z',
      files: [
        {
          id: 'f-prova',
          originalName: 'comprovante.pdf',
          standardName: '02 - Comprovante - 1001063-79.2025.8.26.0127.pdf',
          sizeKb: 120,
          checklistItemId: null,
          uploadedAt: '2026-12-20T00:00:00Z',
          docTag: 'Comprovante / Boleto / Fatura',
          lawsuitId: 'lw-1',
          lawsuitNumber: '1001063-79.2025.8.26.0127',
          driveFileId: 'drv-2',
        },
        {
          id: 'f-copia',
          originalName: 'COPIA INTEGRAL.pdf',
          standardName: '01 - Copia Integral - 1001063-79.2025.8.26.0127.pdf',
          sizeKb: 8516,
          checklistItemId: null,
          uploadedAt: '2026-12-30T00:00:00Z',
          docTag: 'Cópia Integral',
          lawsuitId: 'lw-1',
          lawsuitNumber: '1001063-79.2025.8.26.0127',
          driveFileId: 'drv-1',
        },
        {
          id: 'f-outro-proc',
          originalName: 'outro.pdf',
          standardName: '01 - Copia Integral - 4002171-36.2026.8.26.0296.pdf',
          sizeKb: 200,
          checklistItemId: null,
          uploadedAt: '2026-12-30T00:00:00Z',
          docTag: 'Cópia Integral',
          lawsuitId: 'lw-2',
          lawsuitNumber: '4002171-36.2026.8.26.0296',
          driveFileId: 'drv-3',
        },
      ],
    },
  ];

  const matched = findProcessGedFiles({
    folders,
    lawsuit,
    processNumber: lawsuit.process_number,
  });

  assert.equal(matched.folder?.id, 'folder-1');
  assert.equal(matched.files.length, 2);
  assert.equal(matched.files[0].id, 'f-copia');
});

test('CumprimentoPrazoAiResponseSchema valida resposta com cálculo e injeta quadro determinístico + {{TOTAL_ATUALIZADO}}', () => {
  const rawResponse = {
    assistantReply:
      'Lida a Cópia Integral. Redigida manifestação com pedido de arresto art. 830 do CPC e cálculo atualizado.',
    petitionTitle: 'Manifestacao Arresto Art 830 CPC',
    petitionType: 'Manifestação / Arresto (Art. 830 CPC)',
    needsCalculation: true,
    calculationPlan: {
      label: 'Débito Exequendo — 1001063-79.2025.8.26.0127',
      titleType: 'extrajudicial',
      baseAmount: 5000,
      correctionStartDate: '2026-01-10',
      interestStartDate: '2026-01-10',
      liquidationDate: '2026-04-10',
      indexMode: 'manual',
      monthlyFallbackRatePct: 0.5,
      interestRatePct: 1.0,
      courtCosts: 35.36,
      payments: [],
      assumptions: ['Valor extraído da inicial na Cópia Integral.'],
    },
    blocks: [
      {
        type: 'addressing',
        text: 'EXCELENTÍSSIMO(A) SENHOR(A) DOUTOR(A) JUIZ(A) DE DIREITO DA UPJ DA 1ª A 5ª VARAS CÍVEIS DA COMARCA DE CARAPICUÍBA/SP',
      },
      { type: 'meta_line', text: 'Processo nº 1001063-79.2025.8.26.0127', bold: true },
      {
        type: 'action_title',
        text: 'MANIFESTAÇÃO E REQUERIMENTO DE ARRESTO ONLINE (ART. 830 DO CPC)',
      },
      { type: 'section_heading', text: 'I — DO DÉBITO ATUALIZADO' },
      {
        type: 'paragraph',
        markdown:
          'O débito exequendo atualizado perfaz **{{TOTAL_ATUALIZADO}}**, conforme demonstrativo abaixo.',
      },
      {
        type: 'calc_table_placeholder',
        title: 'DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO',
      },
      { type: 'section_heading', text: 'II — DOS PEDIDOS' },
      {
        type: 'pedido_item',
        markdown:
          '**a) Do Arresto Online (Art. 830 do CPC):** bloqueio via **SISBAJUD** até **{{TOTAL_ATUALIZADO}}**.',
      },
    ],
    citations: [],
    missingItems: [],
  };

  const parsed = CumprimentoPrazoAiResponseSchema.parse(rawResponse);
  const calcState = buildCivelStateFromCalcPlan(parsed.calculationPlan, {
    processNumber: '1001063-79.2025.8.26.0127',
  });

  const { doc, calcResult } = buildCumprimentoPetitionDocument({
    petitionTitle: parsed.petitionTitle || 'Manifestacao',
    aiBlocks: parsed.blocks,
    includeCalculation: parsed.needsCalculation,
    calcState,
  });

  assert.ok(calcResult);
  assert.ok(calcResult.totalDueCents > 500000);
  assert.equal(
    doc.blocks.some((b) => b.type === 'calc_table'),
    true
  );
  assert.equal(
    doc.blocks.some((b) => b.type === 'signatures'),
    true
  );
  assert.equal(doc.plainText.includes('{{TOTAL_ATUALIZADO}}'), false);
  assert.equal(doc.plainText.includes('R$'), true);
});

test('CumprimentoPrazoAiResponseSchema aceita modo chat geral sem exigir blocos de petição', () => {
  const rawChat = {
    responseMode: 'chat',
    assistantReply:
      'Analisei a publicação e a Cópia Integral. O juiz concedeu 15 dias para indicação de bens penhoráveis sob pena de arquivamento provisório.',
    petitionTitle: null,
    petitionType: null,
    needsCalculation: false,
    calculationPlan: null,
    blocks: [],
    citations: [],
    missingItems: [],
  };

  const parsed = CumprimentoPrazoAiResponseSchema.parse(rawChat);
  assert.equal(parsed.responseMode, 'chat');
  assert.equal(parsed.blocks.length, 0);
  assert.equal(parsed.needsCalculation, false);
  assert.ok(parsed.assistantReply.includes('15 dias'));
});
