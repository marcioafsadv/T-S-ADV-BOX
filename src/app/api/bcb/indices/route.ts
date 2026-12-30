import { NextResponse } from 'next/server';

const SERIES_MAP: Record<string, number> = {
  // Índices oficiais de correção monetária (% a.m.)
  IPCA: 433,       // IPCA (IBGE) variação mensal (%) — Art. 389, parágrafo único, CC (Lei 14.905/2024)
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

async function fetchBcbSeriesMonthly(
  seriesId: number,
  dataInicial: string,
  dataFinal: string
): Promise<Record<string, number>> {
  const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${seriesId}/dados?formato=json&dataInicial=${dataInicial}&dataFinal=${dataFinal}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`API do Banco Central (série ${seriesId}) retornou status ${res.status}.`);
  }
  const raw = (await res.json()) as { data: string; valor: string }[];
  const rates: Record<string, number> = {};
  (raw || []).forEach((row) => {
    const parts = String(row.data || '').split('/');
    if (parts.length === 3) {
      const key = `${parts[2]}-${parts[1]}`; // YYYY-MM
      const num = Number(String(row.valor).replace(',', '.'));
      if (!Number.isNaN(num)) {
        rates[key] = num;
      }
    }
  });
  return rates;
}

/**
 * Fórmula oficial da Taxa Legal (Art. 406 CC / Lei nº 14.905/2024 / Res. CMN nº 5.171/2024 / STJ Tema 1368):
 * Taxa Legal mensal = max(0, ((1 + SELIC_m) / (1 + IPCA_m) - 1) * 100)
 */
function computeTaxaLegalPct(selicPct: number, ipcaPct: number): number {
  const factor = (1 + selicPct / 100) / (1 + ipcaPct / 100) - 1;
  return Math.max(0, Number((factor * 100).toFixed(6)));
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const index = searchParams.get('index') || 'IPCA-E';
    const start = searchParams.get('start') || searchParams.get('startDate') || '';
    const end = searchParams.get('end') || searchParams.get('endDate') || '';

    const dataInicial = formatBcbDate(start);
    const dataFinal = formatBcbDate(end);

    // Série composta oficial: Taxa Legal (Art. 406 CC / Lei 14.905/24 + STJ Tema 1368 = SELIC − IPCA)
    if (index === 'TAXA_LEGAL') {
      const [selicRates, ipcaRates] = await Promise.all([
        fetchBcbSeriesMonthly(SERIES_MAP.SELIC, dataInicial, dataFinal),
        fetchBcbSeriesMonthly(SERIES_MAP.IPCA, dataInicial, dataFinal),
      ]);

      const allMonths = Array.from(
        new Set([...Object.keys(selicRates), ...Object.keys(ipcaRates)])
      ).sort();
      const rates: Record<string, number> = {};

      for (const monthKey of allMonths) {
        if (typeof selicRates[monthKey] === 'number' && typeof ipcaRates[monthKey] === 'number') {
          rates[monthKey] = computeTaxaLegalPct(selicRates[monthKey], ipcaRates[monthKey]);
        }
      }

      return NextResponse.json({
        index: 'TAXA_LEGAL',
        seriesId: '4390-433',
        rates,
        ipcaRates,
        selicRates,
        count: Object.keys(rates).length,
      });
    }

    const seriesId = SERIES_MAP[index];
    if (!seriesId) {
      return NextResponse.json({ error: 'Índice não suportado.' }, { status: 400 });
    }

    const rates = await fetchBcbSeriesMonthly(seriesId, dataInicial, dataFinal);
    return NextResponse.json({ index, seriesId, rates, count: Object.keys(rates).length });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Não foi possível consultar o Banco Central: ${msg}` },
      { status: 502 }
    );
  }
}
