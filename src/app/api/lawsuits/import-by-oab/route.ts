import { NextResponse } from 'next/server';
import { normalizeDjenItem, type DjenRawItem } from '@/lib/djenUtils';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const oabNumber = String(body.oabNumber || '').replace(/\D/g, '');
    const oabUf = String(body.oabUf || 'SP').toUpperCase().trim();
    const dataInicio = String(body.dataInicio || '').trim();
    const dataFim = String(body.dataFim || '').trim();

    if (!oabNumber) {
      return NextResponse.json(
        { success: false, error: 'Informe o número da OAB (apenas dígitos).' },
        { status: 400 }
      );
    }

    const qsBase = new URLSearchParams({
      numeroOab: oabNumber,
      ufOab: oabUf,
      itensPorPagina: '50',
    });
    if (dataInicio) qsBase.set('dataDisponibilizacaoInicio', dataInicio);
    if (dataFim) qsBase.set('dataDisponibilizacaoFim', dataFim);

    // Busca até 2 páginas (100 publicações recentes) no DJEN Oficial do CNJ
    const allRaw: DjenRawItem[] = [];
    let totalCount = 0;

    for (const pagina of ['1', '2']) {
      const qs = new URLSearchParams(qsBase);
      qs.set('pagina', pagina);
      const url = `https://comunicaapi.pje.jus.br/api/v1/comunicacao?${qs.toString()}`;

      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'TorresSilvaAdvBox/1.0',
        },
        signal: AbortSignal.timeout(20000),
      });

      if (response.status === 429) {
        return NextResponse.json(
          { success: false, error: 'Limite de consultas do CNJ atingido temporariamente (429). Aguarde 1 minuto.' },
          { status: 429 }
        );
      }

      if (!response.ok) {
        if (pagina === '1') {
          const errorText = await response.text().catch(() => '');
          throw new Error(`DJEN CNJ retornou status ${response.status}: ${errorText.slice(0, 150)}`);
        }
        break;
      }

      const data = (await response.json()) as { count?: number; items?: DjenRawItem[] };
      if (pagina === '1') totalCount = Number(data.count || 0);
      const pageItems = Array.isArray(data.items) ? data.items : [];
      allRaw.push(...pageItems);

      if (pageItems.length < 50) break;
    }

    // Deduplica por número de processo CNJ preservando a publicação mais recente
    const byProcess = new Map<
      string,
      {
        process_number: string;
        court: string;
        comarca: string;
        lawsuit_class: string;
        status: 'Ativo';
        active_parties: string | null;
        passive_parties: string | null;
        last_publication_date: string;
        last_publication_summary: string;
        publications_count: number;
      }
    >();

    for (const rawItem of allRaw) {
      const pub = normalizeDjenItem(rawItem);
      const key = pub.numero_processo_limpo || pub.processo_cnj;
      if (!key) continue;

      const existing = byProcess.get(key);
      if (existing) {
        existing.publications_count += 1;
        if (!existing.active_parties && pub.polo_ativo) existing.active_parties = pub.polo_ativo;
        if (!existing.passive_parties && pub.polo_passivo) existing.passive_parties = pub.polo_passivo;
      } else {
        byProcess.set(key, {
          process_number: pub.processo_cnj || key,
          court: pub.orgao || 'Órgão Julgador',
          comarca: pub.tribunal || oabUf,
          lawsuit_class: pub.classe || 'Processo Judicial',
          status: 'Ativo',
          active_parties: pub.polo_ativo || null,
          passive_parties: pub.polo_passivo || null,
          last_publication_date: pub.data_br || pub.data_disponibilizacao,
          last_publication_summary: pub.texto_limpo.slice(0, 180),
          publications_count: 1,
        });
      }
    }

    return NextResponse.json({
      success: true,
      source: 'DJEN_CNJ',
      totalPublications: totalCount,
      processos: Array.from(byProcess.values()),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { success: false, error: `Erro ao consultar DJEN/CNJ pela OAB: ${msg}` },
      { status: 502 }
    );
  }
}
