export type CalculatorAiArea = 'civel' | 'penal' | 'bancaria' | 'trabalhista';

export interface CivelExtractedData {
  label?: string;
  principal?: number;
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  indexMode?: 'manual' | 'IPCA-E' | 'INPC' | 'IGP-M' | 'SELIC';
  interestRatePct?: number;
  interestStartDate?: string; // YYYY-MM-DD
  applyArt523Fine?: boolean;
  applyArt523Fees?: boolean;
  resumoIA?: string;
}

export interface PenalExtractedData {
  caseLabel?: string;
  subMode?: 'dosimetria' | 'execucao';
  minYears?: number;
  minMonths?: number;
  maxYears?: number;
  maxMonths?: number;
  unfavorableIds?: string[];
  aggravatingCount?: number;
  mitigatingCount?: number;
  isRecidivist?: boolean;
  increaseFrac?: '0' | '1/6' | '1/4' | '1/3' | '1/2' | '2/3';
  decreaseFrac?: '0' | '1/6' | '1/4' | '1/3' | '1/2' | '2/3';
  execYears?: number;
  execMonths?: number;
  execDays?: number;
  startDate?: string; // YYYY-MM-DD
  detractionDays?: number;
  workDays?: number;
  studyHours?: number;
  booksRead?: number;
  progressionId?: '16' | '20' | '25' | '30' | '40' | '50' | '60' | '70';
  paroleId?: '1/3' | '1/2' | '2/3' | 'vedado';
  resumoIA?: string;
}

export interface BancariaExtractedData {
  caseLabel?: string;
  modality?:
    | 'BACEN_VEICULOS'
    | 'BACEN_IMOBILIARIO'
    | 'BACEN_PESSOAL'
    | 'BACEN_CONSIGNADO_INSS'
    | 'BACEN_CARTAO_ROTATIVO'
    | 'BACEN_CHEQUE_ESPECIAL'
    | 'BACEN_CAPITAL_GIRO_PJ';
  contractSystem?: 'price' | 'sac';
  principal?: number;
  abusiveFees?: number;
  months?: number;
  paidInstallments?: number;
  contractRate?: number; // % a.m.
  contractDate?: string; // YYYY-MM-DD
  resumoIA?: string;
}

export interface TrabalhistaExtractedData {
  caseLabel?: string;
  terminationType?:
    | 'sem_justa_causa'
    | 'rescisao_indireta'
    | 'acordo_484a'
    | 'pedido_demissao'
    | 'justa_causa';
  salary?: number;
  admissionDate?: string; // YYYY-MM-DD
  dismissalDate?: string; // YYYY-MM-DD
  noticeIndemnified?: boolean;
  expiredVacations?: number;
  claimMonths?: number;
  divisor?: number;
  he50Monthly?: number;
  he100Monthly?: number;
  nightHoursMonthly?: number;
  hazardMode?: 'none' | 'insal_10' | 'insal_20' | 'insal_40' | 'peric_30';
  applyArt477?: boolean;
  applyArt467?: boolean;
  moralDamages?: number;
  sucumbenciaPct?: number;
  resumoIA?: string;
}

export type CalculatorExtractedPayload =
  | CivelExtractedData
  | PenalExtractedData
  | BancariaExtractedData
  | TrabalhistaExtractedData;

export interface CalculatorAiResponse {
  success: boolean;
  engine: 'gemini' | 'local';
  model?: string;
  area: CalculatorAiArea;
  data?: CalculatorExtractedPayload;
  fieldsFilled?: number;
  warning?: string;
  needsApiKey?: boolean;
  error?: string;
}
