import { NextResponse } from 'next/server';
import { findEnvelopeByVerificationCode } from '@/lib/signatureServerStore';
import { maskCpfCnpj } from '@/lib/signatureTypes';

export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const { envelope } = await findEnvelopeByVerificationCode(code);

    if (!envelope) {
      return NextResponse.json(
        { error: 'Nenhum documento encontrado com este código de verificação.' },
        { status: 404 }
      );
    }

    // Retorno público seguro para conferência judicial/cartorária (sem expor tokens nem PDFs sensíveis privados)
    return NextResponse.json({
      verification_code: envelope.verification_code,
      title: envelope.title,
      doc_type: envelope.doc_type,
      status: envelope.status,
      document_hash: envelope.document_hash,
      final_hash: envelope.final_hash,
      created_at: envelope.created_at,
      completed_at: envelope.completed_at,
      office_snapshot: {
        office_name: envelope.office_snapshot?.office_name || 'Torres & Silva Advogados Associados',
        cnpj: envelope.office_snapshot?.cnpj || '',
        oab_society_number: envelope.office_snapshot?.oab_society_number || '',
        logo_url: envelope.office_snapshot?.logo_url || '/logo-torres-silva.jpg',
      },
      signers: (envelope.signers || []).map((s) => ({
        id: s.id,
        name: s.name,
        role: s.role,
        status: s.status,
        masked_cpf: maskCpfCnpj(s.cpf_confirmed || s.cpf_cnpj),
        signed_at_br: s.signed_at_br,
        ip_address: s.ip_address,
        signer_hash: s.signer_hash,
        has_selfie: !!s.selfie_image,
        geolocation: s.geolocation || null,
      })),
      audit_trail: envelope.audit_trail || [],
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
