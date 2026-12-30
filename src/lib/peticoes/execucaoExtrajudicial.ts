import { z } from 'zod';
import type { OfficeSettings } from '../types';
import {
  calculateCivelExecution,
  formatCentsBRL,
  formatInterestRegimeLabel,
  formatIsoDateBr,
  type CivelCalculationResult,
} from '../civel/calculatorEngine';
import {
  buildEmptyCivelFormState,
  type CivelCapitalization,
  type CivelFormState,
  type CivelIndexMode,
  type CivelInterestRegime,
} from '../civel/schema';
import {
  normalizeVaraComarca,
  renderAstToPlainText,
  type CalcTableRow,
  type PetitionDocBlock,
  type StructuredPetitionDocument,
} from './documentAst';

// ============================================================================
// SCHEMA ZOD ESTRITO PARA EXTRAÇÃO DOS ANEXOS (ATA, CONTRATO, INICIAL, ETC.)
// ============================================================================

export const ExecucaoCitationSchema = z.object({
  field: z.string().min(1),
  fileName: z.string().min(1),
  page: z.string().nullable().optional(),
  quote: z.string().min(1),
  confidence: z.number().min(0).max(1).default(0.8),
});

export const ExecucaoMissingFieldSchema = z.object({
  field: z.string().min(1),
  label: z.string().min(1),
  reason: z.string().min(1),
});

export const ExecucaoExtractionSchema = z.object({
  assistantSummary: z.string().min(1),

  // Foro competente (domicílio do executado — Art. 4º, I, Lei 9.099/95)
  comarcaForo: z.string().nullable().optional(),
  ufForo: z.string().nullable().optional(),

  // Qualificação do Executado
  executadoNome: z.string().nullable().optional(),
  executadoGenero: z.enum(['M', 'F']).nullable().optional(),
  executadoEstadoCivil: z.string().nullable().optional(),
  executadoProfissao: z.string().nullable().optional(),
  executadoDataNascimento: z.string().nullable().optional(), // DD/MM/AAAA
  executadoRg: z.string().nullable().optional(),
  executadoOrgaoRg: z.string().nullable().optional(),
  executadoCpf: z.string().nullable().optional(),
  executadoFiliacao: z.string().nullable().optional(),
  executadoEndereco: z.string().nullable().optional(),

  // Dados do Contrato & Reclamação Trabalhista Originária
  dataAssinaturaContrato: z.string().nullable().optional(), // DD/MM/AAAA
  numeroProcessoOrigem: z.string().nullable().optional(),
  varaTrabalhoOrigem: z.string().nullable().optional(), // ex.: "Vara do Trabalho de Unaí/MG" ou "2ª Vara do Trabalho de Sorocaba"
  comarcaTrabalhoOrigem: z.string().nullable().optional(),
  nomeReclamadaOrigem: z.string().nullable().optional(),
  percentualHonorariosExito: z.number().min(0).max(100).nullable().optional(),
  percentualMultaContratual: z.number().min(0).max(100).nullable().optional(),
  motivoInadimplemento: z
    .enum(['ausencia_audiencia', 'desistencia', 'destituicao', 'outro'])
    .nullable()
    .optional(),
  resumoFaticoInadimplemento: z.string().nullable().optional(),

  // Dados Financeiros / Marcos do Cálculo
  dataAudienciaOuEventoIso: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  valorCausaOriginal: z.number().nonnegative().nullable().optional(),
  clausulaPenalTexto: z.string().nullable().optional(),

  // Auditoria
  citations: z.array(ExecucaoCitationSchema).default([]),
  missingFields: z.array(ExecucaoMissingFieldSchema).default([]),
});

export type ExecucaoExtractionPayload = z.infer<typeof ExecucaoExtractionSchema>;

// ============================================================================
// ESTADO COMPLETO DO GERADOR DE EXECUÇÃO EXTRAJUDICIAL (COSTA & FONSECA 2027)
// ============================================================================

export interface ExecucaoPetitionFormState {
  // Endereçamento / Foro
  comarcaForo: string;
  ufForo: string;
  varaNumero: string; // opcional (normalmente em branco "___ª" na distribuição)

  // Exequente (padrão Costa & Fonseca, editável)
  exequenteRazaoSocial: string;
  exequenteCnpj: string;
  exequenteEndereco: string;
  exequenteSociosTexto: string;

  // Executado
  executadoNome: string;
  executadoGenero: 'M' | 'F';
  executadoEstadoCivil: string;
  executadoProfissao: string;
  executadoDataNascimento: string; // DD/MM/AAAA
  executadoRg: string;
  executadoOrgaoRg: string;
  executadoCpf: string;
  executadoFiliacao: string;
  executadoEndereco: string;

  // Contrato & Processo de Origem
  dataAssinaturaContrato: string;
  numeroProcessoOrigem: string;
  varaTrabalhoOrigem: string;
  comarcaTrabalhoOrigem: string;
  nomeReclamadaOrigem: string;
  percentualHonorariosExito: number;
  percentualMultaContratual: number;
  motivoInadimplemento: 'ausencia_audiencia' | 'desistencia' | 'destituicao' | 'outro';
  resumoFaticoInadimplemento: string;
  incluirJusticaGratuita: boolean;
  localPeticao: string;

  // Parâmetros do Cálculo Cível Integrado
  valorCausaOriginal: number;
  aplicarPisoSalarioMinimo: boolean;
  salarioMinimoReferencia: number;
  dataEventoIso: string; // YYYY-MM-DD (data da audiência / arquivamento / destituição)
  dataLiquidacaoIso: string; // YYYY-MM-DD
  indexMode: CivelIndexMode;
  monthlyFallbackRatePct: number;
  interestRatePct: number;
  capitalization: CivelCapitalization;
  interestRegime?: CivelInterestRegime;
}

export const COSTA_FONSECA_DEFAULT_EXEQUENTE = {
  exequenteRazaoSocial: 'COSTA E FONSECA SOCIEDADE DE ADVOGADOS',
  exequenteCnpj: '18.325.147/0001-17',
  exequenteEndereco: 'Rua Santa Terezinha, 51 - Vila Yara, Osasco, SP, CEP: 06.026-040',
  exequenteSociosTexto:
    'seu sócio Dr. Carlos Eduardo Pereira Costa, advogado inscrito na OAB/SP nº 193.123, com endereço eletrônico de e-mail: edu.7500@gmail.com, e Dr. Carlos Augusto da Fonseca Junior, advogado devidamente inscrito nos quadros da OAB/SP sob o nº 314.572, com endereço eletrônico de e-mail: carlosrevon@gmail.com',
};

