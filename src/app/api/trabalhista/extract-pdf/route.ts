import { NextResponse } from 'next/server';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import {
  TRABALHISTA_PROMPT_VERSION,
  TrabalhistaPdfAutofillPayloadSchema,
  type ExtractionAuditLog,
  type TipoDocumentoClt,
  type TrabalhistaPdfAutofillPayload,
} from '@/lib/trabalhista/schema';

export const runtime = 'nodejs';

const AUDIT_LOG_FILE = path.join(os.tmpdir(), 'ts_advbox_clt_extraction_audit.jsonl');

function appendAuditLog(entry: ExtractionAuditLog) {
  try {
    fs.appendFileSync(AUDIT_LOG_FILE, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch {
    // ambiente serverless read-only ou disco temporário indisponível
  }
}

function extractTextFromDocxBuffer(buf: Buffer): string {
  try {
    let eocdOffset = -1;
    const minOffset = Math.max(0, buf.length - 65557);
    for (let i = buf.length - 22; i >= minOffset; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return '';

    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    let cursor = buf.readUInt32LE(eocdOffset + 16);

    for (let i = 0; i < totalEntries; i++) {
      if (buf.readUInt32LE(cursor) !== 0x02014b50) break;
      const compressionMethod = buf.readUInt16LE(cursor + 10);
      const compressedSize = buf.readUInt32LE(cursor + 20);
      const nameLen = buf.readUInt16LE(cursor + 28);
      const extraLen = buf.readUInt32LE(cursor + 30);
      const commentLen = buf.readUInt32LE(cursor + 32);
      const localHeaderOffset = buf.readUInt32LE(cursor + 42);
      const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');

      if (name === 'word/document.xml') {
        const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
        const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const comp = buf.subarray(dataStart, dataStart + compressedSize);
        const xmlBuf =
          compressionMethod === 0
            ? comp
            : compressionMethod === 8
              ? zlib.inflateRawSync(comp)
              : Buffer.alloc(0);
        return xmlBuf
          .toString('utf8')
          .replace(/<\/w:p>/g, '\n')
          .replace(/<w:br[^>]*\/>/g, '\n')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .replace(/[ \t]+/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }
      cursor += 46 + nameLen + extraLen + commentLen;
    }
  } catch {
    return '';
  }
  return '';
}

function buildStrictCltExtractionPrompt(): string {
  return `Você é um perito contador trabalhista sênior especialista em CLT e PJe-Calc no Brasil (Prompt ${TRABALHISTA_PROMPT_VERSION}).

TAREFA:
Extraia dados objetivos do documento trabalhista enviado (Sentença, Acórdão TRT/TST, TRCT, CTPS, Contracheque ou Petição Inicial) para preencher os 5 leques da Calculadora Trabalhista.

REGRAS ABSOLUTAS (INVIOLÁVEIS):
1. CLASSIFICAÇÃO DO DOCUMENTO E PRIORIDADE AO DISPOSITIVO:
   - Identifique "tipoDocumento": "sentenca_acordao", "peticao_inicial", "trct_holerite" ou "outro".
   - QUANDO FOR SENTENÇA OU ACÓRDÃO ("sentenca_acordao"):
     a) PRIORIZE O DISPOSITIVO ("Ante o exposto, julgo procedente em parte...") para definir o que foi DEFERIDO vs. INDEFERIDO.
     b) Liste em "verbasDeferidas" apenas o que foi efetivamente concedido no dispositivo e em "verbasIndeferidas" o que foi julgado improcedente/indeferido.
     c) NUNCA inclua verbas INDEFERIDAS nos campos de cálculo (ex.: se diferenças salariais foram indeferidas -> "diferencasAbatimentos.itens": []; se danos morais foram indeferidos ou não concedidos -> "danosMorais.value": null).
     d) OBRIGAÇÕES DE FAZER / ALVARÁ vs. INDENIZAÇÃO DIRETA (EXCLUSIVIDADE SEGURO-DESEMPREGO):
        - Modo A (Alvará/Guias — fora do líquido): se a decisão determinou expedição de alvará ou entrega de guias para habilitação no seguro-desemprego (ou retificação de CTPS / alvará FGTS), marque em "indenizacoesMultas.obrigacoesFazerAlvara" e deixe "seguroDesempregoIndenizado.value": false.
        - Modo B (Indenização Substitutiva — Súmula 389 TST): marque "seguroDesempregoIndenizado.value": true APENAS se o dispositivo condenou expressamente em pagamento pecuniário substitutivo do seguro-desemprego (mutuamente exclusivo com Modo A por padrão).
     e) RECONHECIMENTO DE VÍNCULO SEM CTPS / 13º ANOS ANTERIORES: se a decisão reconhecer vínculo de emprego sem registro em CTPS (ou condenar no 13º de todo o contrato / anos anteriores sem quitação comprovada), informe "vinculoSemRegistroCtps.value": true e "decimoTerceiroAnosAnterioresQuitado.value": false.
     f) Se o dispositivo deferiu reflexos de plus salarial (acúmulo/desvio de função) ou adicional de insalubridade/periculosidade em verbas rescisórias, marque "acumuloCompoeBaseRescisoria" / "adicionalRiscoCompoeBaseRescisoria" como true.
2. NORMALIZAÇÃO DE SALÁRIO DIÁRIO VS. MENSAL:
   - Se a sentença/PDF fixar salário em R$/dia (ex.: "R$ 130,00 por dia", "diária de R$ 130,00"), informe obrigatoriamente "salarioUnidade.value": "diario" e "salarioDiario.value": 130 (o sistema normalizará salarioMensalReferencia = salarioDia * 30). NÃO devolva o valor da petição inicial como "salarioBase" silencioso!
   - Se o dispositivo fixar plus salarial (acúmulo/desvio de função) para período específico (ex.: "de 08/2023 a 01/2024"), preencha "acumuloPeriodoInicio.value": "2023-08" e "acumuloPeriodoFim.value": "2024-01".
3. NUNCA INVENTE, PRESUMA OU ESTIME VALORES AUSENTES NO DOCUMENTO:
   - Se um campo NÃO constar explicitamente no texto/PDF, retorne: { "value": null, "confidence": 0, "source_quote": null, "needs_review": true }.
   - ATENÇÃO CRÍTICA: se uma verba de jornada (ex.: adicional noturno ou horas extras) foi DEFERIDA no dispositivo mas SEM quantidade mensal explícita ("a apurar em liquidação conforme cartões de ponto"), NÃO retorne 0 silenciosamente: retorne { "value": null, "confidence": 0.4, "source_quote": "trecho do dispositivo", "needs_review": true }.
   - Para flags booleanas não mencionadas ou indeferidas, retorne { "value": false, "confidence": 0, "source_quote": null, "needs_review": false }.
3. Para CADA campo encontrado, preencha obrigatoriamente:
   - "value": valor tipado (datas em "YYYY-MM-DD", valores monetários como number puro sem R$, ex: 3250.50).
   - "confidence": número de 0 a 1 refletindo sua certeza objetiva.
   - "source_quote": trecho literal curto (máx. 140 caracteres) + página se visível (ex: "Dispositivo pág. 8: 'condeno em acúmulo de função de 30% com reflexos'").
   - "needs_review": true se houver ambiguidade, confiança < 0.80, cálculo implícito ou divergência.
   - "conflict": true SE houver dois ou mais valores divergentes para o mesmo campo.
   - "conflict_note": breve explicação da divergência quando conflict = true (ou null).
4. Responda EXCLUSIVAMENTE com um objeto JSON válido aderente ao schema abaixo (sem markdown):

{
  "tipoDocumento": "sentenca_acordao|peticao_inicial|trct_holerite|outro",
  "verbasDeferidas": ["Lista curta das verbas deferidas no dispositivo (ex: 'Adicional noturno', 'Acúmulo de função 30%')"],
  "verbasIndeferidas": ["Lista curta das verbas julgadas improcedentes/indeferidas (ex: 'Danos morais', 'Diferenças salariais')"],
  "dadosProcessuais": {
    "reclamante": { "value": "string|null (Nome completo do reclamante / autor)", "confidence": 0, "source_quote": null, "needs_review": false },
    "reclamada": { "value": "string|null (Razão social ou nome completo do reclamado / réu principal)", "confidence": 0, "source_quote": null, "needs_review": false },
    "numeroProcesso": { "value": "string|null (Número CNJ completo ex: 0010208-55.2024.5.15.0003)", "confidence": 0, "source_quote": null, "needs_review": false },
    "comarca": { "value": "string|null (Comarca / Cidade-UF / TRT ex: Sorocaba/SP - TRT 15ª Região)", "confidence": 0, "source_quote": null, "needs_review": false },
    "vara": { "value": "string|null (Vara do Trabalho ex: 3ª Vara do Trabalho de Sorocaba)", "confidence": 0, "source_quote": null, "needs_review": false },
    "advogados": { "value": "string|null (Nome(s) e OAB(s) do(s) advogado(s) do reclamante se constar)", "confidence": 0, "source_quote": null, "needs_review": false },
    "valorCausa": { "value": "number|null (Valor dado à causa na inicial/sentença em R$)", "confidence": 0, "source_quote": null, "needs_review": false }
  },
  "contratoRescisao": {
    "identificacao": { "value": "string|null", "confidence": 0, "source_quote": null, "needs_review": false },
    "dataAdmissao": { "value": "YYYY-MM-DD|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "dataDemissao": { "value": "YYYY-MM-DD|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "motivoDesligamento": { "value": "sem_justa_causa|rescisao_indireta|acordo_484a|pedido_demissao|justa_causa|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "salarioUnidade": { "value": "mensal|diario|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "salarioDiario": { "value": "number|null (valor em R$/dia se salário for diário)", "confidence": 0, "source_quote": null, "needs_review": true },
    "salarioBase": { "value": "number|null (salário mensal em R$)", "confidence": 0, "source_quote": null, "needs_review": true, "conflict": false, "conflict_note": null },
    "avisoPrevioIndenizado": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "projetarAvisoPrevio": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "vinculoSemRegistroCtps": { "value": "boolean|null (true se reconhecimento de vínculo sem registro em CTPS)", "confidence": 0, "source_quote": null, "needs_review": false },
    "decimoTerceiroAnosAnterioresQuitado": { "value": "boolean|null (false se vínculo sem CTPS ou 13º anterior devido)", "confidence": 0, "source_quote": null, "needs_review": true },
    "feriasVencidasPeriodos": { "value": "0|1|2|3|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "saldoFgtsInformado": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true }
  },
  "jornadaAdicionais": {
    "mesesApuracao": { "value": "number(1..60)|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "divisorMensal": { "value": "220|200|180|150|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "horasExtras50Mensais": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "horasExtras100Mensais": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "adicionalNoturnoHorasMensais": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "adicionalNoturnoPercentual": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "aplicarHoraNoturnaReduzida": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "incluirReflexosDsr": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "adicionalRisco": { "value": "nenhum|insalubridade_10|insalubridade_20|insalubridade_40|periculosidade_30|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "adicionalRiscoCompoeBaseRescisoria": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": false },
    "acumuloDesvioAtivo": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": false },
    "acumuloDesvioPercentual": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "acumuloDesvioMeses": { "value": "number(0..60)|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "acumuloPeriodoInicio": { "value": "YYYY-MM|null (ex: 2023-08 se período específico)", "confidence": 0, "source_quote": null, "needs_review": true },
    "acumuloPeriodoFim": { "value": "YYYY-MM|null (ex: 2024-01 se período específico)", "confidence": 0, "source_quote": null, "needs_review": true },
    "acumuloCompoeBaseRescisoria": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": false }
  },
  "diferencasAbatimentos": {
    "itens": [
      {
        "competencia": "YYYY-MM",
        "descricao": "string",
        "valorDevido": 0,
        "valorAbatido": 0,
        "incideFgts": true,
        "confidence": 0.85,
        "source_quote": "trecho da tabela/dispositivo",
        "needs_review": true
      }
    ]
  },
  "indenizacoesMultas": {
    "seguroDesempregoIndenizado": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": false },
    "seguroDesempregoParcelas": { "value": "number(0..5)|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "seguroDesempregoValorParcela": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "multaArt477": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": false },
    "multaArt467": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": false },
    "baseIncontroversaArt467": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "danosMorais": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "outrasIndenizacoes": { "value": "number|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "outrasIndenizacoesDescricao": { "value": "string|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "obrigacoesFazerAlvara": {
      "anotacaoCtps": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": false },
      "fgtsDepositoAlvara": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": false },
      "seguroDesempregoGuias": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": false },
      "observacao": { "value": "string|null", "confidence": 0, "source_quote": null, "needs_review": false }
    }
  },
  "liquidacaoHonorarios": {
    "dataBaseLiquidacao": { "value": "YYYY-MM-DD|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "indiceCorrecao": { "value": "IPCA-E|SELIC|INPC|TR|MANUAL|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "honorariosSucumbenciaPct": { "value": "number(5..15)|null", "confidence": 0, "source_quote": null, "needs_review": true },
    "incluirHonorariosSucumbencia": { "value": "boolean|null", "confidence": 0, "source_quote": null, "needs_review": true }
  },
  "resumoDocumento": "Resumo técnico objetivo em 2-3 frases do que foi efetivamente deferido no dispositivo ou encontrado no documento",
  "conflitosDetectados": ["Lista de eventuais divergências encontradas no documento (vazia se não houver)"]
}`;
}

/** Normaliza pequenos deslizes comuns de LLMs antes da validação estrita via Zod */
function sanitizeRawGeminiJson(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;

  const validDocTypes = new Set(['sentenca_acordao', 'peticao_inicial', 'trct_holerite', 'outro']);
  if (typeof obj.tipoDocumento !== 'string' || !validDocTypes.has(obj.tipoDocumento)) {
    obj.tipoDocumento = 'outro';
  }

  const validDivisors = new Set([220, 200, 180, 150]);
  const j = obj.jornadaAdicionais as Record<string, Record<string, unknown>> | undefined;
  if (j?.divisorMensal && j.divisorMensal.value !== null && j.divisorMensal.value !== undefined) {
    const num = Number(j.divisorMensal.value);
    j.divisorMensal.value = validDivisors.has(num) ? num : null;
  }

  const l = obj.liquidacaoHonorarios as Record<string, Record<string, unknown>> | undefined;
  if (
    l?.honorariosSucumbenciaPct &&
    l.honorariosSucumbenciaPct.value !== null &&
    l.honorariosSucumbenciaPct.value !== undefined
  ) {
    const pct = Number(l.honorariosSucumbenciaPct.value);
    if (!Number.isFinite(pct) || pct < 5 || pct > 15) {
      l.honorariosSucumbenciaPct.value = null;
      l.honorariosSucumbenciaPct.needs_review = true;
    }
  }

  // Filtra competências inválidas no Leque C
  const d = obj.diferencasAbatimentos as { itens?: unknown[] } | undefined;
  if (d && Array.isArray(d.itens)) {
    d.itens = d.itens.filter((it) => {
      if (!it || typeof it !== 'object') return false;
      const rec = it as Record<string, unknown>;
      return typeof rec.competencia === 'string' && /^\d{4}-\d{2}$/.test(rec.competencia);
    });
  }

  return obj;
}

function buildLocalFallbackPayload(text: string): TrabalhistaPdfAutofillPayload {
  const parsePt = (raw: string) => {
    const n = Number(raw.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };

  const tipoDocumento: TipoDocumentoClt =
    /ante o exposto|julgo\s+(?:parcialmente\s+)?procedente|acordam\s+os\s+desembargadores|dispositivo/i.test(text)
      ? 'sentenca_acordao'
      : /reclama[çc][ãa]o trabalhista|dos pedidos|requer a proced[êe]ncia/i.test(text)
        ? 'peticao_inicial'
        : /termo de rescis[ãa]o|trct|holerite/i.test(text)
          ? 'trct_holerite'
          : 'outro';

  // Prioriza trecho do dispositivo em sentenças/acórdãos
  const dispositivoMatch = text.match(/(?:ante o exposto|dispositivo|isso posto)[\s\S]{0,6000}$/i);
  const analysisScope = tipoDocumento === 'sentenca_acordao' && dispositivoMatch ? dispositivoMatch[0] : text;

  const verbasDeferidas: string[] = [];
  const verbasIndeferidas: string[] = [];

  if (/adicional noturno/i.test(analysisScope)) {
    if (/indefir[eo].{0,45}adicional noturno|improcedente.{0,45}adicional noturno/i.test(analysisScope)) {
      verbasIndeferidas.push('Adicional noturno');
    } else {
      verbasDeferidas.push('Adicional noturno');
    }
  }
  if (/danos?\s*morais?/i.test(analysisScope)) {
    if (/indefir[eo].{0,45}danos?\s*morais?|improcedente.{0,45}danos?\s*morais?/i.test(analysisScope)) {
      verbasIndeferidas.push('Danos morais');
    } else {
      verbasDeferidas.push('Danos morais');
    }
  }
  if (/diferen[çc]as?\s+salariais?/i.test(analysisScope)) {
    if (/indefir[eo].{0,45}diferen[çc]as?\s+salariais?|improcedente.{0,45}diferen[çc]as?\s+salariais?/i.test(analysisScope)) {
      verbasIndeferidas.push('Diferenças salariais');
    } else {
      verbasDeferidas.push('Diferenças salariais');
    }
  }

  const cnj = text.match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/)?.[0] || null;
  const reclMatch = text.match(/reclamante\s*[:\-]\s*([^\n\r;]{3,100})/i);
  const rcdaMatch = text.match(/reclamad[ao]\s*[:\-]\s*([^\n\r;]{3,100})/i);
  const varaMatch = text.match(/(\d+[ªa]?\s+vara\s+do\s+trabalho[^\n\r,]{0,60})/i);
  const valorCausaMatch = text.match(/valor\s+da\s+causa[^R$]{0,25}R\$\s*([\d.]+,\d{2})/i);
  const admMatch = text.match(/admiss[ãa]o[^0-9]{0,25}(\d{2}\/\d{2}\/\d{4})/i);
  const demMatch = text.match(/(?:demiss[ãa]o|dispensa|sa[íi]da)[^0-9]{0,25}(\d{2}\/\d{2}\/\d{4})/i);
  const salMatches = Array.from(
    text.matchAll(/(?:sal[áa]rio|remunera[çc][ãa]o)[^R$]{0,30}R\$\s*([\d.]+,\d{2})/gi)
  );
  const dailySalMatch = text.match(
    /(?:di[áa]ria[^R$]{0,20}R\$\s*([\d.]+,\d{2})|R\$\s*([\d.]+,\d{2})\s*(?:\/|\s*por\s*)dia)/i
  );
  const dailySalaryVal = dailySalMatch ? parsePt(dailySalMatch[1] || dailySalMatch[2] || '') : null;
  const moralMatch = verbasIndeferidas.includes('Danos morais')
    ? null
    : analysisScope.match(/danos?\s*morais?[^R$]{0,40}R\$\s*([\d.]+,\d{2})/i);

  const brToIso = (m: RegExpMatchArray | null) => {
    if (!m?.[1]) return null;
    const [dd, mm, yyyy] = m[1].split('/');
    return `${yyyy}-${mm}-${dd}`;
  };

  const uniqueSalaries = Array.from(
    new Set(salMatches.map((m) => parsePt(m[1])).filter((v): v is number => v !== null && v > 0))
  );
  const hasSalaryConflict = uniqueSalaries.length > 1;

  const hasCtpsObligation = /retifica[çc][ãa]o.{0,20}ctps|anota[çc][ãa]o.{0,20}ctps|baixa.{0,15}ctps/i.test(analysisScope);
  const hasFgtsAlvara = /alvar[áa].{0,30}fgts|depositar.{0,25}fgts.{0,25}conta vinculada/i.test(analysisScope);
  const hasSeguroGuias = /guias?.{0,30}seguro[- ]desemprego|alvar[áa].{0,30}seguro[- ]desemprego/i.test(analysisScope);
  const hasVinculoSemCtps =
    /reconhe[çc]o\s+o\s+v[íi]nculo|reconhecimento\s+de\s+v[íi]nculo|sem\s+registro\s+(?:em|na)\s+ctps|ctps\s+n[ãa]o\s+anotada/i.test(
      text
    );

  return {
    tipoDocumento,
    verbasDeferidas,
    verbasIndeferidas,
    dadosProcessuais: {
      reclamante: {
        value: reclMatch?.[1]?.trim() || null,
        confidence: reclMatch ? 0.85 : 0,
        source_quote: reclMatch ? reclMatch[0].slice(0, 120) : null,
        needs_review: !reclMatch,
        conflict: false,
        conflict_note: null,
      },
      reclamada: {
        value: rcdaMatch?.[1]?.trim() || null,
        confidence: rcdaMatch ? 0.85 : 0,
        source_quote: rcdaMatch ? rcdaMatch[0].slice(0, 120) : null,
        needs_review: !rcdaMatch,
        conflict: false,
        conflict_note: null,
      },
      numeroProcesso: {
        value: cnj,
        confidence: cnj ? 0.95 : 0,
        source_quote: cnj,
        needs_review: false,
        conflict: false,
        conflict_note: null,
      },
      vara: {
        value: varaMatch?.[1]?.trim() || null,
        confidence: varaMatch ? 0.85 : 0,
        source_quote: varaMatch ? varaMatch[1].slice(0, 120) : null,
        needs_review: false,
        conflict: false,
        conflict_note: null,
      },
      valorCausa: {
        value: valorCausaMatch ? parsePt(valorCausaMatch[1]) : null,
        confidence: valorCausaMatch ? 0.8 : 0,
        source_quote: valorCausaMatch ? valorCausaMatch[0].slice(0, 120) : null,
        needs_review: false,
        conflict: false,
        conflict_note: null,
      },
    },
    contratoRescisao: {
      identificacao: {
        value: cnj ? `Processo ${cnj}` : null,
        confidence: cnj ? 0.9 : 0,
        source_quote: cnj,
        needs_review: !cnj,
        conflict: false,
        conflict_note: null,
      },
      dataAdmissao: {
        value: brToIso(admMatch),
        confidence: admMatch ? 0.8 : 0,
        source_quote: admMatch ? admMatch[0].slice(0, 120) : null,
        needs_review: true,
        conflict: false,
        conflict_note: null,
      },
      dataDemissao: {
        value: brToIso(demMatch),
        confidence: demMatch ? 0.8 : 0,
        source_quote: demMatch ? demMatch[0].slice(0, 120) : null,
        needs_review: true,
        conflict: false,
        conflict_note: null,
      },
      salarioUnidade: {
        value: dailySalaryVal ? 'diario' : uniqueSalaries[0] ? 'mensal' : null,
        confidence: dailySalaryVal ? 0.85 : uniqueSalaries[0] ? 0.78 : 0,
        source_quote: dailySalMatch ? dailySalMatch[0].slice(0, 120) : null,
        needs_review: Boolean(dailySalaryVal),
        conflict: false,
        conflict_note: null,
      },
      salarioDiario: {
        value: dailySalaryVal,
        confidence: dailySalaryVal ? 0.85 : 0,
        source_quote: dailySalMatch ? dailySalMatch[0].slice(0, 120) : null,
        needs_review: Boolean(dailySalaryVal),
        conflict: false,
        conflict_note: null,
      },
      salarioBase: {
        value: dailySalaryVal ? null : (uniqueSalaries[0] ?? null),
        confidence: dailySalaryVal ? 0 : uniqueSalaries[0] ? (hasSalaryConflict ? 0.45 : 0.78) : 0,
        source_quote: dailySalaryVal ? null : (salMatches[0] ? salMatches[0][0].slice(0, 120) : null),
        needs_review: true,
        conflict: !dailySalaryVal && hasSalaryConflict,
        conflict_note:
          !dailySalaryVal && hasSalaryConflict
            ? `Múltiplos valores de salário detectados no texto: ${uniqueSalaries.map((s) => `R$ ${s.toFixed(2)}`).join(' vs. ')}`
            : null,
      },
      motivoDesligamento: {
        value: /rescis[ãa]o indireta/i.test(analysisScope)
          ? 'rescisao_indireta'
          : /justa causa/i.test(analysisScope) && !/sem justa causa/i.test(analysisScope)
            ? 'justa_causa'
            : /pedido de demiss[ãa]o/i.test(analysisScope)
              ? 'pedido_demissao'
              : /sem justa causa/i.test(analysisScope)
                ? 'sem_justa_causa'
                : null,
        confidence: /justa causa|rescis[ãa]o indireta|pedido de demiss/i.test(analysisScope) ? 0.75 : 0,
        source_quote: null,
        needs_review: true,
        conflict: false,
        conflict_note: null,
      },
      vinculoSemRegistroCtps: {
        value: hasVinculoSemCtps,
        confidence: hasVinculoSemCtps ? 0.85 : 0,
        source_quote: hasVinculoSemCtps ? 'Reconhecimento de vínculo sem registro em CTPS detectado' : null,
        needs_review: hasVinculoSemCtps,
        conflict: false,
        conflict_note: null,
      },
      decimoTerceiroAnosAnterioresQuitado: {
        value: hasVinculoSemCtps ? false : null,
        confidence: hasVinculoSemCtps ? 0.85 : 0,
        source_quote: hasVinculoSemCtps ? 'Vínculo sem CTPS — 13º de anos anteriores não quitado por padrão' : null,
        needs_review: hasVinculoSemCtps,
        conflict: false,
        conflict_note: null,
      },
    },
    indenizacoesMultas: {
      multaArt477: {
        value: /477/i.test(analysisScope) && !/indefir[eo].{0,35}477/i.test(analysisScope),
        confidence: /477/i.test(analysisScope) ? 0.75 : 0,
        source_quote: /477/i.test(analysisScope) ? 'Menção ao art. 477 da CLT no dispositivo/texto' : null,
        needs_review: /477/i.test(analysisScope),
        conflict: false,
        conflict_note: null,
      },
      multaArt467: {
        value: /467/i.test(analysisScope) && !/indefir[eo].{0,35}467/i.test(analysisScope),
        confidence: /467/i.test(analysisScope) ? 0.75 : 0,
        source_quote: /467/i.test(analysisScope) ? 'Menção ao art. 467 da CLT no dispositivo/texto' : null,
        needs_review: /467/i.test(analysisScope),
        conflict: false,
        conflict_note: null,
      },
      danosMorais: {
        value: moralMatch ? parsePt(moralMatch[1]) : null,
        confidence: moralMatch ? 0.75 : 0,
        source_quote: moralMatch ? moralMatch[0].slice(0, 120) : null,
        needs_review: Boolean(moralMatch),
        conflict: false,
        conflict_note: null,
      },
      obrigacoesFazerAlvara: {
        anotacaoCtps: {
          value: hasCtpsObligation,
          confidence: hasCtpsObligation ? 0.8 : 0,
          source_quote: hasCtpsObligation ? 'Anotação/retificação CTPS identificada no texto' : null,
          needs_review: hasCtpsObligation,
          conflict: false,
          conflict_note: null,
        },
        fgtsDepositoAlvara: {
          value: hasFgtsAlvara,
          confidence: hasFgtsAlvara ? 0.8 : 0,
          source_quote: hasFgtsAlvara ? 'FGTS em conta vinculada / alvará identificado no texto' : null,
          needs_review: hasFgtsAlvara,
          conflict: false,
          conflict_note: null,
        },
        seguroDesempregoGuias: {
          value: hasSeguroGuias,
          confidence: hasSeguroGuias ? 0.8 : 0,
          source_quote: hasSeguroGuias ? 'Entrega de guias / alvará de seguro-desemprego identificado' : null,
          needs_review: hasSeguroGuias,
          conflict: false,
          conflict_note: null,
        },
      },
    },
    resumoDocumento:
      'Extração heurística local realizada sobre o texto (sem GEMINI_API_KEY). Campos ausentes foram mantidos nulos para revisão manual.',
    conflitosDetectados: hasSalaryConflict
      ? [`Salários divergentes no texto: ${uniqueSalaries.join(' vs ')}`]
      : [],
  };
}

function summarizePayloadCounts(payload: TrabalhistaPdfAutofillPayload) {
  let extracted = 0;
  let needsReview = 0;
  let conflicts = payload.conflitosDetectados?.length || 0;

  const walk = (sec?: Record<string, unknown>) => {
    if (!sec) return;
    for (const val of Object.values(sec)) {
      if (val && typeof val === 'object' && 'value' in val) {
        const f = val as { value: unknown; needs_review?: boolean; conflict?: boolean };
        if (f.value !== null && f.value !== undefined) extracted += 1;
        if (f.needs_review) needsReview += 1;
        if (f.conflict) conflicts += 1;
      } else if (val && typeof val === 'object' && !Array.isArray(val)) {
        walk(val as Record<string, unknown>);
      }
    }
  };

  walk(payload.dadosProcessuais as Record<string, unknown> | undefined);
  walk(payload.contratoRescisao as Record<string, unknown> | undefined);
  walk(payload.jornadaAdicionais as Record<string, unknown> | undefined);
  walk(payload.indenizacoesMultas as Record<string, unknown> | undefined);
  walk(payload.liquidacaoHonorarios as Record<string, unknown> | undefined);
  if (payload.diferencasAbatimentos?.itens?.length) {
    extracted += payload.diferencasAbatimentos.itens.length;
  }

  return { extracted, needsReview, conflicts };
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const rawTextInput = String(formData.get('rawText') || '').trim();

    if (!file && !rawTextInput) {
      return NextResponse.json(
        {
          success: false,
          error: 'Envie um arquivo PDF/DOCX/imagem ou cole o texto da sentença/acórdão/TRCT.',
        },
        { status: 400 }
      );
    }

    let extractedText = rawTextInput;
    let inlineBinaryPart: { mimeType: string; data: string } | null = null;
    let fileName = 'texto-colado.txt';
    let fileSizeBytes = Buffer.byteLength(rawTextInput, 'utf8');
    let fileHashSha256 = crypto.createHash('sha256').update(rawTextInput, 'utf8').digest('hex');

    if (file) {
      fileName = file.name;
      const lower = file.name.toLowerCase();
      const mime = (file.type || '').toLowerCase();
      const arrBuf = await file.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      fileSizeBytes = buf.length;
      fileHashSha256 = crypto.createHash('sha256').update(buf).digest('hex');

      if (buf.length > 4_300_000) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Arquivo acima de 4 MB. Envie apenas as páginas relevantes (dispositivo/TRCT/planilha) ou cole o texto.',
          },
          { status: 400 }
        );
      }

      if (lower.endsWith('.docx') || mime.includes('wordprocessingml')) {
        extractedText = [extractedText, extractTextFromDocxBuffer(buf)].filter(Boolean).join('\n\n');
      } else if (lower.endsWith('.txt') || mime.startsWith('text/')) {
        extractedText = [extractedText, buf.toString('utf8')].filter(Boolean).join('\n\n');
      } else if (lower.endsWith('.pdf') || mime === 'application/pdf' || mime.startsWith('image/')) {
        inlineBinaryPart = {
          mimeType: mime || (lower.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
          data: buf.toString('base64'),
        };
      } else {
        return NextResponse.json(
          { success: false, error: 'Formato não suportado. Use PDF, DOCX, PNG, JPG, WEBP ou TXT.' },
          { status: 400 }
        );
      }
    }

    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    let validatedPayload: TrabalhistaPdfAutofillPayload;
    let engine: 'gemini' | 'local' = 'local';
    let modelUsed = 'local-heuristic-v2';

    if (geminiKey) {
      const prompt = buildStrictCltExtractionPrompt();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: prompt },
      ];
      if (inlineBinaryPart) parts.push({ inlineData: inlineBinaryPart });
      if (extractedText) {
        parts.push({ text: `TEXTO DO DOCUMENTO:\n${extractedText.slice(0, 70000)}` });
      }

      const preferredModels = [
        process.env.GEMINI_MODEL?.trim(),
        'gemini-3.5-flash-lite',
        'gemini-3.5-flash',
        'gemini-3.0-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.5-flash',
      ].filter((m): m is string => Boolean(m));

      const callModel = (modelId: string) =>
        fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId.replace(/^models\//, ''))}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': geminiKey,
            },
            body: JSON.stringify({
              contents: [{ role: 'user', parts }],
              generationConfig: {
                temperature: 0.0,
                responseMimeType: 'application/json',
              },
            }),
            signal: AbortSignal.timeout(45000),
          }
        );

      let geminiRes: Response | null = null;
      let lastErr = '';
      for (const candidate of preferredModels) {
        modelUsed = candidate;
        const attempt = await callModel(candidate);
        if (attempt.ok) {
          geminiRes = attempt;
          break;
        }
        lastErr = await attempt.text().catch(() => '');
        if (attempt.status !== 404) {
          return NextResponse.json(
            { success: false, error: `Erro Gemini (${attempt.status}): ${lastErr.slice(0, 220)}` },
            { status: 502 }
          );
        }
      }

      if (!geminiRes) {
        const listRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
          headers: { 'x-goog-api-key': geminiKey },
          signal: AbortSignal.timeout(10000),
        }).catch(() => null);
        if (listRes?.ok) {
          const listJson = (await listRes.json()) as {
            models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
          };
          const picked = (listJson.models || []).find(
            (m) =>
              m.name &&
              Array.isArray(m.supportedGenerationMethods) &&
              m.supportedGenerationMethods.includes('generateContent') &&
              /gemini.*flash/i.test(m.name)
          );
          if (picked?.name) {
            modelUsed = picked.name.replace(/^models\//, '');
            const retry = await callModel(modelUsed);
            if (retry.ok) geminiRes = retry;
          }
        }
      }

      if (!geminiRes) {
        return NextResponse.json(
          { success: false, error: `Nenhum modelo Gemini disponível na conta. ${lastErr.slice(0, 220)}` },
          { status: 502 }
        );
      }

      const geminiJson = await geminiRes.json();
      const rawTextOut = String(geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '')
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      const rawParsed = sanitizeRawGeminiJson(JSON.parse(rawTextOut));
      const zodRes = TrabalhistaPdfAutofillPayloadSchema.safeParse(rawParsed);
      if (!zodRes.success) {
        return NextResponse.json(
          {
            success: false,
            error: `Resposta da IA fora do contrato Zod: ${zodRes.error.issues
              .slice(0, 3)
              .map((i) => `${i.path.join('.')}: ${i.message}`)
              .join('; ')}`,
          },
          { status: 422 }
        );
      }

      validatedPayload = zodRes.data;
      engine = 'gemini';
    } else {
      if (inlineBinaryPart && !extractedText) {
        return NextResponse.json({
          success: false,
          needsApiKey: true,
          error:
            'GEMINI_API_KEY não configurada no servidor para leitura de PDF/imagem. Adicione a chave na Vercel/.env.local ou cole o texto do documento.',
        });
      }
      validatedPayload = TrabalhistaPdfAutofillPayloadSchema.parse(
        buildLocalFallbackPayload(extractedText)
      );
      engine = 'local';
    }

    const counts = summarizePayloadCounts(validatedPayload);
    const auditLog: ExtractionAuditLog = {
      id: `audit-${Date.now()}-${fileHashSha256.slice(0, 8)}`,
      fileHashSha256,
      fileName,
      fileSizeBytes,
      promptVersion: TRABALHISTA_PROMPT_VERSION,
      engine,
      modelUsed,
      extractedAt: new Date().toISOString(),
      fieldsExtractedCount: counts.extracted,
      fieldsNeedsReviewCount: counts.needsReview,
      conflictsCount: counts.conflicts,
      manualOverrides: [],
    };

    appendAuditLog(auditLog);

    return NextResponse.json({
      success: true,
      payload: validatedPayload,
      auditLog,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao processar documento trabalhista.';
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}
