import type { DocumentFormPayload, OfficeSettings } from '@/lib/types';

export type CorporateAdvisoryPlanId =
  | 'classic'
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'platinum'
  | 'prime';

export interface CorporateAdvisoryPlan {
  id: CorporateAdvisoryPlanId;
  shortName: string; // Ex.: "Classic"
  displayName: string; // Ex.: "T&S CLASSIC"
  accentColor: string;
  budgetHours: number | null; // null = ILIMITADO
  budgetLabel: string; // Ex.: "10 HORAS/MÊS"
  budgetClauseText: string; // Ex.: "10 (dez)"
  technicalHourRate: number | null;
  technicalHourFormatted: string; // Ex.: "R$ 405,25"
  extraHourRate: number | null;
  extraHourFormatted: string; // Ex.: "R$ 405,25"
  extraHourExtenso: string;
  monthlyFee: number;
  monthlyFeeFormatted: string; // Ex.: "R$ 1.621,00"
  monthlyFeeExtenso: string;
  upgradeSuggestions: Array<{ name: string; hoursLabel: string }>;
}

export const TS_REFERENCE_TECHNICAL_HOUR = 'R$ 412,80 (quatrocentos e doze reais e oitenta centavos)';
export const TS_REFERENCE_OAB_HOUR = 'R$ 868,96';

export const TS_CORPORATE_PLANS: CorporateAdvisoryPlan[] = [
  {
    id: 'classic',
    shortName: 'Classic',
    displayName: 'T&S CLASSIC',
    accentColor: '#c87d4b',
    budgetHours: 10,
    budgetLabel: '10 HORAS/MÊS',
    budgetClauseText: '10 (dez)',
    technicalHourRate: 405.25,
    technicalHourFormatted: 'R$ 405,25',
    extraHourRate: 405.25,
    extraHourFormatted: 'R$ 405,25',
    extraHourExtenso: 'quatrocentos e cinco reais e vinte e cinco centavos',
    monthlyFee: 1621,
    monthlyFeeFormatted: 'R$ 1.621,00',
    monthlyFeeExtenso: 'um mil, seiscentos e vinte e um reais',
    upgradeSuggestions: [
      { name: 'T&S Bronze', hoursLabel: '20h/mês' },
      { name: 'T&S Silver', hoursLabel: '30h/mês' },
    ],
  },
  {
    id: 'bronze',
    shortName: 'Bronze',
    displayName: 'T&S BRONZE',
    accentColor: '#d99a6c',
    budgetHours: 20,
    budgetLabel: '20 HORAS/MÊS',
    budgetClauseText: '20 (vinte)',
    technicalHourRate: 290,
    technicalHourFormatted: 'R$ 290,00',
    extraHourRate: 290,
    extraHourFormatted: 'R$ 290,00',
    extraHourExtenso: 'duzentos e noventa reais',
    monthlyFee: 2320,
    monthlyFeeFormatted: 'R$ 2.320,00',
    monthlyFeeExtenso: 'dois mil, trezentos e vinte reais',
    upgradeSuggestions: [
      { name: 'T&S Silver', hoursLabel: '30h/mês' },
      { name: 'T&S Gold', hoursLabel: '40h/mês' },
    ],
  },
  {
    id: 'silver',
    shortName: 'Silver',
    displayName: 'T&S SILVER',
    accentColor: '#cbd5e1',
    budgetHours: 30,
    budgetLabel: '30 HORAS/MÊS',
    budgetClauseText: '30 (trinta)',
    technicalHourRate: 285,
    technicalHourFormatted: 'R$ 285,00',
    extraHourRate: 285,
    extraHourFormatted: 'R$ 285,00',
    extraHourExtenso: 'duzentos e oitenta e cinco reais',
    monthlyFee: 3420,
    monthlyFeeFormatted: 'R$ 3.420,00',
    monthlyFeeExtenso: 'três mil, quatrocentos e vinte reais',
    upgradeSuggestions: [
      { name: 'T&S Gold', hoursLabel: '40h/mês' },
      { name: 'T&S Platinum', hoursLabel: '50h/mês' },
    ],
  },
  {
    id: 'gold',
    shortName: 'Gold',
    displayName: 'T&S GOLD',
    accentColor: '#facc15',
    budgetHours: 40,
    budgetLabel: '40 HORAS/MÊS',
    budgetClauseText: '40 (quarenta)',
    technicalHourRate: 265,
    technicalHourFormatted: 'R$ 265,00',
    extraHourRate: 265,
    extraHourFormatted: 'R$ 265,00',
    extraHourExtenso: 'duzentos e sessenta e cinco reais',
    monthlyFee: 4250,
    monthlyFeeFormatted: 'R$ 4.250,00',
    monthlyFeeExtenso: 'quatro mil, duzentos e cinquenta reais',
    upgradeSuggestions: [
      { name: 'T&S Platinum', hoursLabel: '50h/mês' },
      { name: 'T&S Prime', hoursLabel: 'ilimitado' },
    ],
  },
  {
    id: 'platinum',
    shortName: 'Platinum',
    displayName: 'T&S PLATINUM',
    accentColor: '#38bdf8',
    budgetHours: 50,
    budgetLabel: '50 HORAS/MÊS',
    budgetClauseText: '50 (cinquenta)',
    technicalHourRate: 250,
    technicalHourFormatted: 'R$ 250,00',
    extraHourRate: 250,
    extraHourFormatted: 'R$ 250,00',
    extraHourExtenso: 'duzentos e cinquenta reais',
    monthlyFee: 5000,
    monthlyFeeFormatted: 'R$ 5.000,00',
    monthlyFeeExtenso: 'cinco mil reais',
    upgradeSuggestions: [{ name: 'T&S Prime', hoursLabel: 'ilimitado' }],
  },
  {
    id: 'prime',
    shortName: 'Prime',
    displayName: 'T&S PRIME',
    accentColor: '#ffffff',
    budgetHours: null,
    budgetLabel: 'ILIMITADO',
    budgetClauseText: 'ilimitado',
    technicalHourRate: null,
    technicalHourFormatted: '—',
    extraHourRate: null,
    extraHourFormatted: 'Incluso',
    extraHourExtenso: 'incluso na franquia ilimitada',
    monthlyFee: 10000,
    monthlyFeeFormatted: 'R$ 10.000,00',
    monthlyFeeExtenso: 'dez mil reais',
    upgradeSuggestions: [],
  },
];

