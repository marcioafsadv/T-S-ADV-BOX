import { buildCorporateAdvisoryGedTemplateContent } from '@/lib/corporateAdvisoryPlans';

export type GedCategory =
  | 'peca'
  | 'contrato_procuracao'
  | 'sentenca_acordao'
  | 'tese_bloco'
  | 'governanca';

export type GedGovernanceStatus = 'aprovado' | 'revisao' | 'arquivado';

export interface GedDocument {
  id: string;
  titulo: string;
  categoria: GedCategory;
  subtipo: string;
  area: string;
  status_governanca: GedGovernanceStatus;
  versao: string;
  resumo: string;
  conteudo_texto: string;
  tags: string[];
  favorito: boolean;
  vezes_usado: number;

  // Campos de precedentes (sentenças/acórdãos)
  tribunal?: string | null;
  relator_juiz?: string | null;
  numero_processo_ref?: string | null;
  data_julgamento?: string | null;
  resultado?: string | null;

  // Arquivo no Storage
  arquivo_nome?: string | null;
  arquivo_path?: string | null;
  arquivo_url?: string | null;
  arquivo_mime?: string | null;
  arquivo_tamanho_kb?: number | null;

  autor_nome: string;
  created_at: string;
  updated_at: string;
}

export const GED_CATEGORIES: {
  id: GedCategory;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  barClass: string;
}[] = [
  {
    id: 'peca',
    label: 'Modelos de Peças',
    shortLabel: 'Peças',
    description: 'Iniciais, contestações, réplicas, recursos, agravos e manifestações',
    badgeClass: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/25',
    barClass: 'bg-blue-500',
  },
  {
    id: 'contrato_procuracao',
    label: 'Contratos & Procurações',
    shortLabel: 'Contratos',
    description: 'Honorários, aditivos, procurações ad judicia e declarações oficiais',
    badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30',
    barClass: 'bg-[#b8975a]',
  },
  {
    id: 'sentenca_acordao',
    label: 'Sentenças & Acórdãos Favoráveis',
    shortLabel: 'Precedentes',
    description: 'Decisões vencedoras do escritório e jurisprudência selecionada',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25',
    barClass: 'bg-emerald-500',
  },
  {
    id: 'tese_bloco',
    label: 'Teses & Blocos Prontos',
    shortLabel: 'Teses',
    description: 'Tópicos jurídicos reutilizáveis, preliminares e fechos oficiais',
    badgeClass: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/25',
    barClass: 'bg-violet-500',
  },
  {
    id: 'governanca',
    label: 'Governança & Manuais (SOP)',
    shortLabel: 'Governança',
    description: 'Checklists de protocolo, padrões de indexação e fluxos internos',
    badgeClass: 'bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border border-cyan-500/25',
    barClass: 'bg-cyan-500',
  },
];

export const GED_AREAS = [
  'Cível',
  'Consumidor',
  'Trabalhista',
  'Previdenciário',
  'Família e Sucessões',
  'Empresarial',
  'Criminal',
  'Tributário',
  'Institucional',
];

export const GED_SUBTYPES_BY_CATEGORY: Record<GedCategory, string[]> = {
  peca: [
    'Petição Inicial',
    'Contestação',
    'Réplica à Contestação',
    'Manifestação',
    'Recurso Inominado',
    'Recurso de Apelação',
    'Agravo de Instrumento',
    'Embargos de Declaração',
    'Recurso Ordinário (TRT)',
    'Recurso Especial / REsp',
    'Cumprimento de Sentença',
    'Embargos à Execução',
    'Outros',
  ],
  contrato_procuracao: [
    'Contrato de Honorários',
    'Procuração Ad Judicia',
    'Declaração de Hipossuficiência',
    'Termo de Acordo Extrajudicial',
    'Distrato / Renúncia de Mandato',
    'Aditivo Contratual',
  ],
  sentenca_acordao: [
    'Sentença Procedente',
    'Sentença Improcedente (Defesa)',
    'Acórdão TJSP / Turma Recursal',
    'Acórdão TRT / TST',
    'Acórdão TRF / TNU',
    'Decisão Liminar / Tutela Deferida',
    'Decisão STJ / STF',
  ],
  tese_bloco: [
    'Justiça Gratuita',
    'Tutela de Urgência / Liminar',
    'Dano Moral / Quantum',
    'Inversão do Ônus da Prova',
    'Preliminar / Nulidade',
    'Fecho e Assinatura T&S',
    'Tese de Mérito',
  ],
  governanca: [
    'Checklist de Protocolo',
    'Padrão de Indexação (TJSP / eproc)',
    'Manual de Atendimento',
    'Política LGPD',
    'Fluxo Operacional (SOP)',
  ],
};

