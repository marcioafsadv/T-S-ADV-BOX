import { NextResponse } from 'next/server';
import { normalizeDjenItem, type DjenRawItem } from '@/lib/djenUtils';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const numeroOab = (searchParams.get('numeroOab') || '').replace(/\D/g, '');
    const ufOab = (searchParams.get('ufOab') || 'SP').toUpperCase().trim();
    const dataInicio = searchParams.get('dataInicio') || '';
    const dataFim = searchParams.get('dataFim') || '';
    const pagina = searchParams.get('pagina') || '1';
    const itensPorPagina = searchParams.get('itensPorPagina') || '50';

    if (!numeroOab) {
      return NextResponse.json({ error: 'Informe o número da OAB.' }, { status: 400 });
    }

    const qs = new URLSearchParams({
      numeroOab,
      ufOab,
      pagina,
      itensPorPagina,
    });
    if (dataInicio) qs.set('dataDisponibilizacaoInicio', dataInicio);
    if (dataFim) qs.set('dataDisponibilizacaoFim', dataFim);

    const url = `https://comunicaapi.pje.jus.br/api/v1/comunicacao?${qs.toString()}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'TorresSilvaAdvBox/1.0',
      },
      signal: AbortSignal.timeout(20000),
    });

    if (res.status === 429) {
      return NextResponse.json(
        { error: 'Limite temporário do servidor do CNJ atingido (429). Aguarde 1 minuto e tente novamente.' },
        { status: 429 }
      );
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return NextResponse.json(
        { error: `DJEN CNJ retornou status ${res.status}. ${txt.slice(0, 160)}` },
        { status: 502 }
      );
    }

    const raw = (await res.json()) as { count?: number; items?: DjenRawItem[] };
    const items = Array.isArray(raw.items) ? raw.items.map(normalizeDjenItem) : [];

    return NextResponse.json({
      success: true,
      count: Number(raw.count || items.length),
      items,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Erro ao consultar o DJEN CNJ: ${msg}` },
      { status: 502 }
    );
  }
}
