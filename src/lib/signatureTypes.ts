import type { OfficeSettings } from '@/lib/types';

export type SignatureDocType =
  | 'contrato'
  | 'procuracao'
  | 'hipossuficiencia'
  | 'pdf_avulso'
  | 'termo';

export type SignerRole =
  | 'contratante'
  | 'outorgante'
  | 'declarante'
  | 'advogado'
  | 'testemunha'
  | 'parte';

export type EnvelopeStatus = 'aguardando' | 'parcial' | 'assinado' | 'cancelado';

export interface SignaturePlacement {
  page: number; // 1-based page number
  xPct: number; // 0..100 (center X percentage on page)
  yPct: number; // 0..100 (center Y percentage on page)
  widthPct: number; // 12..55 (width percentage relative to page)
}

export interface SignatureSigner {
  id: string;
  token: string;
  name: string;
  cpf_cnpj: string;
  email: string;
  whatsapp: string;
  role: SignerRole;
  require_selfie?: boolean;
  status: 'pendente' | 'assinado' | 'recusado';
  signed_at?: string;
  signed_at_br?: string;
  signature_mode?: 'draw' | 'type' | 'upload';
  signature_image?: string;
  signature_typed_name?: string;
  rubric_image?: string;
  rubric_on_other_pages?: boolean;
  signature_placement?: SignaturePlacement;
  selfie_image?: string;
  ip_address?: string;
  user_agent?: string;
  geolocation?: string;
  cpf_confirmed?: string;
  accepted_mp_terms?: boolean;
  signer_hash?: string;
}

export interface SignatureAuditEvent {
  id: string;
  event: 'created' | 'link_opened' | 'signed' | 'completed' | 'cancelled';
  at: string;
  at_br: string;
  actor: string;
  ip?: string;
  details: string;
}

export interface SignatureEnvelope {
  id: string;
  verification_code: string;
  title: string;
  doc_type: SignatureDocType;
  document_text?: string | null;
  pdf_data_url?: string | null;
  pdf_filename?: string | null;
  document_hash: string;
  final_hash?: string | null;
  status: EnvelopeStatus;
  office_snapshot: Partial<OfficeSettings>;
  signers: SignatureSigner[];
  audit_trail: SignatureAuditEvent[];
  client_name?: string | null;
  client_folder_id?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
}

export interface PublicSignerSummary {
  id: string;
  name: string;
  role: SignerRole;
  status: 'pendente' | 'assinado' | 'recusado';
  masked_cpf: string;
  signed_at_br?: string;
  signature_image?: string;
  rubric_image?: string;
  rubric_on_other_pages?: boolean;
  signature_placement?: SignaturePlacement;
  signer_hash?: string;
  ip_address?: string;
}

export interface PublicSigningPayload {
  envelope: {
    id: string;
    verification_code: string;
    title: string;
    doc_type: SignatureDocType;
    document_text?: string | null;
    pdf_data_url?: string | null;
    pdf_filename?: string | null;
    document_hash: string;
    final_hash?: string | null;
    status: EnvelopeStatus;
    office_snapshot: Partial<OfficeSettings>;
    created_at: string;
    completed_at?: string | null;
    audit_trail: SignatureAuditEvent[];
  };
  currentSigner: Omit<SignatureSigner, 'token'>;
  allSigners: PublicSignerSummary[];
}

export const DOC_TYPE_LABELS: Record<SignatureDocType, string> = {
  contrato: 'Contrato de Honorários',
  procuracao: 'Procuração Ad Judicia',
  hipossuficiencia: 'Declaração de Hipossuficiência',
  pdf_avulso: 'Documento PDF',
  termo: 'Termo / Acordo Jurídico',
};

export const SIGNER_ROLE_LABELS: Record<SignerRole, string> = {
  contratante: 'Contratante',
  outorgante: 'Outorgante',
  declarante: 'Declarante',
  advogado: 'Advogado / Escritório',
  testemunha: 'Testemunha',
  parte: 'Signatário',
};

export function maskCpfCnpj(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11) {
    return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
  }
  if (digits.length === 14) {
    return `${digits.slice(0, 2)}.***.***/${digits.slice(8, 12)}-**`;
  }
  if (!digits) return 'Não informado';
  return `${digits.slice(0, 2)}***${digits.slice(-2)}`;
}

