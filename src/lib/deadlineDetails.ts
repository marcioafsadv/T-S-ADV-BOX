import { parseLocalDate } from '@/lib/businessDays';
import type { PrazoFatal } from '@/lib/types';

export interface WitnessItem {
  id: string;
  name: string;
  phone: string;
  status: 'pendente' | 'confirmada' | 'intimada_455';
}

export interface PrepChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export type FulfillmentAuditStatus =
  | 'pendente_conferencia'
  | 'auditado_ok'
  | 'reaberto_divergencia';

export interface DeadlineAuditEvent {
  id: string;
  action: 'concluido' | 'comprovante_anexado' | 'auditado_ok' | 'contestado_reaberto';
  actor: string;
  actorEmail?: string;
  at: string;
  detail?: string;
}

export interface DeadlineFulfillmentAudit {
  protocolNumber: string;
  receiptUrl: string;
  receiptStoragePath?: string;
  receiptFileName: string;
  receiptSizeKb: number;
  receiptSha256: string;
  completedBy: string;
  completedByEmail: string;
  completedAt: string;
  completionNotes: string;
  declaredWithoutReceipt?: boolean;
  auditStatus: FulfillmentAuditStatus;
  auditedBy: string;
  auditedByEmail: string;
  auditedAt: string;
  auditNotes: string;
  history: DeadlineAuditEvent[];
}

export interface ClientNotificationLogItem {
  id: string;
  channel: 'email' | 'whatsapp';
  recipient: string;
  subject?: string;
  sentAt: string;
  sentBy: string;
  category: 'movimentacao' | 'audiencia' | 'acordo' | 'aviso_geral';
}

export interface DeadlineDossier {
  modality: 'telepresencial' | 'presencial';
  meetingLink: string;
  meetingId: string;
  meetingPassword: string;
  locationAddress: string;
  strategy: string;
  settlementMin: string;
  settlementMax: string;
  witnesses: WitnessItem[];
  checklist: PrepChecklistItem[];
  intimationText: string;
  originNote: string;
  clientWhatsapp: string;
  clientEmail?: string;
  isSettlementPayment?: boolean;
  settlementSide?: 'reclamada' | 'reclamante';
  settlementFeeMode?: 'percentual' | 'valor_fixo';
  settlementFeePercent?: number;
  settlementFixedFeeAmount?: string;
  settlementFeeLabel?: string;
  settlementAmount?: string;
  settlementBeneficiary?: string;
  settlementInstallment?: string;
  settlementPaymentInfo?: string;
  settlementClientPix?: string;
  // Duplo comprovante para acordos de Reclamante / Cliente Credor (Depósito da Parte Contrária + Repasse ao Cliente)
  settlementDepositReceived?: boolean;
  settlementDepositReceivedAt?: string;
  settlementDepositReceiptUrl?: string;
  settlementDepositReceiptName?: string;
  settlementDepositDriveFileId?: string;
  settlementClientTransferred?: boolean;
  settlementClientTransferredAt?: string;
  settlementClientTransferReceiptUrl?: string;
  settlementClientTransferReceiptName?: string;
  settlementClientTransferDriveFileId?: string;
  settlementFeeLaunched?: boolean;
  notifications?: ClientNotificationLogItem[];
  fulfillment?: DeadlineFulfillmentAudit | null;
}

const DOSSIER_PREFIX = '__TS_DOSSIER_V1__:';

