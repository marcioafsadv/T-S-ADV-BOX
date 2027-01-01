import type { DocumentFormPayload, OfficeSettings } from '@/lib/types';
import { renderCorporateAdvisoryContractPlainText } from '@/lib/corporateAdvisoryPlans';

export const TORRES_SILVA_OFFICE_DEFAULTS: OfficeSettings = {
  office_name: 'TORRES & SILVA ADVOGADOS ASSOCIADOS',
  oab_society_number: '54.315',
  cnpj: '55.698.582/0001-13',
  email: 'contato@torressilvaadvocacia.com.br',
  phone: '(11) 99559-6194',
  lawyer_name: 'ANTONIO WASHINGTON DE SOUZA TORRES e MARCIO AUGUSTO FERREIRA DA SILVA',
  oab_number: 'OAB/SP 432.030 e OAB/SP 385.787',
  partners_representation:
    'ANTONIO WASHINGTON DE SOUZA TORRES (OAB/SP 432.030) e MARCIO AUGUSTO FERREIRA DA SILVA (OAB/SP 385.787)',
  address: 'Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131',
  city_uf: 'Itu/SP',
  pix_key: '55.698.582/0001-13',
  bank_name: 'NU PAGAMENTOS S/A - Instituição de Pagamento (Banco 260)',
  bank_agency: '0001',
  bank_account: '262729597-7',
};

const MONTHS_PT = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

export function formatLongDatePt(isoDate: string): string {
  const match = isoDate?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    const now = new Date();
    return `${now.getDate()} de ${MONTHS_PT[now.getMonth()]} de ${now.getFullYear()}`;
  }
  const year = Number(match[1]);
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  const day = Number(match[3]);
  return `${day} de ${MONTHS_PT[monthIdx]} de ${year}`;
}

function v(val: string | undefined | null, fallback: string): string {
  const trimmed = (val || '').trim();
  return trimmed ? trimmed : fallback;
}

export function buildPixBlockLines(office: OfficeSettings): string[] {
  const pixKey = v(office.pix_key, TORRES_SILVA_OFFICE_DEFAULTS.pix_key || '55.698.582/0001-13');
  const titular = v(office.office_name, 'Torres & Silva Advogados Associados');
  const bank = v(office.bank_name, TORRES_SILVA_OFFICE_DEFAULTS.bank_name || '');
  const agency = v(office.bank_agency, TORRES_SILVA_OFFICE_DEFAULTS.bank_agency || '0001');
  const account = v(office.bank_account, TORRES_SILVA_OFFICE_DEFAULTS.bank_account || '262729597-7');

  return [
    `Chave Pix (CNPJ): ${pixKey}`,
    `Titular: ${titular}`,
    `Instituição: ${bank}`,
    `Agência: ${agency}`,
    `Conta Corrente: ${account}`,
  ];
}

