import { z } from 'zod';

/**
 * ============================================================================
 * CONTRATO DE DADOS E SCHEMA ÚNICO — CALCULADORA TRABALHISTA (CLT / LIQUIDAÇÃO)
 * Torres & Silva Advogados Associados
 * Organizado em 5 leques (a-e), 100% desacoplado de processos específicos.
 * ============================================================================
 */

export const TRABALHISTA_PROMPT_VERSION = 'clt-pdf-extractor-v2.4.0';

export const TipoDocumentoCltSchema = z.enum([
  'sentenca_acordao',
  'peticao_inicial',
  'trct_holerite',
  'outro',
]);
export type TipoDocumentoClt = z.infer<typeof TipoDocumentoCltSchema>;

export const TIPO_DOCUMENTO_LABELS: Record<TipoDocumentoClt, string> = {
  sentenca_acordao: 'Sentença / Acórdão (Prioridade ao Dispositivo)',
  peticao_inicial: 'Petição Inicial / Liquidação de Pedidos',
  trct_holerite: 'TRCT / Holerite / Extrato',
  outro: 'Outro Documento Trabalhista',
};

export const SalarioUnidadeSchema = z.enum(['mensal', 'diario']);
export type SalarioUnidade = z.infer<typeof SalarioUnidadeSchema>;

export const MotivoDesligamentoSchema = z.enum([
  'sem_justa_causa',
  'rescisao_indireta',
  'acordo_484a',
  'pedido_demissao',
  'justa_causa',
]);
export type MotivoDesligamento = z.infer<typeof MotivoDesligamentoSchema>;

export const MOTIVO_DESLIGAMENTO_LABELS: Record<MotivoDesligamento, string> = {
  sem_justa_causa: 'Dispensa sem Justa Causa',
  rescisao_indireta: 'Rescisão Indireta (Art. 483 CLT)',
  acordo_484a: 'Acordo Mútuo (Art. 484-A CLT)',
  pedido_demissao: 'Pedido de Demissão',
  justa_causa: 'Dispensa por Justa Causa (Art. 482 CLT)',
};

export const AdicionalRiscoSchema = z.enum([
  'nenhum',
  'insalubridade_10',
  'insalubridade_20',
  'insalubridade_40',
  'periculosidade_30',
]);
export type AdicionalRisco = z.infer<typeof AdicionalRiscoSchema>;

export const IndiceCorrecaoCltSchema = z.enum([
  'IPCA-E',
  'SELIC',
  'INPC',
  'TR',
  'MANUAL',
]);
export type IndiceCorrecaoClt = z.infer<typeof IndiceCorrecaoCltSchema>;

export const RegimeAtualizacaoCltSchema = z.enum([
  'adc58_stf',
  'clt_classico',
  'manual',
]);
export type RegimeAtualizacaoClt = z.infer<typeof RegimeAtualizacaoCltSchema>;

export const DivisorMensalSchema = z.union([
  z.literal(220),
  z.literal(200),
  z.literal(180),
  z.literal(150),
]);
export type DivisorMensal = z.infer<typeof DivisorMensalSchema>;

export const RESCISORIA_LINE_IDS = [
  'res-saldo-salario',
  'res-aviso-previo',
  'res-13-proporcional',
  'res-ferias-vencidas',
  'res-ferias-proporcionais',
] as const;
export type RescisoriaLineId = (typeof RESCISORIA_LINE_IDS)[number];

export const RESCISORIA_LINE_LABELS: Record<RescisoriaLineId, string> = {
  'res-saldo-salario': 'Saldo de Salário',
  'res-aviso-previo': 'Aviso Prévio Indenizado',
  'res-13-proporcional': '13º Salário Proporcional',
  'res-ferias-vencidas': 'Férias Vencidas + 1/3',
  'res-ferias-proporcionais': 'Férias Proporcionais + 1/3',
};