export function buildDefaultChecklist(tipo: 'PRAZO' | 'AUDIENCIA'): PrepChecklistItem[] {
  if (tipo === 'AUDIENCIA') {
    return [
      { id: 'c-1', label: 'Cliente avisado e link/endereço enviado no WhatsApp', done: false },
      { id: 'c-2', label: 'Testemunhas confirmadas / intimação art. 455 protocolada', done: false },
      { id: 'c-3', label: 'Defesa / documentos conferidos nos autos (48h antes)', done: false },
      { id: 'c-4', label: 'Cálculo atualizado e faixa de acordo definidos', done: false },
      { id: 'c-5', label: 'Link, câmera e microfone testados (10 min antes)', done: false },
    ];
  }
  return [
    { id: 'c-1', label: 'Intimação lida na íntegra e prazo conferido (CPC)', done: false },
    { id: 'c-2', label: 'Documentos/provas do cliente conferidos', done: false },
    { id: 'c-3', label: 'Peça redigida e revisada', done: false },
    { id: 'c-4', label: 'Guia de custas/preparo verificada (se aplicável)', done: false },
    { id: 'c-5', label: 'Protocolo conferido e comprovante salvo', done: false },
  ];
}

export function createEmptyDossier(tipo: 'PRAZO' | 'AUDIENCIA'): DeadlineDossier {
  return {
    modality: tipo === 'AUDIENCIA' ? 'telepresencial' : 'presencial',
    meetingLink: '',
    meetingId: '',
    meetingPassword: '',
    locationAddress: '',
    strategy: '',
    settlementMin: '',
    settlementMax: '',
    witnesses: [],
    checklist: buildDefaultChecklist(tipo),
    intimationText: '',
    originNote: '',
    clientWhatsapp: '',
    clientEmail: '',
    isSettlementPayment: false,
    settlementSide: undefined,
    settlementFeeMode: 'percentual',
    settlementFeePercent: 30,
    settlementFixedFeeAmount: '',
    settlementFeeLabel: '',
    settlementAmount: '',
    settlementBeneficiary: '',
    settlementInstallment: '',
    settlementPaymentInfo: '',
    settlementClientPix: '',
    settlementDepositReceived: false,
    settlementDepositReceivedAt: '',
    settlementDepositReceiptUrl: '',
    settlementDepositReceiptName: '',
    settlementDepositDriveFileId: '',
    settlementClientTransferred: false,
    settlementClientTransferredAt: '',
    settlementClientTransferReceiptUrl: '',
    settlementClientTransferReceiptName: '',
    settlementClientTransferDriveFileId: '',
    settlementFeeLaunched: false,
    notifications: [],
    fulfillment: null,
  };
}

export function parseDossier(
  observacoes: string | null | undefined,
  tipo: 'PRAZO' | 'AUDIENCIA' = 'PRAZO'
): DeadlineDossier {
  const base = createEmptyDossier(tipo);
  if (!observacoes || typeof observacoes !== 'string') return base;

  if (observacoes.startsWith(DOSSIER_PREFIX)) {
    try {
      const parsed = JSON.parse(observacoes.slice(DOSSIER_PREFIX.length)) as Partial<DeadlineDossier>;
      return {
        ...base,
        ...parsed,
        witnesses: Array.isArray(parsed.witnesses) ? parsed.witnesses : [],
        checklist:
          Array.isArray(parsed.checklist) && parsed.checklist.length > 0
            ? parsed.checklist
            : base.checklist,
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        fulfillment: parsed.fulfillment
          ? {
              protocolNumber: parsed.fulfillment.protocolNumber || '',
              receiptUrl: parsed.fulfillment.receiptUrl || '',
              receiptStoragePath: parsed.fulfillment.receiptStoragePath || '',
              receiptFileName: parsed.fulfillment.receiptFileName || '',
              receiptSizeKb: Number(parsed.fulfillment.receiptSizeKb || 0),
              receiptSha256: parsed.fulfillment.receiptSha256 || '',
              completedBy: parsed.fulfillment.completedBy || '',
              completedByEmail: parsed.fulfillment.completedByEmail || '',
              completedAt: parsed.fulfillment.completedAt || '',
              completionNotes: parsed.fulfillment.completionNotes || '',
              declaredWithoutReceipt: Boolean(parsed.fulfillment.declaredWithoutReceipt),
              auditStatus: parsed.fulfillment.auditStatus || 'pendente_conferencia',
              auditedBy: parsed.fulfillment.auditedBy || '',
              auditedByEmail: parsed.fulfillment.auditedByEmail || '',
              auditedAt: parsed.fulfillment.auditedAt || '',
              auditNotes: parsed.fulfillment.auditNotes || '',
              history: Array.isArray(parsed.fulfillment.history) ? parsed.fulfillment.history : [],
            }
          : null,
      };
    } catch {
      return { ...base, originNote: observacoes };
    }
  }

  return { ...base, originNote: observacoes };
}

