export interface PrazoFatal {
  id: string;
  processo_numero: string;
  titulo: string;
  data_fatal: string;
  prioridade: 'ALTA' | 'MEDIA' | 'BAIXA';
  status: 'PENDENTE' | 'CONCLUIDO' | 'CANCELADO';
  responsavel_id: string | null;
  protocolo_comprovante_url: string | null;
  tipo?: 'PRAZO' | 'AUDIENCIA';
  horario?: string | null;
  cliente_nome?: string | null;
  observacoes?: string | null;
  created_at?: string;
}

export interface DocumentoRecebido {
  id: string;
  cliente_nome: string;
  documento_tipo: string;
  arquivo_url: string;
  tamanho_kb: number;
  status_validacao: 'PENDENTE' | 'VALIDADO' | 'REJEITADO';
  processo_vinculado_id: string | null;
  created_at?: string;
}

export interface LawyerOption {
  id: string;
  full_name: string;
}

export interface ProcessoAtivo {
  id: string;
  process_number: string;
  court: string;
  comarca: string;
  lawsuit_class: string;
  status: 'Ativo' | 'Suspenso' | 'Arquivado';
  client_id: string;
  client_name?: string;
  value_of_cause?: string | null;
  distribution_date?: string | null;
  active_parties?: string | null;
  passive_parties?: string | null;
  parent_lawsuit_id?: string | null;
  incident_type?: string | null;
  is_secret?: boolean;
  display_status?: 'Ativo' | 'Suspenso' | 'Extinto' | 'Arquivado' | null;
  incident_notes?: string | null;
}

export interface ClienteCadastrado {
  id: string;
  client_name: string;
  client_email: string;
  client_phone: string;
  cpf_cnpj: string;
  address?: string | null;
  client_type: 'individual' | 'corporate';
  lgpd_consent: boolean;
  created_at: string;
}

export type CrmStage =
  | 'novo_lead'
  | 'em_conversa'
  | 'documentos'
  | 'contrato_enviado'
  | 'fechado'
  | 'perdido';