export const FGTS_RESCISORIO_DEFAULT_LINE_IDS: RescisoriaLineId[] = [
  'res-saldo-salario',
  'res-aviso-previo',
  'res-13-proporcional',
];

const IsoDateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD');
const YearMonthStringSchema = z.string().regex(/^\d{4}-\d{2}$/, 'Competência deve estar em YYYY-MM');

/** Dados Processuais do Cálculo (cabeçalho estilo PJe-Calc, integrado ao cadastro de clientes e pasta) */
export const DadosProcessuaisSchema = z.object({
  reclamante: z.string().default(''),
  reclamada: z.string().default(''),
  numeroProcesso: z.string().default(''),
  comarca: z.string().default(''),
  vara: z.string().default(''),
  advogados: z.string().default(''),
  valorCausa: z.number().min(0).nullable().default(null),
  linkedClientId: z.string().nullable().optional().default(null),
  linkedFolderId: z.string().nullable().optional().default(null),
  linkedLawsuitId: z.string().nullable().optional().default(null),
});
export type DadosProcessuais = z.infer<typeof DadosProcessuaisSchema>;

/** Leque (a): Contrato e Rescisão */
export const ContratoRescisaoSchema = z.object({
  identificacao: z.string().default(''),
  dataAdmissao: IsoDateStringSchema,
  dataDemissao: IsoDateStringSchema,
  motivoDesligamento: MotivoDesligamentoSchema,
  salarioUnidade: SalarioUnidadeSchema.default('mensal'),
  salarioDiarioInformado: z.number().min(0).nullable().default(null),
  salarioBase: z.number().min(0), // sempre o salário mensal de referência (se diário: salarioDiarioInformado * 30)
  avisoPrevioIndenizado: z.boolean(),
  projetarAvisoPrevio: z.boolean(), // 30 dias + Lei 12.506/2011 (até 90 dias)
  decimoTerceiroAnosAnterioresQuitado: z.boolean().default(true),
  feriasVencidasPeriodos: z.number().int().min(0).max(3),
  saldoFgtsInformado: z.number().min(0).nullable(),
});

export const AdicionalNoturnoModoSchema = z.enum([
  'override_manual',
  'media_competencia',
]);
export type AdicionalNoturnoModo = z.infer<typeof AdicionalNoturnoModoSchema>;

/** Leque (b): Jornada e Adicionais */
export const JornadaAdicionaisSchema = z.object({
  incluirVerbasMerito: z.boolean(),
  mesesApuracao: z.number().int().min(1).max(60),
  divisorMensal: DivisorMensalSchema,
  horasExtras50Mensais: z.number().min(0),
  horasExtras100Mensais: z.number().min(0),
  adicionalNoturnoModo: AdicionalNoturnoModoSchema.default('override_manual'),
  adicionalNoturnoHorasMensais: z.number().min(0),
  adicionalNoturnoPercentual: z.number().min(0).max(100), // padrão urbano: 20%
  adicionalNoturnoEstimativaAtiva: z.boolean().default(false),
  adicionalNoturnoEstimativaLabel: z.string().default(''),
  adicionalNoturnoPeriodoInicio: YearMonthStringSchema.nullable().default(null),
  adicionalNoturnoPeriodoFim: YearMonthStringSchema.nullable().default(null),
  adicionalNoturnoHoraEntrada: z.string().regex(/^\d{2}:\d{2}$/).default('22:00'),
  adicionalNoturnoHoraSaida: z.string().regex(/^\d{2}:\d{2}$/).default('06:00'),
  adicionalNoturnoDiasSemana: z.number().min(0.5).max(7).default(5),
  adicionalNoturnoProrrogacaoSumula60: z.boolean().default(true),
  adicionalNoturnoDatasExcluidas: z.array(IsoDateStringSchema).default([]),
  aplicarHoraNoturnaReduzida: z.boolean(), // art. 73 §1º CLT (52min30s = 60/52.5)
  incluirReflexosDsr: z.boolean(),
  dsrPercentual: z.number().min(0).max(50), // padrão 16.67% (1/6)
  adicionalRisco: AdicionalRiscoSchema,
  adicionalRiscoCompoeBaseRescisoria: z.boolean().default(false),
  salarioMinimoReferencia: z.number().min(0),
  acumuloDesvioAtivo: z.boolean(),
  acumuloDesvioPercentual: z.number().min(0).max(100),
  acumuloDesvioMeses: z.number().int().min(0).max(60),
  acumuloPeriodoInicio: YearMonthStringSchema.nullable().default(null),
  acumuloPeriodoFim: YearMonthStringSchema.nullable().default(null),
  acumuloCompoeBaseRescisoria: z.boolean().default(false),
});