export const GED_TEMPLATE_VARIABLES: { key: string; label: string }[] = [
  { key: '{{CLIENTE}}', label: 'Nome do Cliente' },
  { key: '{{CPF_CNPJ}}', label: 'CPF / CNPJ do Cliente' },
  { key: '{{PROCESSO}}', label: 'Número CNJ do Processo' },
  { key: '{{VARA}}', label: 'Vara / Juízo' },
  { key: '{{COMARCA}}', label: 'Tribunal / Comarca' },
  { key: '{{CLASSE}}', label: 'Classe Processual' },
  { key: '{{AUTOR}}', label: 'Polo Ativo (Autor)' },
  { key: '{{REU}}', label: 'Polo Passivo (Réu)' },
  { key: '{{VALOR_CAUSA}}', label: 'Valor da Causa' },
  { key: '{{DATA_EXTENSO}}', label: 'Data por Extenso' },
  { key: '{{FECHO_TS}}', label: 'Fecho Oficial Osasco/SP (T&S)' },
];

export function formatPortugueseLongDate(date = new Date()): string {
  const months = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
  ];
  return `${date.getDate()} de ${months[date.getMonth()]} de ${date.getFullYear()}`;
}

export function getOfficialClosingTS(date = new Date()): string {
  return `Termos em que,
Pede deferimento.

Osasco/SP, ${formatPortugueseLongDate(date)}.

WASHINGTON TORRES
OAB/SP nº 432.030

MÁRCIO SILVA
OAB/SP nº 385.787`;
}

export interface GedVariableContext {
  cliente?: string;
  cpfCnpj?: string;
  processo?: string;
  vara?: string;
  comarca?: string;
  classe?: string;
  autor?: string;
  reu?: string;
  valorCausa?: string;
}