export function buildFeeClauseParagraphs(data: DocumentFormPayload): string[] {
  const pct = v(data.feePercent, '30');
  const fixed = v(data.feeFixedValue, 'R$ 2.000,00');
  const total = (data.feeTotalValue || '').trim();
  const successVal = (data.feeSuccessValue || '').trim();
  const rubric = v(data.feeSuccessRubric, 'indenização por danos morais ou proveito econômico obtido na demanda');
  const inst = v(
    data.feeInstallments,
    'impreterivelmente no ato do protocolo/distribuição da petição inicial perante o Poder Judiciário, mediante apresentação do respectivo comprovante de distribuição'
  );
  const oabRef = (data.oabTableRef || '').trim();
  const oabIntro = oabRef ? `, observando-se o parâmetro previsto no ${oabRef},` : '';

  const paragraphs: string[] = [];

  if (data.feeModel === 'misto') {
    if (successVal) {
      const totalLabel = total || `composto pela parcela inicial (${fixed}) acrescida do saldo remanescente (${successVal})`;
      paragraphs.push(
        `Como contraprestação pelos serviços profissionais pactuados${oabIntro} o(a) CONTRATANTE pagará à CONTRATADA o valor total de ${totalLabel}, dividido da seguinte forma:`
      );
      paragraphs.push(
        `Primeira parcela (Entrada / Ato do Protocolo): O valor fixo de ${fixed}, a ser pago ${inst}.`
      );
      paragraphs.push(
        `Parcela remanescente (Êxito – ${rubric}): O saldo remanescente no valor de ${successVal} será adimplido ao final da ação, condicionado ao êxito da demanda no tocante a ${rubric}, mediante desconto direto sobre o montante auferido pelo(a) CONTRATANTE a título de condenação ou acordo judicial (ou quitado em até 05 dias úteis após o efetivo levantamento/recebimento pelo(a) CONTRATANTE).`
      );
      if (data.limitSuccessToAward !== false) {
        paragraphs.push(
          `Parágrafo primeiro: Caso o valor líquido auferido pelo(a) CONTRATANTE especificamente a título de ${rubric} (por sentença condenatória ou acordo judicial) seja inferior ao saldo remanescente de ${successVal}, o pagamento da parcela remanescente ficará limitado ao valor efetivamente obtido sob essa rubrica, dando-se plena e geral quitação quanto à eventual diferença.`
        );
      }
    } else {
      paragraphs.push(
        `Como contraprestação pelos serviços profissionais pactuados${oabIntro} o(a) CONTRATANTE pagará à CONTRATADA honorários na modalidade mista, divididos da seguinte forma:`
      );
      paragraphs.push(
        `Primeira parcela (Entrada / Honorários Iniciais): O valor fixo de ${fixed}, a ser pago ${inst}.`
      );
      paragraphs.push(
        `Parcela remanescente (Êxito – ${pct}%): Honorários de êxito correspondentes a ${pct}% sobre o proveito econômico bruto obtido a título de ${rubric} (por sentença condenatória, acórdão ou acordo judicial/extrajudicial), mediante desconto direto ou quitação em até 05 (cinco) dias úteis após o efetivo levantamento/recebimento.`
      );
    }

    paragraphs.push(
      `Parágrafo ${successVal && data.limitSuccessToAward !== false ? 'segundo' : 'único'}: Os pagamentos deverão ser realizados exclusivamente via Pix, utilizando os dados bancários da pessoa jurídica CONTRATADA conforme especificado abaixo:`
    );
    paragraphs.push(buildPixBlockLines(data.office).join('\n'));
    return paragraphs;
  }

  if (data.feeModel === 'fixo') {
    paragraphs.push(
      `Como contraprestação pelos serviços profissionais pactuados${oabIntro} o(a) CONTRATANTE pagará à CONTRATADA honorários advocatícios fixos no valor total de ${fixed}, a serem quitados ${inst}. Os honorários contratuais não se confundem com os honorários de sucumbência, que pertencem integralmente à CONTRATADA nos termos do art. 23 da Lei nº 8.906/94.`
    );
    paragraphs.push(
      'Parágrafo único: Os pagamentos deverão ser realizados exclusivamente via Pix, utilizando os dados bancários da pessoa jurídica CONTRATADA conforme especificado abaixo:'
    );
    paragraphs.push(buildPixBlockLines(data.office).join('\n'));
    return paragraphs;
  }

  // Êxito puro (%)
  paragraphs.push(
    `Como contraprestação pelos serviços profissionais pactuados${oabIntro} o(a) CONTRATANTE pagará à CONTRATADA honorários advocatícios de êxito correspondentes a ${pct}% sobre o proveito econômico bruto obtido na demanda (seja por sentença condenatória, acórdão ou acordo judicial/extrajudicial), mediante desconto direto ou quitação em até 05 (cinco) dias úteis após o efetivo levantamento/recebimento. Os honorários contratuais não se confundem com os honorários de sucumbência, que pertencem exclusivamente à CONTRATADA (art. 23 da Lei nº 8.906/94).`
  );
  paragraphs.push(
    'Parágrafo único: Os pagamentos deverão ser realizados exclusivamente via Pix, utilizando os dados bancários da pessoa jurídica CONTRATADA conforme especificado abaixo:'
  );
  paragraphs.push(buildPixBlockLines(data.office).join('\n'));
  return paragraphs;
}