/** Leque (c): Diferenças e Abatimentos por Competência */
export const CompetenciaDiferencaSchema = z.object({
  id: z.string().min(1),
  competencia: YearMonthStringSchema,
  descricao: z.string().default('Diferença salarial / verba mensal'),
  valorDevido: z.number().min(0),
  valorAbatido: z.number().min(0),
  incideFgts: z.boolean().default(true),
});
export type CompetenciaDiferenca = z.infer<typeof CompetenciaDiferencaSchema>;

export const DiferencasAbatimentosSchema = z.object({
  itens: z.array(CompetenciaDiferencaSchema),
});

/** Obrigações de Fazer / Alvará — separadas da indenização direta e desligadas do líquido por padrão */
export const ObrigacoesFazerAlvaraSchema = z.object({
  anotacaoCtps: z.boolean().default(false),
  fgtsDepositoAlvara: z.boolean().default(false),
  seguroDesempregoGuias: z.boolean().default(false),
  observacao: z.string().default(''),
});
export type ObrigacoesFazerAlvara = z.infer<typeof ObrigacoesFazerAlvaraSchema>;

/** Leque (d): Indenizações e Multas */
export const IndenizacoesMultasSchema = z.object({
  seguroDesempregoIndenizado: z.boolean(),
  seguroDesempregoParcelas: z.number().int().min(0).max(5),
  seguroDesempregoValorParcela: z.number().min(0),
  multaArt477: z.boolean(),
  multaArt467: z.boolean(),
  linhasIncontroversasArt467: z.array(z.string()).default([...RESCISORIA_LINE_IDS]),
  baseIncontroversaArt467: z.number().min(0).nullable(), // null = soma dinâmica das linhas marcadas
  danosMorais: z.number().min(0),
  outrasIndenizacoes: z.number().min(0),
  outrasIndenizacoesDescricao: z.string().default('Outras indenizações'),
  obrigacoesFazerAlvara: ObrigacoesFazerAlvaraSchema.default({
    anotacaoCtps: false,
    fgtsDepositoAlvara: false,
    seguroDesempregoGuias: false,
    observacao: '',
  }),
});

/** Leque (e): Parâmetros de Liquidação e Honorários */
export const LiquidacaoHonorariosSchema = z.object({
  dataBaseLiquidacao: IsoDateStringSchema,
  regimeAtualizacao: RegimeAtualizacaoCltSchema.default('adc58_stf'),
  indiceCorrecao: IndiceCorrecaoCltSchema,
  correcaoAcumuladaPct: z.number().min(0).max(500),
  jurosMoraMensalPct: z.number().min(0).max(20),
  mesesJurosMora: z.number().min(0).max(240),
  incluirHonorariosSucumbencia: z.boolean(),
  honorariosSucumbenciaPct: z.number().min(5).max(15), // Faixa legal Art. 791-A CLT (5% a 15%)
  linhasBaseFgtsRescisorio: z.array(z.string()).default([...FGTS_RESCISORIO_DEFAULT_LINE_IDS]),
  isolarInssPatronal: z.boolean(),
  isolarFgtsDepositado: z.boolean(),
});