export function buildSignerWhatsAppMessage(params: {
  signerName: string;
  officeName: string;
  documentTitle: string;
  signUrl: string;
  verificationCode: string;
}): string {
  const firstName = (params.signerName || 'Cliente').trim().split(' ')[0];
  return (
    `Olá, ${firstName}! Tudo bem?\n\n` +
    `O escritório *${params.officeName}* enviou o documento *${params.documentTitle}* para sua assinatura eletrônica.\n\n` +
    `Você pode ler e assinar direto pelo celular em menos de 1 minuto (com validade jurídica pela MP 2.200-2/2001), sem precisar baixar nenhum aplicativo:\n\n` +
    `👉 ${params.signUrl}\n\n` +
    `Código de autenticidade: ${params.verificationCode}`
  );
}

export function getQrCodeImageUrl(verifyUrl: string): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=160x160&margin=6&data=${encodeURIComponent(verifyUrl)}`;
}

export function compressSelfieImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler foto da câmera.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagem inválido.'));
      img.onload = () => {
        const size = 320;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Processa imagem de assinatura ou rubrica enviada pelo usuário:
 * - Redimensiona mantendo proporção (máx. 640x240)
 * - Se `removeWhiteBg` for true, remove automaticamente o fundo branco/claro para ficar transparente sobre a linha do contrato!
 * - Recorta bordas vazias ao redor do traço.
 */
export function processUploadedSignatureImage(
  file: File,
  removeWhiteBg = true
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem da assinatura.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo inválido. Use PNG, JPG ou WEBP.'));
      img.onload = () => {
        const maxW = 680;
        const maxH = 260;
        const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);

        if (removeWhiteBg) {
          const imgData = ctx.getImageData(0, 0, w, h);
          const d = imgData.data;
          let minX = w;
          let minY = h;
          let maxX = 0;
          let maxY = 0;

          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              const r = d[i];
              const g = d[i + 1];
              const b = d[i + 2];
              const a = d[i + 3];
              if (a < 20) continue;

              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              if (lum > 232) {
                d[i + 3] = 0;
              } else if (lum > 195) {
                // Suaviza anti-aliasing da borda da tinta
                const factor = (232 - lum) / (232 - 195);
                d[i + 3] = Math.round(a * factor);
              }

              if (d[i + 3] > 24) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
          ctx.putImageData(imgData, 0, 0);

          // Recorta margens transparentes extras para facilitar posicionamento preciso
          if (maxX > minX && maxY > minY) {
            const pad = 8;
            const cx = Math.max(0, minX - pad);
            const cy = Math.max(0, minY - pad);
            const cw = Math.min(w - cx, maxX - minX + pad * 2);
            const ch = Math.min(h - cy, maxY - minY + pad * 2);
            const trimCanvas = document.createElement('canvas');
            trimCanvas.width = cw;
            trimCanvas.height = ch;
            const tctx = trimCanvas.getContext('2d');
            if (tctx) {
              tctx.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);
              resolve(trimCanvas.toDataURL('image/png'));
              return;
            }
          }
        }

        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Divide um texto jurídico em páginas A4 equilibradas para exibição, rubrica por página e posicionamento exato da assinatura.
 */
export function splitDocumentTextIntoPages(text: string, maxCharsPerPage = 2250): string[] {
  const clean = (text || '').trim();
  if (!clean) return [];

  const rawBlocks = clean.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  // Agrupa blocos de linha de assinatura consecutivos ("_____\nNOME\n(Papel)") para não quebrarem entre páginas
  const blocks: string[] = [];
  let idx = 0;
  while (idx < rawBlocks.length) {
    const curr = rawBlocks[idx];
    if (curr.startsWith('____')) {
      const sigGroup = [curr];
      while (idx + 1 < rawBlocks.length) {
        sigGroup.push(rawBlocks[idx + 1]);
        idx += 1;
      }
      blocks.push(sigGroup.join('\n\n'));
      break;
    }
    blocks.push(curr);
    idx += 1;
  }

  const pages: string[] = [];
  let current: string[] = [];
  let currentLen = 0;

  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    const isHeading =
      blk.length < 95 &&
      /^(CL[ÁA]USULA|PODERES|CONTRATO|PROCURA[ÇC][ÃA]O|DECLARA[ÇC][ÃA]O)/i.test(blk);
    const nextLen = blocks[i + 1]?.length || 0;
    const estCost = blk.length + 70; // inclui altura de espaçamento entre parágrafos

    if (
      current.length > 0 &&
      (currentLen + estCost > maxCharsPerPage ||
        (isHeading && currentLen + estCost + Math.min(nextLen, 420) > maxCharsPerPage))
    ) {
      pages.push(current.join('\n\n'));
      current = [blk];
      currentLen = estCost;
    } else {
      current.push(blk);
      currentLen += estCost;
    }
  }

  if (current.length > 0) {
    pages.push(current.join('\n\n'));
  }

  return pages.length > 0 ? pages : [clean];
}
