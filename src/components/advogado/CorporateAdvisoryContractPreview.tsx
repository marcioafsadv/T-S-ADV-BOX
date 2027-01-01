'use client';

import React from 'react';
import type { DocumentFormPayload } from '@/lib/types';
import {
  buildExtraHourClauseText,
  formatBrShortDate,
  formatMonthsClause,
  getCorporatePlanById,
  TS_CORPORATE_PLANS,
  TS_HOUR_CONSUMPTION_TABLE,
  TS_REFERENCE_OAB_HOUR,
  TS_REFERENCE_TECHNICAL_HOUR,
} from '@/lib/corporateAdvisoryPlans';
import { formatLongDatePt } from '@/lib/documentTemplates';

interface CorporateAdvisoryContractPreviewProps {
  form: DocumentFormPayload;
  hl: (val: string, fallback: string) => React.ReactNode;
}

export default function CorporateAdvisoryContractPreview({
  form,
  hl,
}: CorporateAdvisoryContractPreviewProps) {
  const plan = getCorporatePlanById(form.advisoryPlanId);
  const termText = formatMonthsClause(form.advisoryTermMonths ?? 3);
  const startDateBr = formatBrShortDate(form.advisoryStartDate || form.documentDate);
  const dueDay =
    typeof form.advisoryDueDay === 'number' && form.advisoryDueDay >= 1 && form.advisoryDueDay <= 28
      ? form.advisoryDueDay
      : 10;
  const forumLabel = form.forum.trim() || 'São Paulo/SP';
  const longDate = formatLongDatePt(form.documentDate);
  const pixKey = form.office.pix_key?.trim() || '55.698.582/0001-13';
  const bankName =
    form.office.bank_name?.trim() || 'NU PAGAMENTOS S/A - INSTITUIÇÃO DE PAGAMENTO';
  const bankAgency = form.office.bank_agency?.trim() || '0001';
  const bankAccount = form.office.bank_account?.trim() || '262729597-7';
  const officeAddr =
    form.office.address?.trim() ||
    'Rua Carlos Scalet, nº 58, Bairro Presidente Médici, Município de Itu, Estado de São Paulo';
  const officePhone = form.office.phone?.trim() || '(11) 95599-6164';

  return (
    <div className="space-y-4">
      {/* Título em caixa dourada dupla (idêntico ao modelo oficial T&S) */}
      <div className="border-2 border-[#b8975a] p-0.5 mb-5">
        <div className="border border-[#b8975a] px-4 py-2.5 text-center">
          <h2 className="font-bold text-sm sm:text-base tracking-wide uppercase text-slate-900">
            CONTRATO DE PRESTAÇÃO DE SERVIÇOS ADVOCATÍCIOS E ASSESSORIA JURÍDICA EMPRESARIAL
          </h2>
        </div>
      </div>

      {/* 1. QUALIFICAÇÃO DAS PARTES */}
      <div className="space-y-3">
        <h3 className="font-bold uppercase text-xs text-slate-900 border-b border-[#b8975a] pb-1">
          1. QUALIFICAÇÃO DAS PARTES
        </h3>

        <p className="text-justify">
          <strong>{hl(form.clientName, '[RAZÃO SOCIAL DA EMPRESA]')}</strong>, pessoa jurídica de direito privado, constituída sob a forma de{' '}
          {hl(form.companyType || '', '[TIPO DE SOCIEDADE]')}, inscrita no CNPJ/MF sob o nº{' '}
          {hl(form.cpfCnpj, '[CNPJ]')}
          {form.stateRegistration?.trim() ? (
            <>
              {' '}e registrada na JUCESP sob o NIRE nº {hl(form.stateRegistration, '')}
            </>
          ) : (
            <>
              {' '}e registrada na JUCESP sob o NIRE nº {hl('', '[NIRE / JUCESP]')}
            </>
          )}
          , com sede na {hl(form.clientAddress, '[endereço completo da sede]')}, neste ato representada na forma de seu Contrato Social por seu(sua){' '}
          {hl(form.legalRepRole || '', 'sócio(a) e administrador(a)')}, Sr(a).{' '}
          <strong>{hl(form.legalRepName || '', '[NOME DO REPRESENTANTE LEGAL]')}</strong>,{' '}
          {hl(form.legalRepNationality || '', 'brasileiro(a)')},{' '}
          {hl(form.legalRepMaritalStatus || '', '[estado civil]')}, empresário(a), portador(a) da cédula de identidade RG nº{' '}
          {hl(form.legalRepRg || '', '[RG]')} e inscrito(a) no CPF/MF sob o nº{' '}
          {hl(form.legalRepCpf || '', '[CPF DO REPRESENTANTE]')}
          {form.legalRepAddress?.trim() ? (
            <>
              , residente e domiciliado(a) na {hl(form.legalRepAddress, '')}
            </>
          ) : null}
          , endereço eletrônico (e-mail): {hl(form.clientEmail, '[e-mail]')}, doravante denominada simplesmente{' '}
          <strong>CONTRATANTE</strong>.
        </p>

        <p className="text-justify">De outro lado,</p>

        <p className="text-justify">
          <strong>{form.office.office_name || 'TORRES & SILVA ADVOGADOS ASSOCIADOS'}</strong> sociedade de advogados regularmente inscrita na Ordem dos Advogados do Brasil, Secção de São Paulo (OAB/SP nº{' '}
          {form.office.oab_society_number || '54.315'}), com escritório profissional situado na {officeAddr}, endereços eletrônicos{' '}
          <span className="text-blue-700 underline">contato@torresesilvaadvocacia.com.br</span> e{' '}
          <span className="text-blue-700 underline">marcio@torresesilvaadvocacia.com.br</span>, telefone/WhatsApp {officePhone}, neste ato representada por seus sócios fundadores{' '}
          <strong>Dr. MÁRCIO AUGUSTO FERREIRA DA SILVA</strong>, brasileiro, casado, advogado, inscrito na{' '}
          <strong>OAB/SP</strong> sob o nº <strong>385.787</strong>, com endereço eletrônico de e-mail:{' '}
          <span className="text-blue-700 underline">marcio@torresesilvaadvocacia.com.br</span>, e{' '}
          <strong>ANTONIO WASHINGTON DE SOUZA TORRES</strong>, brasileiro, casado, devidamente inscrito nos quadros da OAB/SP sob o nº 432.030, com endereço eletrônico de e-mail:{' '}
          <span className="text-blue-700 underline">washington@torresesilvaadvocacia.com.br</span>, doravante denominada simplesmente{' '}
          <strong>CONTRATADA</strong>.
        </p>

        <p className="text-justify">
          As partes acima qualificadas têm entre si, justas e contratadas, a celebração do presente Contrato de Prestação de Serviços Advocatícios e Assessoria Jurídica Empresarial, que se regerá pelas cláusulas e condições seguintes, em conformidade com a{' '}
          <strong>Lei Federal nº 8.906/1994</strong> (Estatuto da Advocacia e da OAB), o Código de Ética e Disciplina da OAB e o Código Civil Brasileiro.
        </p>
      </div>

      {/* CLÁUSULA PRIMEIRA */}
      <div className="space-y-2.5 pt-2">
        <h3 className="font-bold uppercase text-xs text-slate-900 border-b border-[#b8975a] pb-1">
          CLÁUSULA PRIMEIRA — DO OBJETO DO CONTRATO
        </h3>

        <p className="text-justify">
          <strong>1.1.</strong> O presente instrumento tem como objeto a prestação de assessoria e consultoria jurídica empresarial por parte da <strong>CONTRATADA</strong>, mediante solicitação por escrito, pelo prazo de{' '}
          <strong>{termText} meses</strong>, com início em <strong>{startDateBr}</strong>, à <strong>CONTRATANTE</strong>, em seus negócios e atividades, pessoais e profissionais, desde que lícitos e respaldados nos termos e limites da Lei.
        </p>

        <p className="text-justify">
          <strong>1.2.</strong> As atividades inclusas na prestação de serviço objeto deste contrato são todas aquelas inerentes à atividade de assessoria e consultoria jurídico-empresarial, e aquelas constantes no{' '}
          <strong>Estatuto da Ordem dos Advogados do Brasil e na Lei</strong>.
        </p>

        <p className="text-justify">
          <strong>1.3.</strong> A <strong>CONTRATADA</strong> disponibiliza seis Planos de Prestação de Serviços, conforme apresentado no ato da assinatura deste, tendo sido escolhido pela CONTRATANTE o{' '}
          <strong>Plano {plan.displayName}</strong>, que dispõe de{' '}
          {plan.budgetHours === null ? (
            <strong>budget ilimitado de horas/mês</strong>
          ) : (
            <>
              budget limitado de <strong>{plan.budgetClauseText} horas/mês</strong>
            </>
          )}
          , no valor de <strong>{plan.monthlyFeeFormatted} ({plan.monthlyFeeExtenso})</strong> mensais:
        </p>

        {/* Tabela Executiva Oficial de Planos T&S (Classic ao Prime) */}
        <div className="overflow-x-auto my-3">
          <table className="w-full border-collapse text-[10px] font-sans bg-[#0a0a0a] text-white border border-slate-700">
            <thead>
              <tr>
                <th
                  colSpan={7}
                  className="py-2 px-2 text-center font-extrabold tracking-widest uppercase border-b border-slate-700 text-[#e2c690]"
                >
                  TORRES &amp; SILVA ADVOCACIA
                </th>
              </tr>
              <tr className="border-b border-slate-700">
                <th className="py-1.5 px-2 text-left border-r border-slate-700"></th>
                {TS_CORPORATE_PLANS.map((p) => {
                  const selected = p.id === plan.id;
                  return (
                    <th
                      key={p.id}
                      className={`py-1.5 px-1.5 text-center font-extrabold border-r border-slate-700 last:border-r-0 ${
                        selected ? 'bg-[#b8975a]/25 ring-1 ring-inset ring-[#e2c690]' : ''
                      }`}
                      style={{ color: p.accentColor }}
                    >
                      {p.displayName}
                      {selected && (
                        <span className="block text-[8px] font-extrabold text-[#e2c690] mt-0.5">
                          ★ ESCOLHIDO
                        </span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              <tr>
                <td className="py-1.5 px-2 font-bold text-slate-300 border-r border-slate-700">BUDGET</td>
                {TS_CORPORATE_PLANS.map((p) => (
                  <td
                    key={p.id}
                    className={`py-1.5 px-1.5 text-center font-bold border-r border-slate-800 last:border-r-0 ${
                      p.id === plan.id ? 'bg-[#b8975a]/15 text-[#e2c690]' : ''
                    }`}
                  >
                    {p.budgetLabel}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-1.5 px-2 font-bold text-slate-300 border-r border-slate-700">HORA TÉCNICA</td>
                {TS_CORPORATE_PLANS.map((p) => (
                  <td
                    key={p.id}
                    className={`py-1.5 px-1.5 text-center border-r border-slate-800 last:border-r-0 ${
                      p.id === plan.id ? 'bg-[#b8975a]/15 font-bold' : ''
                    }`}
                  >
                    {p.technicalHourFormatted}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-1.5 px-2 font-bold text-slate-300 border-r border-slate-700">HORA ADICIONAL</td>
                {TS_CORPORATE_PLANS.map((p) => (
                  <td
                    key={p.id}
                    className={`py-1.5 px-1.5 text-center border-r border-slate-800 last:border-r-0 ${
                      p.id === plan.id ? 'bg-[#b8975a]/15 font-bold' : ''
                    }`}
                  >
                    {p.extraHourFormatted}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-1.5 px-2 font-bold text-slate-300 border-r border-slate-700">CONSULTORIA</td>
                {TS_CORPORATE_PLANS.map((p) => (
                  <td
                    key={p.id}
                    className={`py-1.5 px-1.5 text-center text-[9px] border-r border-slate-800 last:border-r-0 ${
                      p.id === plan.id ? 'bg-[#b8975a]/15' : 'text-slate-300'
                    }`}
                  >
                    T&amp;S | ADVOCACIA
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-1.5 px-2 font-bold text-slate-300 border-r border-slate-700">HONORÁRIOS</td>
                {TS_CORPORATE_PLANS.map((p) => (
                  <td
                    key={p.id}
                    className={`py-1.5 px-1.5 text-center font-extrabold border-r border-slate-800 last:border-r-0 ${
                      p.id === plan.id ? 'bg-[#b8975a]/25 text-[#e2c690]' : ''
                    }`}
                  >
                    {p.monthlyFeeFormatted}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <div className="flex flex-wrap gap-4 bg-[#141414] text-slate-200 px-3 py-1.5 text-[10px] font-sans border-x border-b border-slate-700">
            <span>
              <strong>HORA TÉCNICA REF.:</strong> R$ 412,80
            </span>
            <span>
              <strong>HORA OAB/SP:</strong> {TS_REFERENCE_OAB_HOUR}
            </span>
          </div>
        </div>

        <p className="text-justify">
          <strong>1.4.</strong> Para o equilíbrio contratual, para que o cliente consuma o menor número de horas excedentes, com sua demanda de trabalho adequada à quantidade de horas prevista no budget que o próprio CONTRATANTE escolheu, quanto maior o budget de horas escolhido pelo cliente, menor o valor da hora adicional, para que não precise utilizar mais horas do que as contratadas, e consequentemente a <strong>CONTRATADA</strong> não precise manter uma estrutura maior do que a necessária para a execução dos trabalhos.
        </p>
      </div>

      {/* CLÁUSULA SEGUNDA */}
      <div className="space-y-2.5 pt-2">
        <h3 className="font-bold uppercase text-xs text-slate-900 border-b border-[#b8975a] pb-1">
          CLÁUSULA SEGUNDA — DO BUDGET DE HORAS E DA TABELA DE CONSUMO
        </h3>

        <p className="text-justify">
          <strong>2.1. Franquia Mensal de Horas:</strong> Pelo <strong>Plano {plan.displayName}</strong> ora contratado, a <strong>CONTRATANTE</strong> disporá de{' '}
          {plan.budgetHours === null ? (
            <strong>um budget mensal ilimitado de horas técnicas de serviços jurídicos</strong>
          ) : (
            <>
              um budget mensal de <strong>{plan.budgetClauseText} horas técnicas de serviços jurídicos</strong>
            </>
          )}
          , contabilizadas de acordo com a natureza de cada ato praticado, conforme a <strong>Tabela de Consumo de Horas</strong> abaixo:
        </p>

        {/* Tabela de Consumo de Horas (2 colunas, 20 atividades) */}
        <div className="overflow-x-auto my-3">
          <table className="w-full border-collapse text-[11px] font-sans border border-slate-300">
            <thead>
              <tr className="bg-[#18181b] text-white">
                <th className="py-1.5 px-2.5 text-left font-bold uppercase text-[10px]">
                  ATO / DEMANDA JURÍDICA
                </th>
                <th className="py-1.5 px-2 text-right font-bold uppercase text-[10px] border-r border-slate-600">
                  CONSUMO
                </th>
                <th className="py-1.5 px-2.5 text-left font-bold uppercase text-[10px]">
                  ATO / DEMANDA JURÍDICA
                </th>
                <th className="py-1.5 px-2 text-right font-bold uppercase text-[10px]">
                  CONSUMO
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {TS_HOUR_CONSUMPTION_TABLE.map((row, idx) => (
                <tr key={idx} className={idx % 2 === 1 ? 'bg-amber-50/40' : 'bg-white'}>
                  <td className="py-1.5 px-2.5 text-slate-800">{row.leftActivity}</td>
                  <td className="py-1.5 px-2 text-right font-bold text-[#8c6b39] border-r border-slate-200 whitespace-nowrap">
                    {row.leftHours}
                  </td>
                  <td className="py-1.5 px-2.5 text-slate-800">{row.rightActivity}</td>
                  <td className="py-1.5 px-2 text-right font-bold text-[#8c6b39] whitespace-nowrap">
                    {row.rightHours}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-justify">
          <strong>2.2. Não Cumulatividade:</strong> As horas integrantes do budget mensal não são cumulativas nem transferíveis para os meses subsequentes, expirando ao término de cada período mensal de apuração.
        </p>

        <p className="text-justify">
          {buildExtraHourClauseText(plan, form.advisoryExtraHourOverride)}
        </p>

        <p className="text-justify">
          <strong>2.4. Valor de Referência da Hora Técnica:</strong> Para fins de referência contratual, o valor da hora técnica considerada na composição deste plano é de{' '}
          <strong>{TS_REFERENCE_TECHNICAL_HOUR}</strong>, substancialmente inferior à hora intelectual prevista na{' '}
          <strong>Tabela de Honorários da OAB/SP ({TS_REFERENCE_OAB_HOUR})</strong>.
        </p>
      </div>

      {/* CLÁUSULA TERCEIRA */}
      <div className="space-y-2.5 pt-2">
        <h3 className="font-bold uppercase text-xs text-slate-900 border-b border-[#b8975a] pb-1">
          CLÁUSULA TERCEIRA — DOS HONORÁRIOS, PAGAMENTO E DESPESAS
        </h3>

        <p className="text-justify">
          <strong>3.1. Honorários Mensais:</strong> Pelos serviços advocatícios objeto do presente contrato (
          <strong>
            Plano {plan.displayName} — {plan.budgetHours === null ? 'franquia ilimitada' : `${plan.budgetHours} horas/mês`}
          </strong>
          ), a <strong>CONTRATANTE</strong> pagará à <strong>CONTRATADA</strong> honorários mensais fixos equivalentes a{' '}
          <strong>
            {plan.monthlyFeeFormatted} ({plan.monthlyFeeExtenso})
          </strong>
          , reajustado automaticamente sempre que houver atualização do piso salarial nacional por ato do Poder Público.
        </p>

        <p className="text-justify">
          <strong>3.2. Vencimento e Forma de Pagamento:</strong> O pagamento da primeira mensalidade vencerá na{' '}
          <strong>data da assinatura deste instrumento</strong> (ou em até{' '}
          <strong>05 dias úteis da emissão da respectiva cobrança/nota fiscal</strong>), e as demais parcelas vencerão todo dia{' '}
          <strong>{dueDay} dos meses subsequentes</strong>, mediante transferência bancária, chave{' '}
          <strong>PIX/CNPJ: {pixKey}</strong>, oficial da <strong>CONTRATADA</strong> ou boleto bancário por ela emitido conforme dados bancários:
        </p>

        <div className="py-3 px-4 rounded-lg bg-slate-50 border border-[#b8975a]/40 text-center text-xs font-sans font-bold text-slate-900 space-y-0.5">
          <p>{form.office.office_name || 'TORRES & SILVA ADVOGADOS ASSOCIADOS'}</p>
          <p>{bankName}</p>
          <p>AG: {bankAgency}</p>
          <p>CONTA: {bankAccount}</p>
          <p>BANCO: 0260</p>
        </div>

        <p className="text-justify">
          <strong>3.3. Encargos Moratórios:</strong> O atraso no pagamento de qualquer parcela mensal sujeitará a{' '}
          <strong>CONTRATANTE</strong> à atualização monetária pelo índice IPCA/IBGE (pro rata die), acrescida de multa moratória de 2% (dois por cento) e juros de mora de 1% (um por cento) ao mês, sem prejuízo da suspensão temporária dos serviços não urgentes após <strong>10 (dez) dias de inadimplência</strong>, mediante <strong>prévia notificação</strong>.
        </p>

        <p className="text-justify">
          <strong>3.4. Custas e Despesas Externas:</strong> Não estão incluídas nos honorários mensais as despesas processuais e extrajudiciais de terceiros, tais como custas judiciais, taxas de cartório, emolumentos registrais, certidões pagas, autenticações, cópias, honorários periciais ou assistentes técnicos, bem como despesas de deslocamento, pedágio e hospedagem para diligências ou audiências presenciais realizadas fora da sede da <strong>CONTRATADA</strong> (Itu/SP) ou da sede da <strong>CONTRATANTE</strong>, as quais serão previamente orçadas e custeadas diretamente pela <strong>CONTRATANTE</strong>.
        </p>

        <p className="text-justify">
          <strong>3.5. Honorários Sucumbenciais:</strong> Eventuais honorários de sucumbência fixados em decisões judiciais em favor da <strong>CONTRATANTE</strong> pertencerão integralmente à <strong>CONTRATADA</strong>, nos termos dos arts. 22 e 23 da Lei Federal nº 8.906/1994.
        </p>
      </div>

      {/* CLÁUSULA QUARTA */}
      <div className="space-y-2 pt-2">
        <h3 className="font-bold uppercase text-xs text-slate-900 border-b border-[#b8975a] pb-1">
          CLÁUSULA QUARTA — DAS OBRIGAÇÕES DAS PARTES
        </h3>
        <div className="space-y-1.5 text-justify">
          <p>
            <strong>4.1. Obrigações da Contratada:</strong> Constituem obrigações da <strong>CONTRATADA</strong>:
          </p>
          <p className="pl-4">(a) executar os serviços contratados com zelo, diligência, técnica jurídica e estrita observância ao Estatuto da Advocacia e ao Código de Ética da OAB;</p>
          <p className="pl-4">(b) manter sigilo absoluto sobre todos os documentos, dados financeiros, protocolos internos e informações estratégicas da <strong>CONTRATANTE</strong>; e</p>
          <p className="pl-4">(c) encaminhar mensalmente o relatório de horas consumidas (timesheet) e manter atualizada a planilha de acompanhamento processual.</p>
        </div>
        <div className="space-y-1.5 text-justify pt-1">
          <p>
            <strong>4.2. Obrigações da Contratante:</strong> Constituem obrigações da <strong>CONTRATANTE</strong>:
          </p>
          <p className="pl-4">(a) fornecer tempestivamente <strong>todos</strong> os documentos, contratos, certidões, informações verídicas e subsídios fáticos necessários à atuação jurídica;</p>
          <p className="pl-4">(b) outorgar os instrumentos de mandato (procurações ad judicia et ad negotia) indispensáveis à representação; e</p>
          <p className="pl-4">(c) efetuar pontualmente o pagamento dos honorários ajustados e reembolsar/adiantar as custas e despesas externas aprovadas.</p>
        </div>
      </div>

      {/* CLÁUSULA QUINTA */}
      <div className="space-y-2 pt-2">
        <h3 className="font-bold uppercase text-xs text-slate-900 border-b border-[#b8975a] pb-1">
          CLÁUSULA QUINTA — DO SIGILO E DA PROTEÇÃO DE DADOS (LGPD)
        </h3>
        <p className="text-justify">
          <strong>5.1. Conformidade com a LGPD:</strong> As partes comprometem-se a tratar todos os dados pessoais e dados pessoais sensíveis compartilhados em razão deste contrato em estrita conformidade com a{' '}
          <strong>Lei Federal nº 13.709/2018 (Lei Geral de Proteção de Dados Pessoais — LGPD)</strong>, utilizando-os exclusivamente para o cumprimento das finalidades jurídicas, contratuais, administrativas e judiciais aqui previstas, adotando medidas técnicas e administrativas aptas a protegê-los contra acessos não autorizados.
        </p>
      </div>

      {/* CLÁUSULA SEXTA */}
      <div className="space-y-2 pt-2">
        <h3 className="font-bold uppercase text-xs text-slate-900 border-b border-[#b8975a] pb-1">
          CLÁUSULA SEXTA — DA VIGÊNCIA, RENOVAÇÃO E RESCISÃO
        </h3>
        <p className="text-justify">
          <strong>6.1. Prazo Inicial:</strong> O presente contrato vigorará pelo prazo inicial de{' '}
          <strong>{termText} meses</strong>, contados da data de sua <strong>assinatura</strong>, período estratégico destinado à estruturação preventiva, saneamento documental e mapeamento integral das demandas da <strong>CONTRATANTE</strong>.
        </p>
        <p className="text-justify">
          <strong>6.2. Renovação Automática:</strong> Findo o prazo inicial de <strong>{termText} meses</strong>, o contrato será renovado automaticamente por prazo de <strong>12 (doze) meses</strong> nas mesmas condições comerciais, salvo manifestação expressa em contrário de qualquer das partes, comunicada por escrito com antecedência mínima de 30 (trinta) dias.
        </p>
        <p className="text-justify">
          <strong>6.3. Rescisão e Aviso Prévio:</strong> Após o decurso do período inicial de{' '}
          <strong>{termText} meses</strong>, qualquer das partes poderá rescindir o presente instrumento imotivadamente, sem ônus ou multa rescisória, mediante aviso prévio escrito de 30 (trinta) dias, período durante o qual permanecerão devidos os honorários e regulares os serviços. Caso a rescisão imotivada ocorra antes do término do período inicial de{' '}
          <strong>{termText} meses</strong>, a parte que der causa pagará à outra multa compensatória equivalente a{' '}
          <strong>50% (cinquenta por cento) do saldo remanescente</strong> até o fechamento do período inicial.
        </p>
      </div>

      {/* CLÁUSULA SÉTIMA */}
      <div className="space-y-2 pt-2">
        <h3 className="font-bold uppercase text-xs text-slate-900 border-b border-[#b8975a] pb-1">
          CLÁUSULA SÉTIMA — DA ASSINATURA ELETRÔNICA E DO FORO
        </h3>
        <p className="text-justify">
          <strong>7.1. Validade da Assinatura Digital:</strong> As partes reconhecem a plena validade jurídica deste contrato firmado por meio de assinatura eletrônica (plataformas T&amp;Sadvbox ou equivalente), nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001 e da Lei nº 14.063/2020, conferindo-lhe força de título executivo extrajudicial (art. 784, III, do Código de Processo Civil).
        </p>
        <p className="text-justify">
          <strong>7.2. Eleição de Foro:</strong> Para dirimir quaisquer controvérsias oriundas deste contrato que não sejam solucionadas consensualmente, as partes elegem o Foro da Comarca de{' '}
          <strong>{hl(forumLabel, '[localidade do contrato]')}</strong>, com renúncia expressa a qualquer outro, por mais privilegiado que seja.
        </p>
      </div>

      <p className="text-justify pt-2">
        E, por estarem assim justas e contratadas, assinam o presente instrumento em meio eletrônico (ou em duas vias de igual teor e forma), na presença de 02 (duas) testemunhas.
      </p>

      <p className="text-center pt-3">
        {forumLabel}, {longDate}.
      </p>

      {/* Assinaturas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-10 text-center text-xs">
        <div className="border-t border-slate-800 pt-2">
          <p className="font-bold uppercase">
            {hl(form.clientName, '[Nome da parte Contratante]')}
          </p>
          <p className="text-slate-600">
            Representada por {hl(form.legalRepName || '', '[Representante Legal]')}
          </p>
          <p className="font-bold text-slate-900 mt-0.5">CONTRATANTE</p>
        </div>
        <div className="border-t border-slate-800 pt-2">
          <p className="font-bold uppercase">
            {form.office.office_name || 'TORRES & SILVA ADVOGADOS ASSOCIADOS'}
          </p>
          <p className="text-slate-700">Dr. Márcio Silva — OAB/SP 385.787</p>
          <p className="text-slate-700">Dr. Washington Torres — OAB/SP 432.030</p>
          <p className="font-bold text-slate-900 mt-0.5">CONTRATADA</p>
        </div>
      </div>

      {/* Testemunhas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-8 text-xs text-slate-700">
        <div className="space-y-1">
          <p>
            <strong>Testemunha 1:</strong> ___________________________
          </p>
          <p>Nome: _________________________________</p>
          <p>CPF: __________________________________</p>
        </div>
        <div className="space-y-1">
          <p>
            <strong>Testemunha 2:</strong> ___________________________
          </p>
          <p>Nome: _________________________________</p>
          <p>CPF: __________________________________</p>
        </div>
      </div>
    </div>
  );
}