export function buildFeeClauseText(data: DocumentFormPayload): string {
  return buildFeeClauseParagraphs(data).join('\n\n');
}

export function buildObligationClauseText(data: DocumentFormPayload): string {
  const fixed = v(data.feeFixedValue, 'R$ 2.000,00');
  const successVal = (data.feeSuccessValue || '').trim();
  const pct = v(data.feePercent, '30');
  const rubric = v(data.feeSuccessRubric, 'indenização por danos morais ou proveito econômico obtido na demanda');

  if (data.feeModel === 'misto') {
    const successLabel = successVal
      ? `do saldo remanescente (${successVal})`
      : `dos honorários de êxito (${pct}%)`;
    return `A CONTRATADA assume a responsabilidade de conduzir o procedimento judicial com o máximo de zelo, técnica e diligência profissional, tratando-se de atividade-meio. O pagamento da parcela inicial (${fixed}) é integralmente devido pela propositura e condução da demanda independentemente do resultado final, ficando a exigibilidade ${successLabel} condicionada exclusivamente ao êxito referente a ${rubric}, nos termos da Cláusula Segunda. Em conformidade com a Lei nº 13.709/2018 (LGPD), o(a) CONTRATANTE autoriza o tratamento de seus dados pessoais e documentos estritamente para a execução dos serviços jurídicos contratados.`;
  }

  if (data.feeModel === 'fixo') {
    return `A CONTRATADA assume a responsabilidade de conduzir o procedimento judicial com o máximo de zelo, técnica e diligência profissional, tratando-se de atividade-meio e não de resultado. O valor fixo pactuado (${fixed}) é integralmente devido pela propositura e condução da demanda independentemente do resultado final. Em conformidade com a Lei nº 13.709/2018 (LGPD), o(a) CONTRATANTE autoriza o tratamento de seus dados pessoais e documentos estritamente para a execução dos serviços jurídicos contratados.`;
  }

  return `A CONTRATADA assume a responsabilidade de conduzir o procedimento judicial com o máximo de zelo, técnica e diligência profissional, tratando-se de atividade-meio e não de resultado, ficando a exigibilidade dos honorários contratuais (${pct}%) condicionada ao êxito econômico obtido na demanda, nos termos da Cláusula Segunda. Em conformidade com a Lei nº 13.709/2018 (LGPD), o(a) CONTRATANTE autoriza o tratamento de seus dados pessoais e documentos estritamente para a execução dos serviços jurídicos contratados.`;
}

export function buildSpecialPowersList(data: DocumentFormPayload): string[] {
  const powers: string[] = [];
  if (data.specialPowers.acordo) powers.push('transigir, firmar acordos judiciais e extrajudiciais');
  if (data.specialPowers.receberQuitar) powers.push('receber valores, levantar alvarás judiciais e dar plena quitação');
  if (data.specialPowers.desistirRenunciar) powers.push('desistir, renunciar ao direito sobre o qual se funda a ação e reconhecer a procedência do pedido');
  if (data.specialPowers.justicaGratuita) powers.push('firmar declaração de hipossuficiência econômica e requerer os benefícios da Justiça Gratuita');
  if (data.specialPowers.orgaosPublicosInss) powers.push('representar perante órgãos públicos federais, estaduais e municipais, INSS, Receita Federal, cartórios e bancos');
  if (data.specialPowers.substabelecer) powers.push('substabelecer este mandato, no todo ou em parte, com ou sem reservas de iguais poderes');
  return powers;
}

