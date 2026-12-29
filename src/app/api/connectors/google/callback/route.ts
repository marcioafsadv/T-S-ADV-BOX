import { NextResponse } from 'next/server';
import {
  getServerSupabaseClients,
  readConnectorsVault,
  verifyOAuthState,
  writeConnectorsVault,
} from '@/lib/connectorsServer';
import {
  ensureOfficeDriveHierarchy,
  getGoogleCallbackUri,
  getGoogleOAuthCredentials,
  resolveRequestOrigin,
} from '@/lib/googleDriveServer';

export const runtime = 'nodejs';

function buildReturnUrl(origin: string, params: Record<string, string>) {
  const url = new URL('/dashboard/advogado/configuracoes', origin);
  url.searchParams.set('tab', 'conectores');
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return url.toString();
}

export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const fallbackOrigin = resolveRequestOrigin(request);
  const oauthErr = reqUrl.searchParams.get('error');
  const code = reqUrl.searchParams.get('code');
  const stateToken = reqUrl.searchParams.get('state');

  if (oauthErr) {
    return NextResponse.redirect(
      buildReturnUrl(fallbackOrigin, {
        google: 'error',
        msg: oauthErr === 'access_denied' ? 'Autorização cancelada pelo usuário.' : oauthErr,
      })
    );
  }

  if (!code || !stateToken) {
    return NextResponse.redirect(
      buildReturnUrl(fallbackOrigin, {
        google: 'error',
        msg: 'Parâmetros de autorização inválidos recebidos do Google.',
      })
    );
  }

  try {
    const { adminClient, serviceKey } = getServerSupabaseClients();
    const state = verifyOAuthState(stateToken, serviceKey);
    if (!state) {
      return NextResponse.redirect(
        buildReturnUrl(fallbackOrigin, {
          google: 'error',
          msg: 'Sessão OAuth expirada ou assinatura inválida. Clique em Conectar novamente.',
        })
      );
    }

    const origin =
      typeof state.origin === 'string' && /^https?:\/\//i.test(state.origin)
        ? state.origin
        : fallbackOrigin;

    const { clientId, clientSecret, configured } = getGoogleOAuthCredentials();
    if (!configured) {
      return NextResponse.redirect(
        buildReturnUrl(origin, {
          google: 'error',
          msg: 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET ausentes no servidor.',
        })
      );
    }

    const redirectUri = getGoogleCallbackUri(request);
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
      signal: AbortSignal.timeout(15000),
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      return NextResponse.redirect(
        buildReturnUrl(origin, {
          google: 'error',
          msg: tokenJson.error_description || tokenJson.error || 'Falha ao trocar código OAuth.',
        })
      );
    }

    const accessToken = tokenJson.access_token;

    // Busca dados básicos da conta Google conectada
    let accountEmail = '';
    let accountName = '';
    try {
      const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      });
      if (profileRes.ok) {
        const profile = (await profileRes.json()) as { email?: string; name?: string };
        accountEmail = profile.email || '';
        accountName = profile.name || '';
      }
    } catch {
      // prossegue sem travar conexão
    }

    const currentVault = await readConnectorsVault(adminClient, serviceKey);
    const desiredRootName = currentVault.googleDrive.rootFolderName || 'T&S ADV BOX';

    // Cria (ou localiza) automaticamente a estrutura "T&S ADV BOX / Clientes" e "GED - Banco de Peças"
    const hierarchy = await ensureOfficeDriveHierarchy(accessToken, desiredRootName);

    const grantedScopes = (tokenJson.scope || '').split(/\s+/).filter(Boolean);

    currentVault.googleDrive = {
      ...currentVault.googleDrive,
      connected: true,
      accountEmail,
      accountName,
      accessToken,
      refreshToken: tokenJson.refresh_token || currentVault.googleDrive.refreshToken,
      tokenExpiresAt: Date.now() + (tokenJson.expires_in || 3500) * 1000,
      scopes: grantedScopes,
      rootFolderId: hierarchy.rootFolderId,
      rootFolderName: hierarchy.rootFolderName,
      rootFolderUrl: hierarchy.rootFolderUrl,
      clientsFolderId: hierarchy.clientsFolderId,
      gedFolderId: hierarchy.gedFolderId,
      connectedAt: new Date().toISOString(),
    };

    await writeConnectorsVault(adminClient, serviceKey, currentVault);

    return NextResponse.redirect(buildReturnUrl(origin, { google: 'connected' }));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao finalizar conexão com Google.';
    return NextResponse.redirect(
      buildReturnUrl(fallbackOrigin, {
        google: 'error',
        msg: msg.slice(0, 180),
      })
    );
  }
}
