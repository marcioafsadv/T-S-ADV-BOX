import { z } from 'zod';

/**
 * ============================================================================
 * CONTRATO DE DADOS E SCHEMA ÚNICO — CALCULADORA TRABALHISTA (CLT / LIQUIDAÇÃO)
 * Torres & Silva Advogados Associados
 * Organizado em 5 leques (a-e), 100% desacoplado de processos específicos.
 * ============================================================================
 */

export const TRABALHISTA_PROMPT_VERSION = 'clt-pdf-extractor-v2.0.0';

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

export const DivisorMensalSchema = z.union([
  z.literal(220),
  z.literal(200),
  z.literal(180),
  z.literal(150),
]);
export type DivisorMensal = z.infer<typeof DivisorMensalSchema>;

const IsoDateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD');

/** Leque (a): Contrato e Rescisão */
export const ContratoRescisaoSchema = z.object({
  identificacao: z.string().default(''),
  dataAdmissao: IsoDateStringSchema,
  dataDemissao: IsoDateStringSchema,
  motivoDesligamento: MotivoDesligamentoSchema,
  salarioBase: z.number().min(0),
  avisoPrevioIndenizado: z.boolean(),
  projetarAvisoPrevio: z.boolean(), // 30 dias + Lei 12.506/2011 (até 90 dias)
  feriasVencidasPeriodos: z.number().int().min(0).max(3),
  saldoFgtsInformado: z.number().min(0).nullable(),
});

/** Leque (b): Jornada e Adicionais */
export const JornadaAdicionaisSchema = z.object({
  incluirVerbasMerito: z.boolean(),
  mesesApuracao: z.number().int().min(1).max(60),
  divisorMensal: DivisorMensalSchema,
  horasExtras50Mensais: z.number().min(0),
  horasExtras100Mensais: z.number().min(0),
  adicionalNoturnoHorasMensais: z.number().min(0),
  adicionalNoturnoPercentual: z.number().min(0).max(100), // padrão urbano: 20%
  aplicarHoraNoturnaReduzida: z.boolean(), // art. 73 §1º CLT (52min30s = 60/52.5)
  incluirReflexosDsr: z.boolean(),
  dsrPercentual: z.number().min(0).max(50), // padrão 16.67% (1/6)
  adicionalRisco: AdicionalRiscoSchema,
  salarioMinimoReferencia: z.number().min(0),
  acumuloDesvioAtivo: z.boolean(),
  acumuloDesvioPercentual: z.number().min(0).max(100),
  acumuloDesvioMeses: z.number().int().min(0).max(60),
});

/** Leque (c): Diferenças e Abatimentos por Competência */
export const CompetenciaDiferencaSchema = z.object({
  id: z.string().min(1),
  competencia: z.string().regex(/^\d{4}-\d{2}$/, 'Competência deve estar em YYYY-MM'),
  descricao: z.string().default('Diferença salarial / verba mensal'),
  valorDevido: z.number().min(0),
  valorAbatido: z.number().min(0),
  incideFgts: z.boolean().default(true),
});
export type CompetenciaDiferenca = z.infer<typeof CompetenciaDiferencaSchema>;

export const DiferencasAbatimentosSchema = z.object({
  itens: z.array(CompetenciaDiferencaSchema),
});

/** Leque (d): Indenizações e Multas */
export const IndenizacoesMultasSchema = z.object({
  seguroDesempregoIndenizado: z.boolean(),
  seguroDesempregoParcelas: z.number().int().min(0).max(5),
  seguroDesempregoValorParcela: z.number().min(0),
  multaArt477: z.boolean(),
  multaArt467: z.boolean(),
  baseIncontroversaArt467: z.number().min(0).nullable(), // null = usa bruto rescisório
  danosMorais: z.number().min(0),
  outrasIndenizacoes: z.number().min(0),
  outrasIndenizacoesDescricao: z.string().default('Outras indenizações'),
});

/** Leque (e): Parâmetros de Liquidação e Honorários */
export const LiquidacaoHonorariosSchema = z.object({
  dataBaseLiquidacao: IsoDateStringSchema,
  indiceCorrecao: IndiceCorrecaoCltSchema,
  correcaoAcumuladaPct: z.number().min(0).max(500),
  jurosMoraMensalPct: z.number().min(0).max(20),
  mesesJurosMora: z.number().min(0).max(240),
  incluirHonorariosSucumbencia: z.boolean(),
  honorariosSucumbenciaPct: z.number().min(5).max(15), // Faixa legal Art. 791-A CLT (5% a 15%)
  isolarInssPatronal: z.boolean(),
  isolarFgtsDepositado: z.boolean(),
});

/** Schema completo da Calculadora Trabalhista (Fonte Única de Verdade) */
export const TrabalhistaFormSchema = z.object({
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
  competencia: z.string().regex(/^\d{4}-\d{2}$/),
  descricao: z.string().default('Diferença salarial'),
  valorDevido: z.number().min(0),
  valorAbatido: z.number().min(0).default(0),
  incideFgts: z.boolean().optional().default(true),
  confidence: z.number().min(0).max(1).default(0.7),
  source_quote: z.string().nullable().default(null),
  needs_review: z.boolean().default(true),
});

