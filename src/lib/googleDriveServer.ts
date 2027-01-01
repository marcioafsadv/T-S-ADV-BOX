import type { SupabaseClient } from '@supabase/supabase-js';
import {
  readConnectorsVault,
  writeConnectorsVault,
  type StoredConnectorsVault,
} from '@/lib/connectorsServer';

export const GOOGLE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

export function getGoogleOAuthCredentials() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

export function resolveRequestOrigin(request: Request): string {
  const envBase = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  const host =
    request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  const proto =
    request.headers.get('x-forwarded-proto') ||
    (host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https');
  if (host) return `${proto}://${host}`;
  if (envBase) return envBase;
  return new URL(request.url).origin;
}

export function getGoogleCallbackUri(request: Request): string {
  const explicit = (process.env.GOOGLE_REDIRECT_URI || '').trim();
  if (explicit) return explicit;
  return `${resolveRequestOrigin(request)}/api/connectors/google/callback`;
}

export async function refreshGoogleAccessTokenIfNeeded(
  adminClient: SupabaseClient,
  serviceKey: string,
  vault?: StoredConnectorsVault
): Promise<{ accessToken: string; vault: StoredConnectorsVault }> {
  const current = vault || (await readConnectorsVault(adminClient, serviceKey));
  const gd = current.googleDrive;

  if (!gd.connected) {
    throw new Error('Google Drive não está conectado. Conecte em Configurações → Conectores.');
  }

  const now = Date.now();
  if (gd.accessToken && gd.tokenExpiresAt && gd.tokenExpiresAt - now > 90_000) {
    return { accessToken: gd.accessToken, vault: current };
  }

  if (!gd.refreshToken) {
    throw new Error(
      'Sessão do Google Drive expirou sem refresh_token. Reconecte sua conta em Configurações → Conectores.'
    );
  }

  const { clientId, clientSecret, configured } = getGoogleOAuthCredentials();
  if (!configured) {
    throw new Error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET não configurados no servidor.');
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: gd.refreshToken,
      grant_type: 'refresh_token',
    }).toString(),
    signal: AbortSignal.timeout(15000),
  });

  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(
      `Falha ao renovar acesso do Google Drive: ${tokenJson.error_description || tokenJson.error || tokenRes.status}`
    );
  }

  const updatedVault: StoredConnectorsVault = {
    ...current,
    googleDrive: {
      ...gd,
      accessToken: tokenJson.access_token,
      tokenExpiresAt: Date.now() + (tokenJson.expires_in || 3500) * 1000,
    },
  };
  await writeConnectorsVault(adminClient, serviceKey, updatedVault);

  return { accessToken: tokenJson.access_token, vault: updatedVault };
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function findOrCreateDriveFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<{ id: string; name: string; webViewLink: string }> {
  const safeName = folderName.trim().slice(0, 120) || 'T&S ADV BOX';
  const parentClause = parentId
    ? ` and '${escapeDriveQueryValue(parentId)}' in parents`
    : ` and 'root' in parents`;
  const q = `mimeType='application/vnd.google-apps.folder' and name='${escapeDriveQueryValue(safeName)}' and trashed=false${parentClause}`;

  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)&pageSize=1`;
  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15000),
  });

  if (searchRes.ok) {
    const searchJson = (await searchRes.json()) as {
      files?: Array<{ id: string; name: string; webViewLink?: string }>;
    };
    const existing = searchJson.files?.[0];
    if (existing?.id) {
      return {
        id: existing.id,
        name: existing.name,
        webViewLink:
          existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
      };
    }
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    }
  );

  const createJson = (await createRes.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    webViewLink?: string;
    error?: { message?: string };
  };

  if (!createRes.ok || !createJson.id) {
    throw new Error(
      `Erro ao criar pasta "${safeName}" no Google Drive: ${createJson.error?.message || createRes.status}`
    );
  }

  return {
    id: createJson.id,
    name: createJson.name || safeName,
    webViewLink:
      createJson.webViewLink || `https://drive.google.com/drive/folders/${createJson.id}`,
  };
}

