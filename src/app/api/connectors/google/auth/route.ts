import { NextResponse } from 'next/server';
import { authenticateLawyerRequest, signOAuthState } from '@/lib/connectorsServer';
import {
  GOOGLE_OAUTH_SCOPES,
  getGoogleCallbackUri,
  getGoogleOAuthCredentials,
  resolveRequestOrigin,
} from '@/lib/googleDriveServer';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { clientId, configured } = getGoogleOAuthCredentials();
  const redirectUri = getGoogleCallbackUri(request);

  if (!configured) {
    return NextResponse.json(
      {
        error:
          'As credenciais GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET ainda não foram adicionadas nas variáveis de ambiente da Vercel/.env.local.',
        needsGoogleSetup: true,
        redirectUri,
      },
      { status: 400 }
    );
  }

  const state = signOAuthState(
    {
      uid: auth.userId,
      origin: resolveRequestOrigin(request),
      exp: Date.now() + 10 * 60 * 1000, // 10 minutos
    },
    auth.serviceKey
  );

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_OAUTH_SCOPES.join(' '),
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent',
    state,
  });

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  return NextResponse.json({ success: true, authUrl, redirectUri });
}
