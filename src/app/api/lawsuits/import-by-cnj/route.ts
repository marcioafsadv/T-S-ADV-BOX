import { NextResponse } from 'next/server';
import { aggregateDjenProcessItems, formatCnjMask, type DjenRawItem } from '@/lib/djenUtils';
import { parseEsajHtml } from '@/lib/esajTextParser';

interface DatajudParte {
  nome?: string;
  polo?: string;
  tipoParticipacao?: string;
}

interface DatajudMovimento {
  nome?: string;
  complemento?: string;
  dataHora?: string;
}

interface DatajudSource {
  orgaoJulgador?: { nome?: string };
  tribunal?: string;
  classe?: { nome?: string };
  valorCausa?: number | string;
  dadosBasicos?: { valorCausa?: number | string };
  dataHoraDistribuicao?: string;
  dataAjuizamento?: string;
  partes?: DatajudParte[];
  movimentos?: DatajudMovimento[];
}

function formatMoneyValueBr(raw: number | string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return `R$ ${raw.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  const s = String(raw).trim();
  if (!s) return null;
  const cleaned = s.replace(/[^\d.,]/g, '');
  if (!cleaned) return null;
  const normalized =
    cleaned.includes(',') && cleaned.includes('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.includes(',')
        ? cleaned.replace(',', '.')
        : cleaned;
  const num = Number.parseFloat(normalized);
  if (!Number.isFinite(num) || num <= 0) return null;
  return `R$ ${num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function extractValueOfCauseFromDjenItems(items: DjenRawItem[]): string | null {
  const patterns = [
    /valor\s+da\s+causa\s*(?:de|:|em|é|foi|fixado\s+em|arbitrado\s+em)?\s*R\$\s*([\d.]+,\d{2})/i,
    /(?:d[ée]bito\s+exequendo|valor\s+do\s+d[ée]bito|d[ée]bito\s+no\s+valor\s+de|execu[çc][ãa]o\s+no\s+valor\s+de|valor\s+atualizado\s+de|quantia\s+(?:de|certa\s+de)|import[âa]ncia\s+de)\s*R\$\s*([\d.]+,\d{2})/i,
    /efetuar\s+o\s+pagamento\s+(?:da\s+d[íi]vida|do\s+d[ée]bito|do\s+valor)?\s*(?:de|no\s+valor\s+de)?\s*R\$\s*([\d.]+,\d{2})/i,
  ];
  for (const it of items) {
    const text = String(it.texto || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    if (!text) continue;
    for (const re of patterns) {
      const m = text.match(re);
      if (m?.[1]) {
        const formatted = formatMoneyValueBr(m[1]);
        if (formatted) return formatted;
      }
    }
  }
  return null;
}

interface MovementOut {
  title: string;
  description_leiga: string;
  event_date: string;
}

interface NormalizedLawsuitLookup {
  process_number: string;
  court: string | null;
  comarca: string | null;
  lawsuit_class: string | null;
  value_of_cause: string | null;
  distribution_date: string | null;
  active_parties: string | null;
  passive_parties: string | null;
  movements: MovementOut[];
}

// Mapeia o tribunal correto com base nos dígitos do CNJ
// Formato CNJ: NNNNNNN-DD.AAAA.J.TR.OOOO (Ex: 4066564-76.2026.8.26.0002)
function getTribunalFromCNJ(processNumber: string): string {
  const clean = processNumber.replace(/\D/g, '');
  if (clean.length !== 20) return 'tjsp';

  const j = clean.slice(13, 14);
  const tr = clean.slice(14, 16);

  if (j === '8') {
    const ufMap: Record<string, string> = {
      '01': 'tjac', '02': 'tjal', '03': 'tjap', '04': 'tjam', '05': 'tjba',
      '06': 'tjce', '07': 'tjdft', '08': 'tjes', '09': 'tjgo', '10': 'tjma',
      '11': 'tjmt', '12': 'tjms', '13': 'tjmg', '14': 'tjpa', '15': 'tjpb',
      '16': 'tjpr', '17': 'tjpe', '18': 'tjpi', '19': 'tjrj', '20': 'tjrn',
      '21': 'tjrs', '22': 'tjro', '23': 'tjrr', '24': 'tjsc', '25': 'tjse',
      '26': 'tjsp', '27': 'tjto',
    };
    return ufMap[tr] || 'tjsp';
  }
  if (j === '5') return `trt${parseInt(tr, 10)}`;
  if (j === '4') return `trf${parseInt(tr, 10)}`;
  if (j === '1') return 'stf';
  if (j === '3') return 'stj';
  return 'tjsp';
}

async function fetchFromDatajud(
  cleanNumber: string,
  formattedNumber: string,
  tribunal: string
): Promise<NormalizedLawsuitLookup | null> {
  const apiKey =
    process.env.DATAJUD_API_KEY ||
    'ApiKey cDZHYzlZa0JadVREZDJCendQbXY6SkJlTzNjLV9TRENyQk1RdnFKZGRQdw==';
  const url = `https://api-publica.datajud.cnj.jus.br/api_publica_${tribunal}/_search`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: apiKey.startsWith('ApiKey ') ? apiKey : `ApiKey ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: { match: { numeroProcesso: cleanNumber } },
      size: 1,
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) return null;

  const searchData = await response.json();
  const hit = searchData.hits?.hits?.[0];
  if (!hit) return null;

  const source: DatajudSource = hit._source || {};

  const activeParties =
    source.partes
      ?.filter((p) => {
        const polo = String(p.polo || '').toUpperCase();
        const tipo = String(p.tipoParticipacao || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toUpperCase();
        return (
          polo === 'ATIVO' ||
          polo === 'AT' ||
          tipo.includes('AUTOR') ||
          tipo.includes('RECLAMANTE') ||
          tipo.includes('EXEQUENTE') ||
          tipo.includes('REQUERENTE') ||
          tipo.includes('ATIVO') ||
          tipo.includes('IMPETRANTE') ||
          tipo.includes('MINISTERIO') ||
          tipo.includes('JUSTICA')
        );
      })
      .map((p) => p.nome)
      .filter(Boolean)
      .join(', ') || null;

  const passiveParties =
    source.partes
      ?.filter((p) => {
        const polo = String(p.polo || '').toUpperCase();
        const tipo = String(p.tipoParticipacao || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toUpperCase();
        return (
          polo === 'PASSIVO' ||
          polo === 'PA' ||
          tipo.includes('REU') ||
          tipo.includes('RECLAMADO') ||
          tipo.includes('EXECUTADO') ||
          tipo.includes('REQUERIDO') ||
          tipo.includes('AVERIGUADO') ||
          tipo.includes('INDICIADO') ||
          tipo.includes('INVESTIGADO') ||
          tipo.includes('ACUSADO') ||
          tipo.includes('DENUNCIADO') ||
          tipo.includes('PASSIVO') ||
          tipo.includes('IMPETRADO')
        );
      })
      .map((p) => p.nome)
      .filter(Boolean)
      .join(', ') || null;

  const distributionDate = source.dataHoraDistribuicao
    ? source.dataHoraDistribuicao.slice(0, 10)
    : source.dataAjuizamento && source.dataAjuizamento.length >= 8
      ? `${source.dataAjuizamento.slice(0, 4)}-${source.dataAjuizamento.slice(4, 6)}-${source.dataAjuizamento.slice(6, 8)}`
      : null;

  return {
    process_number: formattedNumber,
    court: source.orgaoJulgador?.nome || null,
    comarca: source.tribunal || tribunal.toUpperCase(),
    lawsuit_class: source.classe?.nome || null,
    value_of_cause: formatMoneyValueBr(source.valorCausa ?? source.dadosBasicos?.valorCausa),
    distribution_date: distributionDate,
    active_parties: activeParties,
    passive_parties: passiveParties,
    movements:
      source.movimentos?.map((m) => ({
        title: m.nome || 'Movimentação Processual',
        description_leiga: m.complemento || 'Movimentação registrada no tribunal.',
        event_date: m.dataHora
          ? new Date(m.dataHora).toLocaleDateString('pt-BR', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })
          : new Date().toLocaleDateString('pt-BR'),
      })) || [],
  };
}

async function fetchFromDjen(
  cleanNumber: string,
  formattedNumber: string
): Promise<NormalizedLawsuitLookup | null> {
  const url = `https://comunicaapi.pje.jus.br/api/v1/comunicacao?numeroProcesso=${encodeURIComponent(cleanNumber)}&itensPorPagina=30`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'TorresSilvaAdvocacia/1.0',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) return null;

  const payload = await response.json();
  const items: DjenRawItem[] = Array.isArray(payload?.items) ? payload.items : [];
  if (items.length === 0) return null;

  const aggregated = aggregateDjenProcessItems(items, formattedNumber);
  if (!aggregated) return null;

  return {
    process_number: aggregated.process_number || formattedNumber,
    court: aggregated.court,
    comarca: aggregated.comarca,
    lawsuit_class: aggregated.lawsuit_class,
    value_of_cause: extractValueOfCauseFromDjenItems(items),
    distribution_date: aggregated.distribution_date,
    active_parties: aggregated.active_parties,
    passive_parties: aggregated.passive_parties,
    movements: aggregated.movements,
  };
}

/**
 * Consulta pública do e-SAJ TJSP (1º Grau) para processos não sigilosos.
 * Nunca tenta contornar login, segredo de justiça ou CAPTCHA.
 */
async function fetchFromEsajTjsp(
  cleanNumber: string,
  formattedNumber: string
): Promise<{ restricted: boolean; data: NormalizedLawsuitLookup | null }> {
  // NNNNNNN-DD.AAAA.8.26.OOOO
  const numeroDigitoAno = `${cleanNumber.slice(0, 7)}-${cleanNumber.slice(7, 9)}.${cleanNumber.slice(9, 13)}`;
  const foroNumero = cleanNumber.slice(16, 20);
  const url =
    `https://esaj.tjsp.jus.br/cpopg/search.do?conversationId=&cbPesquisa=NUMPROC` +
    `&numeroDigitoAnoUnificado=${encodeURIComponent(numeroDigitoAno)}` +
    `&foroNumeroUnificado=${encodeURIComponent(foroNumero)}` +
    `&dadosConsulta.valorConsultaNuUnificado=${encodeURIComponent(formattedNumber)}` +
    `&dadosConsulta.valorConsulta=&dadosConsulta.tipoNuProcesso=UNIFICADO`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'pt-BR,pt;q=0.9',
      'User-Agent': 'TorresSilvaAdvocacia/1.0',
    },
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    return { restricted: false, data: null };
  }

  const html = await response.text();
  const parsed = parseEsajHtml(html, formattedNumber);
  if (parsed.restricted || !parsed.data) {
    return { restricted: parsed.restricted, data: null };
  }

  return {
    restricted: false,
    data: {
      process_number: parsed.data.process_number || formattedNumber,
      court: parsed.data.court,
      comarca: parsed.data.comarca,
      lawsuit_class: parsed.data.lawsuit_class,
      value_of_cause: parsed.data.value_of_cause,
      distribution_date: parsed.data.distribution_date,
      active_parties: parsed.data.active_parties,
      passive_parties: parsed.data.passive_parties,
      movements: parsed.data.movements,
    },
  };
}

function mergeMovements(primary: MovementOut[], secondary: MovementOut[]): MovementOut[] {
  const seen = new Set<string>();
  const result: MovementOut[] = [];
  for (const mov of [...primary, ...secondary]) {
    const key = `${mov.title.trim().toLowerCase()}|${mov.event_date.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(mov);
  }
  return result;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      processNumber?: string;
      process_number?: string;
    };
    const rawProcess = body.processNumber || body.process_number || '';
    const cleanNumber = String(rawProcess).replace(/\D/g, '');

    if (cleanNumber.length !== 20) {
      return NextResponse.json(
        {
          success: false,
          error: 'O número do processo deve possuir exatamente 20 dígitos (Padrão CNJ).',
        },
        { status: 400 }
      );
    }

    const formattedNumber = formatCnjMask(cleanNumber);
    const tribunal = getTribunalFromCNJ(cleanNumber);

    // Consulta DataJud, DJEN e e-SAJ TJSP (público) em paralelo para máxima cobertura
    const [datajudRes, djenRes, esajRes] = await Promise.allSettled([
      fetchFromDatajud(cleanNumber, formattedNumber, tribunal),
      fetchFromDjen(cleanNumber, formattedNumber),
      tribunal === 'tjsp'
        ? fetchFromEsajTjsp(cleanNumber, formattedNumber)
        : Promise.resolve({ restricted: false, data: null }),
    ]);

    const datajudData = datajudRes.status === 'fulfilled' ? datajudRes.value : null;
    const djenData = djenRes.status === 'fulfilled' ? djenRes.value : null;
    const esajPayload = esajRes.status === 'fulfilled' ? esajRes.value : { restricted: false, data: null };
    const esajData = esajPayload.data;
    const esajRestricted = esajPayload.restricted;

    if (!datajudData && !djenData && !esajData) {
      return NextResponse.json({
        success: false,
        notFound: true,
        esajRestricted,
        message: esajRestricted
          ? 'Este processo exige login ou está sob segredo/restrição no tribunal (ex.: Inquérito Policial, Criminal ou Família) e ainda não aparece no DataJud/DJEN. Tire um print da tela do processo (Win + Shift + S) e aperte Ctrl + V no quadro abaixo para a IA preencher tudo automaticamente!'
          : 'Processo ainda não indexado nas bases públicas (DataJud, DJEN e e-SAJ público — comum em processos novos no eproc TJSP). Tire um print da tela do processo (Win + Shift + S) e aperte Ctrl + V no quadro abaixo para a IA preencher todos os campos (incluindo Autor e Réu)!',
      });
    }

    const sources: string[] = [];
    if (esajData) sources.push('e-SAJ TJSP');
    if (datajudData) sources.push('DataJud (CNJ)');
    if (djenData) sources.push('DJEN / eproc');
    const sourceLabel = sources.join(' + ');

    const merged = {
      process_number: formattedNumber,
      court: esajData?.court || datajudData?.court || djenData?.court || 'Vara Judicial',
      comarca: esajData?.comarca || datajudData?.comarca || djenData?.comarca || tribunal.toUpperCase(),
      lawsuit_class:
        esajData?.lawsuit_class || datajudData?.lawsuit_class || djenData?.lawsuit_class || 'Procedimento Comum Cível',
      value_of_cause:
        esajData?.value_of_cause || datajudData?.value_of_cause || djenData?.value_of_cause || null,
      distribution_date:
        esajData?.distribution_date || datajudData?.distribution_date || djenData?.distribution_date || null,
      active_parties:
        esajData?.active_parties || datajudData?.active_parties || djenData?.active_parties || null,
      passive_parties:
        esajData?.passive_parties || datajudData?.passive_parties || djenData?.passive_parties || null,
      movements: mergeMovements(
        esajData?.movements || [],
        mergeMovements(djenData?.movements || [], datajudData?.movements || [])
      ),
    };

    return NextResponse.json({
      success: true,
      source: sourceLabel,
      data: merged,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro interno ao consultar CNJ.';
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }
}