/** Schema completo da Calculadora Trabalhista (Fonte Única de Verdade) */
export const TrabalhistaFormSchema = z.object({
  dadosProcessuais: DadosProcessuaisSchema.default({
    reclamante: '',
    reclamada: '',
    numeroProcesso: '',
    comarca: '',
    vara: '',
    advogados: '',
    valorCausa: null,
    linkedClientId: null,
    linkedFolderId: null,
    linkedLawsuitId: null,
  }),
  contratoRescisao: ContratoRescisaoSchema,
  jornadaAdicionais: JornadaAdicionaisSchema,
  diferencasAbatimentos: DiferencasAbatimentosSchema,
  indenizacoesMultas: IndenizacoesMultasSchema,
  liquidacaoHonorarios: LiquidacaoHonorariosSchema,
});
export type TrabalhistaFormValues = z.infer<typeof TrabalhistaFormSchema>;

/**
 * ============================================================================
 * ENVELOPE DE EXTRAÇÃO IA COM METADADOS POR CAMPO
 * Regra absoluta: nunca inventar valores ausentes (retornar null + needs_review).
 * ============================================================================
 */
export function makeAiFieldSchema<T extends z.ZodTypeAny>(valueSchema: T) {
  return z.object({
    value: valueSchema.nullable(),
    confidence: z.number().min(0).max(1).default(0),
    source_quote: z.string().nullable().default(null),
    needs_review: z.boolean().default(true),
    conflict: z.boolean().optional().default(false),
    conflict_note: z.string().nullable().optional().default(null),
  });
}

export interface AiFieldMeta<T = unknown> {
  value?: T | null;
  confidence: number;
  source_quote: string | null;
  needs_review: boolean;
  conflict?: boolean;
  conflict_note?: string | null;
}

const AiCompetenciaItemSchema = z.object({
  competencia: YearMonthStringSchema,
  descricao: z.string().default('Diferença salarial'),
  valorDevido: z.number().min(0),
  valorAbatido: z.number().min(0).default(0),
  incideFgts: z.boolean().optional().default(true),
  confidence: z.number().min(0).max(1).default(0.7),
  source_quote: z.string().nullable().default(null),
  needs_review: z.boolean().default(true),
});