export function buildClientQualificationPlainText(
  data: DocumentFormPayload,
  roleLabel: 'CONTRATANTE' | 'OUTORGANTE'
): string {
  const isCorp = data.clientType === 'corporate';
  const clientAddr = v(data.clientAddress, isCorp ? '[endereço completo da sede]' : '[endereço completo do cliente]');
  const clientEmail = v(data.clientEmail, '[e-mail]');

  if (isCorp) {
    const razao = v(data.clientName, '[RAZÃO SOCIAL DA EMPRESA]');
    const cnpj = v(data.cpfCnpj, '[CNPJ]');
    const stateReg = (data.stateRegistration || '').trim();
    const repName = v(data.legalRepName, '[NOME DO REPRESENTANTE LEGAL]');
    const repRole = v(data.legalRepRole, 'sócio(a) administrador(a)');
    const repCpf = v(data.legalRepCpf, '[CPF DO REPRESENTANTE]');
    const repRg = (data.legalRepRg || '').trim();

    const regPart = stateReg ? `, registro/IE nº ${stateReg}` : '';
    const repRgPart = repRg ? `, portador(a) do RG nº ${repRg}` : '';
    return `${roleLabel}: ${razao}, pessoa jurídica de direito privado, inscrita no CNPJ/MF sob nº ${cnpj}${regPart}, com sede na ${clientAddr}, com endereço eletrônico de e-mail: ${clientEmail}, neste ato representada por seu(sua) ${repRole}, ${repName}${repRgPart}, inscrito(a) no CPF/MF sob nº ${repCpf}.`;
  }

  const clientName = v(data.clientName, roleLabel === 'OUTORGANTE' ? '[NOME COMPLETO DO OUTORGANTE]' : '[NOME COMPLETO DO CLIENTE]');
  const nationality = v(data.nationality, 'brasileiro(a)');
  const marital = v(data.maritalStatus, 'casado(a)');
  const profession = v(data.profession, '[profissão]');
  const rg = v(data.rg, '[RG]');
  const cpf = v(data.cpfCnpj, '[CPF/CNPJ]');

  return `${roleLabel}: ${clientName}, ${nationality}, ${marital}, ${profession}, portador(a) do RG nº ${rg} e inscrito(a) no CPF/MF sob nº ${cpf}, residente e domiciliado(a) na ${clientAddr}, com endereço eletrônico de e-mail: ${clientEmail}.`;
}

