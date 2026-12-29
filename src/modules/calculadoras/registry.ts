import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import {
  Scale,
  Shield,
  Landmark,
  Briefcase,
  HeartHandshake,
  HeartPulse,
  Building2,
  ShoppingBag,
  Percent,
  type LucideIcon,
} from 'lucide-react';

export type CalculatorModuleId =
  | 'civel'
  | 'penal'
  | 'bancaria'
  | 'trabalhista'
  | 'familia_sucessoes'
  | 'previdenciaria'
  | 'condominial'
  | 'consumidor_juizados'
  | 'honorarios_repasse';

export type CalculatorModuleStatus = 'ativo' | 'em_breve';

export interface CalculatorModuleProps {
  embedded?: boolean;
  initialCalculoId?: string | null;
}

export interface CalculatorModuleDefinition {
  id: CalculatorModuleId;
  title: string;
  shortTitle: string;
  subtitle: string;
  badge: string;
  icon: LucideIcon;
  route: string;
  status: CalculatorModuleStatus;
  accentActive: string;
  accentBadge: string;
  capabilities: string[];
  component?: LazyExoticComponent<ComponentType<CalculatorModuleProps>>;
}

const LazyCalculadoraCivel = lazy(() =>
  import('@/components/advogado/CalculadoraAtualizacao').then((m) => ({
    default: m.default as ComponentType<CalculatorModuleProps>,
  }))
);

const LazyCalculadoraPenal = lazy(() =>
  import('@/components/advogado/CalculadoraPenal').then((m) => ({
    default: m.default as ComponentType<CalculatorModuleProps>,
  }))
);

const LazyCalculadoraBancaria = lazy(() =>
  import('@/components/advogado/CalculadoraBancaria').then((m) => ({
    default: m.default as ComponentType<CalculatorModuleProps>,
  }))
);

const LazyCalculadoraTrabalhista = lazy(() =>
  import('@/components/advogado/CalculadoraTrabalhista').then((m) => ({
    default: m.default as ComponentType<CalculatorModuleProps>,
  }))
);