export const TrabalhistaPdfAutofillPayloadSchema = z.object({
  tipoDocumento: TipoDocumentoCltSchema.optional().default('outro'),
  verbasDeferidas: z.array(z.string()).optional().default([]),
  verbasIndeferidas: z.array(z.string()).optional().default([]),
  dadosProcessuais: z
    .object({
      reclamante: makeAiFieldSchema(z.string()).optional(),
      reclamada: makeAiFieldSchema(z.string()).optional(),
      numeroProcesso: makeAiFieldSchema(z.string()).optional(),
      comarca: makeAiFieldSchema(z.string()).optional(),
      vara: makeAiFieldSchema(z.string()).optional(),
      advogados: makeAiFieldSchema(z.string()).optional(),
      valorCausa: makeAiFieldSchema(z.number().min(0)).optional(),
    })
    .optional(),
  contratoRescisao: z
    .object({
      identificacao: makeAiFieldSchema(z.string()).optional(),
      dataAdmissao: makeAiFieldSchema(IsoDateStringSchema).optional(),
      dataDemissao: makeAiFieldSchema(IsoDateStringSchema).optional(),
      motivoDesligamento: makeAiFieldSchema(MotivoDesligamentoSchema).optional(),
      salarioUnidade: makeAiFieldSchema(SalarioUnidadeSchema).optional(),
      salarioDiario: makeAiFieldSchema(z.number().min(0)).optional(),
      salarioBase: makeAiFieldSchema(z.number().min(0)).optional(),
      avisoPrevioIndenizado: makeAiFieldSchema(z.boolean()).optional(),
      projetarAvisoPrevio: makeAiFieldSchema(z.boolean()).optional(),
      vinculoSemRegistroCtps: makeAiFieldSchema(z.boolean()).optional(),
      decimoTerceiroAnosAnterioresQuitado: makeAiFieldSchema(z.boolean()).optional(),
      feriasVencidasPeriodos: makeAiFieldSchema(z.number().int().min(0).max(3)).optional(),
      saldoFgtsInformado: makeAiFieldSchema(z.number().min(0)).optional(),
    })
    .optional(),
  jornadaAdicionais: z
    .object({
      mesesApuracao: makeAiFieldSchema(z.number().int().min(1).max(60)).optional(),
      divisorMensal: makeAiFieldSchema(DivisorMensalSchema).optional(),
      horasExtras50Mensais: makeAiFieldSchema(z.number().min(0)).optional(),
      horasExtras100Mensais: makeAiFieldSchema(z.number().min(0)).optional(),
      adicionalNoturnoHorasMensais: makeAiFieldSchema(z.number().min(0)).optional(),
      adicionalNoturnoPercentual: makeAiFieldSchema(z.number().min(0).max(100)).optional(),
      aplicarHoraNoturnaReduzida: makeAiFieldSchema(z.boolean()).optional(),
      incluirReflexosDsr: makeAiFieldSchema(z.boolean()).optional(),
      adicionalRisco: makeAiFieldSchema(AdicionalRiscoSchema).optional(),
      adicionalRiscoCompoeBaseRescisoria: makeAiFieldSchema(z.boolean()).optional(),
      acumuloDesvioAtivo: makeAiFieldSchema(z.boolean()).optional(),
      acumuloDesvioPercentual: makeAiFieldSchema(z.number().min(0).max(100)).optional(),
      acumuloDesvioMeses: makeAiFieldSchema(z.number().int().min(0).max(60)).optional(),
      acumuloPeriodoInicio: makeAiFieldSchema(YearMonthStringSchema).optional(),
      acumuloPeriodoFim: makeAiFieldSchema(YearMonthStringSchema).optional(),
      acumuloCompoeBaseRescisoria: makeAiFieldSchema(z.boolean()).optional(),
    })
    .optional(),
  diferencasAbatimentos: z
    .object({
      itens: z.array(AiCompetenciaItemSchema).optional(),
    })
    .optional(),
  indenizacoesMultas: z
    .object({
      seguroDesempregoIndenizado: makeAiFieldSchema(z.boolean()).optional(),
      seguroDesempregoParcelas: makeAiFieldSchema(z.number().int().min(0).max(5)).optional(),
      seguroDesempregoValorParcela: makeAiFieldSchema(z.number().min(0)).optional(),
      multaArt477: makeAiFieldSchema(z.boolean()).optional(),
      multaArt467: makeAiFieldSchema(z.boolean()).optional(),
      baseIncontroversaArt467: makeAiFieldSchema(z.number().min(0)).optional(),
      danosMorais: makeAiFieldSchema(z.number().min(0)).optional(),
      outrasIndenizacoes: makeAiFieldSchema(z.number().min(0)).optional(),
      outrasIndenizacoesDescricao: makeAiFieldSchema(z.string()).optional(),
      obrigacoesFazerAlvara: z
        .object({
          anotacaoCtps: makeAiFieldSchema(z.boolean()).optional(),
          fgtsDepositoAlvara: makeAiFieldSchema(z.boolean()).optional(),
          seguroDesempregoGuias: makeAiFieldSchema(z.boolean()).optional(),
          observacao: makeAiFieldSchema(z.string()).optional(),
        })
        .optional(),
    })
    .optional(),
  liquidacaoHonorarios: z
    .object({
      dataBaseLiquidacao: makeAiFieldSchema(IsoDateStringSchema).optional(),
      indiceCorrecao: makeAiFieldSchema(IndiceCorrecaoCltSchema).optional(),
      honorariosSucumbenciaPct: makeAiFieldSchema(z.number().min(5).max(15)).optional(),
      incluirHonorariosSucumbencia: makeAiFieldSchema(z.boolean()).optional(),
    })
    .optional(),
  resumoDocumento: z.string().nullable().optional().default(null),
  conflitosDetectados: z.array(z.string()).optional().default([]),
});
export type TrabalhistaPdfAutofillPayload = z.infer<typeof TrabalhistaPdfAutofillPayloadSchema>;

