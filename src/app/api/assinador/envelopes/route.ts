import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  deleteEnvelopeById,
  extractClientIp,
  formatBrasiliaDateTime,
  generateSigningToken,
  generateVerificationCode,
  insertEnvelope,
  listAllEnvelopes,
  sha256Hex,
  updateEnvelopeById,
} from '@/lib/signatureServerStore';
import type {
  SignatureAuditEvent,
  SignatureDocType,
  SignatureEnvelope,
  SignatureSigner,
  SignerRole,
} from '@/lib/signatureTypes';
import type { OfficeSettings } from '@/lib/types';

async function resolveOptionalLawyerUser(request: Request): Promise<{ id: string | null; name: string }> {
  try {
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jeupiqasngjfdurrdbjs.supabase.co';
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!token || !anonKey) return { id: null, name: 'Advogado Responsável' };

    const anon = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data } = await anon.auth.getUser(token);
    if (!data?.user) return { id: null, name: 'Advogado Responsável' };
    return {
      id: data.user.id,
      name: String(data.user.user_metadata?.full_name || data.user.email || 'Advogado Responsável'),
    };
  } catch {
    return { id: null, name: 'Advogado Responsável' };
  }
}

export async function GET() {
  try {
    const { envelopes, storageMode } = await listAllEnvelopes();
    return NextResponse.json({ envelopes, storageMode });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

interface IncomingSignerInput {
  name: string;
  cpf_cnpj?: string;
  email?: string;
  whatsapp?: string;
  role?: SignerRole;
  require_selfie?: boolean;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      title?: string;
      doc_type?: SignatureDocType;
      document_text?: string;
      pdf_data_url?: string;
      pdf_filename?: string;
      office_snapshot?: Partial<OfficeSettings>;
      signers?: IncomingSignerInput[];
      client_name?: string;
      client_folder_id?: string;
    };

    const title = String(body.title || '').trim();
    if (!title) {
      return NextResponse.json({ error: 'Informe o título do documento.' }, { status: 400 });
    }

    const docText = typeof body.document_text === 'string' ? body.document_text.trim() : '';
    const pdfDataUrl = typeof body.pdf_data_url === 'string' ? body.pdf_data_url.trim() : '';
    if (!docText && !pdfDataUrl) {
      return NextResponse.json(
        { error: 'Anexe um arquivo PDF ou informe o conteúdo do documento.' },
        { status: 400 }
      );
    }

    const incomingSigners = Array.isArray(body.signers) ? body.signers : [];
    const validSigners = incomingSigners.filter((s) => String(s?.name || '').trim().length > 0);
    if (validSigners.length === 0) {
      return NextResponse.json(
        { error: 'Adicione pelo menos um signatário para assinar o documento.' },
        { status: 400 }
      );
    }

    const caller = await resolveOptionalLawyerUser(request);
    const ip = extractClientIp(request);
    const now = new Date();
    const nowIso = now.toISOString();
    const nowBr = formatBrasiliaDateTime(now);

    // Hash criptográfico SHA-256 do conteúdo original
    const hashPayload = pdfDataUrl
      ? `PDF::${body.pdf_filename || title}::${pdfDataUrl}`
      : `TEXT::${title}::${docText}`;
    const documentHash = sha256Hex(hashPayload);

    const signers: SignatureSigner[] = validSigners.map((s, idx) => ({
      id: `sig-${idx + 1}-${crypto.randomBytes(4).toString('hex')}`,
      token: generateSigningToken(),
      name: String(s.name).trim(),
      cpf_cnpj: String(s.cpf_cnpj || '').trim(),
      email: String(s.email || '').trim(),
      whatsapp: String(s.whatsapp || '').trim(),
      role: s.role || 'parte',
      require_selfie: !!s.require_selfie,
      status: 'pendente',
    }));

    const auditTrail: SignatureAuditEvent[] = [
      {
        id: `aud-${crypto.randomBytes(4).toString('hex')}`,
        event: 'created',
        at: nowIso,
        at_br: nowBr,
        actor: caller.name,
        ip,
        details: `Envelope criado com ${signers.length} signatário(s). Hash SHA-256 inicial gerado: ${documentHash.slice(0, 16)}...`,
      },
    ];

    const envelope: SignatureEnvelope = {
      id: crypto.randomUUID(),
      verification_code: generateVerificationCode(),
      title,
      doc_type: body.doc_type || (pdfDataUrl ? 'pdf_avulso' : 'contrato'),
      document_text: docText || null,
      pdf_data_url: pdfDataUrl || null,
      pdf_filename: body.pdf_filename || null,
      document_hash: documentHash,
      final_hash: null,
      status: 'aguardando',
      office_snapshot: body.office_snapshot || {},
      signers,
      audit_trail: auditTrail,
      client_name: body.client_name || signers[0]?.name || null,
      client_folder_id: body.client_folder_id || null,
      created_by: caller.id,
      created_at: nowIso,
      updated_at: nowIso,
      completed_at: null,
    };

    const { saved, storageMode } = await insertEnvelope(envelope);
    return NextResponse.json({ envelope: saved, storageMode }, { status: 201 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as { id?: string; action?: 'cancel' };
    if (!body.id) {
      return NextResponse.json({ error: 'ID do envelope é obrigatório.' }, { status: 400 });
    }

    if (body.action === 'cancel') {
      const { envelopes } = await listAllEnvelopes();
      const target = envelopes.find((e) => e.id === body.id);
      if (!target) {
        return NextResponse.json({ error: 'Envelope não encontrado.' }, { status: 404 });
      }
      const caller = await resolveOptionalLawyerUser(request);
      const now = new Date();
      const nextAudit: SignatureAuditEvent[] = [
        ...(target.audit_trail || []),
        {
          id: `aud-${crypto.randomBytes(4).toString('hex')}`,
          event: 'cancelled',
          at: now.toISOString(),
          at_br: formatBrasiliaDateTime(now),
          actor: caller.name,
          ip: extractClientIp(request),
          details: 'Envelope cancelado pelo escritório. Links de assinatura desativados.',
        },
      ];
      const { updated, storageMode } = await updateEnvelopeById(body.id, {
        status: 'cancelado',
        audit_trail: nextAudit,
      });
      return NextResponse.json({ envelope: updated, storageMode });
    }

    return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Informe o parâmetro id.' }, { status: 400 });
    }
    const { deleted, storageMode } = await deleteEnvelopeById(id);
    return NextResponse.json({ deleted, storageMode });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