export async function ensureOfficeDriveHierarchy(
  accessToken: string,
  rootFolderName = 'T&S ADV BOX'
): Promise<{
  rootFolderId: string;
  rootFolderName: string;
  rootFolderUrl: string;
  clientsFolderId: string;
  gedFolderId: string;
}> {
  const root = await findOrCreateDriveFolder(accessToken, rootFolderName);
  const [clients, ged] = await Promise.all([
    findOrCreateDriveFolder(accessToken, 'Clientes', root.id),
    findOrCreateDriveFolder(accessToken, 'GED - Banco de Peças', root.id),
  ]);

  return {
    rootFolderId: root.id,
    rootFolderName: root.name,
    rootFolderUrl: root.webViewLink,
    clientsFolderId: clients.id,
    gedFolderId: ged.id,
  };
}

export async function fetchDriveStorageQuota(accessToken: string): Promise<{
  limitBytes: number | null;
  usageBytes: number | null;
  usageInDriveBytes: number | null;
} | null> {
  try {
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=storageQuota',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      storageQuota?: {
        limit?: string;
        usage?: string;
        usageInDrive?: string;
      };
    };
    const sq = json.storageQuota;
    if (!sq) return null;
    return {
      limitBytes: sq.limit ? Number(sq.limit) : null,
      usageBytes: sq.usage ? Number(sq.usage) : null,
      usageInDriveBytes: sq.usageInDrive ? Number(sq.usageInDrive) : null,
    };
  } catch {
    return null;
  }
}

export async function uploadBufferToGoogleDrive(params: {
  accessToken: string;
  parentFolderId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<{
  id: string;
  name: string;
  webViewLink: string;
  webContentLink: string | null;
  sizeBytes: number;
}> {
  const boundary = `ts_advbox_boundary_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = JSON.stringify({
    name: params.fileName,
    parents: [params.parentFolderId],
  });

  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${params.mimeType || 'application/octet-stream'}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([head, params.buffer, tail]);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,webContentLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(body.length),
      },
      body,
      signal: AbortSignal.timeout(45000),
    }
  );

  const json = (await uploadRes.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    webViewLink?: string;
    webContentLink?: string;
    size?: string;
    error?: { message?: string };
  };

  if (!uploadRes.ok || !json.id) {
    throw new Error(
      `Falha ao enviar arquivo para o Google Drive: ${json.error?.message || uploadRes.status}`
    );
  }

  return {
    id: json.id,
    name: json.name || params.fileName,
    webViewLink: json.webViewLink || `https://drive.google.com/file/d/${json.id}/view`,
    webContentLink: json.webContentLink || null,
    sizeBytes: json.size ? Number(json.size) : params.buffer.length,
  };
}

/**
 * Inicia uma sessão de upload resumível direto do navegador para o Google Drive.
 * - Contorna completamente o limite de 4,5 MB da Vercel (suporta PDFs de 17 MB, 50 MB, 200 MB+)
 * - Não expõe o OAuth access_token do escritório ao navegador (retorna apenas a URL única da sessão)
 */
export async function createResumableDriveUploadSession(params: {
  accessToken: string;
  parentFolderId: string;
  fileName: string;
  mimeType: string;
  fileSize?: number;
  origin?: string;
}): Promise<{ uploadUrl: string }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${params.accessToken}`,
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Upload-Content-Type': params.mimeType || 'application/octet-stream',
  };
  if (params.fileSize && params.fileSize > 0) {
    headers['X-Upload-Content-Length'] = String(params.fileSize);
  }
  if (params.origin) {
    headers['Origin'] = params.origin;
  }

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink,webContentLink,size',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: params.fileName,
        parents: [params.parentFolderId],
      }),
      signal: AbortSignal.timeout(20000),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => `HTTP ${res.status}`);
    throw new Error(
      `Falha ao iniciar upload direto no Google Drive: ${errText.slice(0, 220)}`
    );
  }

  const uploadUrl = res.headers.get('location') || res.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('O Google Drive não retornou a URL da sessão de upload.');
  }

  return { uploadUrl };
}

/**
 * Garante permissão de leitura por link ("qualquer pessoa com o link") em um arquivo específico do Drive
 * para permitir visualização segura no Portal do Cliente sem exigir login Google do cliente
 * e sem esbarrar no limite de 4,5 MB de resposta da Vercel.
 */
export async function ensureDriveFileLinkReadable(params: {
  accessToken: string;
  fileId: string;
}): Promise<{ webViewLink: string; previewUrl: string; downloadUrl: string }> {
  const cleanId = params.fileId.trim();
  if (!cleanId) {
    throw new Error('fileId do Google Drive inválido.');
  }

  // Cria permissão anyone/reader (idempotente no Drive v3)
  await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}/permissions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
      signal: AbortSignal.timeout(15000),
    }
  ).catch(() => {});

  return {
    webViewLink: `https://drive.google.com/file/d/${cleanId}/view`,
    previewUrl: `https://drive.google.com/file/d/${cleanId}/preview`,
    downloadUrl: `https://drive.google.com/uc?export=download&id=${cleanId}`,
  };
}

