import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  maskSecret,
  readConnectorsVault,
  writeConnectorsVault,
} from '@/lib/connectorsServer';
import {
  fetchDriveStorageQuota,
  getGoogleCallbackUri,
  getGoogleOAuthCredentials,
  refreshGoogleAccessTokenIfNeeded,
} from '@/lib/googleDriveServer';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    const googleCreds = getGoogleOAuthCredentials();
    const redirectUri = getGoogleCallbackUri(request);
    const serverGeminiConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());

    let driveQuota: {
      limitBytes: number | null;
      usageBytes: number | null;
      usageInDriveBytes: number | null;
    } | null = null;
    let driveWarning: string | null = null;

    if (vault.googleDrive.connected && googleCreds.configured) {
      try {
        const { accessToken } = await refreshGoogleAccessTokenIfNeeded(
          auth.adminClient,
          auth.serviceKey,
          vault
        );
        driveQuota = await fetchDriveStorageQuota(accessToken);
      } catch (err: unknown) {
        driveWarning = err instanceof Error ? err.message : 'Não foi possível consultar a cota do Google Drive.';
      }
    }

    const scopes = vault.googleDrive.scopes || [];
    const hasCalendarScope = scopes.some((s) => s.includes('calendar'));

    return NextResponse.json({
      success: true,
      updatedAt: vault.updatedAt,
      googleDrive: {
        configuredOnServer: googleCreds.configured,
        redirectUri,
        connected: vault.googleDrive.connected,
        accountEmail: vault.googleDrive.accountEmail || null,
        accountName: vault.googleDrive.accountName || null,
        rootFolderId: vault.googleDrive.rootFolderId || null,
        rootFolderName: vault.googleDrive.rootFolderName || 'T&S ADV BOX',
        rootFolderUrl: vault.googleDrive.rootFolderUrl || null,
        autoSyncClientFolders: vault.googleDrive.autoSyncClientFolders,
        autoSyncGed: vault.googleDrive.autoSyncGed,
        connectedAt: vault.googleDrive.connectedAt || null,
        quota: driveQuota,
        warning: driveWarning,
      },
      googleCalendar: {
        connected: vault.googleDrive.connected && hasCalendarScope,
        accountEmail: vault.googleDrive.accountEmail || null,
        autoSyncCalendar: vault.googleDrive.autoSyncCalendar,
      },
      gemini: {
        serverKeyConfigured: serverGeminiConfigured,
        customKeyConfigured: Boolean(vault.gemini.customApiKey?.trim()),
        customKeyMasked: maskSecret(vault.gemini.customApiKey),
        activeSource: vault.gemini.customApiKey?.trim()
          ? 'custom'
          : serverGeminiConfigured
            ? 'server'
            : 'none',
        preferredModel: vault.gemini.preferredModel || process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        lastTestedAt: vault.gemini.lastTestedAt || null,
        lastTestOk: vault.gemini.lastTestOk ?? null,
        lastTestModel: vault.gemini.lastTestModel || null,
      },
      asaas: {
        configured: Boolean(vault.asaas.apiKey?.trim()),
        apiKeyMasked: maskSecret(vault.asaas.apiKey),
        environment: vault.asaas.environment || 'sandbox',
        enabled: vault.asaas.enabled,
      },
      whatsapp: {
        defaultCountryCode: vault.whatsapp.defaultCountryCode || '55',
        signature: vault.whatsapp.signature || 'Equipe Torres & Silva Advogados',
        enabled: vault.whatsapp.enabled,
      },
      emailSmtp: {
        enabled: vault.emailSmtp.enabled,
        configured: Boolean(vault.emailSmtp.host?.trim() && vault.emailSmtp.user?.trim() && vault.emailSmtp.password?.trim()),
        providerPreset: vault.emailSmtp.providerPreset || 'uol_host',
        host: vault.emailSmtp.host || 'smtps.uhserver.com',
        port: Number(vault.emailSmtp.port || 465),
        secure: vault.emailSmtp.secure !== false,
        user: vault.emailSmtp.user || 'contato@torresesilvaadvocacia.com.br',
        passwordMasked: maskSecret(vault.emailSmtp.password),
        fromName: vault.emailSmtp.fromName || 'Torres & Silva Advogados Associados',
        fromEmail: vault.emailSmtp.fromEmail || vault.emailSmtp.user || 'contato@torresesilvaadvocacia.com.br',
        replyTo: vault.emailSmtp.replyTo || '',
        lastTestedAt: vault.emailSmtp.lastTestedAt || null,
        lastTestOk: vault.emailSmtp.lastTestOk ?? null,
        lastTestError: vault.emailSmtp.lastTestError || null,
        autoReminders: {
          enabled: Boolean(vault.emailSmtp.autoReminders?.enabled),
          agreementDaysBefore: Array.isArray(vault.emailSmtp.autoReminders?.agreementDaysBefore)
            ? vault.emailSmtp.autoReminders.agreementDaysBefore
            : [3, 0],
          hearingDaysBefore: Array.isArray(vault.emailSmtp.autoReminders?.hearingDaysBefore)
            ? vault.emailSmtp.autoReminders.hearingDaysBefore
            : [2, 0],
          copyOfficeEmail:
            vault.emailSmtp.autoReminders?.copyOfficeEmail ??
            vault.emailSmtp.fromEmail ??
            'contato@torresesilvaadvocacia.com.br',
          lastRunAt: vault.emailSmtp.autoReminders?.lastRunAt || null,
          lastRunSource: vault.emailSmtp.autoReminders?.lastRunSource || null,
          lastRunSummary: vault.emailSmtp.autoReminders?.lastRunSummary || null,
          lastRunSentCount: vault.emailSmtp.autoReminders?.lastRunSentCount ?? 0,
          lastAutoRunAt: vault.emailSmtp.autoReminders?.lastAutoRunAt || null,
          lastAutoRunSummary: vault.emailSmtp.autoReminders?.lastAutoRunSummary || null,
        },
      },
      nfseNacional: {
        enabled: Boolean(vault.nfseNacional.enabled && vault.nfseNacional.certUploaded),
        environment: vault.nfseNacional.environment || 'homologacao',
        prestadorCnpj: vault.nfseNacional.prestadorCnpj || '55698582000113',
        prestadorRazaoSocial:
          vault.nfseNacional.prestadorRazaoSocial || 'Torres & Silva Advogados Associados',
        prestadorIm: vault.nfseNacional.prestadorIm || '',
        prestadorMunicipioIbge: vault.nfseNacional.prestadorMunicipioIbge || '3523909',
        prestadorMunicipioNome: vault.nfseNacional.prestadorMunicipioNome || 'Itu',
        prestadorUf: vault.nfseNacional.prestadorUf || 'SP',
        prestadorEndereco:
          vault.nfseNacional.prestadorEndereco ||
          'R CARLOS SCALET, 58, PARQUE RESIDENCIAL PRESIDENTE MEDICI',
        prestadorCep: vault.nfseNacional.prestadorCep || '13310131',
        prestadorTelefone: vault.nfseNacional.prestadorTelefone || '11955996164',
        prestadorEmail:
          vault.nfseNacional.prestadorEmail || 'contato@torresesilvaadvocacia.com.br',
        opSimpNac: vault.nfseNacional.opSimpNac || 3,
        regApTribSN: vault.nfseNacional.regApTribSN || 1,
        regEspTrib: vault.nfseNacional.regEspTrib ?? 0,
        cTribNac: vault.nfseNacional.cTribNac || '171401',
        cTribMun: vault.nfseNacional.cTribMun || '001',
        cNbs: vault.nfseNacional.cNbs || '113019000',
        pTotTribSN: Number(vault.nfseNacional.pTotTribSN ?? 4.5),
        dpsSerie: vault.nfseNacional.dpsSerie || '00001',
        nextDpsNumber: Number(vault.nfseNacional.nextDpsNumber || 1),
        certUploaded: Boolean(vault.nfseNacional.certUploaded && vault.nfseNacional.certPassword),
        certFileName: vault.nfseNacional.certFileName || null,
        certSubjectCn: vault.nfseNacional.certSubjectCn || null,
        certCnpj: vault.nfseNacional.certCnpj || null,
        certIssuer: vault.nfseNacional.certIssuer || null,
        certValidFrom: vault.nfseNacional.certValidFrom || null,
        certValidTo: vault.nfseNacional.certValidTo || null,
        lastTestedAt: vault.nfseNacional.lastTestedAt || null,
        lastTestOk: vault.nfseNacional.lastTestOk ?? null,
        lastTestMessage: vault.nfseNacional.lastTestMessage || null,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao ler status dos conectores.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      googleDrive?: {
        rootFolderName?: string;
        autoSyncClientFolders?: boolean;
        autoSyncGed?: boolean;
        autoSyncCalendar?: boolean;
      };
      gemini?: {
        customApiKey?: string | null;
        clearCustomKey?: boolean;
        preferredModel?: string;
      };
      asaas?: {
        apiKey?: string | null;
        clearApiKey?: boolean;
        environment?: 'sandbox' | 'production';
        enabled?: boolean;
      };
      whatsapp?: {
        defaultCountryCode?: string;
        signature?: string;
        enabled?: boolean;
      };
      emailSmtp?: {
        enabled?: boolean;
        providerPreset?: 'uol_host' | 'gmail' | 'outlook' | 'custom';
        host?: string;
        port?: number;
        secure?: boolean;
        user?: string;
        password?: string | null;
        clearPassword?: boolean;
        fromName?: string;
        fromEmail?: string;
        replyTo?: string;
        autoReminders?: {
          enabled?: boolean;
          agreementDaysBefore?: number[];
          hearingDaysBefore?: number[];
          copyOfficeEmail?: string;
        };
      };
      nfseNacional?: {
        enabled?: boolean;
        environment?: 'homologacao' | 'producao';
        prestadorCnpj?: string;
        prestadorRazaoSocial?: string;
        prestadorIm?: string;
        prestadorMunicipioIbge?: string;
        prestadorMunicipioNome?: string;
        prestadorUf?: string;
        prestadorEndereco?: string;
        prestadorCep?: string;
        prestadorTelefone?: string;
        prestadorEmail?: string;
        opSimpNac?: 1 | 2 | 3;
        regApTribSN?: 1 | 2 | 3;
        regEspTrib?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
        cTribNac?: string;
        cTribMun?: string;
        cNbs?: string;
        pTotTribSN?: number;
        dpsSerie?: string;
        nextDpsNumber?: number;
      };
    };

    const current = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    const next = { ...current };

    if (body.googleDrive) {
      next.googleDrive = {
        ...current.googleDrive,
        ...(body.googleDrive.rootFolderName?.trim()
          ? { rootFolderName: body.googleDrive.rootFolderName.trim().slice(0, 80) }
          : {}),
        ...(typeof body.googleDrive.autoSyncClientFolders === 'boolean'
          ? { autoSyncClientFolders: body.googleDrive.autoSyncClientFolders }
          : {}),
        ...(typeof body.googleDrive.autoSyncGed === 'boolean'
          ? { autoSyncGed: body.googleDrive.autoSyncGed }
          : {}),
        ...(typeof body.googleDrive.autoSyncCalendar === 'boolean'
          ? { autoSyncCalendar: body.googleDrive.autoSyncCalendar }
          : {}),
      };
    }

    if (body.gemini) {
      const nextGemini = { ...current.gemini };
      if (body.gemini.clearCustomKey) {
        delete nextGemini.customApiKey;
      } else if (typeof body.gemini.customApiKey === 'string' && body.gemini.customApiKey.trim()) {
        nextGemini.customApiKey = body.gemini.customApiKey.trim();
      }
      if (body.gemini.preferredModel?.trim()) {
        nextGemini.preferredModel = body.gemini.preferredModel.trim();
      }
      next.gemini = nextGemini;
    }

    if (body.asaas) {
      const nextAsaas = { ...current.asaas };
      if (body.asaas.clearApiKey) {
        delete nextAsaas.apiKey;
        nextAsaas.enabled = false;
      } else if (typeof body.asaas.apiKey === 'string' && body.asaas.apiKey.trim()) {
        nextAsaas.apiKey = body.asaas.apiKey.trim();
      }
      if (body.asaas.environment === 'sandbox' || body.asaas.environment === 'production') {
        nextAsaas.environment = body.asaas.environment;
      }
      if (typeof body.asaas.enabled === 'boolean') {
        nextAsaas.enabled = body.asaas.enabled && Boolean(nextAsaas.apiKey?.trim());
      }
      next.asaas = nextAsaas;
    }

    if (body.whatsapp) {
      next.whatsapp = {
        ...current.whatsapp,
        ...(body.whatsapp.defaultCountryCode?.trim()
          ? { defaultCountryCode: body.whatsapp.defaultCountryCode.replace(/\D/g, '').slice(0, 4) || '55' }
          : {}),
        ...(typeof body.whatsapp.signature === 'string'
          ? { signature: body.whatsapp.signature.trim().slice(0, 140) }
          : {}),
        ...(typeof body.whatsapp.enabled === 'boolean' ? { enabled: body.whatsapp.enabled } : {}),
      };
    }

    if (body.emailSmtp) {
      const nextSmtp = { ...current.emailSmtp };
      if (
        body.emailSmtp.providerPreset === 'uol_host' ||
        body.emailSmtp.providerPreset === 'gmail' ||
        body.emailSmtp.providerPreset === 'outlook' ||
        body.emailSmtp.providerPreset === 'custom'
      ) {
        nextSmtp.providerPreset = body.emailSmtp.providerPreset;
      }
      if (typeof body.emailSmtp.host === 'string' && body.emailSmtp.host.trim()) {
        nextSmtp.host = body.emailSmtp.host.trim().slice(0, 160);
      }
      if (typeof body.emailSmtp.port === 'number' && Number.isFinite(body.emailSmtp.port)) {
        nextSmtp.port = Math.max(1, Math.min(65535, Math.round(body.emailSmtp.port)));
      }
      if (typeof body.emailSmtp.secure === 'boolean') {
        nextSmtp.secure = body.emailSmtp.secure;
      }
      if (typeof body.emailSmtp.user === 'string') {
        nextSmtp.user = body.emailSmtp.user.trim().slice(0, 180);
      }
      if (body.emailSmtp.clearPassword) {
        delete nextSmtp.password;
        nextSmtp.enabled = false;
      } else if (typeof body.emailSmtp.password === 'string' && body.emailSmtp.password.trim()) {
        nextSmtp.password = body.emailSmtp.password.trim();
      }
      if (typeof body.emailSmtp.fromName === 'string' && body.emailSmtp.fromName.trim()) {
        nextSmtp.fromName = body.emailSmtp.fromName.trim().slice(0, 140);
      }
      if (typeof body.emailSmtp.fromEmail === 'string' && body.emailSmtp.fromEmail.trim()) {
        nextSmtp.fromEmail = body.emailSmtp.fromEmail.trim().slice(0, 180);
      }
      if (typeof body.emailSmtp.replyTo === 'string') {
        nextSmtp.replyTo = body.emailSmtp.replyTo.trim().slice(0, 180);
      }
      if (typeof body.emailSmtp.enabled === 'boolean') {
        nextSmtp.enabled =
          body.emailSmtp.enabled &&
          Boolean(nextSmtp.host?.trim() && nextSmtp.user?.trim() && nextSmtp.password?.trim());
      } else if (nextSmtp.host?.trim() && nextSmtp.user?.trim() && nextSmtp.password?.trim()) {
        nextSmtp.enabled = true;
      }
      if (body.emailSmtp.autoReminders) {
        const ar = body.emailSmtp.autoReminders;
        const sanitizeDays = (arr?: number[], fallback: number[] = [3, 0]) =>
          Array.isArray(arr)
            ? Array.from(
                new Set(
                  arr
                    .map((n) => Math.round(Number(n)))
                    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 30)
                )
              ).sort((a, b) => b - a)
            : fallback;
        nextSmtp.autoReminders = {
          ...(current.emailSmtp.autoReminders || {
            enabled: false,
            agreementDaysBefore: [3, 0],
            hearingDaysBefore: [2, 0],
            copyOfficeEmail: nextSmtp.fromEmail || 'contato@torresesilvaadvocacia.com.br',
          }),
          ...(typeof ar.enabled === 'boolean' ? { enabled: ar.enabled } : {}),
          ...(Array.isArray(ar.agreementDaysBefore)
            ? { agreementDaysBefore: sanitizeDays(ar.agreementDaysBefore, [3, 0]) }
            : {}),
          ...(Array.isArray(ar.hearingDaysBefore)
            ? { hearingDaysBefore: sanitizeDays(ar.hearingDaysBefore, [2, 0]) }
            : {}),
          ...(typeof ar.copyOfficeEmail === 'string'
            ? { copyOfficeEmail: ar.copyOfficeEmail.trim().slice(0, 180) }
            : {}),
        };
      }
      next.emailSmtp = nextSmtp;
    }

    if (body.nfseNacional) {
      const n = body.nfseNacional;
      const cur = current.nfseNacional;
      const cleanDigits = (v?: string) => String(v || '').replace(/\D/g, '');
      next.nfseNacional = {
        ...cur,
        ...(n.environment === 'homologacao' || n.environment === 'producao'
          ? { environment: n.environment }
          : {}),
        ...(typeof n.prestadorCnpj === 'string' && cleanDigits(n.prestadorCnpj).length >= 11
          ? { prestadorCnpj: cleanDigits(n.prestadorCnpj).slice(0, 14) }
          : {}),
        ...(typeof n.prestadorRazaoSocial === 'string' && n.prestadorRazaoSocial.trim()
          ? { prestadorRazaoSocial: n.prestadorRazaoSocial.trim().slice(0, 150) }
          : {}),
        ...(typeof n.prestadorIm === 'string'
          ? { prestadorIm: n.prestadorIm.trim().slice(0, 20) }
          : {}),
        ...(typeof n.prestadorMunicipioIbge === 'string' &&
        cleanDigits(n.prestadorMunicipioIbge).length === 7
          ? { prestadorMunicipioIbge: cleanDigits(n.prestadorMunicipioIbge) }
          : {}),
        ...(typeof n.prestadorMunicipioNome === 'string' && n.prestadorMunicipioNome.trim()
          ? { prestadorMunicipioNome: n.prestadorMunicipioNome.trim().slice(0, 80) }
          : {}),
        ...(typeof n.prestadorUf === 'string' && n.prestadorUf.trim().length === 2
          ? { prestadorUf: n.prestadorUf.trim().toUpperCase() }
          : {}),
        ...(typeof n.prestadorEndereco === 'string' && n.prestadorEndereco.trim()
          ? { prestadorEndereco: n.prestadorEndereco.trim().slice(0, 200) }
          : {}),
        ...(typeof n.prestadorCep === 'string' && cleanDigits(n.prestadorCep).length === 8
          ? { prestadorCep: cleanDigits(n.prestadorCep) }
          : {}),
        ...(typeof n.prestadorTelefone === 'string'
          ? { prestadorTelefone: cleanDigits(n.prestadorTelefone).slice(0, 15) }
          : {}),
        ...(typeof n.prestadorEmail === 'string' && n.prestadorEmail.trim()
          ? { prestadorEmail: n.prestadorEmail.trim().slice(0, 120) }
          : {}),
        ...(n.opSimpNac === 1 || n.opSimpNac === 2 || n.opSimpNac === 3
          ? { opSimpNac: n.opSimpNac }
          : {}),
        ...(n.regApTribSN === 1 || n.regApTribSN === 2 || n.regApTribSN === 3
          ? { regApTribSN: n.regApTribSN }
          : {}),
        ...(typeof n.regEspTrib === 'number' && n.regEspTrib >= 0 && n.regEspTrib <= 6
          ? { regEspTrib: n.regEspTrib as 0 | 1 | 2 | 3 | 4 | 5 | 6 }
          : {}),
        ...(typeof n.cTribNac === 'string' && cleanDigits(n.cTribNac).length === 6
          ? { cTribNac: cleanDigits(n.cTribNac) }
          : {}),
        ...(typeof n.cTribMun === 'string'
          ? { cTribMun: n.cTribMun.trim().slice(0, 20) }
          : {}),
        ...(typeof n.cNbs === 'string'
          ? { cNbs: cleanDigits(n.cNbs).slice(0, 9) }
          : {}),
        ...(typeof n.pTotTribSN === 'number' && Number.isFinite(n.pTotTribSN)
          ? { pTotTribSN: Math.max(0, Math.min(99.99, Number(n.pTotTribSN.toFixed(2)))) }
          : {}),
        ...(typeof n.dpsSerie === 'string' && cleanDigits(n.dpsSerie).length >= 1
          ? { dpsSerie: cleanDigits(n.dpsSerie).padStart(5, '0').slice(0, 5) }
          : {}),
        ...(typeof n.nextDpsNumber === 'number' && Number.isFinite(n.nextDpsNumber) && n.nextDpsNumber >= 1
          ? { nextDpsNumber: Math.floor(n.nextDpsNumber) }
          : {}),
        ...(typeof n.enabled === 'boolean'
          ? { enabled: n.enabled && Boolean(cur.certUploaded) }
          : {}),
      };
    }

    await writeConnectorsVault(auth.adminClient, auth.serviceKey, next);

    return NextResponse.json({
      success: true,
      message: 'Configurações de conectores salvas com segurança.',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao salvar configurações dos conectores.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