export const TrabalhistaPdfAutofillPayloadSchema = z.object({
  contratoRescisao: z
    .object({
      identificacao: makeAiFieldSchema(z.string()).optional(),
      dataAdmissao: makeAiFieldSchema(IsoDateStringSchema).optional(),
      dataDemissao: makeAiFieldSchema(IsoDateStringSchema).optional(),
      motivoDesligamento: makeAiFieldSchema(MotivoDesligamentoSchema).optional(),
      salarioBase: makeAiFieldSchema(z.number().min(0)).optional(),
      avisoPrevioIndenizado: makeAiFieldSchema(z.boolean()).optional(),
      projetarAvisoPrevio: makeAiFieldSchema(z.boolean()).optional(),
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
      acumuloDesvioAtivo: makeAiFieldSchema(z.boolean()).optional(),
      acumuloDesvioPercentual: makeAiFieldSchema(z.number().min(0).max(100)).optional(),
      acumuloDesvioMeses: makeAiFieldSchema(z.number().int().min(0).max(60)).optional(),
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
  'indenizacoesMultas.danosMorais',
  'indenizacoesMultas.multaArt467',
  'indenizacoesMultas.multaArt477',
  'liquidacaoHonorarios.honorariosSucumbenciaPct',
]);

export const FIELD_FRIENDLY_LABELS: Record<string, string> = {
  'contratoRescisao.identificacao': 'Identificação do Cálculo',
  'contratoRescisao.dataAdmissao': 'Data de Admissão',
  'contratoRescisao.dataDemissao': 'Data de Demissão',
  'contratoRescisao.motivoDesligamento': 'Motivo do Desligamento',
  'contratoRescisao.salarioBase': 'Salário-Base',
  'contratoRescisao.avisoPrevioIndenizado': 'Aviso Prévio Indenizado',
  'contratoRescisao.projetarAvisoPrevio': 'Projeção Aviso Prévio (Lei 12.506/11)',
  'contratoRescisao.feriasVencidasPeriodos': 'Férias Vencidas (Períodos)',
  'contratoRescisao.saldoFgtsInformado': 'Saldo de FGTS Informado',
  'jornadaAdicionais.mesesApuracao': 'Meses de Apuração',
  'jornadaAdicionais.divisorMensal': 'Divisor Mensal',
  'jornadaAdicionais.horasExtras50Mensais': 'Horas Extras 50% (h/mês)',
  'jornadaAdicionais.horasExtras100Mensais': 'Horas Extras 100% (h/mês)',
  'jornadaAdicionais.adicionalNoturnoHorasMensais': 'Horas Noturnas (h/mês)',
  'jornadaAdicionais.adicionalNoturnoPercentual': 'Adicional Noturno (%)',
  'jornadaAdicionais.aplicarHoraNoturnaReduzida': 'Hora Noturna Reduzida (52m30s)',
  'jornadaAdicionais.incluirReflexosDsr': 'Reflexos em DSR',
  'jornadaAdicionais.adicionalRisco': 'Insalubridade / Periculosidade',
  'jornadaAdicionais.acumuloDesvioAtivo': 'Acúmulo / Desvio de Função',
  'jornadaAdicionais.acumuloDesvioPercentual': 'Percentual Acúmulo/Desvio',
  'jornadaAdicionais.acumuloDesvioMeses': 'Meses Acúmulo/Desvio',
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
    contratoRescisao: {
      identificacao: '',
      dataAdmissao: `${admYear}-${admMonth}-${admDay}`,
      dataDemissao: ref,
      motivoDesligamento: 'sem_justa_causa',
      salarioBase: 3200,
      avisoPrevioIndenizado: true,
      projetarAvisoPrevio: true,
      feriasVencidasPeriodos: 0,
      saldoFgtsInformado: null,
    },
    jornadaAdicionais: {
      incluirVerbasMerito: true,
      mesesApuracao: 24,
      divisorMensal: 220,
      horasExtras50Mensais: 0,
      horasExtras100Mensais: 0,
      adicionalNoturnoHorasMensais: 0,
      adicionalNoturnoPercentual: 20,
      aplicarHoraNoturnaReduzida: true,
      incluirReflexosDsr: true,
      dsrPercentual: 16.67,
      adicionalRisco: 'nenhum',
      salarioMinimoReferencia: 1621,
      acumuloDesvioAtivo: false,
      acumuloDesvioPercentual: 20,
      acumuloDesvioMeses: 24,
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
      baseIncontroversaArt467: null,
      danosMorais: 0,
      outrasIndenizacoes: 0,
      outrasIndenizacoesDescricao: 'Outras indenizações',
    },
    liquidacaoHonorarios: {
      dataBaseLiquidacao: ref,
      indiceCorrecao: 'IPCA-E',
      correcaoAcumuladaPct: 0,
      jurosMoraMensalPct: 0,
      mesesJurosMora: 0,
      incluirHonorariosSucumbencia: true,
      honorariosSucumbenciaPct: 15,
      isolarInssPatronal: true,
      isolarFgtsDepositado: true,
    },
  };
}
