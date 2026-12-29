import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeVaraComarca,
  parseInlineMarkdown,
} from '../documentAst';
import {
  ExecucaoExtractionSchema,
  buildDefaultExecucaoFormState,
  buildExecucaoCalcDocxBlocks,
  buildExecucaoPetitionDocument,
  computeExecucaoCalculation,
  mergeExtractionIntoExecucaoForm,
} from '../execucaoExtrajudicial';
import { buildExecucaoPetitionPdfHtml } from '../execucaoPdfReport';
import {
  buildStructuredBlocksXml,
  generateStructuredDocxFromOfficialTemplate,
} from '../../docxTemplateEngine';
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
  logo_url: '/logo-torres-silva.jpg',
  partners: [
    { id: '1', name: 'ANTONIO WASHINGTON DE SOUZA TORRES', oab: 'OAB/SP 432.030', role: 'Sócio' },
    { id: '2', name: 'MARCIO AUGUSTO FERREIRA DA SILVA', oab: 'OAB/SP 385.787', role: 'Sócio' },
  ],
};

test('Higiene de Vara/Comarca impede duplicação de nome de cidade (ex.: Unaí)', () => {
  assert.equal(normalizeVaraComarca('Vara do Trabalho de Unaí', 'Unaí/MG'), 'Vara do Trabalho de Unaí/MG');
  assert.equal(normalizeVaraComarca('Vara do Trabalho de Unaí/MG', 'Unaí/MG'), 'Vara do Trabalho de Unaí/MG');
  assert.equal(normalizeVaraComarca('2ª Vara do Trabalho', 'Sorocaba/SP'), '2ª Vara do Trabalho de Sorocaba/SP');
  assert.equal(normalizeVaraComarca('Vara do Trabalho de Unaí', 'Unaí - MG'), 'Vara do Trabalho de Unaí/MG');
});

test('Parser de negrito e sublinhado inline preserva formatação e marca placeholders', () => {
  const runs = parseInlineMarkdown('Prazo de **03 (três) dias** e **__4. DA MULTA:__** [PREENCHER: CPF]');
  assert.equal(runs.some((r) => r.text === '03 (três) dias' && r.bold === true), true);
  assert.equal(runs.some((r) => r.text === '4. DA MULTA:' && r.bold === true && r.underline === true), true);
  assert.equal(runs.some((r) => r.text === '[PREENCHER: CPF]' && r.isPlaceholder === true), true);
});