export function renderContractPlainText(data: DocumentFormPayload): string {
  const isCorp = data.clientType === 'corporate';
  if (isCorp && data.contractSubtype === 'assessoria_empresarial') {
    return renderCorporateAdvisoryContractPlainText(data);
  }
  const clientName = v(data.clientName, isCorp ? '[RAZÃO SOCIAL DA EMPRESA]' : '[NOME COMPLETO DO CLIENTE]');
  const repName = (data.legalRepName || '').trim();

  const officeName = v(data.office.office_name, TORRES_SILVA_OFFICE_DEFAULTS.office_name);
  const societyOab = v(data.office.oab_society_number, TORRES_SILVA_OFFICE_DEFAULTS.oab_society_number || '54.315');
  const officeCnpj = v(data.office.cnpj, TORRES_SILVA_OFFICE_DEFAULTS.cnpj);
  const officeAddr = v(data.office.address, TORRES_SILVA_OFFICE_DEFAULTS.address);
  const partners = v(
    data.office.partners_representation,
    TORRES_SILVA_OFFICE_DEFAULTS.partners_representation || ''
  );

  const area = v(data.area, 'Cível');
  const opposing = v(data.opposingParty, '[Parte Contrária]');
  const forum = v(data.forum, v(data.office.city_uf, 'Itu/SP'));
  const caseDesc = v(
    data.caseDescription,
    `Propositura e acompanhamento até final sentença em primeira instância de ação judicial na área de Direito ${area}, a ser distribuída perante a Comarca de ${forum}, em face de ${opposing}.`
  );
  const longDate = formatLongDatePt(data.documentDate);
  const feeParagraphs = buildFeeClauseParagraphs(data);

  return [
    'CONTRATO DE PRESTAÇÃO DE SERVIÇOS JURÍDICOS E HONORÁRIOS ADVOCATÍCIOS',
    '',
    buildClientQualificationPlainText(data, 'CONTRATANTE'),
    '',
    `CONTRATADA: ${officeName}, sociedade de advogados registrada na OAB/SP sob nº ${societyOab}, inscrita no CNPJ/MF sob nº ${officeCnpj}, com sede na ${officeAddr}, neste ato representada por seus sócios ${partners}.`,
    '',
    'As partes acima qualificadas estabelecem o presente contrato mediante as seguintes cláusulas e condições:',
    '',
    'CLÁUSULA PRIMEIRA – DO OBJETO',
    'O presente instrumento tem como objeto a prestação de serviços advocatícios para o patrocínio integral e defesa técnica dos interesses do(a) CONTRATANTE na seguinte demanda judicial:',
    caseDesc,
    '',
    'CLÁUSULA SEGUNDA – DOS HONORÁRIOS',
    ...feeParagraphs,
    '',
    'CLÁUSULA TERCEIRA – DAS CUSTAS E DESPESAS',
    'Fica expressamente estabelecido que todas as custas processuais, taxas judiciais, cópias, certidões, autenticações e eventuais despesas com deslocamento ou diligências fora da comarca sede correrão por conta exclusiva do(a) CONTRATANTE, não estando incluídas no valor dos honorários contratuais.',
    '',
    'CLÁUSULA QUARTA – DO INADIMPLEMENTO',
    'O não pagamento de qualquer das parcelas nas datas aprazadas constituirá o(a) CONTRATANTE em mora, sujeitando-o(a) à aplicação de multa moratória de 10% (dez por cento) sobre o valor da parcela em atraso, além de juros de 1% (um por cento) ao mês e correção monetária pelo índice INPC/IBGE.',
    '',
    'CLÁUSULA QUINTA – DA OBRIGAÇÃO DE MEIO E DA CONDIÇÃO DE ÊXITO',
    buildObligationClauseText(data),
    '',
    'CLÁUSULA SEXTA – DO FORO',
    `Para dirimir quaisquer dúvidas ou litígios decorrentes da interpretação ou execução deste contrato, as partes elegem o Foro da Comarca de ${forum}, com renúncia expressa a qualquer outro por mais privilegiado que seja.`,
    '',
    'E, por estarem assim justas e contratadas, as partes assinam o presente instrumento em duas vias de igual teor e forma, na presença de duas testemunhas.',
    '',
    `${forum}, ${longDate}.`,
    '',
    '___________________________________',
    `${clientName}`,
    isCorp && repName ? `(Contratante — Rep. legal: ${repName})` : '(Contratante)',
    '',
    '___________________________________',
    `${officeName}`,
    '(Contratada)',
  ].join('\n\n');
}