export interface HourConsumptionRow {
  leftActivity: string;
  leftHours: string;
  rightActivity: string;
  rightHours: string;
}

export const TS_HOUR_CONSUMPTION_TABLE: HourConsumptionRow[] = [
  { leftActivity: 'Audiência', leftHours: '3,0h', rightActivity: 'Petição / Manifestação', rightHours: '1,0h' },
  { leftActivity: 'Petição Inicial', leftHours: '3,0h', rightActivity: 'Aditamento de Contrato', rightHours: '1,0h' },
  { leftActivity: 'Defesa / Contestação', leftHours: '3,0h', rightActivity: 'Notificação Extrajudicial', rightHours: '1,0h' },
  { leftActivity: 'Reunião Presencial', leftHours: '3,0h', rightActivity: 'Protocolo Físico', rightHours: '1,0h' },
  { leftActivity: 'Elaboração de Contrato', leftHours: '3,0h', rightActivity: 'Atendimento via WhatsApp', rightHours: '0,5h' },
  { leftActivity: 'Recurso', leftHours: '2,0h', rightActivity: 'Contato Telefônico', rightHours: '0,5h' },
  { leftActivity: 'Cálculos', leftHours: '2,0h', rightActivity: 'Procuração', rightHours: '0,5h' },
  { leftActivity: 'Parecer por E-mail', leftHours: '1,5h', rightActivity: 'Expedição de Guia', rightHours: '0,5h' },
  { leftActivity: 'Diligência', leftHours: '1,5h', rightActivity: 'Protocolo Digital', rightHours: '0,5h' },
  { leftActivity: 'Reunião / Call (Online)', leftHours: '1,0h', rightActivity: 'E-mail', rightHours: '0,25h (15 min)' },
];