/** Campos críticos que exigem revisão humana se needs_review === true ou conflict === true */
export const CRITICAL_FIELD_PATHS = new Set<string>([
  'contratoRescisao.dataAdmissao',
  'contratoRescisao.dataDemissao',
  'contratoRescisao.motivoDesligamento',
  'contratoRescisao.salarioBase',
  'jornadaAdicionais.adicionalNoturnoHorasMensais',
  'jornadaAdicionais.horasExtras50Mensais',
  'jornadaAdicionais.adicionalRisco',
  'jornadaAdicionais.acumuloDesvioAtivo',
  'indenizacoesMultas.danosMorais',
  'indenizacoesMultas.multaArt467',
  'indenizacoesMultas.multaArt477',
  'liquidacaoHonorarios.honorariosSucumbenciaPct',
]);

export const FIELD_FRIENDLY_LABELS: Record<string, string> = {
  'dadosProcessuais.reclamante': 'Reclamante',
  'dadosProcessuais.reclamada': 'Reclamada',
  'dadosProcessuais.numeroProcesso': 'Número do Processo',
  'dadosProcessuais.comarca': 'Comarca',
  'dadosProcessuais.vara': 'Vara do Trabalho',
  'dadosProcessuais.advogados': 'Nome dos Advogados',
  'dadosProcessuais.valorCausa': 'Valor da Causa',
  'contratoRescisao.identificacao': 'Identificação do Cálculo',
  'contratoRescisao.dataAdmissao': 'Data de Admissão',
  'contratoRescisao.dataDemissao': 'Data de Demissão',
  'contratoRescisao.motivoDesligamento': 'Motivo do Desligamento',
  'contratoRescisao.salarioBase': 'Salário-Base (Mensal de Referência)',
  'contratoRescisao.salarioDiarioInformado': 'Salário Diário Informado',
  'contratoRescisao.avisoPrevioIndenizado': 'Aviso Prévio Indenizado',
  'contratoRescisao.projetarAvisoPrevio': 'Projeção Aviso Prévio (Lei 12.506/11)',
  'contratoRescisao.decimoTerceiroAnosAnterioresQuitado': '13º de Ano(s) Anterior(es) Já Quitado',
  'contratoRescisao.feriasVencidasPeriodos': 'Férias Vencidas (Períodos)',
  'contratoRescisao.saldoFgtsInformado': 'Saldo de FGTS Informado',
  'jornadaAdicionais.mesesApuracao': 'Meses de Apuração',
  'jornadaAdicionais.divisorMensal': 'Divisor Mensal',
  'jornadaAdicionais.horasExtras50Mensais': 'Horas Extras 50% (h/mês)',
  'jornadaAdicionais.horasExtras100Mensais': 'Horas Extras 100% (h/mês)',
  'jornadaAdicionais.adicionalNoturnoModo': 'Modo de Apuração Noturna (Média vs. Override)',
  'jornadaAdicionais.adicionalNoturnoHorasMensais': 'Horas Noturnas (h/mês)',
  'jornadaAdicionais.adicionalNoturnoPercentual': 'Adicional Noturno (%)',
  'jornadaAdicionais.adicionalNoturnoPeriodoInicio': 'Início Período Noturno',
  'jornadaAdicionais.adicionalNoturnoPeriodoFim': 'Fim Período Noturno',
  'jornadaAdicionais.adicionalNoturnoDatasExcluidas': 'Datas Excluídas do Adicional Noturno',
  'jornadaAdicionais.aplicarHoraNoturnaReduzida': 'Hora Noturna Reduzida (52m30s)',
  'jornadaAdicionais.incluirReflexosDsr': 'Reflexos em DSR',
  'jornadaAdicionais.adicionalRisco': 'Insalubridade / Periculosidade',
  'jornadaAdicionais.adicionalRiscoCompoeBaseRescisoria': 'Adicional de Risco compõe Base Rescisória',
  'jornadaAdicionais.acumuloDesvioAtivo': 'Acúmulo / Desvio de Função',
  'jornadaAdicionais.acumuloDesvioPercentual': 'Percentual Acúmulo/Desvio',
  'jornadaAdicionais.acumuloDesvioMeses': 'Meses Acúmulo/Desvio',
  'jornadaAdicionais.acumuloPeriodoInicio': 'Início Período Acúmulo/Desvio',
  'jornadaAdicionais.acumuloPeriodoFim': 'Fim Período Acúmulo/Desvio',
  'jornadaAdicionais.acumuloCompoeBaseRescisoria': 'Acúmulo/Desvio compõe Base Rescisória',
  'diferencasAbatimentos.itens': 'Tabela de Diferenças e Abatimentos',
  'indenizacoesMultas.seguroDesempregoIndenizado': 'Seguro-Desemprego Indenizado',
  'indenizacoesMultas.seguroDesempregoParcelas': 'Parcelas Seguro-Desemprego',
  'indenizacoesMultas.seguroDesempregoValorParcela': 'Valor Parcela Seguro-Desemprego',
  'indenizacoesMultas.multaArt477': 'Multa Art. 477 §8º CLT',
  'indenizacoesMultas.multaArt467': 'Multa Art. 467 CLT',
  'indenizacoesMultas.baseIncontroversaArt467': 'Base Incontroversa Art. 467',
  'indenizacoesMultas.danosMorais': 'Danos Morais',
  'indenizacoesMultas.outrasIndenizacoes': 'Outras Indenizações',
  'indenizacoesMultas.outrasIndenizacoesDescricao': 'Descrição Outras Indenizações',
  'indenizacoesMultas.obrigacoesFazerAlvara.anotacaoCtps': 'Obrigação de Fazer — Retificação/Anotação CTPS',
  'indenizacoesMultas.obrigacoesFazerAlvara.fgtsDepositoAlvara': 'Obrigação de Fazer — FGTS em Conta / Alvará',
  'indenizacoesMultas.obrigacoesFazerAlvara.seguroDesempregoGuias': 'Obrigação de Fazer — Guias Seguro-Desemprego',
  'liquidacaoHonorarios.dataBaseLiquidacao': 'Data-Base da Liquidação',
  'liquidacaoHonorarios.indiceCorrecao': 'Índice de Correção',
  'liquidacaoHonorarios.honorariosSucumbenciaPct': 'Honorários Sucumbenciais (Art. 791-A)',
  'liquidacaoHonorarios.incluirHonorariosSucumbencia': 'Incluir Honorários Sucumbenciais',
};