test('Paridade AST -> DOCX OOXML -> HTML/PDF no caso real Costa & Fonseca x Gilson dos Santos Rocha', () => {
  const aiJson = {
    assistantSummary:
      'Arquivamento da reclamação trabalhista por ausência injustificada na audiência de 02/12/2026 (art. 844 CLT). Multa contratual de 15% sobre R$ 59.769,54.',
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
    citations: [],
    missingFields: [],
  };

  const parsed = ExecucaoExtractionSchema.safeParse(aiJson);
  assert.equal(parsed.success, true);

  const initial = buildDefaultExecucaoFormState('2026-12-29');
  const { nextState } = mergeExtractionIntoExecucaoForm(
    { ...initial, indexMode: 'manual', monthlyFallbackRatePct: 0 },
    parsed.data!
  );

  const { calcResult, usedMinimumWageFloor } = computeExecucaoCalculation(nextState);
  assert.equal(calcResult.effectivePrincipalCents, 896543);
  assert.equal(calcResult.totalDueCents, 904612);

  const doc = buildExecucaoPetitionDocument({
    form: nextState,
    calcResult,
    usedMinimumWageFloor,
    office: MOCK_OFFICE,
    auditHash: '9289543cd15bcf7de296cb228a5f77',
  });

  assert.equal(doc.pendingPlaceholders.length, 0);

  // 1. Higiene de texto: ZERO duplicação de cidade e ZERO "(a)" fora da citação literal da Cláusula 1º
  assert.equal(doc.plainText.includes('Unaí de Unaí'), false);
  assert.ok(doc.plainText.includes('Vara do Trabalho de Unaí/MG'));
  assert.equal(doc.plainText.includes('devedor(a)'), false);
  assert.equal(doc.plainText.includes('compelido(a)'), false);
  assert.equal(doc.plainText.includes('cientificado(a)'), false);
  assert.ok(doc.plainText.includes('ficando devedor de honorários'));
  assert.ok(doc.plainText.includes('seja o Executado compelido ao pagamento'));

  // 2. Procedimento e Ação em blocos separados (nunca concatenados!)
  const metaBlocks = doc.blocks.filter((b) => b.type === 'meta_line');
  assert.equal(metaBlocks.length, 2);
  assert.equal(metaBlocks[0].text, 'PROCEDIMENTO DO JUIZADO ESPECIAL CÍVEL');
  assert.equal(metaBlocks[1].text, 'AÇÃO DE EXECUÇÃO DE TÍTULO EXTRAJUDICIAL');

  // 3. Verifica OOXML gerado a partir do AST
  const xml = buildStructuredBlocksXml(doc.blocks);
  // Endereçamento com respiro 60pt (1200 twips) e negrito
  assert.ok(xml.includes('w:after="1200"'));
  // Tópicos com moldura dourada dupla (#B8860B), padding 140 twips, respiro 360 antes e 240 depois, e keepNext
  assert.ok(xml.includes('w:val="double" w:sz="6" w:space="0" w:color="B8860B"'));
  assert.ok(xml.includes('<w:top w:w="140" w:type="dxa"/><w:bottom w:w="140" w:type="dxa"/>'));
  assert.ok(xml.includes('w:before="360"'));
  assert.ok(xml.includes('w:after="240"'));
  assert.ok(xml.includes('<w:keepNext/>'));
  assert.ok(xml.includes('<w:jc w:val="center"/>'));
  // Parágrafos comuns com recuo 1ª linha 3,0 cm (1701 twips) e entrelinha 1,5 (360)
  assert.ok(xml.includes('<w:ind w:firstLine="1701"/>'));
  assert.ok(xml.includes('w:line="360"'));
  // Citações com recuo esquerdo 4,0 cm (2268 twips) e entrelinha simples (240)
  assert.ok(xml.includes('<w:ind w:left="2268"/>'));
  assert.ok(xml.includes('w:line="240"'));
  // Pedidos a)-h) com recuo esquerdo fixo 1,0 cm (567 twips)
  assert.ok(xml.includes('<w:ind w:left="567"/>'));
  // Tabela OOXML nativa para Demonstrativo do Débito
  assert.ok(xml.includes('<w:tbl>'));
  assert.ok(xml.includes('TOTAL DEVIDO ATUALIZADO'));
  // Negritos inline reais nos nomes e siglas
  assert.ok(xml.includes('<w:b/><w:bCs/>'));
  assert.ok(xml.includes('SISBAJUD'));
  assert.ok(xml.includes('RENAJUD'));
  assert.ok(xml.includes('EX POSITIS'));

  // 4. Gera arquivo .docx binário completo (ZIP PK válido) preservando o Template 2027
  const docxBuf = generateStructuredDocxFromOfficialTemplate(doc.blocks);
  assert.equal(docxBuf.readUInt32LE(0), 0x04034b50, 'Deve gerar ZIP/DOCX válido');
  assert.ok(docxBuf.length > 10000);

  // 4b. Gera também o Demonstrativo de Cálculo em .docx Timbrado 2027 para salvamento conjunto no Drive
  const calcBlocks = buildExecucaoCalcDocxBlocks({
    form: nextState,
    calcResult,
    usedMinimumWageFloor,
    office: MOCK_OFFICE,
    auditHash: '9289543cd15bcf7de296cb228a5f77',
  });
  const calcDocxBuf = generateStructuredDocxFromOfficialTemplate(calcBlocks);
  assert.equal(calcDocxBuf.readUInt32LE(0), 0x04034b50, 'Deve gerar DOCX válido do Demonstrativo de Cálculo');
  assert.ok(calcDocxBuf.length > 10000);

  // 5. Verifica paridade no HTML/PDF gerado do MESMO AST
  const html = buildExecucaoPetitionPdfHtml({
    doc,
    office: MOCK_OFFICE,
    assetBaseUrl: 'https://t-s-adv-box.vercel.app',
  });
  assert.ok(html.includes('margin: 25mm 30mm 25mm 30mm'));
  assert.ok(html.includes('margin: 26px 0 18px 0'));
  assert.ok(html.includes('border: 3px double #B8860B'));
  assert.ok(html.includes('padding: 9px 18px'));
  assert.ok(html.includes('break-after: avoid'));
  assert.ok(html.includes('opacity: 0.035'));
  assert.ok(html.includes('text-indent: 30mm'));
  assert.ok(html.includes('margin: 8pt 0 14pt 40mm'));
  assert.ok(html.includes('margin: 0 0 12pt 10mm'));
  assert.ok(html.includes('<strong>COSTA E FONSECA SOCIEDADE DE ADVOGADOS</strong>'));
  assert.ok(html.includes('<strong>TORRES &amp; SILVA ADVOGADOS ASSOCIADOS</strong>'));
  assert.ok(html.includes('<strong>GILSON DOS SANTOS ROCHA</strong>'));
  assert.ok(html.includes('<strong>03 (três) dias</strong>'));
  assert.ok(html.includes('<strong>SISBAJUD</strong>'));
  assert.ok(html.includes('<table class="calc-table">'));
});

test('Saída limpa de protocolo remove marca-texto amarelo e sublinhado de placeholder no DOCX e PDF', () => {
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

  const doc = buildExecucaoPetitionDocument({
    form,
    calcResult,
    usedMinimumWageFloor,
    office: MOCK_OFFICE,
  });

  assert.ok(doc.plainText.includes('MARIA TESTE, brasileira'));
  assert.ok(doc.plainText.includes('ficando devedora de honorários'));
  assert.ok(doc.plainText.includes('seja a Executada compelida ao pagamento'));
  assert.equal(doc.plainText.includes('devedor(a)'), false);
  assert.equal(doc.plainText.includes('compelido(a)'), false);
  assert.ok(doc.pendingPlaceholders.length > 0);

  // Modo protocolo limpo (default): SEM <w:highlight> no DOCX e SEM <mark class="ph-mark"> no PDF
  const cleanXml = buildStructuredBlocksXml(doc.blocks);
  assert.equal(cleanXml.includes('<w:highlight'), false, 'DOCX de protocolo não pode ter marca-texto amarelo');

  const cleanHtml = buildExecucaoPetitionPdfHtml({ doc, office: MOCK_OFFICE });
  assert.equal(cleanHtml.includes('<mark class="ph-mark">'), false, 'PDF de protocolo não pode ter marca-texto amarelo');
});
