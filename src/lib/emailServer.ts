import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import type { EmailSmtpStoredConfig } from '@/lib/connectorsServer';

const OFFICE_LOGO_CID = 'ts-office-logo';
let cachedLogoBuffer: Buffer | null | undefined;

function getOfficeLogoBuffer(): Buffer | null {
  if (cachedLogoBuffer !== undefined) return cachedLogoBuffer;
  try {
    const logoPath = path.join(process.cwd(), 'public', 'logo-torres-silva.jpg');
    if (fs.existsSync(logoPath)) {
      cachedLogoBuffer = fs.readFileSync(logoPath);
      return cachedLogoBuffer;
    }
  } catch {
    // fallback sem imagem se indisponível
  }
  cachedLogoBuffer = null;
  return null;
}

export type ClientNotificationCategory =
  | 'movimentacao'
  | 'audiencia'
  | 'acordo'
  | 'aviso_geral';

export interface ClientEmailPayload {
  to: string;
  cc?: string;
  replyTo?: string;
  subject: string;
  category: ClientNotificationCategory;
  clientName: string;
  processNumber?: string;
  court?: string;
  eventDateBr?: string;
  eventTime?: string;
  meetingLink?: string;
  amountLabel?: string;
  beneficiary?: string;
  installmentLabel?: string;
  paymentInfo?: string;
  messageBody: string;
  officeName?: string;
  officePhone?: string;
  officeWebsite?: string;
  officeAddress?: string;
  senderSignature?: string;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function categoryMeta(category: ClientNotificationCategory): {
  badge: string;
  accent: string;
  heading: string;
} {
  switch (category) {
    case 'acordo':
      return {
        badge: 'PAGAMENTO DE ACORDO JUDICIAL',
        accent: '#059669',
        heading: 'Lembrete de Pagamento de Acordo',
      };
    case 'audiencia':
      return {
        badge: 'LEMBRETE DE AUDIÊNCIA',
        accent: '#4f46e5',
        heading: 'Confirmação de Audiência Agendada',
      };
    case 'movimentacao':
      return {
        badge: 'ATUALIZAÇÃO PROCESSUAL',
        accent: '#b8975a',
        heading: 'Nova Movimentação no Seu Processo',
      };
    default:
      return {
        badge: 'COMUNICADO DO ESCRITÓRIO',
        accent: '#b8975a',
        heading: 'Informativo Jurídico',
      };
  }
}

export function buildClientNotificationEmailHtml(payload: ClientEmailPayload): string {
  const meta = categoryMeta(payload.category);
  const officeName = payload.officeName || 'Torres & Silva Advogados Associados';
  const officePhone = payload.officePhone || '(11) 99559-6194';
  const officeWebsite = payload.officeWebsite || 'www.torresesilvaadvocacia.com.br';
  const officeAddress = payload.officeAddress || 'Rua Carlos Scalet, 58, Presidente Médici — Itu/SP';
  const signature = payload.senderSignature || 'Equipe Torres & Silva Advogados';

  const bodyHtml = escapeHtml(payload.messageBody).replace(/\r?\n/g, '<br/>');

  const detailRows: Array<[string, string]> = [];
  if (payload.processNumber) detailRows.push(['Processo nº', payload.processNumber]);
  if (payload.court) detailRows.push(['Vara / Órgão', payload.court]);
  if (payload.eventDateBr) {
    detailRows.push([
      payload.category === 'acordo' ? 'Data de Vencimento' : 'Data',
      payload.eventTime ? `${payload.eventDateBr} às ${payload.eventTime}` : payload.eventDateBr,
    ]);
  }
  if (payload.amountLabel) detailRows.push(['Valor', payload.amountLabel]);
  if (payload.beneficiary) detailRows.push(['Beneficiário / Favorecido', payload.beneficiary]);
  if (payload.installmentLabel) detailRows.push(['Parcela', payload.installmentLabel]);
  if (payload.paymentInfo) detailRows.push(['Dados p/ Pagamento / Pix', payload.paymentInfo]);

  const detailsBlock =
    detailRows.length > 0
      ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;border-collapse:separate;">
        ${detailRows
          .map(
            ([label, value], i) => `
          <tr style="background:${i % 2 === 0 ? '#f8fafc' : '#ffffff'};">
            <td style="padding:10px 14px;font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.4px;width:36%;border-bottom:1px solid #e2e8f0;">
              ${escapeHtml(label)}
            </td>
            <td style="padding:10px 14px;font-size:13px;font-weight:700;color:#0f172a;border-bottom:1px solid #e2e8f0;">
              ${escapeHtml(value)}
            </td>
          </tr>`
          )
          .join('')}
      </table>`
      : '';

  const meetingBlock = payload.meetingLink
    ? `
      <div style="margin:18px 0;text-align:center;">
        <a href="${escapeHtml(payload.meetingLink)}" target="_blank" rel="noopener noreferrer"
           style="display:inline-block;padding:12px 22px;background:#0f172a;color:#e2c690;text-decoration:none;font-weight:700;font-size:13px;border-radius:8px;border:1px solid #b8975a;">
          Acessar Sala da Audiência Online
        </a>
      </div>`
    : '';

  const receiptReminder =
    payload.category === 'acordo'
      ? `
      <div style="margin:18px 0;padding:12px 14px;background:#ecfdf5;border-left:4px solid #059669;border-radius:6px;font-size:13px;color:#065f46;line-height:1.5;">
        <strong>Importante:</strong> assim que realizar o pagamento, basta <strong>responder este e-mail</strong> ou nos enviar o comprovante pelo WhatsApp para protocolarmos imediatamente nos autos do processo.
      </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(payload.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#eef2f7;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="620" cellspacing="0" cellpadding="0" style="max-width:620px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dbe2ec;box-shadow:0 4px 16px rgba(15,23,42,0.08);">
          <!-- Cabeçalho Timbrado com Logo Oficial -->
          <tr>
            <td style="background:#0f172a;padding:20px 24px;border-bottom:3px solid #b8975a;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td width="64" valign="middle" style="padding-right:14px;">
                    <img
                      src="cid:${OFFICE_LOGO_CID}"
                      alt="Torres &amp; Silva"
                      width="56"
                      height="56"
                      style="display:block;width:56px;height:56px;object-fit:cover;border-radius:10px;border:1.5px solid #b8975a;"
                    />
                  </td>
                  <td valign="middle">
                    <div style="font-size:10px;font-weight:700;letter-spacing:1.4px;color:#e2c690;text-transform:uppercase;">
                      ${escapeHtml(meta.badge)}
                    </div>
                    <div style="font-family:Georgia,'Times New Roman',serif;font-size:20px;font-weight:700;color:#ffffff;margin-top:4px;line-height:1.2;">
                      ${escapeHtml(officeName)}
                    </div>
                    <div style="font-size:12px;color:#cbd5e1;margin-top:3px;">
                      ${escapeHtml(meta.heading)}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Corpo -->
          <tr>
            <td style="padding:26px;">
              <p style="margin:0 0 14px 0;font-size:14px;color:#0f172a;">
                Prezado(a) <strong>${escapeHtml(payload.clientName || 'Cliente')}</strong>,
              </p>

              <div style="font-size:14px;line-height:1.65;color:#334155;">
                ${bodyHtml}
              </div>

              ${detailsBlock}
              ${meetingBlock}
              ${receiptReminder}

              <p style="margin:22px 0 4px 0;font-size:13px;color:#475569;">
                Atenciosamente,
              </p>
              <p style="margin:0;font-size:14px;font-weight:700;color:#0f172a;">
                ${escapeHtml(signature)}
              </p>
            </td>
          </tr>

          <!-- Rodapé -->
          <tr>
            <td style="background:#f8fafc;padding:16px 26px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;line-height:1.5;">
              <strong style="color:#0f172a;">${escapeHtml(officeName)}</strong><br/>
              ${escapeHtml(officeAddress)}<br/>
              WhatsApp / Telefone: ${escapeHtml(officePhone)} · ${escapeHtml(officeWebsite)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendSmtpEmail(params: {
  smtp: EmailSmtpStoredConfig;
  to: string;
  cc?: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ messageId: string; fromEmail: string }> {
  const { smtp, to, cc, replyTo, subject, text, html } = params;
  const host = (smtp.host || '').trim();
  const port = Number(smtp.port || 465);
  const user = (smtp.user || '').trim();
  const pass = (smtp.password || '').trim();

  if (!host || !user || !pass) {
    throw new Error(
      'E-mail profissional (SMTP) ainda não está configurado. Acesse Configurações → Conectores e informe a senha da caixa de e-mail.'
    );
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: Boolean(smtp.secure),
    auth: {
      user,
      pass,
    },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });

  const fromEmail = (smtp.fromEmail || user).trim();
  const fromName = (smtp.fromName || 'Torres & Silva Advogados Associados').trim();
  const effectiveReplyTo = (replyTo || smtp.replyTo || fromEmail).trim();
  const logoBuffer = html.includes(`cid:${OFFICE_LOGO_CID}`) ? getOfficeLogoBuffer() : null;

  const info = await transporter.sendMail({
    from: `"${fromName.replace(/"/g, '')}" <${fromEmail}>`,
    to: to.trim(),
    ...(cc && cc.trim() ? { cc: cc.trim() } : {}),
    ...(effectiveReplyTo ? { replyTo: effectiveReplyTo } : {}),
    subject: subject.trim(),
    text,
    html,
    ...(logoBuffer
      ? {
          attachments: [
            {
              filename: 'logo-torres-silva.jpg',
              content: logoBuffer,
              contentType: 'image/jpeg',
              cid: OFFICE_LOGO_CID,
              contentDisposition: 'inline',
            },
          ],
        }
      : {}),
  });

  return {
    messageId: info.messageId || `smtp-${Date.now()}`,
    fromEmail,
  };
}
