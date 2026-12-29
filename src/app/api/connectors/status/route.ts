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
