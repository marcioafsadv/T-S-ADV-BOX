import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface GoogleDriveStoredConfig {
  connected: boolean;
  accountEmail?: string;
  accountName?: string;
  accessToken?: string;
  refreshToken?: string;
  tokenExpiresAt?: number; // epoch ms
  scopes?: string[];
  rootFolderId?: string;
  rootFolderName?: string;
  rootFolderUrl?: string;
  clientsFolderId?: string;
  gedFolderId?: string;
  autoSyncClientFolders: boolean;
  autoSyncGed: boolean;
  autoSyncCalendar: boolean;
  connectedAt?: string;
}

export interface GeminiStoredConfig {
  customApiKey?: string;
  preferredModel?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestModel?: string;
}

export interface AsaasStoredConfig {
  environment: 'sandbox' | 'production';
  apiKey?: string;
  enabled: boolean;
}

export interface WhatsappStoredConfig {
  defaultCountryCode: string;
  signature: string;
  enabled: boolean;
}

export interface StoredConnectorsVault {
  version: 1;
  updatedAt: string;
  googleDrive: GoogleDriveStoredConfig;
  gemini: GeminiStoredConfig;
  asaas: AsaasStoredConfig;
  whatsapp: WhatsappStoredConfig;
}

export const DEFAULT_CONNECTORS_VAULT: StoredConnectorsVault = {
  version: 1,
  updatedAt: new Date(0).toISOString(),
  googleDrive: {
    connected: false,
    rootFolderName: 'T&S ADV BOX',
    autoSyncClientFolders: true,
    autoSyncGed: true,
    autoSyncCalendar: true,
  },
  gemini: {
    preferredModel: 'gemini-2.5-flash',
  },
  asaas: {
    environment: 'sandbox',
    enabled: false,
  },
  whatsapp: {
    defaultCountryCode: '55',
    signature: 'Equipe Torres & Silva Advogados',
    enabled: true,
  },
};

const VAULT_BUCKET = 'office-connectors-vault';
const VAULT_OBJECT_PATH = 'vault.enc.json';

export function getServerSupabaseClients() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jeupiqasngjfdurrdbjs.supabase.co';
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();

  if (!serviceKey || !anonKey) {
    throw new Error('Variáveis do Supabase não configuradas no servidor.');
  }

  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  return { anonClient, adminClient, serviceKey };
}

export async function authenticateLawyerRequest(request: Request): Promise<
  | {
      ok: true;
      userId: string;
      userEmail: string;
      userName: string;
      adminClient: SupabaseClient;
      serviceKey: string;
    }
  | { ok: false; status: number; error: string }
> {
  try {
    const { anonClient, adminClient, serviceKey } = getServerSupabaseClients();
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return { ok: false, status: 401, error: 'Sessão não autenticada.' };
    }

    const { data: authData, error: authErr } = await anonClient.auth.getUser(token);
    if (authErr || !authData?.user) {
      return { ok: false, status: 401, error: 'Token de sessão inválido ou expirado.' };
    }

    const caller = authData.user;
    const { data: dbCaller } = await adminClient
      .from('users')
      .select('id, role, full_name, email')
      .eq('id', caller.id)
      .maybeSingle();

    const callerRole = dbCaller?.role || caller.user_metadata?.role || 'lawyer';
    if (callerRole === 'client') {
      return {
        ok: false,
        status: 403,
        error: 'Acesso restrito a advogados e administradores do escritório.',
      };
    }

    return {
      ok: true,
      userId: caller.id,
      userEmail: dbCaller?.email || caller.email || '',
      userName: dbCaller?.full_name || caller.user_metadata?.full_name || 'Advogado',
      adminClient,
      serviceKey,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro de autenticação no servidor.';
    return { ok: false, status: 500, error: msg };
  }
}

function deriveVaultKey(secretSeed: string): Buffer {
  return crypto
    .createHash('sha256')
    .update(`ts-advbox-connectors-v1:${secretSeed}`)
    .digest();
}

function encryptVault(vault: StoredConnectorsVault, secretSeed: string): string {
  const key = deriveVaultKey(secretSeed);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(vault), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  });
}

function decryptVault(rawJson: string, secretSeed: string): StoredConnectorsVault | null {
  try {
    const parsed = JSON.parse(rawJson) as {
      alg?: string;
      iv?: string;
      tag?: string;
      data?: string;
    };
    if (parsed.alg !== 'aes-256-gcm' || !parsed.iv || !parsed.tag || !parsed.data) {
      return null;
    }
    const key = deriveVaultKey(secretSeed);
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(parsed.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(parsed.data, 'base64')),
      decipher.final(),
    ]);
    const obj = JSON.parse(decrypted.toString('utf8')) as Partial<StoredConnectorsVault>;
    return mergeVaultDefaults(obj);
  } catch {
    return null;
  }
}

