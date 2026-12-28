import { NextResponse } from 'next/server';

const SERIES_MAP: Record<string, number> = {
  // Índices de correção monetária (% a.m.)
  'IPCA-E': 10764, // IPCA-15 / IPCA-E variação mensal (%)
  INPC: 188,       // INPC variação mensal (%)
  'IGP-M': 189,    // IGP-M variação mensal (%)
  SELIC: 4390,     // Taxa Selic acumulada no mês (%)
  // Séries oficiais BACEN — Taxas médias mensais de juros (% a.m.) para Revisional Bancária
  BACEN_VEICULOS: 25471,         // Aquisição de veículos PF (% a.m.)
  BACEN_PESSOAL: 25464,          // Crédito pessoal não consignado PF (% a.m.)
  BACEN_CONSIGNADO_INSS: 25468,  // Consignado INSS (% a.m.)
  BACEN_CONSIGNADO_TOTAL: 25470, // Consignado total PF (% a.m.)
  BACEN_IMOBILIARIO: 25497,      // Financiamento imobiliário taxas de mercado PF (% a.m.)
  BACEN_CARTAO_ROTATIVO: 25482,  // Cartão de crédito rotativo total PF (% a.m.)
  BACEN_CHEQUE_ESPECIAL: 25463,  // Cheque especial PF (% a.m.)
  BACEN_CAPITAL_GIRO_PJ: 25442,  // Capital de giro > 365 dias PJ (% a.m.)
};

function formatBcbDate(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return '01/01/2024';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const index = searchParams.get('index') || 'IPCA-E';
    const start = searchParams.get('start') || '';
    const end = searchParams.get('end') || '';

    const seriesId = SERIES_MAP[index];
    if (!seriesId) {
      return NextResponse.json({ error: 'Índice não suportado.' }, { status: 400 });
    }

    const dataInicial = formatBcbDate(start);
    const dataFinal = formatBcbDate(end);
    const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${seriesId}/dados?formato=json&dataInicial=${dataInicial}&dataFinal=${dataFinal}`;

    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `API do Banco Central retornou status ${res.status}.` },
        { status: 502 }
      );
    }

    const raw = (await res.json()) as { data: string; valor: string }[];
    const rates: Record<string, number> = {};

    (raw || []).forEach((row) => {
      // formato dd/mm/yyyy
      const parts = String(row.data || '').split('/');
      if (parts.length === 3) {
        const key = `${parts[2]}-${parts[1]}`; // YYYY-MM
        const num = Number(String(row.valor).replace(',', '.'));
        if (!Number.isNaN(num)) {
          rates[key] = num;
        }
      }
    });

    return NextResponse.json({ index, seriesId, rates, count: Object.keys(rates).length });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Não foi possível consultar o Banco Central: ${msg}` },
      { status: 502 }
    );
  }
}