export function serializeDossier(dossier: DeadlineDossier): string {
  return `${DOSSIER_PREFIX}${JSON.stringify(dossier)}`;
}

const LEGACY_PLACEHOLDERS = new Set([
  'finalizado',
  'finalizado simulado',
  'comprovante_anexado_dossie',
]);

export function resolveFulfillment(
  deadline: Pick<PrazoFatal, 'status' | 'observacoes' | 'protocolo_comprovante_url' | 'tipo'>
): DeadlineFulfillmentAudit | null {
  try {
    const dossier = parseDossier(deadline.observacoes, deadline.tipo || 'PRAZO');
    const rawLegacy =
      typeof deadline.protocolo_comprovante_url === 'string'
        ? deadline.protocolo_comprovante_url.trim()
        : '';
    const isLegacyUrl = /^(https?:\/\/|data:)/i.test(rawLegacy);
    const isLegacyProtocol =
      rawLegacy.length > 0 && !isLegacyUrl && !LEGACY_PLACEHOLDERS.has(rawLegacy.toLowerCase());

    if (dossier.fulfillment) {
      return {
        ...dossier.fulfillment,
        protocolNumber:
          dossier.fulfillment.protocolNumber || (isLegacyProtocol ? rawLegacy : ''),
        receiptUrl:
          dossier.fulfillment.receiptUrl || (isLegacyUrl ? rawLegacy : ''),
        receiptFileName:
          dossier.fulfillment.receiptFileName ||
          (dossier.fulfillment.receiptUrl || isLegacyUrl ? 'Comprovante de Protocolo' : ''),
      };
    }

    if (deadline.status !== 'CONCLUIDO' && !rawLegacy) {
      return null;
    }

    return {
      protocolNumber: isLegacyProtocol ? rawLegacy : '',
      receiptUrl: isLegacyUrl ? rawLegacy : '',
      receiptStoragePath: '',
      receiptFileName: isLegacyUrl ? 'Comprovante de Protocolo (registro anterior)' : '',
      receiptSizeKb: 0,
      receiptSha256: '',
      completedBy: 'Registro anterior à auditoria',
      completedByEmail: '',
      completedAt: '',
      completionNotes: '',
      declaredWithoutReceipt: !isLegacyUrl,
      auditStatus: 'pendente_conferencia',
      auditedBy: '',
      auditedByEmail: '',
      auditedAt: '',
      auditNotes: '',
      history: [],
    };
  } catch {
    return null;
  }
}

export async function computeFileSha256(file: File): Promise<string> {
  try {
    if (typeof window === 'undefined' || !window.crypto?.subtle) return '';
    const buffer = await file.arrayBuffer();
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Falha ao ler arquivo do comprovante.'));
    reader.readAsDataURL(file);
  });
}