export const COMPANY_TYPE_OPTIONS = [
  'Sociedade Limitada (Ltda.)',
  'Sociedade Limitada Unipessoal (SLU)',
  'Sociedade Anônima (S.A.)',
  'Empresário Individual (EI)',
  'Sociedade Simples Limitada',
  'Microempreendedor Individual (MEI)',
  'Associação Privada',
];

export function getCorporatePlanById(id?: string | null): CorporateAdvisoryPlan {
  return TS_CORPORATE_PLANS.find((p) => p.id === id) || TS_CORPORATE_PLANS[0];
}

const MONTHS_EXTENSO: Record<number, string> = {
  1: 'um',
  2: 'dois',
  3: 'três',
  4: 'quatro',
  5: 'cinco',
  6: 'seis',
  7: 'sete',
  8: 'oito',
  9: 'nove',
  10: 'dez',
  11: 'onze',
  12: 'doze',
  18: 'dezoito',
  24: 'vinte e quatro',
  36: 'trinta e seis',
};

export function formatMonthsClause(months?: number | null): string {
  const n = typeof months === 'number' && Number.isFinite(months) && months > 0 ? Math.round(months) : 3;
  const ext = MONTHS_EXTENSO[n] || String(n);
  return `${n} (${ext})`;
}

export function formatBrShortDate(isoDate?: string | null): string {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${d}/${m}/${now.getFullYear()}`;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

const MONTHS_PT = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

function formatLongDate(isoDate?: string | null): string {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    const now = new Date();
    return `${now.getDate()} de ${MONTHS_PT[now.getMonth()]} de ${now.getFullYear()}`;
  }
  return `${Number(match[3])} de ${MONTHS_PT[Math.max(0, Math.min(11, Number(match[2]) - 1))]} de ${Number(match[1])}`;
}

function v(val: string | undefined | null, fallback: string): string {
  const trimmed = String(val || '').trim();
  return trimmed || fallback;
}

export function buildAdvisoryClientQualification(data: DocumentFormPayload): string {
  const razao = v(data.clientName, '[RAZÃO SOCIAL DA EMPRESA]');
  const companyType = v(data.companyType, 'Sociedade Limitada');
  const cnpj = v(data.cpfCnpj, '[CNPJ]');
  const nire = (data.stateRegistration || '').trim();
  const sede = v(data.clientAddress, '[endereço completo da sede]');
  const repRole = v(data.legalRepRole, 'sócio(a) e administrador(a)');
  const repName = v(data.legalRepName, '[NOME DO REPRESENTANTE LEGAL]');
  const repNat = v(data.legalRepNationality, 'brasileiro(a)');
  const repMarital = v(data.legalRepMaritalStatus, 'casado(a)');
  const repRg = (data.legalRepRg || '').trim();
  const repCpf = v(data.legalRepCpf, '[CPF DO REPRESENTANTE]');
  const repAddr = (data.legalRepAddress || '').trim();
  const email = v(data.clientEmail, '[e-mail]');

  const nirePart = nire ? ` e registrada na JUCESP sob o NIRE nº ${nire}` : '';
  const rgPart = repRg ? `, portador(a) da cédula de identidade RG nº ${repRg}` : '';
  const repAddrPart = repAddr ? `, residente e domiciliado(a) na ${repAddr}` : '';

  return `${razao}, pessoa jurídica de direito privado, constituída sob a forma de ${companyType}, inscrita no CNPJ/MF sob o nº ${cnpj}${nirePart}, com sede na ${sede}, neste ato representada na forma de seu Contrato Social por seu(sua) ${repRole}, Sr(a). ${repName}, ${repNat}, ${repMarital}, empresário(a)${rgPart} e inscrito(a) no CPF/MF sob o nº ${repCpf}${repAddrPart}, endereço eletrônico (e-mail): ${email}, doravante denominada simplesmente CONTRATANTE.`;
}

export function buildAdvisoryOfficeQualification(office: OfficeSettings): string {
  const officeName = v(office.office_name, 'TORRES & SILVA ADVOGADOS ASSOCIADOS');
  const societyOab = v(office.oab_society_number, '54.315');
  const addr = v(
    office.address,
    'Rua Carlos Scalet, nº 58, Bairro Presidente Médici, Município de Itu, Estado de São Paulo'
  );
  const phone = v(office.phone, '(11) 95599-6164');

  return `${officeName}, sociedade de advogados regularmente inscrita na Ordem dos Advogados do Brasil, Secção de São Paulo (OAB/SP nº ${societyOab}), com escritório profissional situado na ${addr}, endereços eletrônicos contato@torresesilvaadvocacia.com.br e marcio@torresesilvaadvocacia.com.br, telefone/WhatsApp ${phone}, neste ato representada por seus sócios fundadores Dr. MÁRCIO AUGUSTO FERREIRA DA SILVA, brasileiro, casado, advogado, inscrito na OAB/SP sob o nº 385.787, com endereço eletrônico de e-mail: marcio@torresesilvaadvocacia.com.br, e ANTONIO WASHINGTON DE SOUZA TORRES, brasileiro, casado, devidamente inscrito nos quadros da OAB/SP sob o nº 432.030, com endereço eletrônico de e-mail: washington@torresesilvaadvocacia.com.br, doravante denominada simplesmente CONTRATADA.`;
}

export function buildExtraHourClauseText(
  plan: CorporateAdvisoryPlan,
  overrideExtraHour?: string | null
): string {
  if (plan.budgetHours === null) {
    return '2.3. Franquia Ilimitada: Pelo Plano T&S Prime contratado, a CONTRATANTE dispõe de cobertura ilimitada de horas mensais para as demandas jurídicas empresariais compreendidas no objeto contratual, sem cobrança de horas técnicas excedentes, ressalvadas apenas custas processuais, taxas e despesas externas previstas na Cláusula 3.4.';
  }

  const customExtra = String(overrideExtraHour || '').trim();
  const extraLabel = customExtra
    ? customExtra
    : `${plan.extraHourFormatted} (${plan.extraHourExtenso})`;

  const upgradeText =
    plan.upgradeSuggestions.length === 2
      ? `, ou, caso a demanda recorrente se estabilize em patamar superior, as partes poderão migrar consensualmente para os planos ${plan.upgradeSuggestions[0].name} (${plan.upgradeSuggestions[0].hoursLabel}) ou ${plan.upgradeSuggestions[1].name} (${plan.upgradeSuggestions[1].hoursLabel}).`
      : plan.upgradeSuggestions.length === 1
        ? `, ou, caso a demanda recorrente se estabilize em patamar superior, as partes poderão migrar consensualmente para o plano ${plan.upgradeSuggestions[0].name} (${plan.upgradeSuggestions[0].hoursLabel}).`
        : '.';

  return `2.3. Horas Adicionais e Readequação de Plano: Caso a demanda mensal da CONTRATANTE ultrapasse o limite de ${plan.budgetClauseText} horas contratadas, a CONTRATADA comunicará previamente o saldo atingido. Havendo necessidade e autorização expressa da CONTRATANTE para execução de atos excedentes no mesmo mês, será cobrado o valor de ${extraLabel} por hora adicional utilizada${upgradeText}`;
}

export function renderCorporateAdvisoryContractPlainText(data: DocumentFormPayload): string {
  const plan = getCorporatePlanById(data.advisoryPlanId);
  const termText = formatMonthsClause(data.advisoryTermMonths ?? 3);
  const startDateBr = formatBrShortDate(data.advisoryStartDate || data.documentDate);
  const dueDay =
    typeof data.advisoryDueDay === 'number' && data.advisoryDueDay >= 1 && data.advisoryDueDay <= 28
      ? data.advisoryDueDay
      : 10;
  const forumCity = v(data.forum, 'São Paulo/SP');
  const longDate = formatLongDate(data.documentDate);
  const clientName = v(data.clientName, '[RAZÃO SOCIAL DA EMPRESA]');
  const repName = v(data.legalRepName, '[NOME DO REPRESENTANTE LEGAL]');
  const pixKey = v(data.office.pix_key, '55.698.582/0001-13');
  const bankName = v(data.office.bank_name, 'NU PAGAMENTOS S/A - INSTITUIÇÃO DE PAGAMENTO');
  const bankAgency = v(data.office.bank_agency, '0001');
  const bankAccount = v(data.office.bank_account, '262729597-7');

  const plansTableText = TS_CORPORATE_PLANS.map(
    (p) =>
      `• ${p.displayName}: Budget ${p.budgetLabel} | Hora Técnica ${p.technicalHourFormatted} | Hora Adicional ${p.extraHourFormatted} | Honorários Mensais ${p.monthlyFeeFormatted}${
        p.id === plan.id ? '  [PLANO CONTRATADO]' : ''
      }`
  ).join('\n');

  const consumptionTableText = TS_HOUR_CONSUMPTION_TABLE.map(
    (r) => `• ${r.leftActivity}: ${r.leftHours}   |   ${r.rightActivity}: ${r.rightHours}`
  ).join('\n');

  const budget13 =
    plan.budgetHours === null
      ? 'budget ilimitado de horas/mês'
      : `budget limitado de ${plan.budgetClauseText} horas/mês`;

  const budget21 =
    plan.budgetHours === null
      ? 'um budget mensal ilimitado de horas técnicas de serviços jurídicos'
      : `um budget mensal de ${plan.budgetClauseText} horas técnicas de serviços jurídicos`;

  const budget31 =
    plan.budgetHours === null ? 'franquia ilimitada' : `${plan.budgetHours} horas/mês`;

  return [
    'CONTRATO DE PRESTAÇÃO DE SERVIÇOS ADVOCATÍCIOS E ASSESSORIA JURÍDICA EMPRESARIAL',
    '',
    '1. QUALIFICAÇÃO DAS PARTES',
    buildAdvisoryClientQualification(data),
    'De outro lado,',
    buildAdvisoryOfficeQualification(data.office),
    'As partes acima qualificadas têm entre si, justas e contratadas, a celebração do presente Contrato de Prestação de Serviços Advocatícios e Assessoria Jurídica Empresarial, que se regerá pelas cláusulas e condições seguintes, em conformidade com a Lei Federal nº 8.906/1994 (Estatuto da Advocacia e da OAB), o Código de Ética e Disciplina da OAB e o Código Civil Brasileiro.',
    '',
    'CLÁUSULA PRIMEIRA — DO OBJETO DO CONTRATO',
    `1.1. O presente instrumento tem como objeto a prestação de assessoria e consultoria jurídica empresarial por parte da CONTRATADA, mediante solicitação por escrito, pelo prazo inicial de ${termText} meses, com início em ${startDateBr}, à CONTRATANTE, em seus negócios e atividades, pessoais e profissionais, desde que lícitos e respaldados nos termos e limites da Lei.`,
    '1.2. As atividades inclusas na prestação de serviço objeto deste contrato são todas aquelas inerentes à atividade de assessoria e consultoria jurídico-empresarial, e aquelas constantes no Estatuto da Ordem dos Advogados do Brasil e na Lei.',
    `1.3. A CONTRATADA disponibiliza seis Planos de Prestação de Serviços, conforme tabela abaixo, tendo sido escolhido pela CONTRATANTE o Plano ${plan.displayName}, que dispõe de ${budget13}, no valor de ${plan.monthlyFeeFormatted} (${plan.monthlyFeeExtenso}) mensais:`,
    plansTableText,
    `Referência: Hora Técnica ${TS_REFERENCE_TECHNICAL_HOUR} | Hora OAB/SP ${TS_REFERENCE_OAB_HOUR}.`,
    '1.4. Para o equilíbrio contratual, para que o cliente consuma o menor número de horas excedentes, com sua demanda de trabalho adequada à quantidade de horas prevista no budget que o próprio CONTRATANTE escolheu, quanto maior o budget de horas escolhido pelo cliente, menor o valor da hora adicional, para que não precise utilizar mais horas do que as contratadas, e consequentemente a CONTRATADA não precise manter uma estrutura maior do que a necessária para a execução dos trabalhos.',
    '',
    'CLÁUSULA SEGUNDA — DO BUDGET DE HORAS E DA TABELA DE CONSUMO',
    `2.1. Franquia Mensal de Horas: Pelo Plano ${plan.displayName} ora contratado, a CONTRATANTE disporá de ${budget21}, contabilizadas de acordo com a natureza de cada ato praticado, conforme a Tabela de Consumo de Horas abaixo:`,
    consumptionTableText,
    '2.2. Não Cumulatividade: As horas integrantes do budget mensal não são cumulativas nem transferíveis para os meses subsequentes, expirando ao término de cada período mensal de apuração.',
    buildExtraHourClauseText(plan, data.advisoryExtraHourOverride),
    `2.4. Valor de Referência da Hora Técnica: Para fins de referência contratual, o valor da hora técnica considerada na composição deste plano é de ${TS_REFERENCE_TECHNICAL_HOUR}, substancialmente inferior à hora intelectual prevista na Tabela de Honorários da OAB/SP (${TS_REFERENCE_OAB_HOUR}).`,
    '',
    'CLÁUSULA TERCEIRA — DOS HONORÁRIOS, PAGAMENTO E DESPESAS',
    `3.1. Honorários Mensais: Pelos serviços advocatícios objeto do presente contrato (Plano ${plan.displayName} — ${budget31}), a CONTRATANTE pagará à CONTRATADA honorários mensais fixos equivalentes a ${plan.monthlyFeeFormatted} (${plan.monthlyFeeExtenso}), reajustado automaticamente sempre que houver atualização do piso salarial nacional por ato do Poder Público.`,
    `3.2. Vencimento e Forma de Pagamento: O pagamento da primeira mensalidade vencerá na data da assinatura deste instrumento (ou em até 05 dias úteis da emissão da respectiva cobrança/nota fiscal), e as demais parcelas vencerão todo dia ${dueDay} dos meses subsequentes, mediante transferência bancária, chave PIX/CNPJ: ${pixKey}, oficial da CONTRATADA ou boleto bancário por ela emitido conforme dados bancários:`,
    [
      v(data.office.office_name, 'TORRES & SILVA ADVOGADOS ASSOCIADOS'),
      bankName,
      `AG: ${bankAgency}`,
      `CONTA: ${bankAccount}`,
      'BANCO: 0260',
    ].join('\n'),
    '3.3. Encargos Moratórios: O atraso no pagamento de qualquer parcela mensal sujeitará a CONTRATANTE à atualização monetária pelo índice IPCA/IBGE (pro rata die), acrescida de multa moratória de 2% (dois por cento) e juros de mora de 1% (um por cento) ao mês, sem prejuízo da suspensão temporária dos serviços não urgentes após 10 (dez) dias de inadimplência, mediante prévia notificação.',
    '3.4. Custas e Despesas Externas: Não estão incluídas nos honorários mensais as despesas processuais e extrajudiciais de terceiros, tais como custas judiciais, taxas de cartório, emolumentos registrais, certidões pagas, autenticações, cópias, honorários periciais ou assistentes técnicos, bem como despesas de deslocamento, pedágio e hospedagem para diligências ou audiências presenciais realizadas fora da sede da CONTRATADA (Itu/SP) ou da sede da CONTRATANTE, as quais serão previamente orçadas e custeadas diretamente pela CONTRATANTE.',
    '3.5. Honorários Sucumbenciais: Eventuais honorários de sucumbência fixados em decisões judiciais em favor da CONTRATANTE pertencerão integralmente à CONTRATADA, nos termos dos arts. 22 e 23 da Lei Federal nº 8.906/1994.',
    '',
    'CLÁUSULA QUARTA — DAS OBRIGAÇÕES DAS PARTES',
    '4.1. Obrigações da Contratada: Constituem obrigações da CONTRATADA:\n(a) executar os serviços contratados com zelo, diligência, técnica jurídica e estrita observância ao Estatuto da Advocacia e ao Código de Ética da OAB;\n(b) manter sigilo absoluto sobre todos os documentos, dados financeiros, protocolos internos e informações estratégicas da CONTRATANTE; e\n(c) encaminhar mensalmente o relatório de horas consumidas (timesheet) e manter atualizada a planilha de acompanhamento processual.',
    '4.2. Obrigações da Contratante: Constituem obrigações da CONTRATANTE:\n(a) fornecer tempestivamente todos os documentos, contratos, certidões, informações verídicas e subsídios fáticos necessários à atuação jurídica;\n(b) outorgar os instrumentos de mandato (procurações ad judicia et ad negotia) indispensáveis à representação; e\n(c) efetuar pontualmente o pagamento dos honorários ajustados e reembolsar/adiantar as custas e despesas externas aprovadas.',
    '',
    'CLÁUSULA QUINTA — DO SIGILO E DA PROTEÇÃO DE DADOS (LGPD)',
    '5.1. Conformidade com a LGPD: As partes comprometem-se a tratar todos os dados pessoais e dados pessoais sensíveis compartilhados em razão deste contrato em estrita conformidade com a Lei Federal nº 13.709/2018 (Lei Geral de Proteção de Dados Pessoais — LGPD), utilizando-os exclusivamente para o cumprimento das finalidades jurídicas, contratuais, administrativas e judiciais aqui previstas, adotando medidas técnicas e administrativas aptas a protegê-los contra acessos não autorizados.',
    '',
    'CLÁUSULA SEXTA — DA VIGÊNCIA, RENOVAÇÃO E RESCISÃO',
    `6.1. Prazo Inicial: O presente contrato vigorará pelo prazo inicial de ${termText} meses, contados da data de sua assinatura, período estratégico destinado à estruturação preventiva, saneamento documental e mapeamento integral das demandas da CONTRATANTE.`,
    `6.2. Renovação Automática: Findo o prazo inicial de ${termText} meses, o contrato será renovado automaticamente por prazo de 12 (doze) meses nas mesmas condições comerciais, salvo manifestação expressa em contrário de qualquer das partes, comunicada por escrito com antecedência mínima de 30 (trinta) dias.`,
    `6.3. Rescisão e Aviso Prévio: Após o decurso do período inicial de ${termText} meses, qualquer das partes poderá rescindir o presente instrumento imotivadamente, sem ônus ou multa rescisória, mediante aviso prévio escrito de 30 (trinta) dias, período durante o qual permanecerão devidos os honorários e regulares os serviços. Caso a rescisão imotivada ocorra antes do término do período inicial de ${termText} meses, a parte que der causa pagará à outra multa compensatória equivalente a 50% (cinquenta por cento) do saldo remanescente até o fechamento do período inicial.`,
    '',
    'CLÁUSULA SÉTIMA — DA ASSINATURA ELETRÔNICA E DO FORO',
    '7.1. Validade da Assinatura Digital: As partes reconhecem a plena validade jurídica deste contrato firmado por meio de assinatura eletrônica (plataforma T&Sadvbox ou equivalente), nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001 e da Lei nº 14.063/2020, conferindo-lhe força de título executivo extrajudicial (art. 784, III, do Código de Processo Civil).',
    `7.2. Eleição de Foro: Para dirimir quaisquer controvérsias oriundas deste contrato que não sejam solucionadas consensualmente, as partes elegem o Foro da Comarca de ${forumCity}, com renúncia expressa a qualquer outro, por mais privilegiado que seja.`,
    '',
    'E, por estarem assim justas e contratadas, assinam o presente instrumento em meio eletrônico (ou em duas vias de igual teor e forma), na presença de 02 (duas) testemunhas.',
    '',
    `${forumCity}, ${longDate}.`,
    '',
    '___________________________________',
    clientName,
    `Representada por ${repName}`,
    'CONTRATANTE',
    '',
    '___________________________________',
    'TORRES & SILVA ADVOGADOS ASSOCIADOS',
    'Dr. Márcio Silva — OAB/SP 385.787',
    'Dr. Washington Torres — OAB/SP 432.030',
    'CONTRATADA',
    '',
    'Testemunha 1: ___________________________   Nome: ___________________________   CPF: ___________________',
    'Testemunha 2: ___________________________   Nome: ___________________________   CPF: ___________________',
  ].join('\n\n');
}

/**
 * Versão parametrizada do contrato oficial para o Acervo de Modelos & GED (com variáveis {{...}}).
 */
export function buildCorporateAdvisoryGedTemplateContent(): string {
  const samplePayload: DocumentFormPayload = {
    clientType: 'corporate',
    contractSubtype: 'assessoria_empresarial',
    clientName: '{{CLIENTE}}',
    companyType: '[TIPO DE SOCIEDADE — Ex.: Sociedade Limitada]',
    nationality: 'brasileiro(a)',
    maritalStatus: 'casado(a)',
    profession: 'empresário(a)',
    cpfCnpj: '{{CPF_CNPJ}}',
    rg: '',
    stateRegistration: '[NIRE JUCESP]',
    clientEmail: '[E-MAIL DA CONTRATANTE]',
    clientPhone: '',
    clientAddress: '[ENDEREÇO COMPLETO DA SEDE]',
    legalRepName: '[NOME DO REPRESENTANTE LEGAL]',
    legalRepRole: 'sócio(a) e administrador(a)',
    legalRepNationality: 'brasileiro(a)',
    legalRepMaritalStatus: '[estado civil]',
    legalRepCpf: '[CPF DO REPRESENTANTE]',
    legalRepRg: '[RG DO REPRESENTANTE]',
    legalRepAddress: '[ENDEREÇO RESIDENCIAL DO REPRESENTANTE]',
    advisoryPlanId: 'classic',
    advisoryTermMonths: 3,
    advisoryStartDate: '',
    advisoryDueDay: 10,
    office: {
      office_name: 'TORRES & SILVA ADVOGADOS ASSOCIADOS',
      oab_society_number: '54.315',
      cnpj: '55.698.582/0001-13',
      email: 'contato@torresesilvaadvocacia.com.br',
      phone: '(11) 95599-6164',
      lawyer_name: 'MÁRCIO AUGUSTO FERREIRA DA SILVA e ANTONIO WASHINGTON DE SOUZA TORRES',
      oab_number: 'OAB/SP 385.787 e OAB/SP 432.030',
      address: 'Rua Carlos Scalet, nº 58, Bairro Presidente Médici, Município de Itu, Estado de São Paulo',
      city_uf: 'Itu/SP',
      pix_key: '55.698.582/0001-13',
      bank_name: 'NU PAGAMENTOS S/A - INSTITUIÇÃO DE PAGAMENTO',
      bank_agency: '0001',
      bank_account: '262729597-7',
    },
    area: 'Empresarial',
    opposingParty: '',
    caseDescription: '',
    feeModel: 'fixo',
    feePercent: '',
    feeFixedValue: 'R$ 1.621,00',
    feeInstallments: '',
    forum: '{{COMARCA}}',
    documentDate: '',
    specialPowers: {
      acordo: true,
      receberQuitar: true,
      desistirRenunciar: false,
      substabelecer: true,
      justicaGratuita: false,
      orgaosPublicosInss: true,
    },
  };
  return renderCorporateAdvisoryContractPlainText(samplePayload);
}
