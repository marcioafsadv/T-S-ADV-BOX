import { NextResponse } from 'next/server';
import { TORRES_SILVA_FULL_CONFIG } from '@/lib/officeConfig';
import {
  generateCivelNativePdfBuffer,
  type CivelNativePdfOptions,
} from '@/lib/civel/civelNativePdf';
import { calculateCivelExecution } from '@/lib/civel/calculatorEngine';
import type { CivelFormState } from '@/lib/civel/schema';
import type { OfficeSettings } from '@/lib/types';

export const runtime = 'nodejs';

function safePdfName(raw: string): string {
  const clean = String(raw || 'Demonstrativo_Calculo_Torres_Silva')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 _-]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80);
  return `${clean || 'Demonstrativo_Calculo_Torres_Silva'}.pdf`;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Partial<CivelNativePdfOptions> & {
      title?: string;
      bcbRates?: Record<string, number>;
      taxaLegalRates?: Record<string, number>;
    };

    if (!body?.state) {
      return NextResponse.json(
        { error: 'Parâmetros do cálculo cível ausentes.' },
        { status: 400 }
      );
    }

    const state = body.state as CivelFormState;
    const result =
      body.result ||
      calculateCivelExecution(state, body.bcbRates || {}, body.taxaLegalRates || {});
    const office: OfficeSettings = {
      ...TORRES_SILVA_FULL_CONFIG,
      ...(body.office || {}),
    };

    const pdfBuf = generateCivelNativePdfBuffer({
      state,
      result,
      office,
      assumptions: Array.isArray(body.assumptions) ? body.assumptions : [],
      attachmentHashes: Array.isArray(body.attachmentHashes) ? body.attachmentHashes : [],
      auditHash: body.auditHash || null,
      auditTimestamp: body.auditTimestamp || new Date().toLocaleString('pt-BR'),
    });

    const filename = safePdfName(body.title || 'DEMONSTRATIVO_CALCULO');

    return new NextResponse(new Uint8Array(pdfBuf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Erro ao gerar PDF do Demonstrativo de Cálculo.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