export function buildDefaultExecucaoFormState(todayIso?: string): ExecucaoPetitionFormState {
  const now = todayIso || new Date().toISOString().slice(0, 10);
  return {
    comarcaForo: '',
    ufForo: 'SP',
    varaNumero: '',

    ...COSTA_FONSECA_DEFAULT_EXEQUENTE,

    executadoNome: '',
    executadoGenero: 'M',
    executadoEstadoCivil: '',
    executadoProfissao: '',
    executadoDataNascimento: '',
    executadoRg: '',
    executadoOrgaoRg: '',
    executadoCpf: '',
    executadoFiliacao: '',
    executadoEndereco: '',

    dataAssinaturaContrato: '',
    numeroProcessoOrigem: '',
    varaTrabalhoOrigem: '',
    comarcaTrabalhoOrigem: '',
    nomeReclamadaOrigem: '',
    percentualHonorariosExito: 15,
    percentualMultaContratual: 15,
    motivoInadimplemento: 'ausencia_audiencia',
    resumoFaticoInadimplemento: '',
    incluirJusticaGratuita: true,
    localPeticao: 'Osasco/SP',

    valorCausaOriginal: 0,
    aplicarPisoSalarioMinimo: true,
    salarioMinimoReferencia: 1621,
    dataEventoIso: '',
    dataLiquidacaoIso: now,
    indexMode: 'IPCA-E',
    monthlyFallbackRatePct: 0,
    interestRatePct: 1.0,
    capitalization: 'simples',
    interestRegime: 'simples',
  };
}

export function mergeExtractionIntoExecucaoForm(
  current: ExecucaoPetitionFormState,
  extracted: ExecucaoExtractionPayload
): {
  nextState: ExecucaoPetitionFormState;
  aiFilledFields: string[];
} {
  const next = { ...current };
  const filled: string[] = [];

  const setStr = <K extends keyof ExecucaoPetitionFormState>(
    key: K,
    val: string | null | undefined
  ) => {
    const clean = (val || '').trim();
    if (clean) {
      next[key] = clean as ExecucaoPetitionFormState[K];
      filled.push(String(key));
    }
  };

  setStr('comarcaForo', extracted.comarcaForo);
  if (extracted.ufForo && /^[A-Za-z]{2}$/.test(extracted.ufForo.trim())) {
    next.ufForo = extracted.ufForo.trim().toUpperCase();
    filled.push('ufForo');
  }

  setStr('executadoNome', extracted.executadoNome);
  if (extracted.executadoGenero === 'M' || extracted.executadoGenero === 'F') {
    next.executadoGenero = extracted.executadoGenero;
    filled.push('executadoGenero');
  }
  setStr('executadoEstadoCivil', extracted.executadoEstadoCivil);
  setStr('executadoProfissao', extracted.executadoProfissao);
  setStr('executadoDataNascimento', extracted.executadoDataNascimento);
  setStr('executadoRg', extracted.executadoRg);
  setStr('executadoOrgaoRg', extracted.executadoOrgaoRg);
  setStr('executadoCpf', extracted.executadoCpf);
  setStr('executadoFiliacao', extracted.executadoFiliacao);
  setStr('executadoEndereco', extracted.executadoEndereco);

  setStr('dataAssinaturaContrato', extracted.dataAssinaturaContrato);
  setStr('numeroProcessoOrigem', extracted.numeroProcessoOrigem);
  setStr('varaTrabalhoOrigem', extracted.varaTrabalhoOrigem);
  setStr('comarcaTrabalhoOrigem', extracted.comarcaTrabalhoOrigem);
  setStr('nomeReclamadaOrigem', extracted.nomeReclamadaOrigem);

  if (
    typeof extracted.percentualHonorariosExito === 'number' &&
    extracted.percentualHonorariosExito > 0
  ) {
    next.percentualHonorariosExito = extracted.percentualHonorariosExito;
    filled.push('percentualHonorariosExito');
  }

  if (
    typeof extracted.percentualMultaContratual === 'number' &&
    extracted.percentualMultaContratual > 0
  ) {
    next.percentualMultaContratual = extracted.percentualMultaContratual;
    filled.push('percentualMultaContratual');
  }

  if (extracted.motivoInadimplemento) {
    next.motivoInadimplemento = extracted.motivoInadimplemento;
    filled.push('motivoInadimplemento');
    if (
      extracted.motivoInadimplemento === 'destituicao' &&
      !extracted.percentualMultaContratual
    ) {
      next.percentualMultaContratual = 30;
    }
  }

  setStr('resumoFaticoInadimplemento', extracted.resumoFaticoInadimplemento);

  if (extracted.dataAudienciaOuEventoIso) {
    next.dataEventoIso = extracted.dataAudienciaOuEventoIso;
    filled.push('dataEventoIso');
  }

  if (typeof extracted.valorCausaOriginal === 'number' && extracted.valorCausaOriginal > 0) {
    next.valorCausaOriginal = extracted.valorCausaOriginal;
    filled.push('valorCausaOriginal');
  }

  return { nextState: next, aiFilledFields: filled };
}

// ============================================================================
// CÁLCULO CÍVEL DETERMINÍSTICO INTEGRADO À EXECUÇÃO
// ============================================================================

export function buildCivelStateFromExecucao(form: ExecucaoPetitionFormState): {
  civelState: CivelFormState;
  usedMinimumWageFloor: boolean;
} {
  const rawPenalty = (form.valorCausaOriginal * form.percentualMultaContratual) / 100;
  const usedMinimumWageFloor =
    form.aplicarPisoSalarioMinimo &&
    form.valorCausaOriginal > 0 &&
    form.salarioMinimoReferencia > 0 &&
    rawPenalty < form.salarioMinimoReferencia;

  const baseState = buildEmptyCivelFormState(form.dataLiquidacaoIso);
  const label = form.executadoNome
    ? `Execução de Cláusula Penal — ${form.exequenteRazaoSocial} x ${form.executadoNome}`
    : `Execução de Cláusula Penal — ${form.exequenteRazaoSocial}`;

  const civelState: CivelFormState = {
    ...baseState,
    label,
    titleType: 'contrato_honorarios',
    baseAmount: usedMinimumWageFloor ? form.salarioMinimoReferencia : form.valorCausaOriginal,
    contractualPenaltyPct: usedMinimumWageFloor ? 0 : form.percentualMultaContratual,
    penaltyBaseMode: 'valor_base_causa',
    penaltySubstitutesPrincipal: !usedMinimumWageFloor,
    correctionStartDate: form.dataEventoIso,
    interestStartDate: form.dataEventoIso,
    liquidationDate: form.dataLiquidacaoIso,
    indexMode: form.indexMode,
    monthlyFallbackRatePct: form.monthlyFallbackRatePct,
    interestRatePct: form.interestRatePct,
    capitalization: form.capitalization,
    interestRegime: form.interestRegime,
    applyArt523Fine: false,
    applyArt523Fees: false,
    contractFeePct: 0,
    succumbenceFeePct: 0,
  };

  return { civelState, usedMinimumWageFloor };
}