export function renderGedTemplate(rawText: string, ctx: GedVariableContext): string {
  if (!rawText) return '';
  const todayLong = formatPortugueseLongDate(new Date());
  const closing = getOfficialClosingTS(new Date());

  const map: Record<string, string> = {
    '{{CLIENTE}}': ctx.cliente || '[NOME DO CLIENTE]',
    '{{CPF_CNPJ}}': ctx.cpfCnpj || '[CPF/CNPJ DO CLIENTE]',
    '{{PROCESSO}}': ctx.processo || '[NÚMERO DO PROCESSO CNJ]',
    '{{VARA}}': ctx.vara || '[VARA / JUÍZO COMPETENTE]',
    '{{COMARCA}}': ctx.comarca || '[COMARCA / TRIBUNAL]',
    '{{CLASSE}}': ctx.classe || '[CLASSE PROCESSUAL]',
    '{{AUTOR}}': ctx.autor || ctx.cliente || '[POLO ATIVO / AUTOR]',
    '{{REU}}': ctx.reu || '[POLO PASSIVO / RÉU]',
    '{{VALOR_CAUSA}}': ctx.valorCausa || '[VALOR DA CAUSA]',
    '{{DATA_EXTENSO}}': todayLong,
    '{{FECHO_TS}}': closing,
  };

  let output = rawText;
  for (const [token, val] of Object.entries(map)) {
    output = output.split(token).join(val);
  }
  return output;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Gera um arquivo .doc (HTML compatível com Microsoft Word / LibreOffice)
 * já formatado em folha A4 com cabeçalho timbrado da Torres & Silva Advogados.
 */
export function buildWordDocHtml(title: string, renderedBody: string): string {
  const paragraphs = renderedBody
    .split(/\n{2,}/)
    .map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return '';
      const isCentered =
        /^(EXCELENT|AO JUÍZO|PROCESSO|TERMOS EM QUE|PEDE DEFERIMENTO|OSASCO\/SP|WASHINGTON TORRES|MÁRCIO SILVA|OAB\/SP)/i.test(
          trimmed
        );
      const htmlLines = escapeHtml(trimmed).replace(/\n/g, '<br/>');
      return `<p style="margin:0 0 11pt 0;text-align:${isCentered ? 'center' : 'justify'};line-height:1.5;">${htmlLines}</p>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 2.5cm 2.5cm 2.2cm 3cm; }
    body { font-family: "Times New Roman", Georgia, serif; font-size: 12pt; color: #111111; }
    .header { border-bottom: 1.5pt solid #b8975a; padding-bottom: 8pt; margin-bottom: 18pt; text-align: center; }
    .firm { font-size: 13pt; font-weight: bold; letter-spacing: 2pt; color: #111111; text-transform: uppercase; }
    .sub { font-size: 8.5pt; letter-spacing: 1.5pt; color: #8c6b39; text-transform: uppercase; margin-top: 2pt; }
    .footer { border-top: 0.75pt solid #d4c3a1; margin-top: 24pt; padding-top: 6pt; text-align: center; font-size: 8.5pt; color: #666666; }
  </style>
</head>
<body>
  <div class="header">
    <div class="firm">TORRES &amp; SILVA</div>
    <div class="sub">Advogados Associados • OAB/SP 432.030 • OAB/SP 385.787</div>
  </div>
  ${paragraphs}
  <div class="footer">
    Torres &amp; Silva Advogados Associados • Osasco/SP • Documento gerado pelo GED Jurídico T&amp;S
  </div>
</body>
</html>`;
}

export function buildOfficialCorporateAdvisoryGedDoc(nowIso = new Date().toISOString()): GedDocument {
  return {
    id: 'starter-ged-contrato-assessoria-pj',
    titulo: 'CONTRATO DE ASSESSORIA JURÍDICA EMPRESARIAL — PLANOS T&S (CLASSIC AO PRIME)',
    categoria: 'contrato_procuracao',
    subtipo: 'Contrato de Honorários',
    area: 'Empresarial',
    status_governanca: 'aprovado',
    versao: 'v1.0',
    resumo:
      'Contrato padrão de Assessoria e Consultoria Jurídica Empresarial (PJ) da Torres & Silva com os 6 Planos oficiais (T&S Classic 10h até T&S Prime Ilimitado), tabela de consumo de horas, LGPD, vigência, renovação e assinatura eletrônica T&Sadvbox.',
    conteudo_texto: buildCorporateAdvisoryGedTemplateContent(),
    tags: ['assessoria-empresarial', 'pj', 'planos-ts', 'budget-horas', 'lgpd', 'oab'],
    favorito: true,
    vezes_usado: 1,
    autor_nome: 'Torres & Silva Advogados',
    created_at: nowIso,
    updated_at: nowIso,
  };
}

export function getStarterGedDocuments(): GedDocument[] {
  const nowIso = new Date().toISOString();
  return [
    buildOfficialCorporateAdvisoryGedDoc(nowIso),
    {
      id: 'starter-ged-template-2027',
      titulo: 'Papel Timbrado Oficial — TORRES & SILVA TEMPLATE 2027 (.docx)',
      categoria: 'governanca',
      subtipo: 'Fluxo Operacional (SOP)',
      area: 'Institucional',
      status_governanca: 'aprovado',
      versao: 'v2027',
      resumo:
        'Template oficial do Word (.docx) da Torres & Silva com logo no cabeçalho, marca d’água (Águia/Leão/Lobo), rodapé mármore/dourado e bloco de assinaturas lado a lado. Usado automaticamente em todas as exportações .docx do GED!',
      conteudo_texto: '',
      tags: ['template-2027', 'timbrado', 'docx', 'padrao-ts', 'governanca'],
      favorito: true,
      vezes_usado: 1,
      arquivo_nome: 'TORRES & SILVA - TEMPLATE - 2027.docx',
      arquivo_path: null,
      arquivo_url: '/templates/TORRES_SILVA_TEMPLATE_2027.docx',
      arquivo_mime:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      arquivo_tamanho_kb: 2631,
      autor_nome: 'Torres & Silva Advogados',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'starter-ged-fecho-ts',
      titulo: 'Fecho e Assinatura Oficial — Torres & Silva (Osasco/SP)',
      categoria: 'tese_bloco',
      subtipo: 'Fecho e Assinatura T&S',
      area: 'Institucional',
      status_governanca: 'aprovado',
      versao: 'v1.0',
      resumo: 'Bloco oficial de encerramento de petições com data automática de Osasco/SP e OABs dos sócios.',
      conteudo_texto: `Termos em que,
Pede deferimento.

Osasco/SP, {{DATA_EXTENSO}}.

WASHINGTON TORRES
OAB/SP nº 432.030

MÁRCIO SILVA
OAB/SP nº 385.787`,
      tags: ['fecho', 'assinatura', 'osasco', 'oab', 'padrao-ts'],
      favorito: true,
      vezes_usado: 12,
      autor_nome: 'Dr. Márcio Augusto',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'starter-ged-manifestacao',
      titulo: 'Modelo Padrão — Manifestação Processual (5 dias)',
      categoria: 'peca',
      subtipo: 'Manifestação',
      area: 'Cível',
      status_governanca: 'aprovado',
      versao: 'v1.2',
      resumo: 'Estrutura limpa de manifestação simples com preenchimento automático de juízo, CNJ, partes e fecho T&S.',
      conteudo_texto: `AO JUÍZO DA {{VARA}} — {{COMARCA}}

Processo nº {{PROCESSO}}
Classe: {{CLASSE}}

{{CLIENTE}}, já devidamente qualificado(a) nos autos do processo em epígrafe, em que contende com {{REU}}, vem, respeitosamente, à presença de Vossa Excelência, por intermédio de seus advogados que esta subscrevem, em atenção ao r. despacho/ato ordinatório disponibilizado nos autos, MANIFESTAR-SE nos seguintes termos:

1. SÍNTESE DO DETERMINADO
[Descrever brevemente o teor do despacho ou ato ordinatório a ser cumprido.]

2. DO CUMPRIMENTO E REQUERIMENTOS
[Expor os argumentos jurídicos, comprovação documental anexa ou providência requerida.]

Ante o exposto, requer-se a Vossa Excelência a juntada da presente manifestação e dos documentos que a acompanham, dando-se regular prosseguimento ao feito.

{{FECHO_TS}}`,
      tags: ['manifestacao', '5-dias', 'civel', 'tjsp', 'eproc'],
      favorito: true,
      vezes_usado: 8,
      autor_nome: 'Dr. Márcio Augusto',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'starter-ged-recurso-inominado',
      titulo: 'Modelo Padrão — Recurso Inominado (JEC — 10 dias úteis)',
      categoria: 'peca',
      subtipo: 'Recurso Inominado',
      area: 'Consumidor',
      status_governanca: 'aprovado',
      versao: 'v1.0',
      resumo: 'Peça de interposição + razões recursais para Colégio Recursal dos Juizados Especiais (Lei 9.099/95).',
      conteudo_texto: `AO JUÍZO DA {{VARA}} — {{COMARCA}}

Processo nº {{PROCESSO}}

{{CLIENTE}}, já qualificado(a) nos autos da ação em epígrafe que move/contende em face de {{REU}}, inconformado(a) com a r. sentença proferida, vem, tempestivamente, com fundamento nos arts. 41 e 42 da Lei nº 9.099/95, interpor

RECURSO INOMINADO

requerendo seja recebido em seus regulares efeitos e, após intimada a parte recorrida para apresentar contrarrazões no prazo legal, remetido à Egrégia Turma Recursal competente, acompanhado das inclusas razões.

Requer, ainda, a concessão/manutenção dos benefícios da Justiça Gratuita (ou a juntada da guia de preparo recolhida no prazo de 48 horas, nos termos do art. 42, § 1º, da Lei nº 9.099/95).

{{FECHO_TS}}

------------------------------------------------------------------------
RAZÕES DE RECURSO INOMINADO

RECORRENTE: {{CLIENTE}}
RECORRIDO(A): {{REU}}
PROCESSO DE ORIGEM: {{PROCESSO}} — {{VARA}}

EGRÉGIA TURMA RECURSAL,
COLENDOS JULGADORES,

1. DA TEMPESTIVIDADE E DO PREPARO / JUSTIÇA GRATUITA
O presente recurso é plenamente tempestivo, protocolado dentro do decêndio legal em dias úteis (art. 12-A da Lei nº 9.099/95).

2. BREVE SÍNTESE DA DEMANDA E DA SENTENÇA RECORRIDA
[Resumir os fatos essenciais e o ponto específico da sentença que merece reforma.]

3. DAS RAZÕES PARA REFORMA DA R. SENTENÇA
[Desenvolver os fundamentos jurídicos, provas dos autos e precedentes do Colégio Recursal/TJSP.]

4. DOS PEDIDOS
Diante do exposto, requer-se o conhecimento e integral PROVIMENTO do presente Recurso Inominado para reformar a r. sentença recorrida, julgando [procedente / improcedente] o pedido, com a condenação da parte recorrida nas custas e honorários advocatícios de sucumbência (art. 55 da Lei nº 9.099/95).

{{FECHO_TS}}`,
      tags: ['recurso-inominado', 'jec', '10-dias', 'consumidor', 'turma-recursal'],
      favorito: true,
      vezes_usado: 5,
      autor_nome: 'Dr. Washington Torres',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'starter-ged-justica-gratuita',
      titulo: 'Tese Pronta — Justiça Gratuita (Art. 98 CPC + Documentação TJSP)',
      categoria: 'tese_bloco',
      subtipo: 'Justiça Gratuita',
      area: 'Cível',
      status_governanca: 'aprovado',
      versao: 'v1.1',
      resumo: 'Bloco pronto para fundamentar pedido de gratuidade da justiça e evitar indeferimento liminar no TJSP.',
      conteudo_texto: `DA ASSISTÊNCIA JUDICIÁRIA GRATUITA (ART. 98 E SS. DO CPC)

Nos termos do art. 5º, LXXIV, da Constituição Federal e dos arts. 98 e 99, § 3º, do Código de Processo Civil, presume-se verdadeira a alegação de insuficiência deduzida exclusivamente por pessoa natural.

Não obstante a presunção legal relativa, a parte requerente {{CLIENTE}} junta aos autos comprovação idônea de sua atual condição financeira — holerites/comprovantes de rendimentos dos últimos 3 meses, extratos bancários e declaração de hipossuficiência assinada — demonstrando que o recolhimento das custas processuais comprometeria diretamente o sustento próprio e de sua família.

Requer-se, portanto, o deferimento integral dos benefícios da gratuidade da justiça ou, subsidiariamente, o parcelamento das custas iniciais na forma do art. 98, § 6º, do CPC.`,
      tags: ['justica-gratuita', 'ajg', 'art-98-cpc', 'tjsp', 'emenda'],
      favorito: false,
      vezes_usado: 6,
      autor_nome: 'Dr. Márcio Augusto',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'starter-ged-checklist-eproc',
      titulo: 'Checklist de Governança — Protocolo & Indexação (TJSP eproc / PJe)',
      categoria: 'governanca',
      subtipo: 'Padrão de Indexação (TJSP / eproc)',
      area: 'Institucional',
      status_governanca: 'aprovado',
      versao: 'v1.0',
      resumo: 'Padrão obrigatório Torres & Silva antes de protocolar qualquer inicial, emenda ou recurso.',
      conteudo_texto: `CHECKLIST OBRIGATÓRIO DE PROTOCOLO — TORRES & SILVA ADVOGADOS

[ ] 1. Conferir endereçamento (Juízo/Vara corretos) e número CNJ completo.
[ ] 2. Conferir se ambos os sócios estão habilitados (Dr. Washington Torres — OAB/SP 432.030 e Dr. Márcio Silva — OAB/SP 385.787).
[ ] 3. Conferir se a procuração contém poderes específicos (transigir, receber, dar quitação, assinar declaração de hipossuficiência).
[ ] 4. Nomear cada PDF anexado de forma clara e indexada (ex.: "01 - Procuração", "02 - RG e CPF", "03 - Comprovante de Residência", "04 - Comprovantes AJG").
[ ] 5. Em caso de documentos bancários/IRPF (AJG), marcar nível de sigilo adequado no eproc/PJe.
[ ] 6. Em caso de preparo/custas (DARE/GRU), conferir código de receita, número do processo e anexar guia + comprovante de pagamento (não apenas agendamento).
[ ] 7. Após protocolar, salvar o recibo de protocolo e dar baixa no prazo na aba "Prazos & Audiências".`,
      tags: ['checklist', 'governanca', 'protocolo', 'eproc', 'pje', 'indexacao'],
      favorito: false,
      vezes_usado: 4,
      autor_nome: 'Torres & Silva Advogados',
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];
}
