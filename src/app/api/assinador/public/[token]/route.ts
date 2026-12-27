import crypto from 'crypto';
import { NextResponse } from 'next/server';
import {
  extractClientIp,
  findEnvelopeBySignerToken,
  formatBrasiliaDateTime,
  sha256Hex,
  updateEnvelopeById,
} from '@/lib/signatureServerStore';
import {
  maskCpfCnpj,
  type EnvelopeStatus,
  type PublicSigningPayload,
  type SignatureAuditEvent,
  type SignatureEnvelope,
  type SignaturePlacement,
  type SignatureSigner,
} from '@/lib/signatureTypes';

function buildPublicPayload(
  envelope: SignatureEnvelope,
  signer: SignatureSigner
): PublicSigningPayload {
  // Nunca expõe o token privado de nenhum signatário
  const { token: _omittedToken, ...safeCurrentSigner } = signer;
  void _omittedToken;

  return {
    envelope: {
      id: envelope.id,
      verification_code: envelope.verification_code,
      title: envelope.title,
      doc_type: envelope.doc_type,
      document_text: envelope.document_text,
      pdf_data_url: envelope.pdf_data_url,
      pdf_filename: envelope.pdf_filename,
      document_hash: envelope.document_hash,
      final_hash: envelope.final_hash,
      status: envelope.status,
      office_snapshot: envelope.office_snapshot || {},
      created_at: envelope.created_at,
      completed_at: envelope.completed_at,
      audit_trail: envelope.audit_trail || [],
    },
    currentSigner: safeCurrentSigner,
    allSigners: (envelope.signers || []).map((s) => ({
      id: s.id,
      name: s.name,
      role: s.role,
      status: s.status,
      masked_cpf: maskCpfCnpj(s.cpf_confirmed || s.cpf_cnpj),
      signed_at_br: s.signed_at_br,
      signature_image: s.signature_image,
      rubric_image: s.rubric_image,
      rubric_on_other_pages: s.rubric_on_other_pages,
      signature_placement: s.signature_placement,
      signer_hash: s.signer_hash,
      ip_address: s.ip_address,
    })),
  };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const { envelope } = await findEnvelopeBySignerToken(token);
    if (!envelope) {
      return NextResponse.json(
        { error: 'Link de assinatura inválido ou documento removido.' },
        { status: 404 }
      );
    }

    const signer = envelope.signers.find((s) => s.token === token);
    if (!signer) {
      return NextResponse.json({ error: 'Signatário não encontrado.' }, { status: 404 });
    }

    // Registra a primeira visualização na trilha de auditoria (evita duplicatas repetitivas)
    const alreadyLoggedOpen = (envelope.audit_trail || []).some(
      (ev) => ev.event === 'link_opened' && ev.actor === signer.name
    );

    let resolvedEnvelope = envelope;
    if (!alreadyLoggedOpen && envelope.status !== 'cancelado' && signer.status === 'pendente') {
      const now = new Date();
      const nextAudit: SignatureAuditEvent[] = [
        ...(envelope.audit_trail || []),
        {
          id: `aud-${crypto.randomBytes(4).toString('hex')}`,
          event: 'link_opened',
          at: now.toISOString(),
          at_br: formatBrasiliaDateTime(now),
          actor: signer.name,
          ip: extractClientIp(request),
          details: 'Link exclusivo de assinatura visualizado pelo signatário.',
        },
      ];
      const { updated } = await updateEnvelopeById(envelope.id, { audit_trail: nextAudit });
      if (updated) resolvedEnvelope = updated;
    }

    return NextResponse.json(buildPublicPayload(resolvedEnvelope, signer));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const { envelope } = await findEnvelopeBySignerToken(token);
    if (!envelope) {
      return NextResponse.json({ error: 'Envelope não encontrado.' }, { status: 404 });
    }

    if (envelope.status === 'cancelado') {
      return NextResponse.json(
        { error: 'Este documento foi cancelado pelo escritório e não aceita mais assinaturas.' },
        { status: 400 }
      );
    }

    const signerIndex = envelope.signers.findIndex((s) => s.token === token);
    if (signerIndex < 0) {
      return NextResponse.json({ error: 'Signatário não localizado.' }, { status: 404 });
    }

    const signer = envelope.signers[signerIndex];
    if (signer.status === 'assinado') {
      return NextResponse.json(
        { error: 'Você já assinou este documento anteriormente.' },
        { status: 409 }
      );
    }

    const body = (await request.json()) as {
      cpf_confirmed?: string;
      signature_mode?: 'draw' | 'type' | 'upload';
      signature_image?: string;
      signature_typed_name?: string;
      rubric_image?: string;
      rubric_on_other_pages?: boolean;
      signature_placement?: SignaturePlacement;
      selfie_image?: string;
      geolocation?: string;
      accepted_mp_terms?: boolean;
    };

    if (!body.accepted_mp_terms) {
      return NextResponse.json(
        { error: 'É obrigatório declarar ciência e concordância com a assinatura eletrônica.' },
        { status: 400 }
      );
    }

    const signatureImg = String(body.signature_image || '').trim();
    if (!signatureImg.startsWith('data:image/')) {
      return NextResponse.json(
        { error: 'Por favor, desenhe ou confirme sua assinatura antes de finalizar.' },
        { status: 400 }
      );
    }

    const cpfTyped = String(body.cpf_confirmed || '').trim();
    const cpfDigits = cpfTyped.replace(/\D/g, '');
    if (cpfDigits.length !== 11 && cpfDigits.length !== 14) {
      return NextResponse.json(
        { error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para validar sua identidade.' },
        { status: 400 }
      );
    }

    // Se o advogado já cadastrou CPF/CNPJ para o signatário, confere se bate
    const expectedDigits = String(signer.cpf_cnpj || '').replace(/\D/g, '');
    if ((expectedDigits.length === 11 || expectedDigits.length === 14) && expectedDigits !== cpfDigits) {
      return NextResponse.json(
        { error: 'O CPF/CNPJ digitado não corresponde ao cadastro do signatário deste documento.' },
        { status: 400 }
      );
    }

    if (signer.require_selfie && !String(body.selfie_image || '').startsWith('data:image/')) {
      return NextResponse.json(
        { error: 'Este documento exige o envio de uma selfie de confirmação de identidade.' },
        { status: 400 }
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const nowBr = formatBrasiliaDateTime(now);
    const clientIp = extractClientIp(request);
    const userAgent = (request.headers.get('user-agent') || 'Navegador Web').slice(0, 220);

    const sanitizedPlacement: SignaturePlacement | undefined =
      body.signature_placement &&
      typeof body.signature_placement.page === 'number' &&
      typeof body.signature_placement.xPct === 'number' &&
      typeof body.signature_placement.yPct === 'number'
        ? {
            page: Math.max(1, Math.min(200, Math.round(body.signature_placement.page))),
            xPct: Math.max(5, Math.min(95, Number(body.signature_placement.xPct.toFixed(2)))),
            yPct: Math.max(5, Math.min(95, Number(body.signature_placement.yPct.toFixed(2)))),
            widthPct: Math.max(
              10,
              Math.min(55, Number((body.signature_placement.widthPct || 26).toFixed(2)))
            ),
          }
        : undefined;

    const rubricImg = String(body.rubric_image || '').startsWith('data:image/')
      ? String(body.rubric_image)
      : undefined;
    const rubricOnOtherPages = !!(rubricImg && body.rubric_on_other_pages !== false);

    // Hash criptográfico único deste ato de assinatura (vincula documento + signatário + IP + data/hora + assinatura + rubrica + posição)
    const signerHash = sha256Hex(
      [
        envelope.document_hash,
        signer.id,
        signer.name,
        cpfDigits,
        nowIso,
        clientIp,
        signatureImg.slice(0, 128),
        rubricImg ? rubricImg.slice(0, 64) : '',
        sanitizedPlacement ? `${sanitizedPlacement.page}:${sanitizedPlacement.xPct}:${sanitizedPlacement.yPct}` : '',
      ].join('|')
    );

    const resolvedMode: 'draw' | 'type' | 'upload' =
      body.signature_mode === 'upload'
        ? 'upload'
        : body.signature_mode === 'type'
          ? 'type'
          : 'draw';

    const updatedSigner: SignatureSigner = {
      ...signer,
      status: 'assinado',
      signed_at: nowIso,
      signed_at_br: nowBr,
      signature_mode: resolvedMode,
      signature_image: signatureImg,
      signature_typed_name: body.signature_typed_name || signer.name,
      rubric_image: rubricImg,
      rubric_on_other_pages: rubricOnOtherPages,
      signature_placement: sanitizedPlacement,
      selfie_image: body.selfie_image?.startsWith('data:image/') ? body.selfie_image : undefined,
      ip_address: clientIp,
      user_agent: userAgent,
      geolocation: body.geolocation ? String(body.geolocation).slice(0, 120) : undefined,
      cpf_confirmed: cpfTyped,
      accepted_mp_terms: true,
      signer_hash: signerHash,
    };

    const nextSigners = envelope.signers.map((s, i) => (i === signerIndex ? updatedSigner : s));
    const allSigned = nextSigners.every((s) => s.status === 'assinado');
    const nextStatus: EnvelopeStatus = allSigned ? 'assinado' : 'parcial';

    const modeDesc =
      resolvedMode === 'upload'
        ? 'imagem de assinatura importada'
        : resolvedMode === 'draw'
          ? 'manuscrita em tela'
          : 'tipográfica';

    const nextAudit: SignatureAuditEvent[] = [
      ...(envelope.audit_trail || []),
      {
        id: `aud-${crypto.randomBytes(4).toString('hex')}`,
        event: 'signed',
        at: nowIso,
        at_br: nowBr,
        actor: updatedSigner.name,
        ip: clientIp,
        details: `Assinado eletronicamente (${modeDesc}), CPF/CNPJ ${maskCpfCnpj(cpfTyped)}${rubricOnOtherPages ? ', com rubrica nas páginas' : ''}${sanitizedPlacement ? `, pág. ${sanitizedPlacement.page}` : ''}${updatedSigner.selfie_image ? ', com selfie' : ''}${updatedSigner.geolocation ? `, GPS ${updatedSigner.geolocation}` : ''}. Hash do ato: ${signerHash.slice(0, 16)}...`,
      },
    ];

    let finalHash = envelope.final_hash || null;
    let completedAt = envelope.completed_at || null;

    if (allSigned) {
      finalHash = sha256Hex(
        [
          envelope.document_hash,
          ...nextSigners.map((s) => s.signer_hash || ''),
          nowIso,
        ].join('|')
      );
      completedAt = nowIso;
      nextAudit.push({
        id: `aud-${crypto.randomBytes(4).toString('hex')}`,
        event: 'completed',
        at: nowIso,
        at_br: nowBr,
        actor: 'Sistema Assinador Jurídico',
        ip: clientIp,
        details: `Todas as ${nextSigners.length} assinatura(s) concluídas. Selo final SHA-256: ${finalHash.slice(0, 20)}...`,
      });
    }

    const { updated } = await updateEnvelopeById(envelope.id, {
      signers: nextSigners,
      status: nextStatus,
      final_hash: finalHash,
      completed_at: completedAt,
      audit_trail: nextAudit,
    });

    const finalEnvelope = updated || {
      ...envelope,
      signers: nextSigners,
      status: nextStatus,
      final_hash: finalHash,
      completed_at: completedAt,
      audit_trail: nextAudit,
    };

    return NextResponse.json(buildPublicPayload(finalEnvelope, updatedSigner));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