/**
 * Baixa um arquivo diretamente do Google Drive do escritório (metadados + conteúdo binário)
 * para análise multimodal por IA no servidor, sem precisar reenviar o arquivo manualmente.
 */
export async function downloadDriveFileBuffer(params: {
  accessToken: string;
  fileId: string;
  maxBytes?: number;
}): Promise<{
  id: string;
  name: string;
  mimeType: string;
  buffer: Buffer;
}> {
  const { accessToken, fileId, maxBytes = 15 * 1024 * 1024 } = params;
  const cleanId = fileId.trim();
  if (!cleanId) {
    throw new Error('ID de arquivo do Google Drive inválido.');
  }

  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?fields=id,name,mimeType,size`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15000),
    }
  );
  const metaJson = (await metaRes.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    mimeType?: string;
    size?: string;
    error?: { message?: string };
  };
  if (!metaRes.ok || !metaJson.id) {
    throw new Error(
      `Não foi possível ler metadados no Google Drive (${cleanId}): ${metaJson.error?.message || metaRes.status}`
    );
  }

  const declaredSize = metaJson.size ? Number(metaJson.size) : 0;
  if (declaredSize > maxBytes) {
    throw new Error(
      `O arquivo "${metaJson.name || cleanId}" excede o limite de ${Math.round(maxBytes / (1024 * 1024))} MB.`
    );
  }

  const isGoogleNativeDoc = (metaJson.mimeType || '').startsWith('application/vnd.google-apps.');
  const downloadUrl = isGoogleNativeDoc
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}/export?mimeType=application/pdf`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?alt=media`;

  const mediaRes = await fetch(downloadUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(45000),
  });
  if (!mediaRes.ok) {
    const errText = await mediaRes.text().catch(() => `HTTP ${mediaRes.status}`);
    throw new Error(
      `Falha ao baixar "${metaJson.name || cleanId}" do Google Drive: ${errText.slice(0, 160)}`
    );
  }

  const buffer = Buffer.from(await mediaRes.arrayBuffer());
  if (buffer.length > maxBytes) {
    throw new Error(
      `O arquivo "${metaJson.name || cleanId}" excede o limite de ${Math.round(maxBytes / (1024 * 1024))} MB.`
    );
  }

  return {
    id: metaJson.id,
    name: metaJson.name || `${cleanId}.pdf`,
    mimeType: isGoogleNativeDoc ? 'application/pdf' : metaJson.mimeType || 'application/pdf',
    buffer,
  };
}