function mergeVaultDefaults(partial?: Partial<StoredConnectorsVault> | null): StoredConnectorsVault {
  return {
    version: 1,
    updatedAt: partial?.updatedAt || new Date().toISOString(),
    googleDrive: {
      ...DEFAULT_CONNECTORS_VAULT.googleDrive,
      ...(partial?.googleDrive || {}),
    },
    gemini: {
      ...DEFAULT_CONNECTORS_VAULT.gemini,
      ...(partial?.gemini || {}),
    },
    asaas: {
      ...DEFAULT_CONNECTORS_VAULT.asaas,
      ...(partial?.asaas || {}),
    },
    whatsapp: {
      ...DEFAULT_CONNECTORS_VAULT.whatsapp,
      ...(partial?.whatsapp || {}),
    },
  };
}

async function ensurePrivateVaultBucket(adminClient: SupabaseClient): Promise<void> {
  const { data: buckets } = await adminClient.storage.listBuckets();
  const exists = Array.isArray(buckets) && buckets.some((b) => b.id === VAULT_BUCKET || b.name === VAULT_BUCKET);
  if (!exists) {
    await adminClient.storage.createBucket(VAULT_BUCKET, {
      public: false,
      fileSizeLimit: 1024 * 1024,
    });
  }
}

export async function readConnectorsVault(
  adminClient: SupabaseClient,
  serviceKey: string
): Promise<StoredConnectorsVault> {
  try {
    const { data, error } = await adminClient.storage
      .from(VAULT_BUCKET)
      .download(VAULT_OBJECT_PATH);
    if (error || !data) {
      return mergeVaultDefaults(null);
    }
    const text = await data.text();
    const decrypted = decryptVault(text, serviceKey);
    return decrypted || mergeVaultDefaults(null);
  } catch {
    return mergeVaultDefaults(null);
  }
}

export async function writeConnectorsVault(
  adminClient: SupabaseClient,
  serviceKey: string,
  vault: StoredConnectorsVault
): Promise<void> {
  await ensurePrivateVaultBucket(adminClient);
  const toSave: StoredConnectorsVault = {
    ...mergeVaultDefaults(vault),
    updatedAt: new Date().toISOString(),
  };
  const payload = encryptVault(toSave, serviceKey);
  const { error } = await adminClient.storage
    .from(VAULT_BUCKET)
    .upload(VAULT_OBJECT_PATH, Buffer.from(payload, 'utf8'), {
      contentType: 'application/json',
      upsert: true,
    });
  if (error) {
    throw new Error(`Falha ao salvar cofre de conectores: ${error.message}`);
  }
}

export function maskSecret(raw?: string | null): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••••${s.slice(-4)}`;
}

export function signOAuthState(payload: Record<string, unknown>, secretSeed: string): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', deriveVaultKey(secretSeed))
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifyOAuthState(
  token: string,
  secretSeed: string
): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [data, sig] = parts;
    const expected = crypto
      .createHmac('sha256', deriveVaultKey(secretSeed))
      .update(data)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    const exp = Number(parsed.exp || 0);
    if (exp && Date.now() > exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Resolve a chave ativa do Gemini (chave própria do escritório se configurada,
 * senão a GEMINI_API_KEY do servidor).
 */
export async function resolveActiveGeminiConfig(): Promise<{
  apiKey: string;
  source: 'custom' | 'server' | 'none';
  preferredModel: string;
}> {
  const serverKey = (process.env.GEMINI_API_KEY || '').trim();
  const envModel = (process.env.GEMINI_MODEL || '').trim();

  try {
    const { adminClient, serviceKey } = getServerSupabaseClients();
    const vault = await readConnectorsVault(adminClient, serviceKey);
    const customKey = (vault.gemini.customApiKey || '').trim();
    const preferredModel = vault.gemini.preferredModel?.trim() || envModel || 'gemini-2.5-flash';
    if (customKey) {
      return { apiKey: customKey, source: 'custom', preferredModel };
    }
    if (serverKey) {
      return { apiKey: serverKey, source: 'server', preferredModel };
    }
    return { apiKey: '', source: 'none', preferredModel };
  } catch {
    return {
      apiKey: serverKey,
      source: serverKey ? 'server' : 'none',
      preferredModel: envModel || 'gemini-2.5-flash',
    };
  }
}