export function openReceiptDocument(url: string, fileName = 'comprovante-protocolo.pdf'): void {
  if (!url) return;
  if (url.startsWith('data:')) {
    try {
      const [meta, base64] = url.split(',');
      const mimeMatch = meta.match(/data:([^;]+);base64/i);
      const mime = mimeMatch ? mimeMatch[1] : 'application/pdf';
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mime });
      const blobUrl = URL.createObjectURL(blob);
      const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
      if (!win) {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      return;
    } catch {
      // fallback abaixo
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function downloadReceiptDocument(url: string, fileName = 'comprovante-protocolo.pdf'): void {
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function formatAuditDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Data não registrada';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function buildClientHearingWhatsAppMessage(params: {
  clientName: string;
  processNumber: string;
  title: string;
  dateIso: string;
  time?: string | null;
  dossier: DeadlineDossier;
}): string {
  const firstName = (params.clientName || 'Cliente').split(' ')[0];
  const dateStr = parseLocalDate(params.dateIso).toLocaleDateString('pt-BR');
  const timeStr = params.time ? ` às ${params.time}` : '';

  const lines: string[] = [
    `Olá, ${firstName}! Tudo bem?`,
    `Aqui é do escritório *Torres & Silva Advogados*.`,
    ``,
    `Passando para confirmar e enviar os dados da sua audiência:`,
    `📌 *Processo:* ${params.processNumber}`,
    `📅 *Data:* ${dateStr}${timeStr}`,
    `⚖️ *Ato:* ${params.title}`,
  ];

  if (params.dossier.modality === 'telepresencial' && params.dossier.meetingLink) {
    lines.push(``);
    lines.push(`💻 *Modalidade:* Telepresencial (Videoconferência)`);
    lines.push(`🔗 *Link da sala:* ${params.dossier.meetingLink}`);
    if (params.dossier.meetingId) lines.push(`🆔 *ID da reunião:* ${params.dossier.meetingId}`);
    if (params.dossier.meetingPassword) lines.push(`🔑 *Senha de acesso:* ${params.dossier.meetingPassword}`);
    lines.push(``);
    lines.push(`*Orientações importantes:*`);
    lines.push(`• Acesse o link com 10 minutos de antecedência;`);
    lines.push(`• Esteja com documento oficial com foto (RG ou CNH) em mãos;`);
    lines.push(`• Escolha um ambiente silencioso, iluminado e com boa internet, câmera e microfone funcionando.`);
  } else if (params.dossier.locationAddress) {
    lines.push(``);
    lines.push(`📍 *Local:* ${params.dossier.locationAddress}`);
    lines.push(`• Chegue com 20 minutos de antecedência levando documento oficial com foto.`);
  }

  lines.push(``);
  lines.push(`Por favor, confirme o recebimento desta mensagem. Qualquer dúvida, estamos à disposição!`);
  return lines.join('\n');
}

export function buildGoogleCalendarUrl(params: {
  title: string;
  processNumber: string;
  dateIso: string;
  time?: string | null;
  dossier: DeadlineDossier;
}): string {
  const dt = parseLocalDate(params.dateIso);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');

  let datesParam = `${y}${m}${d}/${y}${m}${d}`;
  if (params.time && /^\d{2}:\d{2}/.test(params.time)) {
    const [hh, mm] = params.time.split(':').map(Number);
    const startH = String(hh).padStart(2, '0');
    const startM = String(mm).padStart(2, '0');
    const endH = String(Math.min(23, hh + 1)).padStart(2, '0');
    datesParam = `${y}${m}${d}T${startH}${startM}00/${y}${m}${d}T${endH}${startM}00`;
  }

  const detailsParts = [`Processo: ${params.processNumber}`];
  if (params.dossier.meetingLink) detailsParts.push(`Link da sala: ${params.dossier.meetingLink}`);
  if (params.dossier.meetingId) detailsParts.push(`ID: ${params.dossier.meetingId}`);
  if (params.dossier.meetingPassword) detailsParts.push(`Senha: ${params.dossier.meetingPassword}`);
  if (params.dossier.strategy) detailsParts.push(`\nEstratégia:\n${params.dossier.strategy}`);

  const qs = new URLSearchParams({
    action: 'TEMPLATE',
    text: `[T&S] ${params.title}`,
    dates: datesParam,
    details: detailsParts.join('\n'),
    location: params.dossier.meetingLink || params.dossier.locationAddress || '',
  });
  return `https://calendar.google.com/calendar/render?${qs.toString()}`;
}

export function buildClientAgreementMessage(params: {
  clientName: string;
  processNumber: string;
  dateBr: string;
  amountLabel?: string;
  beneficiary?: string;
  installmentLabel?: string;
  paymentInfo?: string;
}): string {
  const lines: string[] = [
    `Passando para lembrar sobre o vencimento do pagamento do acordo judicial referente ao processo nº ${params.processNumber || 'em andamento'}:`,
    '',
  ];
  if (params.dateBr) lines.push(`• Data de vencimento: ${params.dateBr}`);
  if (params.amountLabel) lines.push(`• Valor: ${params.amountLabel}`);
  if (params.beneficiary) lines.push(`• Beneficiário(a) / Favorecido(a): ${params.beneficiary}`);
  if (params.installmentLabel) lines.push(`• Parcela: ${params.installmentLabel}`);
  if (params.paymentInfo) lines.push(`• Dados para pagamento / Pix: ${params.paymentInfo}`);
  lines.push('');
  lines.push(
    'Assim que efetuar o pagamento, por favor nos encaminhe o comprovante (respondendo este e-mail ou pelo WhatsApp) para realizarmos a juntada imediata nos autos do processo e evitar qualquer multa por atraso.'
  );
  return lines.join('\n');
}

export function buildClientPublicationMessage(params: {
  processNumber: string;
  court?: string;
  publicationDateBr?: string;
  summaryText: string;
}): string {
  const cleanSummary = (params.summaryText || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 650);

  const lines: string[] = [
    `Informamos que houve uma nova movimentação/publicação no seu processo nº ${params.processNumber || 'em acompanhamento'}${params.court ? ` (${params.court})` : ''}${params.publicationDateBr ? `, disponibilizada em ${params.publicationDateBr}` : ''}.`,
    '',
    `Resumo da movimentação:`,
    cleanSummary || 'Nossa equipe jurídica já analisou a publicação e adotou as providências cabíveis.',
    '',
    'Nossa equipe já está acompanhando e tratando todas as providências necessárias. Caso tenha alguma dúvida, basta responder esta mensagem.',
  ];
  return lines.join('\n');
}

export function parseBrlAmount(raw?: string | null): number {
  if (!raw) return 0;
  const cleaned = String(raw)
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned) return 0;
  // Formato brasileiro: 2.500,00 -> 2500.00
  if (cleaned.includes(',')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function formatBrlAmount(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export interface SettlementSplitResult {
  gross: number;
  feeMode: 'percentual' | 'valor_fixo';
  feePercent: number;
  clientPercent: number;
  feeLabel: string;
  officeFee: number;
  clientNet: number;
  grossFormatted: string;
  officeFeeFormatted: string;
  clientNetFormatted: string;
}

export function computeSettlementSplit(
  amountRaw?: string | null,
  feePercentRaw?: number | null,
  opts?: {
    feeMode?: 'percentual' | 'valor_fixo';
    fixedFeeRaw?: string | null;
    feeLabel?: string | null;
  }
): SettlementSplitResult {
  const gross = Math.max(0, parseBrlAmount(amountRaw));
  const isFixed = opts?.feeMode === 'valor_fixo';

  if (isFixed) {
    const rawFixed = Math.max(0, parseBrlAmount(opts?.fixedFeeRaw));
    const officeFee = Math.round(Math.min(gross > 0 ? gross : rawFixed, rawFixed) * 100) / 100;
    const clientNet = Math.max(0, Math.round((gross - officeFee) * 100) / 100);
    const feePercent = gross > 0 ? Math.round((officeFee / gross) * 10000) / 100 : 0;
    const clientPercent = gross > 0 ? Math.max(0, Math.round((100 - feePercent) * 100) / 100) : 0;
    return {
      gross,
      feeMode: 'valor_fixo',
      feePercent,
      clientPercent,
      feeLabel: String(opts?.feeLabel || '').trim() || 'Honorários Fixos / Tabela OAB',
      officeFee,
      clientNet,
      grossFormatted: formatBrlAmount(gross),
      officeFeeFormatted: formatBrlAmount(officeFee),
      clientNetFormatted: formatBrlAmount(clientNet),
    };
  }

  const feePercent =
    typeof feePercentRaw === 'number' && Number.isFinite(feePercentRaw)
      ? Math.max(0, Math.min(100, feePercentRaw))
      : 30;
  const clientPercent = Math.max(0, Math.round((100 - feePercent) * 100) / 100);
  const officeFee = Math.round(gross * (feePercent / 100) * 100) / 100;
  const clientNet = Math.round((gross - officeFee) * 100) / 100;

  return {
    gross,
    feeMode: 'percentual',
    feePercent,
    clientPercent,
    feeLabel: String(opts?.feeLabel || '').trim() || `Honorários (${feePercent}%)`,
    officeFee,
    clientNet,
    grossFormatted: formatBrlAmount(gross),
    officeFeeFormatted: formatBrlAmount(officeFee),
    clientNetFormatted: formatBrlAmount(clientNet),
  };
}

/**
 * Identifica se o acordo é do lado Reclamante / Cliente Credor (parte contrária deposita na conta do escritório e repassamos ao cliente).
 * Também reconhece automaticamente acordos já cadastrados cuja conta de recebimento seja da Torres & Silva.
 */
export function isClaimantSettlement(dossier: DeadlineDossier): boolean {
  if (!dossier.isSettlementPayment) return false;
  if (dossier.settlementSide === 'reclamante') return true;
  if (dossier.settlementSide === 'reclamada') return false;
  const combined = `${dossier.settlementBeneficiary || ''} ${dossier.settlementPaymentInfo || ''}`;
  return (
    /torres\s*(?:&|e)\s*silva/i.test(combined) ||
    /55\.?698\.?582/i.test(combined) ||
    /262729597/i.test(combined) ||
    /conta\s+do\s+escrit[oó]rio/i.test(combined)
  );
}

export function buildClientTransferWhatsAppMessage(params: {
  clientName: string;
  processNumber: string;
  installmentLabel?: string;
  amountRaw?: string;
  feePercent?: number;
  feeMode?: 'percentual' | 'valor_fixo';
  fixedFeeRaw?: string;
  feeLabel?: string;
}): string {
  const firstName = (params.clientName || 'Cliente').split(' ')[0];
  const split = computeSettlementSplit(params.amountRaw, params.feePercent ?? 30, {
    feeMode: params.feeMode,
    fixedFeeRaw: params.fixedFeeRaw,
    feeLabel: params.feeLabel,
  });
  const parcelaPart = params.installmentLabel ? ` (*${params.installmentLabel}*)` : '';
  const feeDesc =
    split.feeMode === 'valor_fixo'
      ? split.feeLabel
      : `Honorários advocatícios (${split.feePercent}%)`;

  const lines: string[] = [
    `Olá, ${firstName}! Tudo bem?`,
    `Aqui é do escritório *Torres & Silva Advogados*.`,
    ``,
    `Confirmamos o recebimento do valor do acordo judicial${parcelaPart} — Processo nº ${params.processNumber}:`,
    ``,
    `• Valor recebido no acordo: *${split.grossFormatted}*`,
    `• ${feeDesc}: *${split.officeFeeFormatted}*`,
    `• *Valor líquido repassado a você: ${split.clientNetFormatted}*`,
    ``,
    `O repasse já foi realizado na sua conta/PIX. Os comprovantes também estão disponíveis na sua Área do Cliente para conferência e total transparência. Qualquer dúvida, estamos à disposição!`,
  ];
  return lines.join('\n');
}