export function renderProcuracaoPlainText(data: DocumentFormPayload): string {
  const isCorp = data.clientType === 'corporate';
  const clientName = v(data.clientName, isCorp ? '[RAZÃO SOCIAL DA EMPRESA]' : '[NOME COMPLETO DO OUTORGANTE]');
  const cpf = v(data.cpfCnpj, isCorp ? '[CNPJ]' : '[CPF/CNPJ]');
  const repName = (data.legalRepName || '').trim();

  const officeName = v(data.office.office_name, TORRES_SILVA_OFFICE_DEFAULTS.office_name);
  const societyOab = v(data.office.oab_society_number, TORRES_SILVA_OFFICE_DEFAULTS.oab_society_number || '54.315');
  const officeCnpj = v(data.office.cnpj, TORRES_SILVA_OFFICE_DEFAULTS.cnpj);
  const officeAddr = v(data.office.address, TORRES_SILVA_OFFICE_DEFAULTS.address);
  const partners = v(
    data.office.partners_representation,
    TORRES_SILVA_OFFICE_DEFAULTS.partners_representation || ''
  );
  const officeEmail = v(data.office.email, TORRES_SILVA_OFFICE_DEFAULTS.email);

  const area = v(data.area, 'Cível');
  const opposing = v(data.opposingParty, '[Parte Contrária]');
  const forum = v(data.forum, v(data.office.city_uf, 'Itu/SP'));
  const longDate = formatLongDatePt(data.documentDate);
  const specialPowers = buildSpecialPowersList(data);

  const powersClause =
    specialPowers.length > 0
      ? `Pelo presente instrumento particular de mandato, o(a) OUTORGANTE confere aos OUTORGADOS amplos e gerais poderes da cláusula "ad judicia et extra", nos termos do art. 105 do Código de Processo Civil, para o foro em geral, em qualquer Juízo, Instância ou Tribunal, podendo propor contra quem de direito as ações competentes e defender os interesses do(a) OUTORGANTE nas contrárias, seguindo umas e outras até final decisão, usando dos recursos legais e acompanhando-os, bem como poderes especiais para ${specialPowers.join('; ')}; especialmente para atuar na demanda de Direito ${area} em face de ${opposing}, praticando todos os demais atos necessários ao bom e fiel cumprimento deste mandato.`
      : `Pelo presente instrumento particular de mandato, o(a) OUTORGANTE confere aos OUTORGADOS amplos e gerais poderes da cláusula "ad judicia et extra", nos termos do art. 105 do Código de Processo Civil, para o foro em geral, em qualquer Juízo, Instância ou Tribunal, especialmente para atuar na demanda de Direito ${area} em face de ${opposing}, praticando todos os demais atos necessários ao fiel cumprimento deste mandato.`;

  return [
    'PROCURAÇÃO AD JUDICIA ET EXTRA',
    '',
    buildClientQualificationPlainText(data, 'OUTORGANTE'),
    '',
    `OUTORGADOS: ${partners}, advogados integrantes da sociedade ${officeName}, registrada na OAB/SP sob nº ${societyOab}, inscrita no CNPJ/MF sob nº ${officeCnpj}, com sede profissional na ${officeAddr}, e-mail ${officeEmail}, onde recebem intimações e notificações.`,
    '',
    'PODERES:',
    powersClause,
    '',
    `${forum}, ${longDate}.`,
    '',
    '___________________________________',
    `${clientName}`,
    isCorp && repName
      ? `(Outorgante — CNPJ: ${cpf} • Rep. legal: ${repName})`
      : `(Outorgante — ${isCorp ? 'CNPJ' : 'CPF/CNPJ'}: ${cpf})`,
  ].join('\n\n');
}