export const CALCULATOR_REGISTRY: readonly CalculatorModuleDefinition[] = [
  {
    id: 'civel',
    title: 'Calculadora Cível',
    shortTitle: 'Cível',
    subtitle: 'Atualização BCB (IPCA-E/INPC/IGP-M/SELIC), juros, art. 523 CPC e repasse',
    badge: 'BCB / CPC',
    icon: Scale,
    route: '/dashboard/advogado/calculadora?area=civel',
    status: 'ativo',
    accentActive: 'border-[#b8975a] bg-[#b8975a]/10 ring-2 ring-[#b8975a]/60',
    accentBadge: 'bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]',
    capabilities: [
      'Séries oficiais do Banco Central (IPCA-E, INPC, IGP-M, SELIC)',
      'Juros de mora pro rata, multa e honorários do art. 523 do CPC',
      'Memória de cálculo mês a mês e prestação de contas ao cliente',
      'Leitura de sentença/acórdão cível por IA',
    ],
    component: LazyCalculadoraCivel,
  },
  {
    id: 'penal',
    title: 'Calculadora Penal',
    shortTitle: 'Penal',
    subtitle: 'Dosimetria trifásica (art. 68 CP), detração, remição e progressão LEP',
    badge: 'CP / LEP',
    icon: Shield,
    route: '/dashboard/advogado/calculadora?area=penal',
    status: 'ativo',
    accentActive: 'border-rose-500 bg-rose-500/10 ring-2 ring-rose-500/50',
    accentBadge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
    capabilities: [
      'Dosimetria trifásica (art. 59, agravantes/atenuantes, causas de aumento/diminuição)',
      'Execução penal: detração, remição por trabalho, estudo e leitura',
      'Fração de progressão de regime (art. 112 LEP) e livramento condicional',
      'Extração de sentença penal ou guia SEEU por IA',
    ],
    component: LazyCalculadoraPenal,
  },
  {
    id: 'bancaria',
    title: 'Calculadora Bancária',
    shortTitle: 'Bancária',
    subtitle: 'Veículos, imobiliário SAC/Price/Gauss e revisão de juros abusivos BACEN',
    badge: 'BACEN / CDC',
    icon: Landmark,
    route: '/dashboard/advogado/calculadora?area=bancaria',
    status: 'ativo',
    accentActive: 'border-sky-500 bg-sky-500/10 ring-2 ring-sky-500/50',
    accentBadge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    capabilities: [
      'Comparativo Taxa Contratada vs. Taxa Média Oficial BACEN',
      'Sistemas Price, SAC e Método de Gauss (juros simples)',
      'Expurgo de tarifas embutidas (TAC, seguro prestamista, avaliação)',
      'Leitura automática de CCB / contrato bancário por IA',
    ],
    component: LazyCalculadoraBancaria,
  },
  {
    id: 'trabalhista',
    title: 'Calculadora Trabalhista',
    shortTitle: 'Trabalhista',
    subtitle: 'Liquidação CLT em leques (A–E), reflexos, ADC 58/59 e impressão PJe-Calc',
    badge: 'CLT / PJe-Calc',
    icon: Briefcase,
    route: '/dashboard/advogado/calculadora?area=trabalhista',
    status: 'ativo',
    accentActive: 'border-emerald-500 bg-emerald-500/10 ring-2 ring-emerald-500/50',
    accentBadge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    capabilities: [
      'Motor determinístico em centavos com reconciliação matemática exata',
      '13º por ano civil, férias + 1/3, aviso prévio Lei 12.506, FGTS + 40% e multas 467/477',
      'Assistente de adicional noturno, horas extras e diferenças por competência',
      'Autofill auditável de sentença/acórdão (SHA-256) e relatório nível PJe-Calc',
    ],
    component: LazyCalculadoraTrabalhista,
  },
  {
    id: 'familia_sucessoes',
    title: 'Família & Sucessões',
    shortTitle: 'Família',
    subtitle: 'Pensão alimentícia, execução/cobrança, revisão, partilha e inventário/ITCMD',
    badge: 'CC / CPC',
    icon: HeartHandshake,
    route: '/dashboard/advogado/calculadora?area=familia_sucessoes',
    status: 'em_breve',
    accentActive: 'border-violet-500 bg-violet-500/10 ring-2 ring-violet-500/50',
    accentBadge: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
    capabilities: [
      'Pensão alimentícia: percentual de rendimentos, salário mínimo e reajuste anual',
      'Execução e cobrança de alimentos (rito prisão art. 528 e penhora art. 523)',
      'Revisão / exoneratória de alimentos com comparativo de capacidade',
      'Partilha de bens por regime (comunhão parcial, universal, separação)',
      'Inventário, monte-mor, meação, quinhões hereditários e ITCMD estadual',
    ],
  },
  {
    id: 'previdenciaria',
    title: 'Previdenciária',
    shortTitle: 'Previdenciária',
    subtitle: 'CNIS/tempo de contribuição, aposentadoria, incapacidade, LOAS/BPC e RMI',
    badge: 'INSS / EC 103',
    icon: HeartPulse,
    route: '/dashboard/advogado/calculadora?area=previdenciaria',
    status: 'em_breve',
    accentActive: 'border-teal-500 bg-teal-500/10 ring-2 ring-teal-500/50',
    accentBadge: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
    capabilities: [
      'Apuração de tempo de contribuição e carência a partir do CNIS',
      'Simulação de regras de transição da EC 103/2019 (pontos, pedágio 50%/100%, idade)',
      'Benefícios por incapacidade (auxílio-doença, aposentadoria por invalidez)',
      'Elegibilidade de LOAS / BPC (critério de renda per capita e miserabilidade)',
      'Estimativa de RMI, atrasados e valor da causa (JEF vs. Vara Federal)',
    ],
  },
  {
    id: 'condominial',
    title: 'Condominial',
    shortTitle: 'Condominial',
    subtitle: 'Rateio ordinário/extraordinário, multa/juros de inadimplência e correção',
    badge: 'CC Art. 1.336',
    icon: Building2,
    route: '/dashboard/advogado/calculadora?area=condominial',
    status: 'em_breve',
    accentActive: 'border-amber-500 bg-amber-500/10 ring-2 ring-amber-500/50',
    accentBadge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    capabilities: [
      'Rateio de despesas ordinárias e extraordinárias por fração ideal',
      'Cálculo de cotas condominiais em atraso (multa 2% art. 1.336 §1º + juros)',
      'Atualização monetária conforme convenção / ata de assembleia',
      'Planilha pronta para cobrança extrajudicial ou execução de título (art. 784, X CPC)',
    ],
  },
  {
    id: 'consumidor_juizados',
    title: 'Consumidor / Juizados',
    shortTitle: 'Consumidor',
    subtitle: 'Indenização, repetição de indébito em dobro (art. 42 CDC) e astreintes',
    badge: 'CDC / JEC',
    icon: ShoppingBag,
    route: '/dashboard/advogado/calculadora?area=consumidor_juizados',
    status: 'em_breve',
    accentActive: 'border-indigo-500 bg-indigo-500/10 ring-2 ring-indigo-500/50',
    accentBadge: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
    capabilities: [
      'Repetição de indébito simples ou em dobro (parágrafo único do art. 42 do CDC)',
      'Liquidação de danos materiais + danos morais com termo inicial separado',
      'Apuração de multa diária / astreintes por descumprimento de liminar/tutela',
      'Verificação automática do teto dos Juizados Especiais (20 / 40 / 60 salários mínimos)',
    ],
  },
  {
    id: 'honorarios_repasse',
    title: 'Honorários & Repasse',
    shortTitle: 'Honorários',
    subtitle: 'Tabela OAB/SP, contrato de êxito, sucumbência e repasse líquido ao cliente',
    badge: 'OAB/SP',
    icon: Percent,
    route: '/dashboard/advogado/calculadora?area=honorarios_repasse',
    status: 'em_breve',
    accentActive: 'border-yellow-600 bg-yellow-500/10 ring-2 ring-yellow-600/50',
    accentBadge: 'bg-yellow-500/15 text-yellow-800 dark:text-yellow-300',
    capabilities: [
      'Consulta e simulação com base na Tabela de Honorários da OAB/SP',
      'Contratos mistos (inicial + êxito), multa rescisória (ex.: 15%) e sucumbência',
      'Separação de alvará (MLE), custas reembolsáveis e retenções fiscais',
      'Demonstrativo de prestação de contas e repasse líquido pronto para envio ao cliente',
    ],
  },
] as const;

export function getCalculatorModule(
  id: CalculatorModuleId | null | undefined
): CalculatorModuleDefinition | null {
  if (!id) return null;
  return CALCULATOR_REGISTRY.find((m) => m.id === id) || null;
}

export function isValidCalculatorModuleId(raw: string | null | undefined): raw is CalculatorModuleId {
  if (!raw) return false;
  return CALCULATOR_REGISTRY.some((m) => m.id === raw);
}
