import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_NFSE_CONFIG, type NfseStoredConfig } from '@/lib/nfse/types';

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

export interface AutoRemindersConfig {
  enabled: boolean;
  agreementDaysBefore: number[];
  hearingDaysBefore: number[];
  copyOfficeEmail?: string;
  lastRunAt?: string;
  lastRunSource?: 'vercel_cron' | 'manual_lawyer';
  lastRunSummary?: string;
  lastRunSentCount?: number;
  lastAutoRunAt?: string;
  lastAutoRunSummary?: string;
}

export interface EmailSmtpStoredConfig {
  enabled: boolean;
  providerPreset: 'uol_host' | 'gmail' | 'outlook' | 'custom';
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password?: string;
  fromName: string;
  fromEmail: string;
  replyTo?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestError?: string;
  autoReminders?: AutoRemindersConfig;
}

export interface StoredConnectorsVault {
  version: 1;
  updatedAt: string;
  googleDrive: GoogleDriveStoredConfig;
  gemini: GeminiStoredConfig;
  asaas: AsaasStoredConfig;
  whatsapp: WhatsappStoredConfig;
  emailSmtp: EmailSmtpStoredConfig;
  nfseNacional: NfseStoredConfig;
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
  emailSmtp: {
    enabled: false,
    providerPreset: 'uol_host',
    host: 'smtps.uhserver.com',
    port: 465,
    secure: true,
    user: 'contato@torresesilvaadvocacia.com.br',
    fromName: 'Torres & Silva Advogados Associados',
    fromEmail: 'contato@torresesilvaadvocacia.com.br',
    replyTo: 'contato@torresesilvaadvocacia.com.br',
    autoReminders: {
      enabled: false,
      agreementDaysBefore: [3, 0],
      hearingDaysBefore: [2, 0],
      copyOfficeEmail: 'contato@torresesilvaadvocacia.com.br',
    },
  },
  nfseNacional: {
    ...DEFAULT_NFSE_CONFIG,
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
    emailSmtp: {
      ...DEFAULT_CONNECTORS_VAULT.emailSmtp,
      ...(partial?.emailSmtp || {}),
      autoReminders: {
        ...DEFAULT_CONNECTORS_VAULT.emailSmtp.autoReminders!,
        ...(partial?.emailSmtp?.autoReminders || {}),
      },
    },
    nfseNacional: {
      ...DEFAULT_CONNECTORS_VAULT.nfseNacional,
      ...(partial?.nfseNacional || {}),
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

export interface GeminiCallResult {
  ok: boolean;
  model: string;
  status: number;
  json?: Record<string, unknown>;
  error?: string;
}

export function formatFriendlyGeminiError(status: number, rawError?: string): string {
  const detail = String(rawError || '').trim();
  if (status === 429 || /RESOURCE_EXHAUSTED|exceeded your current quota|rate-limits/i.test(detail)) {
    return 'A cota gratuita da API do Google Gemini atingiu o limite (erro 429) nos modelos disponíveis. Aguarde cerca de 1 minuto (limite por minuto) ou verifique sua cota diária/faturamento no Google AI Studio (aistudio.google.com). Se preferir, você pode preencher os campos manualmente.';
  }
  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(detail)) {
    return 'A chave da API do Google Gemini foi recusada (erro 401/403). Verifique ou atualize sua chave em Configurações → Conectores.';
  }
  if (status === 503 || status === 502 || status === 504) {
    return `O servidor da IA Gemini está temporariamente sobrecarregado (erro ${status}). Tente novamente em alguns segundos.`;
  }
  return `A IA Gemini retornou erro (${status}). ${detail.slice(0, 220)}`;
}

/**
 * Executa generateContent no Google Gemini com fallback automático entre modelos
 * e descoberta dinâmica via ListModels caso os nomes fixos retornem 404 ou 429.
 */
export async function callGeminiGenerateContent(params: {
  apiKey: string;
  preferredModel?: string;
  contents: unknown[];
  generationConfig?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<GeminiCallResult> {
  const { apiKey, preferredModel, contents, generationConfig, timeoutMs = 45000 } = params;

  const cleanPreferred =
    preferredModel && preferredModel !== 'auto' ? preferredModel.replace(/^models\//, '') : '';

  const fixedCandidates = Array.from(
    new Set(
      [
        cleanPreferred,
        process.env.GEMINI_MODEL?.trim()?.replace(/^models\//, '') || '',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash',
        'gemini-2.0-flash-lite',
        'gemini-3.5-flash',
        'gemini-3.5-flash-lite',
      ].filter(Boolean)
    )
  );

  const attemptModel = async (modelId: string) => {
    const cleanId = modelId.replace(/^models\//, '');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanId)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents,
        ...(generationConfig ? { generationConfig } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      return { ok: true as const, status: res.status, model: cleanId, json };
    }
    const errText = await res.text().catch(() => `HTTP ${res.status}`);
    return { ok: false as const, status: res.status, model: cleanId, error: errText };
  };

  let lastStatus = 502;
  let lastError = 'Nenhum modelo Gemini respondeu.';
  let lastModel = fixedCandidates[0] || 'gemini-2.5-flash';
  const tried = new Set<string>();

  // Códigos transitórios por modelo: 404 (inexistente/descontinuado), 429 (cota/rate limit do modelo), 500/502/503/504 (pico de demanda)
  const isRetryableOnNextModel = (status: number) =>
    status === 404 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;

  for (const candidate of fixedCandidates) {
    tried.add(candidate);
    lastModel = candidate;
    const res = await attemptModel(candidate);
    if (res.ok) {
      return res;
    }
    lastStatus = res.status;
    lastError = res.error;
    // Só interrompe imediatamente em erro definitivo (ex.: 400 payload inválido, 401/403 chave inválida)
    if (!isRetryableOnNextModel(res.status)) {
      return { ok: false, model: candidate, status: res.status, error: res.error };
    }
  }

  // Descoberta dinâmica via ListModels para sempre encontrar um modelo ativo na conta
  try {
    const listRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(10000),
    });
    if (listRes.ok) {
      const listJson = (await listRes.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      const eligible = (listJson.models || [])
        .filter((m) => {
          const name = (m.name || '').toLowerCase();
          return (
            name.includes('gemini') &&
            !name.includes('embedding') &&
            !name.includes('imagen') &&
            !name.includes('veo') &&
            !name.includes('tts') &&
            !name.includes('aqa') &&
            !name.includes('robotics') &&
            Array.isArray(m.supportedGenerationMethods) &&
            m.supportedGenerationMethods.includes('generateContent')
          );
        })
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter((id) => id && !tried.has(id));

      // Prioriza modelos Flash estáveis (sem -exp / -preview se houver estável)
      const ranked = [...eligible].sort((a, b) => {
        const score = (id: string) => {
          let s = 0;
          if (/flash/i.test(id)) s += 100;
          if (!/preview|exp|thinking|lite/i.test(id)) s += 20;
          if (/latest/i.test(id)) s += 10;
          return s;
        };
        return score(b) - score(a);
      });

      for (const dynModel of ranked.slice(0, 6)) {
        lastModel = dynModel;
        const res = await attemptModel(dynModel);
        if (res.ok) {
          return res;
        }
        lastStatus = res.status;
        lastError = res.error;
        if (!isRetryableOnNextModel(res.status)) {
          return { ok: false, model: dynModel, status: res.status, error: res.error };
        }
      }
    }
  } catch {
    // mantém último erro
  }

  return {
    ok: false,
    model: lastModel,
    status: lastStatus,
    error: lastError,
  };
}
