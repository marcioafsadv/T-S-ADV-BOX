import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SignatureEnvelope } from '@/lib/signatureTypes';

const FALLBACK_FILE = path.join(os.tmpdir(), 'ts_advbox_signature_envelopes_v1.json');

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function generateSigningToken(): string {
  return crypto.randomBytes(18).toString('hex');
}

export function generateVerificationCode(): string {
  const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `TS-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function formatBrasiliaDateTime(date = new Date()): string {
  try {
    return (
      date.toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }) + ' (Horário de Brasília)'
    );
  } catch {
    return date.toISOString();
  }
}

export function extractClientIp(request: Request): string {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip') || request.headers.get('cf-connecting-ip');
  if (realIp) return realIp.trim();
  return '127.0.0.1 (Localhost)';
}

function getAdminClient(): SupabaseClient | null {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jeupiqasngjfdurrdbjs.supabase.co';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  return createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function readLocalEnvelopes(): SignatureEnvelope[] {
  try {
    if (!fs.existsSync(FALLBACK_FILE)) return [];
    const raw = fs.readFileSync(FALLBACK_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SignatureEnvelope[]) : [];
  } catch {
    return [];
  }
}

function writeLocalEnvelopes(list: SignatureEnvelope[]): void {
  try {
    fs.writeFileSync(FALLBACK_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch {
    // ignora
  }
}

function isMissingTableError(msg: string): boolean {
  return /relation|does not exist|schema cache|signature_envelopes/i.test(msg || '');
}

export async function listAllEnvelopes(): Promise<{
  envelopes: SignatureEnvelope[];
  storageMode: 'supabase' | 'local';
}> {
  const admin = getAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from('signature_envelopes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    if (!error && data) {
      return { envelopes: data as SignatureEnvelope[], storageMode: 'supabase' };
    }
    if (error && !isMissingTableError(error.message)) {
      console.warn('Erro ao listar signature_envelopes:', error.message);
    }
  }
  const local = readLocalEnvelopes().sort((a, b) =>
    (b.created_at || '').localeCompare(a.created_at || '')
  );
  return { envelopes: local, storageMode: 'local' };
}

export async function insertEnvelope(envelope: SignatureEnvelope): Promise<{
  saved: SignatureEnvelope;
  storageMode: 'supabase' | 'local';
}> {
  const admin = getAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from('signature_envelopes')
      .insert(envelope)
      .select()
      .single();
    if (!error && data) {
      return { saved: data as SignatureEnvelope, storageMode: 'supabase' };
    }
    if (error && !isMissingTableError(error.message)) {
      throw new Error(error.message);
    }
  }
  const current = readLocalEnvelopes();
  const next = [envelope, ...current.filter((e) => e.id !== envelope.id)];
  writeLocalEnvelopes(next);
  return { saved: envelope, storageMode: 'local' };
}

export async function updateEnvelopeById(
  id: string,
  patch: Partial<SignatureEnvelope>
): Promise<{
  updated: SignatureEnvelope | null;
  storageMode: 'supabase' | 'local';
}> {
  const withUpdatedAt = { ...patch, updated_at: new Date().toISOString() };
  const admin = getAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from('signature_envelopes')
      .update(withUpdatedAt)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) {
      return { updated: data as SignatureEnvelope, storageMode: 'supabase' };
    }
    if (error && !isMissingTableError(error.message)) {
      throw new Error(error.message);
    }
  }

  const current = readLocalEnvelopes();
  let found: SignatureEnvelope | null = null;
  const next = current.map((env) => {
    if (env.id !== id) return env;
    found = { ...env, ...withUpdatedAt };
    return found;
  });
  if (found) writeLocalEnvelopes(next);
  return { updated: found, storageMode: 'local' };
}

export async function deleteEnvelopeById(id: string): Promise<{
  deleted: boolean;
  storageMode: 'supabase' | 'local';
}> {
  const admin = getAdminClient();
  if (admin) {
    const { error } = await admin.from('signature_envelopes').delete().eq('id', id);
    if (!error) {
      return { deleted: true, storageMode: 'supabase' };
    }
    if (!isMissingTableError(error.message)) {
      throw new Error(error.message);
    }
  }
  const current = readLocalEnvelopes();
  const next = current.filter((e) => e.id !== id);
  writeLocalEnvelopes(next);
  return { deleted: next.length < current.length, storageMode: 'local' };
}

export async function findEnvelopeBySignerToken(token: string): Promise<{
  envelope: SignatureEnvelope | null;
  storageMode: 'supabase' | 'local';
}> {
  const clean = (token || '').trim();
  if (!clean) return { envelope: null, storageMode: 'local' };

  const { envelopes, storageMode } = await listAllEnvelopes();
  const found =
    envelopes.find((env) =>
      Array.isArray(env.signers) && env.signers.some((s) => s.token === clean)
    ) || null;
  return { envelope: found, storageMode };
}

export async function findEnvelopeByVerificationCode(code: string): Promise<{
  envelope: SignatureEnvelope | null;
  storageMode: 'supabase' | 'local';
}> {
  const clean = (code || '').trim().toUpperCase();
  if (!clean) return { envelope: null, storageMode: 'local' };

  const admin = getAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from('signature_envelopes')
      .select('*')
      .eq('verification_code', clean)
      .maybeSingle();
    if (!error && data) {
      return { envelope: data as SignatureEnvelope, storageMode: 'supabase' };
    }
  }

  const local = readLocalEnvelopes();
  const found =
    local.find((e) => (e.verification_code || '').toUpperCase() === clean) || null;
  return { envelope: found, storageMode: 'local' };
}
