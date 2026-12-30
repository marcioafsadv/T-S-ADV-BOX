import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  readConnectorsVault,
  writeConnectorsVault,
} from '@/lib/connectorsServer';
import { buildClientNotificationEmailHtml, sendSmtpEmail } from '@/lib/emailServer';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      toEmail?: string;
      override?: {
        host?: string;
        port?: number;
        secure?: boolean;
        user?: string;
        password?: string;
        fromName?: string;
        fromEmail?: string;
        replyTo?: string;
      };
    };

    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    const smtp = {
      ...vault.emailSmtp,
      ...(body.override?.host?.trim() ? { host: body.override.host.trim() } : {}),
      ...(typeof body.override?.port === 'number' ? { port: body.override.port } : {}),
      ...(typeof body.override?.secure === 'boolean' ? { secure: body.override.secure } : {}),
      ...(body.override?.user?.trim() ? { user: body.override.user.trim() } : {}),
      ...(body.override?.password?.trim() ? { password: body.override.password.trim() } : {}),
      ...(body.override?.fromName?.trim() ? { fromName: body.override.fromName.trim() } : {}),
      ...(body.override?.fromEmail?.trim() ? { fromEmail: body.override.fromEmail.trim() } : {}),
      ...(typeof body.override?.replyTo === 'string' ? { replyTo: body.override.replyTo.trim() } : {}),
    };

    const targetEmail = (body.toEmail || auth.userEmail || smtp.user || '').trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      return NextResponse.json(
        { success: false, error: 'Informe um e-mail de destino válido para o teste.' },
        { status: 400 }
      );
    }

    const subject = 'Teste de Conexão SMTP — TS ADV BOX (Torres & Silva)';
    const messageBody =
      `Conexão SMTP validada com sucesso!\n\n` +
      `Servidor: ${smtp.host}:${smtp.port} (${smtp.secure ? 'SSL/TLS' : 'STARTTLS'})\n` +
      `Remetente: ${smtp.fromEmail || smtp.user}\n\n` +
      `A partir de agora, o sistema já está apto a enviar avisos timbrados de movimentações, audiências e pagamentos de acordo diretamente aos clientes do escritório.`;

    const html = buildClientNotificationEmailHtml({
      to: targetEmail,
      subject,
      category: 'aviso_geral',
      clientName: auth.userName || 'Equipe Torres & Silva',
      messageBody,
      officeName: smtp.fromName || 'Torres & Silva Advogados Associados',
      senderSignature: vault.whatsapp.signature || 'Equipe Torres & Silva Advogados',
    });

    try {
      const sent = await sendSmtpEmail({
        smtp,
        to: targetEmail,
        subject,
        text: messageBody,
        html,
      });

      const updatedVault = {
        ...vault,
        emailSmtp: {
          ...vault.emailSmtp,
          lastTestedAt: new Date().toISOString(),
          lastTestOk: true,
          lastTestError: undefined,
        },
      };
      await writeConnectorsVault(auth.adminClient, auth.serviceKey, updatedVault);

      return NextResponse.json({
        success: true,
        message: `E-mail de teste enviado para ${targetEmail} via ${smtp.host}! Verifique sua caixa de entrada / Outlook.`,
        messageId: sent.messageId,
        fromEmail: sent.fromEmail,
      });
    } catch (smtpErr: unknown) {
      const errMsg =
        smtpErr instanceof Error ? smtpErr.message : 'Falha na autenticação ou conexão SMTP.';

      const updatedVault = {
        ...vault,
        emailSmtp: {
          ...vault.emailSmtp,
          lastTestedAt: new Date().toISOString(),
          lastTestOk: false,
          lastTestError: errMsg.slice(0, 260),
        },
      };
      await writeConnectorsVault(auth.adminClient, auth.serviceKey, updatedVault).catch(() => {});

      const friendlyHint = /535|auth|Invalid login|authentication/i.test(errMsg)
        ? 'Senha ou usuário recusados pelo servidor SMTP. Confira se o e-mail completo e a senha da caixa postal no UOL Host estão corretos (e se o acesso externo/IMAP está ativo).'
        : /ETIMEDOUT|ECONNREFUSED|ENOTFOUND/i.test(errMsg)
          ? `Não foi possível conectar em ${smtp.host}:${smtp.port}. Verifique o endereço do servidor SMTP e a porta (no UOL Host use smtps.uhserver.com porta 465 com SSL).`
          : errMsg;

      return NextResponse.json(
        {
          success: false,
          error: friendlyHint,
          rawError: errMsg,
        },
        { status: 502 }
      );
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao testar SMTP.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