export function renderHipossuficienciaPlainText(data: DocumentFormPayload): string {
  const isCorp = data.clientType === 'corporate';
  const area = v(data.area, 'Cível');
  const opposing = (data.opposingParty || '').trim();
  const forum = v(data.forum, v(data.office.city_uf, 'Itu/SP'));
  const longDate = formatLongDatePt(data.documentDate);
  const officeName = v(data.office.office_name, TORRES_SILVA_OFFICE_DEFAULTS.office_name);

  const demandRef = opposing
    ? ` na demanda judicial de Direito ${area} em face de ${opposing},`
    : '';

  if (isCorp) {
    const razao = v(data.clientName, '[RAZÃO SOCIAL DA EMPRESA]');
    const cnpj = v(data.cpfCnpj, '[CNPJ]');
    const addr = v(data.clientAddress, '[endereço completo da sede]');
    const email = v(data.clientEmail, '[e-mail]');
    const repName = v(data.legalRepName, '[NOME DO REPRESENTANTE LEGAL]');
    const repRole = v(data.legalRepRole, 'sócio(a) administrador(a)');
    const repCpf = v(data.legalRepCpf, '[CPF DO REPRESENTANTE]');

    return [
      'DECLARAÇÃO DE HIPOSSUFICIÊNCIA ECONÔMICA (PESSOA JURÍDICA)',
      '',
      `A pessoa jurídica ${razao}, inscrita no CNPJ/MF sob nº ${cnpj}, com sede na ${addr}, e-mail ${email}, neste ato representada por seu(sua) ${repRole}, ${repName}, inscrito(a) no CPF/MF sob nº ${repCpf}, DECLARA, para todos os fins de direito e sob as penas da lei (art. 299 do Código Penal), nos termos do art. 5º, inciso LXXIV, da Constituição Federal, dos arts. 98 e seguintes do Código de Processo Civil (Lei nº 13.105/2015) e da Súmula nº 481 do Superior Tribunal de Justiça (STJ), que atravessa momentânea insuficiência econômico-financeira, NÃO POSSUINDO condições de arcar com o pagamento das custas processuais, taxas judiciais e despesas do processo${demandRef} sem comprometer a continuidade de suas atividades empresariais e o cumprimento de suas obrigações essenciais.`,
      '',
      `Declara, ainda, estar ciente de que a concessão da gratuidade à pessoa jurídica depende de demonstração documental de sua atual incapacidade financeira, comprometendo-se a juntar os comprovantes contábeis/fiscais pertinentes, bem como autoriza os advogados constituídos da sociedade ${officeName} a requererem em seu nome os benefícios da Justiça Gratuita perante o Poder Judiciário.`,
      '',
      'Por ser expressão da verdade, firma a presente declaração para que produza seus jurídicos e legais efeitos.',
      '',
      `${forum}, ${longDate}.`,
      '',
      '___________________________________',
      `${razao}`,
      `(Declarante — CNPJ: ${cnpj} • Rep. legal: ${repName})`,
    ].join('\n\n');
  }

  const clientName = v(data.clientName, '[NOME COMPLETO DO DECLARANTE]');
  const nationality = v(data.nationality, 'brasileiro(a)');
  const marital = v(data.maritalStatus, 'casado(a)');
  const profession = v(data.profession, '[profissão]');
  const rg = v(data.rg, '[RG]');
  const cpf = v(data.cpfCnpj, '[CPF/CNPJ]');
  const clientAddr = v(data.clientAddress, '[endereço completo]');
  const clientEmail = v(data.clientEmail, '[e-mail]');

  return [
    'DECLARAÇÃO DE HIPOSSUFICIÊNCIA ECONÔMICA',
    '',
    `Eu, ${clientName}, ${nationality}, ${marital}, ${profession}, portador(a) do RG nº ${rg} e inscrito(a) no CPF/MF sob nº ${cpf}, residente e domiciliado(a) na ${clientAddr}, com endereço eletrônico de e-mail: ${clientEmail}, DECLARO, para todos os fins de direito e sob as penas da lei (art. 1º da Lei nº 7.115/1983 e art. 299 do Código Penal), nos termos do art. 5º, inciso LXXIV, da Constituição Federal e dos arts. 98 e 99, § 3º, do Código de Processo Civil (Lei nº 13.105/2015), que NÃO POSSUO condições financeiras de arcar com o pagamento das custas processuais, taxas judiciais, despesas do processo e honorários advocatícios de sucumbência${demandRef} sem prejuízo do meu próprio sustento e de minha família.`,
    '',
    `Declaro, ainda, estar ciente de que a presente afirmação presume-se verdadeira, sujeitando-me às sanções civis e penais cabíveis na hipótese de eventual falsidade, bem como autorizo os advogados constituídos da sociedade ${officeName} a requererem em meu nome os benefícios da Justiça Gratuita perante o Poder Judiciário.`,
    '',
    'Por ser expressão da verdade, firmo a presente declaração para que produza seus jurídicos e legais efeitos.',
    '',
    `${forum}, ${longDate}.`,
    '',
    '___________________________________',
    `${clientName}`,
    `(Declarante — CPF/CNPJ: ${cpf})`,
  ].join('\n\n');
}