export interface ManualOverrideEntry {
  fieldPath: string;
  fieldLabel: string;
  previousValue: unknown;
  newValue: unknown;
  changedAt: string;
}

export interface ExtractionAuditLog {
  id: string;
  fileHashSha256: string;
  fileName: string;
  fileSizeBytes: number;
  promptVersion: string;
  engine: 'gemini' | 'local';
  modelUsed: string;
  extractedAt: string;
  fieldsExtractedCount: number;
  fieldsNeedsReviewCount: number;
  conflictsCount: number;
  manualOverrides: ManualOverrideEntry[];
}

export function buildDefaultTrabalhistaForm(referenceIsoDate?: string): TrabalhistaFormValues {
  const ref = referenceIsoDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceIsoDate)
    ? referenceIsoDate
    : new Date().toISOString().slice(0, 10);
  const [y, m, d] = ref.split('-').map(Number);
  const admYear = Math.max(2000, y - 2);
  const admMonth = String(m).padStart(2, '0');
  const admDay = String(Math.min(28, d)).padStart(2, '0');

  return {
    dadosProcessuais: {
      reclamante: '',
      reclamada: '',
      numeroProcesso: '',
      comarca: '',
      vara: '',
      advogados: '',
      valorCausa: null,
      linkedClientId: null,
      linkedFolderId: null,
      linkedLawsuitId: null,
    },
    contratoRescisao: {
      identificacao: '',
      dataAdmissao: `${admYear}-${admMonth}-${admDay}`,
      dataDemissao: ref,
      motivoDesligamento: 'sem_justa_causa',
      salarioUnidade: 'mensal',
      salarioDiarioInformado: null,
      salarioBase: 3200,
      avisoPrevioIndenizado: true,
      projetarAvisoPrevio: true,
      decimoTerceiroAnosAnterioresQuitado: true,
      feriasVencidasPeriodos: 0,
      saldoFgtsInformado: null,
    },
    jornadaAdicionais: {
      incluirVerbasMerito: true,
      mesesApuracao: 24,
      divisorMensal: 220,
      horasExtras50Mensais: 0,
      horasExtras100Mensais: 0,
      adicionalNoturnoModo: 'override_manual',
      adicionalNoturnoHorasMensais: 0,
      adicionalNoturnoPercentual: 20,
      adicionalNoturnoEstimativaAtiva: false,
      adicionalNoturnoEstimativaLabel: '',
      adicionalNoturnoPeriodoInicio: null,
      adicionalNoturnoPeriodoFim: null,
      adicionalNoturnoHoraEntrada: '22:00',
      adicionalNoturnoHoraSaida: '06:00',
      adicionalNoturnoDiasSemana: 5,
      adicionalNoturnoProrrogacaoSumula60: true,
      adicionalNoturnoDatasExcluidas: [],
      aplicarHoraNoturnaReduzida: true,
      incluirReflexosDsr: true,
      dsrPercentual: 16.67,
      adicionalRisco: 'nenhum',
      adicionalRiscoCompoeBaseRescisoria: false,
      salarioMinimoReferencia: 1621,
      acumuloDesvioAtivo: false,
      acumuloDesvioPercentual: 20,
      acumuloDesvioMeses: 24,
      acumuloPeriodoInicio: null,
      acumuloPeriodoFim: null,
      acumuloCompoeBaseRescisoria: false,
    },
    diferencasAbatimentos: {
      itens: [],
    },
    indenizacoesMultas: {
      seguroDesempregoIndenizado: false,
      seguroDesempregoParcelas: 5,
      seguroDesempregoValorParcela: 2313.74,
      multaArt477: false,
      multaArt467: false,
      linhasIncontroversasArt467: [...RESCISORIA_LINE_IDS],
      baseIncontroversaArt467: null,
      danosMorais: 0,
      outrasIndenizacoes: 0,
      outrasIndenizacoesDescricao: 'Outras indenizações',
      obrigacoesFazerAlvara: {
        anotacaoCtps: false,
        fgtsDepositoAlvara: false,
        seguroDesempregoGuias: false,
        observacao: '',
      },
    },
    liquidacaoHonorarios: {
      dataBaseLiquidacao: ref,
      regimeAtualizacao: 'adc58_stf',
      indiceCorrecao: 'SELIC',
      correcaoAcumuladaPct: 0,
      jurosMoraMensalPct: 0,
      mesesJurosMora: 0,
      incluirHonorariosSucumbencia: true,
      honorariosSucumbenciaPct: 15,
      linhasBaseFgtsRescisorio: [...FGTS_RESCISORIO_DEFAULT_LINE_IDS],
      isolarInssPatronal: true,
      isolarFgtsDepositado: true,
    },
  };
}
