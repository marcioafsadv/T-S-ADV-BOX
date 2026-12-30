import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  readConnectorsVault,
} from '@/lib/connectorsServer';
import {
  buildClientNotificationEmailHtml,
  sendSmtpEmail,
  type ClientNotificationCategory,
} from '@/lib/emailServer';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      to?: string;
      cc?: string;
      copySender?: boolean;
      subject?: string;
      category?: ClientNotificationCategory;
      clientName?: string;
      processNumber?: string;
      court?: string;
      eventDateBr?: string;
      eventTime?: string;
      meetingLink?: string;
      amountLabel?: string;
      beneficiary?: string;
      installmentLabel?: string;
      paymentInfo?: string;
      messageBody?: string;
    };

    const to = String(body.to || '').trim();
    const subject = String(body.subject || '').trim();
    const messageBody = String(body.messageBody || '').trim();

    if (!to || !to.includes('@')) {
      return NextResponse.json(
        { success: false, error: 'Informe um endereço de e-mail válido do cliente.' },
        { status: 400 }
      );
    }
    if (!subject || !messageBody) {
      return NextResponse.json(
        { success: false, error: 'Preencha o assunto e o texto do comunicado antes de enviar.' },
        { status: 400 }
      );
    }

    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    const smtp = vault.emailSmtp;

    if (!smtp.host?.trim() || !smtp.user?.trim() || !smtp.password?.trim()) {
      return NextResponse.json(
        {
          success: false,
          needsSmtpSetup: true,
          error:
            'O servidor de E-mail Profissional (UOL Host / SMTP) ainda não foi configurado. Vá em Configurações → Conectores e informe a senha do e-mail do escritório.',
        },
        { status: 503 }
      );
    }

    const category: ClientNotificationCategory =
      body.category === 'movimentacao' ||
      body.category === 'audiencia' ||
      body.category === 'acordo'
        ? body.category
        : 'aviso_geral';

    const html = buildClientNotificationEmailHtml({
      to,
      subject,
      category,
      clientName: body.clientName || 'Cliente',
      processNumber: body.processNumber,
      court: body.court,
      eventDateBr: body.eventDateBr,
      eventTime: body.eventTime,
      meetingLink: body.meetingLink,
      amountLabel: body.amountLabel,
      beneficiary: body.beneficiary,
      installmentLabel: body.installmentLabel,
      paymentInfo: body.paymentInfo,
      messageBody,
      officeName: smtp.fromName || 'Torres & Silva Advogados Associados',
      senderSignature: vault.whatsapp.signature || 'Equipe Torres & Silva Advogados',
    });

    const ccFinal = [
      body.cc?.trim() || '',
      body.copySender && auth.userEmail ? auth.userEmail : '',
    ]
      .filter(Boolean)
      .join(', ');

    const sent = await sendSmtpEmail({
      smtp,
      to,
      cc: ccFinal || undefined,
      subject,
      text: `${messageBody}\n\n--\n${vault.whatsapp.signature || 'Equipe Torres & Silva Advogados'}`,
      html,
    });

    return NextResponse.json({
      success: true,
      messageId: sent.messageId,
      fromEmail: sent.fromEmail,
      sentAt: new Date().toISOString(),
      sentBy: auth.userName || auth.userEmail,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Falha ao enviar e-mail ao cliente.';
    return NextResponse.json({ success: false, error: msg }, { status: 502 });
  }
}