export interface CrmLead {
  id: string;
  nome: string;
  whatsapp: string;
  email: string;
  cpf_cnpj: string;
  area: string;
  origem: string;
  stage: CrmStage;
  valor_estimado: number;
  proxima_acao: string;
  proxima_acao_data: string; // YYYY-MM-DD ou ''
  parte_contraria: string;
  observacoes: string;
  stage_changed_at: string;
  converted_client_id?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface OfficePartner {
  id: string;
  name: string;
  oab: string;
  role?: string;
}

export interface OfficeSettings {
  id?: string;
  office_name: string;
  oab_society_number?: string;
  cnpj: string;
  email: string;
  phone: string;
  website?: string;
  instagram?: string;
  lawyer_name: string;
  oab_number: string;
  partners_representation?: string;
  partners?: OfficePartner[];
  address: string;
  city_uf: string;
  petition_city_uf?: string;
  pix_key?: string;
  bank_name?: string;
  bank_agency?: string;
  bank_account?: string;
  // Identidade Visual & Papel Timbrado (URLs públicas ou Data URL / Storage)
  logo_url?: string;
  header_image_url?: string;
  watermark_image_url?: string;
  footer_image_url?: string;
  // Padrões jurídicos
  default_fee_model?: 'exito' | 'fixo' | 'misto';
  default_fee_percent?: string;
  default_oab_table_ref?: string;
  default_consider_recesso?: boolean;
}

export interface DocumentFormPayload {
  // Cliente (PF ou PJ)
  clientType?: 'individual' | 'corporate';
  clientName: string;
  nationality: string;
  maritalStatus: string;
  profession: string;
  cpfCnpj: string;
  rg: string;
  clientEmail: string;
  clientPhone: string;
  clientAddress: string;
  // Campos específicos de Pessoa Jurídica
  companyType?: string;
  legalRepName?: string;
  legalRepRole?: string;
  legalRepNationality?: string;
  legalRepMaritalStatus?: string;
  legalRepCpf?: string;
  legalRepRg?: string;
  legalRepAddress?: string;
  stateRegistration?: string;
  // Modalidade do Contrato PJ (Ação Pontual vs Assessoria Empresarial Planos T&S)
  contractSubtype?: 'acao_pontual' | 'assessoria_empresarial';
  advisoryPlanId?: 'classic' | 'bronze' | 'silver' | 'gold' | 'platinum' | 'prime';
  advisoryTermMonths?: number;
  advisoryStartDate?: string; // YYYY-MM-DD
  advisoryDueDay?: number;
  advisoryExtraHourOverride?: string;
  // Escritório
  office: OfficeSettings;
  // Caso e Honorários
  area: string;
  opposingParty: string;
  caseDescription: string;
  feeModel: 'exito' | 'fixo' | 'misto';
  feeTotalValue?: string;
  feePercent: string;
  feeFixedValue: string;
  feeSuccessValue?: string;
  feeSuccessRubric?: string;
  feeInstallments: string;
  oabTableRef?: string;
  limitSuccessToAward?: boolean;
  forum: string;
  documentDate: string; // YYYY-MM-DD
  specialPowers: {
    acordo: boolean;
    receberQuitar: boolean;
    desistirRenunciar: boolean;
    substabelecer: boolean;
    justicaGratuita: boolean;
    orgaosPublicosInss: boolean;
  };
}

export interface GeneratedDocumentRecord {
  id: string;
  doc_type: 'contrato' | 'procuracao' | 'hipossuficiencia';
  client_name: string;
  client_cpf_cnpj?: string | null;
  area?: string | null;
  parte_contraria?: string | null;
  payload: DocumentFormPayload;
  rendered_text: string;
  created_at: string;
}

// ====================================================================
// FASE 2: HONORÁRIOS, PASTA DO CLIENTE, ATA DE CONSULTA, CALCULADORA
// ====================================================================

export type FinancialEntryType =
  | 'entrada'
  | 'parcela'
  | 'exito'
  | 'alvara'
  | 'despesa'
  | 'adiantamento'
  | 'desconto_cartao';

export interface FinancialEntry {
  id: string;
  client_name: string;
  client_whatsapp: string;
  process_number: string;
  description: string;
  entry_type: FinancialEntryType;
  amount: number;
  due_date: string; // YYYY-MM-DD
  paid_at?: string | null;
  status: 'pendente' | 'pago';
  installment_label?: string;
  notes?: string;
  created_at: string;
}

export interface FolderChecklistItem {
  id: string;
  label: string;
  required: boolean;
  checked: boolean;
}

export type PreLawsuitDocSlot =
  | 'ata_sentenca'
  | 'contrato_honorarios'
  | 'procuracao'
  | 'peticao_inicial_origem'
  | 'conversas_whatsapp'
  | 'notificacao_cobranca'
  | 'calculo_planilha'
  | 'peticao_gerada'
  | 'outros';

export interface PreLawsuitAttachment {
  id: string;
  slot: PreLawsuitDocSlot;
  originalName: string;
  standardName: string;
  sizeKb: number;
  uploadedAt: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderUrl?: string;
  storageProvider?: 'google_drive' | 'local';
}

export interface PreLawsuitCaseData {
  opposingPartyName: string;
  opposingPartyCpfCnpj?: string | null;
  opposingPartyQualification?: string | null;
  actionType: string;
  originProcessNumber?: string | null;
  estimatedValue?: string | null;
  finePercent?: string | null;
  emailNotes?: string | null;
  status: 'A_DISTRIBUIR' | 'PRONTO_PROTOCOLO' | 'DISTRIBUIDO';
  distributedLawsuitId?: string | null;
  distributedProcessNumber?: string | null;
  distributedAt?: string | null;
  generatorCompletedAt?: string | null;
  driveFolderUrl?: string | null;
  sourceEmailMessageIds?: string[];
  attachments: PreLawsuitAttachment[];
}

export interface FolderFileItem {
  id: string;
  originalName: string;
  standardName: string;
  sizeKb: number;
  checklistItemId: string | null;
  uploadedAt: string;
  kind?:
    | 'document'
    | 'clt_calculation'
    | 'contract_advisory'
    | 'contract_deadline'
    | 'pre_lawsuit_case'
    | 'nfse_invoice';
  calculationSnapshot?: Record<string, unknown>;
  nfseSnapshot?: Record<string, unknown>;
  clientVisible?: boolean;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderUrl?: string;
  storageProvider?: 'google_drive' | 'local';
  lawsuitId?: string | null;
  lawsuitNumber?: string | null;
  docTag?: string | null;
  contractDueDate?: string | null;
  contractStatus?: 'PENDENTE' | 'CONCLUIDO' | 'VIGENTE' | 'ENCERRADO' | null;
  contractNotes?: string | null;
  preLawsuitData?: PreLawsuitCaseData;
}

export interface ClientFolder {
  id: string;
  client_name: string;
  client_whatsapp: string;
  case_type: string;
  checklist: FolderChecklistItem[];
  files: FolderFileItem[];
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface ConsultationQuestionItem {
  id: string;
  question: string;
  checked: boolean;
  answer: string;
}

export interface ConsultationMinute {
  id: string;
  client_name: string;
  client_cpf: string;
  client_whatsapp: string;
  client_email: string;
  opposing_party: string;
  area: string;
  consent_granted: boolean;
  client_report: string;
  questions: ConsultationQuestionItem[];
  requested_docs: string;
  next_steps: string;
  consultation_date: string;
  created_at?: string;
}

export interface CalculationParams {
  label: string;
  principal: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  indexMode: 'manual' | 'IPCA' | 'IPCA-E' | 'INPC' | 'IGP-M' | 'SELIC';
  monthlyRatePct: number;
  interestRatePct: number;
  interestStartDate: string; // YYYY-MM-DD
  applyArt523Fine: boolean;
  applyArt523Fees: boolean;
  contractFeePct: number;
}

export interface CalculationRecord {
  id: string;
  label: string;
  principal_amount: number;
  total_due: number;
  client_net: number;
  params: CalculationParams;
  created_at: string;
}

// ====================================================================
// FASE 3: MARKETING JURÍDICO (TRÁFEGO PAGO + EDITOR DE REELS)
// ====================================================================

export interface AdCampaign {
  id: string;
  name: string;
  platform: string;
  period_label: string;
  amount_spent: number;
  impressions: number;
  clicks: number;
  leads: number;
  contracts: number;
  created_at: string;
}

export interface AdTrafficSettings {
  greenMaxCpl: number;
  yellowMaxCpl: number;
  avgContractFee: number;
}

export interface ReelSubtitleBlock {
  id: string;
  start: number; // segundos
  end: number;   // segundos
  text: string;
}