export function computeExecucaoCalculation(
  form: ExecucaoPetitionFormState,
  bcbRates: Record<string, number> = {},
  taxaLegalRates: Record<string, number> = {}
): {
  civelState: CivelFormState;
  calcResult: CivelCalculationResult;
  usedMinimumWageFloor: boolean;
} {
  const { civelState, usedMinimumWageFloor } = buildCivelStateFromExecucao(form);
  const calcResult = calculateCivelExecution(civelState, bcbRates, taxaLegalRates);
  return { civelState, calcResult, usedMinimumWageFloor };
}

// ============================================================================
// MONTADOR FIEL DO TEMPLATE DE EXECUÇÃO EXTRAJUDICIAL (COSTA & FONSECA 2027)
// ============================================================================

function fieldOrPlaceholder(value: string | undefined | null, placeholder: string): string {
  const clean = (value || '').trim();
  return clean || `[PREENCHER: ${placeholder}]`;
}

function formatLongDatePtBr(iso?: string | null): string {
  const months = [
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
  if (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)) {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    if (y && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${d} de ${months[m - 1]} de ${y}`;
    }
  }
  const now = new Date();
  return `${now.getDate()} de ${months[now.getMonth()]} de ${now.getFullYear()}`;
}

function formatIndexLabel(form: ExecucaoPetitionFormState): string {
  switch (form.indexMode) {
    case 'IPCA':
      return 'IPCA (IBGE / Série Oficial BCB 433)';
    case 'IPCA-E':
      return 'IPCA-E (Série Oficial BCB)';
    case 'INPC':
      return 'INPC (Série Oficial BCB)';
    case 'IGP-M':
      return 'IGP-M (Série Oficial BCB)';
    case 'SELIC':
      return 'Taxa SELIC (Série Oficial BCB)';
    default:
      return form.monthlyFallbackRatePct > 0
        ? `Manual (${form.monthlyFallbackRatePct.toFixed(2).replace('.', ',')}% a.m.)`
        : 'Sem correção monetária (0,00% a.m.)';
  }
}

export function buildExecucaoPetitionDocument(params: {
  form: ExecucaoPetitionFormState;
  calcResult: CivelCalculationResult;
  usedMinimumWageFloor: boolean;
  office: OfficeSettings;
  auditHash?: string | null;
}): StructuredPetitionDocument {
  const { form, calcResult, usedMinimumWageFloor, office, auditHash } = params;

  const isFem = form.executadoGenero === 'F';
  const nacionalidade = isFem ? 'brasileira' : 'brasileiro';
  const nascido = isFem ? 'nascida' : 'nascido';
  const portador = isFem ? 'portadora' : 'portador';
  const inscrito = isFem ? 'inscrita' : 'inscrito';
  const filho = isFem ? 'filha' : 'filho';
  const residente = isFem ? 'residente e domiciliada' : 'residente e domiciliado';
  const artExecutado = isFem ? 'a Executada' : 'o Executado';
  const doExecutado = isFem ? 'da Executada' : 'do Executado';
  const peloExecutado = isFem ? 'pela Executada' : 'pelo Executado';
  const devedor = isFem ? 'devedora' : 'devedor';
  const compelido = isFem ? 'compelida' : 'compelido';
  const cientificado = isFem ? 'cientificada' : 'cientificado';
  const oContratante = isFem ? 'a contratante' : 'o contratante';
  const esteEsta = isFem ? 'esta' : 'este';

  const comarcaUpper = fieldOrPlaceholder(
    form.comarcaForo,
    'COMARCA DO DOMICÍLIO DO EXECUTADO'
  ).toUpperCase();
  const ufUpper = (form.ufForo || 'SP').trim().toUpperCase();
  const varaPrefix = form.varaNumero.trim() ? `${form.varaNumero.trim()}ª` : '___ª';

  // Dados institucionais sincronizados com Configurações -> Perfil do Escritório (endereço atualizado)
  const officeName = (office.office_name || 'TORRES & SILVA ADVOGADOS ASSOCIADOS').toUpperCase();
  const officeOabSoc = office.oab_society_number || '54.315';
  const officeCnpj = office.cnpj || '55.698.582/0001-13';
  const officeAddress =
    office.address || 'Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131';
  const officeEmail = office.email || 'contato@torressilvaadvocacia.com.br';

  const partners =
    Array.isArray(office.partners) && office.partners.length > 0
      ? office.partners.filter((p) => p.name?.trim())
      : [];

  const partnersProseMarkdown =
    partners.length > 0
      ? partners
          .map(
            (p) =>
              `**${p.name.trim().toUpperCase()}**, devidamente inscrito nos quadros da **${p.oab.trim()}**`
          )
          .join(', e ')
      : '**ANTONIO WASHINGTON DE SOUZA TORRES**, brasileiro, casado, devidamente inscrito nos quadros da **OAB/SP nº 432.030**, com endereço eletrônico de e-mail washington@torresesilvaadvocacia.com.br, e **MARCIO AUGUSTO FERREIRA DA SILVA**, brasileiro, solteiro, devidamente inscrito nos quadros da **OAB/SP sob o nº 385.787**, com endereço eletrônico de e-mail: marcio@torresesilvaadvocacia.com.br';

  // Qualificação do Executado (nome em CAIXA ALTA + NEGRITO)
  const executadoNome = fieldOrPlaceholder(
    form.executadoNome,
    'NOME COMPLETO DO EXECUTADO'
  ).toUpperCase();
  const qualParts: string[] = [`**${executadoNome}**`, nacionalidade];
  qualParts.push(fieldOrPlaceholder(form.executadoEstadoCivil, 'estado civil'));
  if (form.executadoProfissao.trim()) {
    qualParts.push(form.executadoProfissao.trim().toLowerCase());
  }
  qualParts.push(`${nascido} em ${fieldOrPlaceholder(form.executadoDataNascimento, 'DD/MM/AAAA')}`);
  if (form.executadoRg.trim()) {
    qualParts.push(
      `${portador} da cédula de identidade RG nº ${form.executadoRg.trim()}${
        form.executadoOrgaoRg.trim() ? ` ${form.executadoOrgaoRg.trim()}` : ''
      }`
    );
  }
  qualParts.push(
    `${inscrito} no CPF sob nº **${fieldOrPlaceholder(form.executadoCpf, 'CPF DO EXECUTADO')}**`
  );
  if (form.executadoFiliacao.trim()) {
    qualParts.push(`${filho} de ${form.executadoFiliacao.trim()}`);
  }
  const enderecoExec = fieldOrPlaceholder(form.executadoEndereco, 'ENDEREÇO COMPLETO COM CEP');

  // Reclamação Trabalhista Originária — com higiene contra duplicação de cidade/comarca
  const dataContrato = fieldOrPlaceholder(
    form.dataAssinaturaContrato,
    'DATA DA ASSINATURA DO CONTRATO'
  );
  const numProcOrigem = fieldOrPlaceholder(
    form.numeroProcessoOrigem,
    'NÚMERO DA RECLAMAÇÃO TRABALHISTA'
  );
  const varaRaw = fieldOrPlaceholder(form.varaTrabalhoOrigem, 'VARA DO TRABALHO DE ORIGEM');
  const varaCompleta = varaRaw.startsWith('[PREENCHER:')
    ? varaRaw
    : normalizeVaraComarca(varaRaw, form.comarcaTrabalhoOrigem);
  const reclamadaOrigem = fieldOrPlaceholder(
    form.nomeReclamadaOrigem,
    'NOME DA RECLAMADA NA AÇÃO TRABALHISTA'
  );

  // Motivo fático com higiene total de gênero (zero "(a)")
  const dataEventoBr = form.dataEventoIso
    ? formatIsoDateBr(form.dataEventoIso)
    : '[PREENCHER: DATA DA AUDIÊNCIA / EVENTO]';
  let paragrafoFaticoMd = '';
  if (form.resumoFaticoInadimplemento.trim()) {
    const cleanSummary = form.resumoFaticoInadimplemento
      .trim()
      .replace(/cientificado\(a\)/gi, cientificado)
      .replace(/devedor\(a\)/gi, devedor)
      .replace(/compelido\(a\)/gi, compelido);
    paragrafoFaticoMd = `Sendo assim, conforme se comprova na cópia integral da ata/sentença dos autos do processo trabalhista objeto do contrato, ${cleanSummary} — restando configurado o descumprimento contratual e o dever legal, amparado nas cláusulas pactuadas, de pagar a multa rescisória ao Exequente conforme demonstrado a seguir.`;
  } else if (form.motivoInadimplemento === 'ausencia_audiencia') {
    paragrafoFaticoMd = `Sendo assim, conforme se comprova na ata de audiência realizada em **${dataEventoBr}** nos autos do processo trabalhista objeto do contrato, em razão da ausência injustificada ${doExecutado} ao ato judicial — mesmo previamente ${cientificado} pelos patronos —, foi determinado o arquivamento da reclamação trabalhista nos termos do **art. 844 da CLT**, fazendo incidir de pleno direito a multa contratual prevista na **Cláusula 4ª** do instrumento pactuado.`;
  } else if (form.motivoInadimplemento === 'destituicao') {
    paragrafoFaticoMd = `Sendo assim, conforme se constata na cópia integral dos autos do processo objeto do contrato, tendo em vista o pedido de destituição/revogação unilateral de poderes formulado ${peloExecutado} em **${dataEventoBr}**, tem ${esteEsta} o dever legal, amparado na **Cláusula 4.1** do instrumento contratual, de pagar a multa estipulada de **30%** ao Exequente conforme a seguir exposto.`;
  } else {
    paragrafoFaticoMd = `Sendo assim, conforme se comprova nos autos do processo trabalhista objeto do contrato, diante da desistência da ação após a sua propositura em **${dataEventoBr}**, tem ${artExecutado} o dever legal, amparado nas cláusulas contratuais, de pagar a multa pactuada ao Exequente conforme a seguir exposto.`;
  }

  // Valores do motor determinístico
  const valorCausaOrigStr =
    form.valorCausaOriginal > 0
      ? formatCentsBRL(Math.round(form.valorCausaOriginal * 100))
      : '[PREENCHER: VALOR DA CAUSA ORIGINAL]';
  const valorTotalAtualizadoStr =
    calcResult.totalDueCents > 0
      ? formatCentsBRL(calcResult.totalDueCents)
      : '[PREENCHER: VALOR ATUALIZADO DA EXECUÇÃO]';

  // Linhas estruturadas da tabela do Demonstrativo Discriminado do Débito
  const calcRows: CalcTableRow[] = calcResult.lines.map((l) => ({
    rubrica: l.label,
    formula: l.formula,
    marco: l.referenceDate,
    base: l.baseCents > 0 ? formatCentsBRL(l.baseCents) : '—',
    abatimento: l.deductionCents > 0 ? `- ${formatCentsBRL(l.deductionCents)}` : '—',
    subtotal:
      l.subtotalCents < 0
        ? `- ${formatCentsBRL(Math.abs(l.subtotalCents))}`
        : formatCentsBRL(l.subtotalCents),
    isDeduction: l.category === 'abatimento',
  }));

  const calcSubtitleLines = [
    `**Base:** Valor da Causa Originária **${valorCausaOrigStr}** | **Cláusula Penal:** ${
      usedMinimumWageFloor
        ? `**Piso mínimo contratual de 01 salário-mínimo (${formatCentsBRL(Math.round(form.salarioMinimoReferencia * 100))})**`
        : `**${form.percentualMultaContratual}%**`
    }`,
    `**Marco Inicial:** ${dataEventoBr} | **Data-Base da Liquidação:** ${formatIsoDateBr(form.dataLiquidacaoIso)} | **Índice:** ${formatIndexLabel(form)} | **Juros:** ${formatInterestRegimeLabel(form)}`,
  ];

  // Pedidos a) a h) com negrito obrigatório nos rótulos, valores, prazos, dispositivos e sistemas
  const pedidoMarkdowns: string[] = [];
  let letraIdx = 0;
  const nextLetra = () => `${String.fromCharCode(97 + letraIdx++)})`;

  if (form.incluirJusticaGratuita) {
    pedidoMarkdowns.push(
      `**${nextLetra()} Da Justiça Gratuita:** A concessão dos benefícios da Justiça Gratuita, assegurados pela **Constituição Federal, artigo 5º, LXXIV** e pelo **artigo 98 e seguintes do Código de Processo Civil**, tendo em vista que a parte Exequente não possui condições de arcar com as despesas processuais sem prejuízo do próprio sustento, ou, subsidiariamente, o diferimento do pagamento das custas ao final do processo;`
    );
  }

  pedidoMarkdowns.push(
    `**${nextLetra()} Da Citação e Pagamento:** A citação ${doExecutado} por oficial de justiça no endereço declinado, para que, no prazo de **03 (três) dias**, efetue o pagamento da quantia de **${valorTotalAtualizadoStr}**, devidamente atualizada, acrescida de juros legais e demais cominações até a data do efetivo pagamento, sob pena de penhora imediata de bens (**art. 829 do CPC** c/c **art. 53 da Lei nº 9.099/95**);`
  );
  pedidoMarkdowns.push(
    `**${nextLetra()} Da Penhora Online (SISBAJUD):** Caso não haja o pagamento voluntário no prazo legal, requer-se, desde já, o bloqueio de ativos financeiros em nome ${doExecutado} via sistema **SISBAJUD** (**Teimosinha**), até o limite do crédito exequendo, em ordem preferencial de penhora estabelecida pelo **art. 835, I, do CPC**;`
  );
  pedidoMarkdowns.push(
    `**${nextLetra()} Da Pesquisa e Restrição de Bens (Subsidiário):** Restando infrutífera a penhora online, requer a expedição de ofício via sistema **RENAJUD** para localização e restrição de circulação e transferência de veículos em nome ${doExecutado}, bem como pesquisa de bens via **INFOJUD** e **SNIPER**;`
  );
  pedidoMarkdowns.push(
    `**${nextLetra()} Do Arresto Executivo:** Na hipótese de o oficial de justiça não encontrar ${artExecutado} para citação, mas localizar bens penhoráveis, requer o arresto de tantos bens quantos bastem para garantir a execução, nos termos do **art. 830 do CPC**, independentemente de novo mandado;`
  );
  pedidoMarkdowns.push(
    `**${nextLetra()} Da Intimação para Embargos:** Efetivada a penhora e garantido o Juízo (em consonância com o **Enunciado 117 do FONAJE**), requer a intimação ${doExecutado} para, querendo, comparecer à audiência de conciliação ou oferecer Embargos à Execução, no prazo legal, sob pena de preclusão;`
  );
  pedidoMarkdowns.push(
    `**${nextLetra()} Da Inscrição em Cadastros de Inadimplentes:** Requer a inclusão do nome ${doExecutado} nos cadastros de inadimplentes (**Serasa/SPC**), conforme autoriza o **art. 782, § 3º, do CPC**;`
  );
  pedidoMarkdowns.push(
    `**${nextLetra()} Do Valor da Causa:** Atribui-se à causa o valor de **${valorTotalAtualizadoStr}**.`
  );

  const localAssinatura = (form.localPeticao || office.petition_city_uf || 'Osasco/SP').trim();
  const dataExtenso = formatLongDatePtBr(form.dataLiquidacaoIso);

  const signers =
    partners.length > 0
      ? partners.map((p) => ({
          name: p.name.trim().toUpperCase(),
          oab: p.oab.trim(),
        }))
      : [
          { name: 'WASHINGTON TORRES', oab: 'OAB/SP nº 432.030' },
          { name: 'MÁRCIO SILVA', oab: 'OAB/SP nº 385.787' },
        ];

  const blocks: PetitionDocBlock[] = [
    // 1. Endereçamento: 100% CAIXA ALTA, 100% NEGRITO, justificado, respiro de 60pt depois
    {
      type: 'addressing',
      text: `EXCELENTÍSSIMO SENHOR DOUTOR JUIZ DE DIREITO DA ${varaPrefix} VARA DO JUIZADO ESPECIAL CÍVEL DA COMARCA DE ${comarcaUpper} – ${ufUpper}.`,
      spaceAfterPt: 60,
    },

    // 2. Bloco de Procedimento / Ação: linhas SEPARADAS, CAIXA ALTA e NEGRITO
    {
      type: 'meta_line',
      text: 'PROCEDIMENTO DO JUIZADO ESPECIAL CÍVEL',
      bold: true,
      uppercase: true,
      spaceAfterPt: 4,
    },
    {
      type: 'meta_line',
      text: 'AÇÃO DE EXECUÇÃO DE TÍTULO EXTRAJUDICIAL',
      bold: true,
      uppercase: true,
      spaceAfterPt: 14,
    },

    // 3. Qualificação do Exequente e Patronos (NEGRITO + CAIXA ALTA nos nomes das sociedades e advogados)
    {
      type: 'paragraph',
      markdown: `**${form.exequenteRazaoSocial.toUpperCase()}**, devidamente inscrita no CNPJ/MF sob o nº **${form.exequenteCnpj}**, com sede na ${form.exequenteEndereco}, neste ato representada por ${form.exequenteSociosTexto}, na forma de seu contrato social, vem respeitosamente perante Vossa Excelência, por intermédio dos seus bastantes procuradores representados pela sociedade **${officeName}**, escritório de advocacia inscrito na **OAB/SP sob nº ${officeOabSoc}**, inscrito no CNPJ/MF sob nº **${officeCnpj}**, com sede na ${officeAddress}, endereço eletrônico: ${officeEmail}, onde deverão receber toda e qualquer intimação sob pena de nulidade, neste ato devidamente representada por seus sócios ${partnersProseMarkdown}, nos termos da procuração anexa, propor:`,
    },

    // 4. Nome da Ação: CENTRALIZADO, CAIXA ALTA, NEGRITO
    {
      type: 'action_title',
      text: 'EXECUÇÃO POR TÍTULO EXTRAJUDICIAL',
    },

    // 5. Qualificação do Executado
    {
      type: 'paragraph',
      markdown: `em face de ${qualParts.join(', ')}, ${residente} na ${enderecoExec}, pelos fatos e fundamentos a seguir aduzidos:`,
    },

    // 6. Preliminares de Mérito
    {
      type: 'section_heading',
      text: 'DAS PRELIMINARES DE MÉRITO',
    },
    {
      type: 'section_heading',
      text: 'DA COMPETÊNCIA TERRITORIAL – FORO DO RÉU',
    },
    {
      type: 'paragraph',
      markdown: `A regra geral de foro competente no **Juizado Especial Cível (JEC)** é determinada pelo **domicílio do Réu**, conforme preceitua o **artigo 4º, inciso I, da Lei nº 9.099/95**.`,
    },
    {
      type: 'paragraph',
      markdown: `Embora a legislação ofereça hipóteses alternativas e concorrentes para o ajuizamento da ação visando facilitar o acesso à justiça, a parte Exequente opta pelo ajuizamento no **foro de domicílio ${doExecutado}**, garantindo-se a ampla defesa e a celeridade processual.`,
    },
    {
      type: 'paragraph',
      markdown: `No caso em tela, conforme qualificação inicial e documentação anexa, ${artExecutado} reside na ${enderecoExec}.`,
    },
    {
      type: 'paragraph',
      markdown: `Portanto, é indubitável a competência deste Douto **Juizado Especial Cível da Comarca de ${comarcaUpper} – ${ufUpper}** para processar e julgar a presente Execução de Título Extrajudicial.`,
    },

    // 7. Ineficácia da Audiência de Conciliação
    {
      type: 'section_heading',
      text: 'DA INEFICÁCIA DA AUDIÊNCIA DE CONCILIAÇÃO',
    },
    {
      type: 'paragraph',
      markdown: `Manifesta a parte Exequente, de forma expressa, o seu desinteresse na designação da audiência de conciliação prevista no ordenamento processual civil vigente. Tal requerimento fundamenta-se na vasta experiência prática deste peticionário na condução de demandas idênticas em face de devedores inadimplentes de contratos de honorários, onde rotineiramente constata-se a total ausência de propostas de acordo ou até mesmo o não comparecimento aos referidos atos.`,
    },
    {
      type: 'paragraph',
      markdown: `Evidencia-se que as tentativas conciliatórias na presente gama de processos têm se mostrado infrutíferas em sua grande maioria, gerando apenas o prolongamento desnecessário do feito e indo na contramão da celeridade processual.`,
    },
    {
      type: 'paragraph',
      markdown: `Diante do cenário fático que demonstra a ineficácia do ato para o caso concreto, requer-se a dispensa da fase conciliatória inaugural, pugnando pelo regular prosseguimento dos atos executórios para a satisfação do crédito.`,
    },

    // 8. Da Execução por Título Extrajudicial
    {
      type: 'section_heading',
      text: 'DA EXECUÇÃO POR TÍTULO EXTRAJUDICIAL',
    },
    {
      type: 'paragraph',
      markdown: `Através do Contrato de Prestação de Serviços Jurídicos firmado em **${dataContrato}**, o Exequente, na qualidade de sociedade de advogados, foi contratado ${peloExecutado} para prestar os serviços jurídicos consistentes no patrocínio processual nos autos da Reclamação Trabalhista nº **${numProcOrigem}**, perante a **${varaCompleta}**, proposta em face de **${reclamadaOrigem}**. Pelos serviços contratados, ${artExecutado} pactuou o pagamento de honorários advocatícios de **${form.percentualHonorariosExito}%** sobre o proveito econômico final obtido, conforme consta no contrato de honorários advocatícios em anexo.`,
    },
    {
      type: 'paragraph',
      markdown: `Ocorre que, conforme **Cláusula 4ª** do mesmo contrato, caso ${oContratante} desista da ação após sua propositura ou falte à audiência sem justificativa, arcará com multa correspondente a **15% (quinze por cento)** do valor da causa, limitada ao valor mínimo de **01 (um) salário-mínimo** ao advogado contratado; e, conforme **Cláusula 4.1**, estipula-se multa de **30% (trinta por cento)** do valor do processo em caso de destituição/revogação unilateral de poderes, conforme texto contratual a seguir transcrito:`,
    },

    // Citação recuada 4,0 cm com QUEBRAS DE PARÁGRAFO OBRIGATÓRIAS entre cada cláusula
    {
      type: 'quote',
      italic: false,
      paragraphs: [
        `**__4. DA MULTA:__** Caso o contratante desista da ação após sua propositura, ou falte à audiência sem justificativa, fica ajustado que o contratante arcará com o pagamento da multa correspondente à **15% (quinze por cento)** do valor da causa, limitado ao valor mínimo de **01 (um) salário-mínimo** ao advogado contratado.`,
        `**__4.1. DA MULTA EM CASO DE DESTITUIÇÃO:__** Fica ainda estipulada multa de **30%** do valor do processo, caso o contratante desista/revogue/cessar unilateralmente os poderes dos contratados no processo na qual o representam.`,
        `**Cláusula 1º:** A inobservância por parte do(a) contratante, de qualquer cláusula deste instrumento acarretará a rescisão deste contrato, independente de notificações e avisos, ficando sujeito aos honorários pactuados.`,
      ],
    },

    {
      type: 'paragraph',
      markdown: paragrafoFaticoMd,
    },
    {
      type: 'paragraph',
      markdown: `Diante disso, resta claro o descumprimento contratual por parte ${doExecutado}, ficando ${devedor} de honorários contratuais no valor atualizado de **${valorTotalAtualizadoStr}**, referentes à multa contratual de **${form.percentualMultaContratual}%** calculada sobre o valor da causa originária de **${valorCausaOrigStr}**${
        usedMinimumWageFloor ? ` (**aplicado o piso contratual de 01 salário-mínimo**)` : ''
      }, devidamente atualizado desde **${dataEventoBr}**, conforme demonstrativo discriminado a seguir (e planilha pericial anexa):`,
    },

    // Tabela estilizada do Demonstrativo Discriminado e Atualizado do Débito
    {
      type: 'calc_table',
      title: 'DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO (ART. 798, I, "B", CPC)',
      subtitleLines: calcSubtitleLines,
      rows: calcRows,
      totalLabel: 'TOTAL DEVIDO ATUALIZADO',
      totalValue: valorTotalAtualizadoStr,
      auditFooter: auditHash ? `Selo de Integridade SHA-256: ${auditHash}` : undefined,
    },

    {
      type: 'paragraph',
      markdown: `Desta forma, o Exequente apresenta cálculo discriminado e atualizado da dívida, cumprindo integralmente os requisitos e formalidades do **artigo 798, inciso I, alínea "b", do Código de Processo Civil**.`,
    },
    {
      type: 'paragraph',
      markdown: `Nada obstante, ${artExecutado} nada pagou ao Exequente pelos seus serviços prestados, descumprindo o Contrato de Prestação de Serviços Jurídicos e não demonstrando qualquer intenção de quitar sua dívida, mesmo após as tentativas extrajudiciais de composição, sem êxito.`,
    },

    // 9. Dos Honorários Advocatícios e da Força Executiva do Título
    {
      type: 'section_heading',
      text: 'DOS HONORÁRIOS ADVOCATÍCIOS E DA FORÇA EXECUTIVA DO TÍTULO',
    },
    {
      type: 'paragraph',
      markdown: `O Exequente pleiteia que seja ${artExecutado} ${compelido} ao pagamento dos honorários firmados entre as partes, reconhecido expressamente como título executivo extrajudicial, conforme interpretação do **artigo 784 do Código de Processo Civil**:`,
    },
    {
      type: 'quote',
      italic: false,
      paragraphs: [
        `**Art. 784.** São títulos executivos extrajudiciais:`,
        `[...]`,
        `**XII -** todos os demais títulos aos quais, por disposição expressa, a lei atribuir força executiva.`,
      ],
    },
    {
      type: 'paragraph',
      markdown: `No mesmo sentido dispõe expressamente o **artigo 24 da Lei nº 8.906/94** (Estatuto da Advocacia e da OAB):`,
    },
    {
      type: 'quote',
      italic: false,
      paragraphs: [
        `**Art. 24.** A decisão judicial que fixar ou arbitrar honorários e o contrato escrito que os estipular são títulos executivos e constituem crédito privilegiado na falência, concordata, concurso de credores, insolvência civil e liquidação extrajudicial.`,
      ],
    },
    {
      type: 'paragraph',
      markdown: `Desta forma, Excelência, conforme o contrato anexo, resta evidente que se trata de título executivo extrajudicial líquido, certo e exigível, revestido de plena força executiva diante do inadimplemento voluntário da obrigação assumida.`,
    },
    {
      type: 'paragraph',
      markdown: `A fim de esgotar qualquer dúvida acerca do reconhecimento do contrato de honorários advocatícios como título executivo extrajudicial, colaciona-se pacífico entendimento do Colendo Superior Tribunal de Justiça:`,
    },
    {
      type: 'quote',
      italic: true,
      paragraphs: [
        `**PROCESSUAL CIVIL. AGRAVO INTERNO NO AGRAVO EM RECURSO ESPECIAL. EMBARGOS À EXECUÇÃO. HONORÁRIOS CONTRATUAIS. TÍTULO EXECUTIVO. VALIDADE. REEXAME DE PROVAS. SÚMULA 7/STJ. AGRAVO INTERNO DESPROVIDO.** 1. "Nos termos do artigo 24 da Lei 8.906/94, o contrato de honorários advocatícios é título executivo, independentemente da assinatura de duas testemunhas". Precedentes. 2. No caso, o Tribunal de origem observou que o contrato de honorários advocatícios assinado pelas partes atendeu aos requisitos que configuram título executivo extrajudicial, bem como a sua exigibilidade. 3. A alteração do entendimento proferido pelo Tribunal de Justiça para aferir a executividade do título judicial em análise demandaria o revolvimento de matéria fático-probatória, o que é vedado em sede de recurso especial, consoante preconiza a Súmula 7/STJ. 4. Agravo interno desprovido. **(STJ - AgInt no AREsp: 2049334 MG 2022/0002760-2, Data de Julgamento: 20/06/2022, T4 - QUARTA TURMA, Data de Publicação: DJe 01/07/2022).**`,
      ],
    },
    {
      type: 'paragraph',
      markdown: `Desta forma, tendo o título executivo preenchido todos os requisitos legais para ser executado, e comprovada a prestação efetiva dos serviços advocatícios que ensejaram o ajuizamento e acompanhamento da ação trabalhista originária, impõe-se o prosseguimento da execução para satisfação integral do crédito pactuado.`,
    },

    // 10. Dos Pedidos
    {
      type: 'section_heading',
      text: 'DOS PEDIDOS',
    },
    {
      type: 'paragraph',
      markdown: `**EX POSITIS**, requer a Vossa Excelência:`,
    },
    ...pedidoMarkdowns.map(
      (md): PetitionDocBlock => ({
        type: 'pedido_item',
        markdown: md,
      })
    ),

    // 11. Fechamento e Assinaturas (centralizados, nomes CAIXA ALTA + NEGRITO, OAB normal abaixo)
    {
      type: 'closing_line',
      text: 'Termos em que,',
      spaceBeforePt: 18,
      spaceAfterPt: 2,
    },
    {
      type: 'closing_line',
      text: 'Pede deferimento.',
      spaceBeforePt: 0,
      spaceAfterPt: 14,
    },
    {
      type: 'closing_line',
      text: `${localAssinatura}, ${dataExtenso}.`,
      spaceBeforePt: 0,
      spaceAfterPt: 28,
    },
    {
      type: 'signatures',
      signers,
    },
  ];

  const plainText = renderAstToPlainText(blocks);
  const matches = Array.from(plainText.matchAll(/\[PREENCHER:\s*([^\]]+)\]/g)).map((m) => m[1]);
  const pendingPlaceholders = Array.from(new Set(matches));

  return {
    title: `Execução de Título Extrajudicial — ${executadoNome}`,
    blocks,
    plainText,
    pendingPlaceholders,
  };
}

/** Wrapper de retrocompatibilidade retornando fullText + pendingPlaceholders */
export function buildExecucaoPetitionText(params: {
  form: ExecucaoPetitionFormState;
  calcResult: CivelCalculationResult;
  usedMinimumWageFloor: boolean;
  office: OfficeSettings;
  auditHash?: string | null;
}): {
  fullText: string;
  pendingPlaceholders: string[];
} {
  const doc = buildExecucaoPetitionDocument(params);
  return {
    fullText: doc.plainText,
    pendingPlaceholders: doc.pendingPlaceholders,
  };
}

/**
 * Monta o AST estruturado do Demonstrativo Discriminado e Atualizado do Débito
 * (Art. 798, I, "b" do CPC) para exportação em .docx Timbrado Oficial 2027
 * e salvamento automático junto com a petição na pasta do cliente no Google Drive.
 */
export function buildExecucaoCalcDocxBlocks(params: {
  form: ExecucaoPetitionFormState;
  calcResult: CivelCalculationResult;
  usedMinimumWageFloor: boolean;
  office: OfficeSettings;
  attachmentHashes?: Array<{ fileName: string; sha256: string }>;
  auditHash?: string | null;
}): PetitionDocBlock[] {
  const {
    form,
    calcResult,
    usedMinimumWageFloor,
    office,
    attachmentHashes = [],
    auditHash,
  } = params;

  const executadoNome = fieldOrPlaceholder(
    form.executadoNome,
    'EXECUTADO'
  ).toUpperCase();
  const dataEventoBr = form.dataEventoIso ? formatIsoDateBr(form.dataEventoIso) : '—';
  const dataLiqBr = formatIsoDateBr(form.dataLiquidacaoIso);
  const valorCausaOrigStr =
    form.valorCausaOriginal > 0
      ? formatCentsBRL(Math.round(form.valorCausaOriginal * 100))
      : 'R$ 0,00';
  const valorTotalAtualizadoStr = formatCentsBRL(calcResult.totalDueCents);
  const localAssinatura = (form.localPeticao || office.petition_city_uf || 'Osasco/SP').trim();
  const dataExtenso = formatLongDatePtBr(form.dataLiquidacaoIso);

  const partners =
    Array.isArray(office.partners) && office.partners.length > 0
      ? office.partners.filter((p) => p.name?.trim())
      : [];
  const signers =
    partners.length > 0
      ? partners.map((p) => ({ name: p.name.trim().toUpperCase(), oab: p.oab.trim() }))
      : [
          { name: 'WASHINGTON TORRES', oab: 'OAB/SP nº 432.030' },
          { name: 'MÁRCIO SILVA', oab: 'OAB/SP nº 385.787' },
        ];

  const calcRows: CalcTableRow[] = calcResult.lines.map((l) => ({
    rubrica: l.label,
    formula: l.formula,
    marco: l.referenceDate,
    base: l.baseCents > 0 ? formatCentsBRL(l.baseCents) : '—',
    abatimento: l.deductionCents > 0 ? `- ${formatCentsBRL(l.deductionCents)}` : '—',
    subtotal:
      l.subtotalCents < 0
        ? `- ${formatCentsBRL(Math.abs(l.subtotalCents))}`
        : formatCentsBRL(l.subtotalCents),
    isDeduction: l.category === 'abatimento',
  }));

  const blocks: PetitionDocBlock[] = [
    {
      type: 'action_title',
      text: 'DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO',
    },
    {
      type: 'meta_line',
      text: 'ART. 798, INCISO I, ALÍNEA "B", DO CÓDIGO DE PROCESSO CIVIL C/C ART. 24 DA LEI Nº 8.906/94',
      bold: true,
      uppercase: true,
      spaceAfterPt: 12,
    },
    {
      type: 'paragraph',
      noFirstLineIndent: true,
      markdown: `**EXEQUENTE:** ${form.exequenteRazaoSocial.toUpperCase()} (CNPJ ${form.exequenteCnpj})\n**EXECUTADO:** ${executadoNome}${form.executadoCpf ? ` (CPF ${form.executadoCpf})` : ''}\n**PROCESSO DE ORIGEM:** ${form.numeroProcessoOrigem || 'Conforme contrato de honorários anexo'}\n**DATA-BASE DA LIQUIDAÇÃO:** ${dataLiqBr}`,
    },
    {
      type: 'section_heading',
      text: '1. MEMÓRIA DE CÁLCULO DISCRIMINADA',
    },
    {
      type: 'calc_table',
      title: 'RESUMO ANALÍTICO DO CRÉDITO EXEQUENDO',
      subtitleLines: [
        `**Valor da Causa Originária:** ${valorCausaOrigStr} | **Cláusula Penal:** ${
          usedMinimumWageFloor
            ? `Piso contratual mínimo de 01 salário-mínimo (${formatCentsBRL(Math.round(form.salarioMinimoReferencia * 100))})`
            : `${form.percentualMultaContratual}% sobre o valor da causa`
        }`,
        `**Marco Inicial (Evento/Audiência):** ${dataEventoBr} | **Índice:** ${formatIndexLabel(form)} | **Juros:** ${formatInterestRegimeLabel(form)}`,
      ],
      rows: calcRows,
      totalLabel: `TOTAL GERAL ATUALIZADO EM ${dataLiqBr}`,
      totalValue: valorTotalAtualizadoStr,
      auditFooter: auditHash
        ? `Reconciliação aritmética: Δ ${formatCentsBRL(calcResult.reconciliationDeltaCents)} | Selo SHA-256: ${auditHash}`
        : `Reconciliação aritmética: Δ ${formatCentsBRL(calcResult.reconciliationDeltaCents)}`,
    },
  ];

  // Tabela de evolução mensal quando houver competências
  if (calcResult.monthlyRows.length > 0) {
    blocks.push(
      {
        type: 'section_heading',
        text: '2. EVOLUÇÃO MENSAL DA CORREÇÃO MONETÁRIA E JUROS',
      },
      {
        type: 'calc_table',
        title: `EVOLUÇÃO POR COMPETÊNCIA (${calcResult.monthlyRows.length} COMPETÊNCIA${calcResult.monthlyRows.length === 1 ? '' : 'S'})`,
        subtitleLines: [
          `**Índice aplicado:** ${formatIndexLabel(form)} | **Fator acumulado:** ${calcResult.correctionFactor.toFixed(6).replace('.', ',')} (${calcResult.correctionPct >= 0 ? '+' : ''}${calcResult.correctionPct.toFixed(2).replace('.', ',')}%)`,
        ],
        rows: calcResult.monthlyRows.map((row) => ({
          rubrica: `${row.competence} (${row.source === 'bcb' ? 'BCB Oficial' : row.source === 'base' ? 'Marco Inicial' : 'Manual'})`,
          formula: `Índice: ${row.ratePct === null ? '—' : `${row.ratePct.toFixed(4).replace('.', ',')}%`} | Fator: ${row.factor.toFixed(6).replace('.', ',')}`,
          marco: row.competence,
          base: formatCentsBRL(row.correctedPrincipalCents),
          abatimento: '—',
          subtotal: formatCentsBRL(row.subtotalCents),
        })),
        totalLabel: 'SALDO FINAL ATUALIZADO',
        totalValue: valorTotalAtualizadoStr,
      }
    );
  }

  // Critérios técnicos e rastreabilidade SHA-256
  const criteriaNum = calcResult.monthlyRows.length > 0 ? '3' : '2';
  blocks.push(
    {
      type: 'section_heading',
      text: `${criteriaNum}. CRITÉRIOS METODOLÓGICOS E AUDITORIA`,
    },
    {
      type: 'paragraph',
      markdown: `O presente demonstrativo foi apurado de forma estritamente determinística em centavos inteiros (reconciliação exata **Δ = ${formatCentsBRL(calcResult.reconciliationDeltaCents)}**), incidindo a cláusula penal de **${form.percentualMultaContratual}%** sobre o valor da causa originária (**${valorCausaOrigStr}**), com termo inicial na data do evento/audiência (**${dataEventoBr}**) até **${dataLiqBr}**, correção monetária pelo índice **${formatIndexLabel(form)}** e juros moratórios sob o regime **${formatInterestRegimeLabel(form)}**.`,
    }
  );

  if (attachmentHashes.length > 0 || auditHash) {
    const auditLines: string[] = [];
    if (auditHash) auditLines.push(`**Hash SHA-256 do Cálculo:** ${auditHash}`);
    for (const att of attachmentHashes) {
      auditLines.push(`**Documento-base:** ${att.fileName} — SHA-256: ${att.sha256}`);
    }
    blocks.push({
      type: 'quote',
      italic: false,
      paragraphs: auditLines,
    });
  }

  blocks.push(
    {
      type: 'closing_line',
      text: `${localAssinatura}, ${dataExtenso}.`,
      spaceBeforePt: 18,
      spaceAfterPt: 26,
    },
    {
      type: 'signatures',
      signers,
    }
  );

  return blocks;
}
