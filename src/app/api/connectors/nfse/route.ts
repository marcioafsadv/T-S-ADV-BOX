import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  readConnectorsVault,
  writeConnectorsVault,
} from '@/lib/connectorsServer';
import {
  deleteEncryptedPfxFromVault,
  parseA1PfxCertificate,
  readEncryptedPfxFromVault,
  saveEncryptedPfxToVault,
  testGovBrNfseConnection,
} from '@/lib/nfse/nfseClientServer';
import type { NfseEnvironment } from '@/lib/nfse/types';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const contentType = request.headers.get('content-type') || '';

    // 1. Upload de Certificado Digital A1 (.pfx / .p12) + Senha
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const certFile = formData.get('certFile') as File | null;
      const certPassword = String(formData.get('certPassword') || '');

      if (!certFile) {
        return NextResponse.json(
          { success: false, error: 'Selecione o arquivo do certificado e-CNPJ A1 (.pfx ou .p12).' },
          { status: 400 }
        );
      }
      if (!certPassword) {
        return NextResponse.json(
          { success: false, error: 'Informe a senha do certificado digital A1.' },
          { status: 400 }
        );
      }
      if (certFile.size > 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: 'Arquivo .pfx muito grande (máximo 1 MB).' },
          { status: 400 }
        );
      }

      const pfxBuffer = Buffer.from(await certFile.arrayBuffer());
      const parsed = parseA1PfxCertificate(pfxBuffer, certPassword);

      if (parsed.isExpired) {
        return NextResponse.json(
          {
            success: false,
            error: `Este certificado A1 venceu em ${new Date(parsed.validTo).toLocaleDateString('pt-BR')}. Envie um certificado válido.`,
          },
          { status: 400 }
        );
      }

      await saveEncryptedPfxToVault(auth.adminClient, auth.serviceKey, pfxBuffer);

      const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
      vault.nfseNacional = {
        ...vault.nfseNacional,
        enabled: true,
        certUploaded: true,
        certFileName: certFile.name.slice(0, 120),
        certSubjectCn: parsed.subjectCn,
        certCnpj: parsed.cnpj || vault.nfseNacional.prestadorCnpj,
        certIssuer: parsed.issuerCn,
        certValidFrom: parsed.validFrom,
        certValidTo: parsed.validTo,
        certPassword,
        ...(parsed.cnpj ? { prestadorCnpj: parsed.cnpj } : {}),
      };
      await writeConnectorsVault(auth.adminClient, auth.serviceKey, vault);

      return NextResponse.json({
        success: true,
        message: `Certificado A1 validado e salvo com criptografia AES-256! Titular: ${parsed.subjectCn} (válido até ${new Date(parsed.validTo).toLocaleDateString('pt-BR')}).`,
        certificate: {
          subjectCn: parsed.subjectCn,
          cnpj: parsed.cnpj,
          issuer: parsed.issuerCn,
          validFrom: parsed.validFrom,
          validTo: parsed.validTo,
          daysUntilExpiry: parsed.daysUntilExpiry,
        },
      });
    }

    // 2. Ações JSON: test | clear_cert
    const body = (await request.json().catch(() => ({}))) as {
      action?: 'test' | 'clear_cert';
      environment?: NfseEnvironment;
    };

    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);

    if (body.action === 'clear_cert') {
      await deleteEncryptedPfxFromVault(auth.adminClient).catch(() => {});
      vault.nfseNacional = {
        ...vault.nfseNacional,
        enabled: false,
        certUploaded: false,
        certFileName: undefined,
        certSubjectCn: undefined,
        certCnpj: undefined,
        certIssuer: undefined,
        certValidFrom: undefined,
        certValidTo: undefined,
        certPassword: undefined,
        lastTestOk: undefined,
        lastTestedAt: undefined,
        lastTestMessage: undefined,
      };
      await writeConnectorsVault(auth.adminClient, auth.serviceKey, vault);
      return NextResponse.json({
        success: true,
        message: 'Certificado digital A1 removido do cofre com segurança.',
      });
    }

    if (body.action === 'test') {
      if (!vault.nfseNacional.certUploaded || !vault.nfseNacional.certPassword) {
        return NextResponse.json(
          {
            success: false,
            error: 'Envie o certificado digital e-CNPJ A1 (.pfx) e a senha antes de testar a conexão.',
          },
          { status: 400 }
        );
      }

      const pfxBuffer = await readEncryptedPfxFromVault(auth.adminClient, auth.serviceKey);
      if (!pfxBuffer) {
        return NextResponse.json(
          {
            success: false,
            error: 'Certificado A1 não encontrado no cofre. Faça o upload do arquivo .pfx novamente.',
          },
          { status: 400 }
        );
      }

      const cert = parseA1PfxCertificate(pfxBuffer, vault.nfseNacional.certPassword);
      const envToTest = body.environment || vault.nfseNacional.environment || 'homologacao';

      const testRes = await testGovBrNfseConnection({
        cert,
        environment: envToTest,
        municipioIbge: vault.nfseNacional.prestadorMunicipioIbge || '3523909',
      });

      vault.nfseNacional = {
        ...vault.nfseNacional,
        lastTestedAt: new Date().toISOString(),
        lastTestOk: testRes.ok,
        lastTestMessage: testRes.message,
      };
      await writeConnectorsVault(auth.adminClient, auth.serviceKey, vault);

      return NextResponse.json(
        {
          success: testRes.ok,
          message: testRes.message,
          details: testRes.details,
        },
        { status: testRes.ok ? 200 : 422 }
      );
    }

    return NextResponse.json({ success: false, error: 'Ação inválida.' }, { status: 400 });
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : 'Erro ao processar configuração de NFS-e Nacional.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
