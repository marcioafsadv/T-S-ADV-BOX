'use client';

import { useState, useMemo } from 'react';
import {
  Shield,
  Copy,
  Check,
  Printer,
  Calendar,
  Scale,
  BookOpen,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import { parseLocalDate, toDateKey } from '@/lib/businessDays';
import AiDocumentExtractorCard from '@/components/advogado/AiDocumentExtractorCard';
import type { PenalExtractedData } from '@/lib/calculatorAiTypes';

const JUDICIAL_CIRCUMSTANCES = [
  { id: 'culpabilidade', label: 'Culpabilidade' },
  { id: 'antecedentes', label: 'Antecedentes' },
  { id: 'conduta', label: 'Conduta social' },
  { id: 'personalidade', label: 'Personalidade do agente' },
  { id: 'motivos', label: 'Motivos do crime' },
  { id: 'circunstancias', label: 'Circunstâncias do crime' },
  { id: 'consequencias', label: 'Consequências do crime' },
  { id: 'vitima', label: 'Comportamento da vítima' },
] as const;

const PROGRESSION_FRACTIONS = [
  { id: '16', pct: 0.16, label: '16% — Primário, crime sem violência ou grave ameaça (Art. 112, I)' },
  { id: '20', pct: 0.2, label: '20% — Reincidente, crime sem violência ou grave ameaça (Art. 112, II)' },
  { id: '25', pct: 0.25, label: '25% — Primário, crime com violência ou grave ameaça (Art. 112, III)' },
  { id: '30', pct: 0.3, label: '30% — Reincidente, crime com violência ou grave ameaça (Art. 112, IV)' },
  { id: '40', pct: 0.4, label: '40% — Primário, crime hediondo ou equiparado (Art. 112, V)' },
  { id: '50', pct: 0.5, label: '50% — Hediondo c/ resultado morte (primário) / comando org. crim. (Art. 112, VI)' },
  { id: '60', pct: 0.6, label: '60% — Reincidente em crime hediondo ou equiparado (Art. 112, VII)' },
  { id: '70', pct: 0.7, label: '70% — Reincidente em hediondo com resultado morte (Art. 112, VIII)' },
] as const;

const PAROLE_OPTIONS = [
  { id: '1/3', ratio: 1 / 3, label: '1/3 — Primário / bons antecedentes (Art. 83, I, CP)' },
  { id: '1/2', ratio: 0.5, label: '1/2 — Reincidente em crime doloso (Art. 83, II, CP)' },
  { id: '2/3', ratio: 2 / 3, label: '2/3 — Crime hediondo ou equiparado (não reinc. específico — Art. 83, V)' },
  { id: 'vedado', ratio: 0, label: 'Vedado por lei (reincidente específico em hediondo / hediondo c/ morte)' },
] as const;

const FRACTION_OPTIONS = [
  { id: '0', value: 0, label: 'Nenhuma (0)' },
  { id: '1/6', value: 1 / 6, label: '1/6 (16,67%)' },
  { id: '1/4', value: 1 / 4, label: '1/4 (25%)' },
  { id: '1/3', value: 1 / 3, label: '1/3 (33,33%)' },
  { id: '1/2', value: 0.5, label: '1/2 (50%)' },
  { id: '2/3', value: 2 / 3, label: '2/3 (66,67%)' },
] as const;

/** Converte anos/meses/dias em total de dias (padrão penal: 1 ano = 365 dias, 1 mês = 30 dias) */
function ymdToDays(years: number, months: number, days: number): number {
  return Math.max(0, Math.round(years * 365 + months * 30 + days));
}

function daysToYmd(totalDays: number): { years: number; months: number; days: number } {
  const safe = Math.max(0, Math.round(totalDays));
  const years = Math.floor(safe / 365);
  const remAfterYears = safe % 365;
  const months = Math.floor(remAfterYears / 30);
  const days = remAfterYears % 30;
  return { years, months, days };
}

function formatYmd(totalDays: number): string {
  const { years, months, days } = daysToYmd(totalDays);
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ${years === 1 ? 'ano' : 'anos'}`);
  if (months > 0) parts.push(`${months} ${months === 1 ? 'mês' : 'meses'}`);
  if (days > 0 || parts.length === 0) parts.push(`${days} ${days === 1 ? 'dia' : 'dias'}`);
  return parts.join(', ');
}

function addDaysToIso(isoDate: string, daysToAdd: number): string {
  const d = parseLocalDate(isoDate);
  d.setDate(d.getDate() + Math.round(daysToAdd));
  return toDateKey(d);
}

function formatBrDate(isoDate: string): string {
  if (!isoDate) return '—';
  return parseLocalDate(isoDate).toLocaleDateString('pt-BR');
}

function diffDaysInclusive(startIso: string, endIso: string): number {
  if (!startIso || !endIso) return 0;
  const s = parseLocalDate(startIso).getTime();
  const e = parseLocalDate(endIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

export default function CalculadoraPenal() {
  const [subMode, setSubMode] = useState<'execucao' | 'dosimetria'>('dosimetria');
  const [caseLabel, setCaseLabel] = useState('');
  const [copied, setCopied] = useState(false);

  // ---------------- DOSIMETRIA TRIFÁSICA (ART. 68 CP) ----------------
  const [minYears, setMinYears] = useState('5');
  const [minMonths, setMinMonths] = useState('0');
  const [maxYears, setMaxYears] = useState('15');
  const [maxMonths, setMaxMonths] = useState('0');
  const [unfavorableIds, setUnfavorableIds] = useState<string[]>([]);
  const [phase1Rule, setPhase1Rule] = useState<'stj_1_8' | 'min_1_6'>('stj_1_8');
  const [aggravatingCount, setAggravatingCount] = useState('0');
  const [mitigatingCount, setMitigatingCount] = useState('1');
  const [isRecidivist, setIsRecidivist] = useState(false);
  const [increaseFrac, setIncreaseFrac] = useState('0');
  const [decreaseFrac, setDecreaseFrac] = useState('2/3'); // ex: tráfico privilegiado 2/3

  // ---------------- EXECUÇÃO PENAL (DETRAÇÃO, REMIÇÃO, PROGRESSÃO) ----------------
  const [execYears, setExecYears] = useState('6');
  const [execMonths, setExecMonths] = useState('0');
  const [execDays, setExecDays] = useState('0');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 8);
    return toDateKey(d);
  });
  const [detractionMode, setDetractionMode] = useState<'days' | 'period'>('days');
  const [detractionDaysInput, setDetractionDaysInput] = useState('45');
  const [detractionStart, setDetractionStart] = useState('');
  const [detractionEnd, setDetractionEnd] = useState('');

  // Remição (Art. 126 LEP)
  const [workDays, setWorkDays] = useState('90');
  const [studyHours, setStudyHours] = useState('120');
  const [studyCompletedBonus, setStudyCompletedBonus] = useState(false);
  const [booksRead, setBooksRead] = useState('3');

  // Progressão e Livramento
  const [progressionId, setProgressionId] = useState<(typeof PROGRESSION_FRACTIONS)[number]['id']>('16');
  const [paroleId, setParoleId] = useState<(typeof PAROLE_OPTIONS)[number]['id']>('1/3');

  const dosimetria = useMemo(() => {
    const minD = ymdToDays(Number(minYears) || 0, Number(minMonths) || 0, 0);
    const maxD = Math.max(minD, ymdToDays(Number(maxYears) || 0, Number(maxMonths) || 0, 0));
    const unfavCount = unfavorableIds.length;

    // 1ª Fase — Art. 59 CP
    const step1 = phase1Rule === 'stj_1_8' ? (maxD - minD) / 8 : minD / 6;
    const phase1Add = Math.round(step1 * unfavCount);
    const phase1Days = Math.min(maxD > 0 ? maxD : Infinity, minD + phase1Add);

    // 2ª Fase — Agravantes e Atenuantes (1/6 líquido, respeitando Súmula 231 STJ)
    const agg = Math.max(0, parseInt(aggravatingCount, 10) || 0);
    const mit = Math.max(0, parseInt(mitigatingCount, 10) || 0);
    const netPhase2 = agg - mit;
    const phase2Delta = Math.round(phase1Days * (1 / 6) * netPhase2);
    let phase2Days = phase1Days + phase2Delta;
    let sumula231Applied = false;
    if (phase2Days < minD) {
      phase2Days = minD;
      sumula231Applied = true;
    }
    if (maxD > 0 && phase2Days > maxD) {
      phase2Days = maxD;
    }

    // 3ª Fase — Majorantes e Minorantes (pode ultrapassar mínimo/máximo)
    const incVal = FRACTION_OPTIONS.find((f) => f.id === increaseFrac)?.value || 0;
    const decVal = FRACTION_OPTIONS.find((f) => f.id === decreaseFrac)?.value || 0;
    const afterIncrease = Math.round(phase2Days * (1 + incVal));
    const finalDays = Math.max(1, Math.round(afterIncrease * (1 - decVal)));
    const finalYearsFloat = finalDays / 365;

    // Regime Inicial — Art. 33 §2º CP + Súmula 269 STJ
    let initialRegime = 'Aberto';
    let regimeReason = 'Pena ≤ 4 anos, réu primário e circunstâncias favoráveis (Art. 33, §2º, "c", CP).';
    if (finalYearsFloat > 8) {
      initialRegime = 'Fechado';
      regimeReason = 'Pena superior a 8 anos (Art. 33, §2º, "a", CP).';
    } else if (finalYearsFloat > 4) {
      if (isRecidivist) {
        initialRegime = 'Fechado';
        regimeReason = 'Pena > 4 anos e réu reincidente (Art. 33, §2º, "a"/"b", CP).';
      } else if (unfavCount > 0) {
        initialRegime = 'Semiaberto (ou Fechado se fundamentado)';
        regimeReason = 'Pena entre 4 e 8 anos com circunstâncias judiciais desfavoráveis (Art. 33, §3º, CP).';
      } else {
        initialRegime = 'Semiaberto';
        regimeReason = 'Pena > 4 e ≤ 8 anos, réu primário (Art. 33, §2º, "b", CP).';
      }
    } else if (isRecidivist) {
      if (unfavCount === 0) {
        initialRegime = 'Semiaberto (Súmula 269 STJ)';
        regimeReason = 'Pena ≤ 4 anos, reincidente com circunstâncias judiciais favoráveis (Súmula 269 STJ).';
      } else {
        initialRegime = 'Fechado';
        regimeReason = 'Reincidente com circunstâncias judiciais desfavoráveis.';
      }
    } else if (unfavCount > 0) {
      initialRegime = 'Semiaberto (ou Aberto)';
      regimeReason = 'Pena ≤ 4 anos, primário, mas com circunstâncias judiciais desfavoráveis (Art. 33, §3º, CP).';
    }

    const canSubstitutePrd = finalYearsFloat <= 4 && !isRecidivist;

    return {
      minD,
      maxD,
      phase1Days,
      phase1Add,
      phase2Days,
      sumula231Applied,
      afterIncrease,
      finalDays,
      initialRegime,
      regimeReason,
      canSubstitutePrd,
    };
  }, [
    minYears,
    minMonths,
    maxYears,
    maxMonths,
    unfavorableIds,
    phase1Rule,
    aggravatingCount,
    mitigatingCount,
    isRecidivist,
    increaseFrac,
    decreaseFrac,
  ]);

  const execucao = useMemo(() => {
    const totalSentenceDays = Math.max(
      1,
      ymdToDays(Number(execYears) || 0, Number(execMonths) || 0, Number(execDays) || 0)
    );

    const detractionDays =
      detractionMode === 'period'
        ? diffDaysInclusive(detractionStart, detractionEnd)
        : Math.max(0, parseInt(detractionDaysInput, 10) || 0);

    // Remição Art. 126 LEP
    const remWork = Math.floor(Math.max(0, parseInt(workDays, 10) || 0) / 3);
    const remStudyBase = Math.floor(Math.max(0, parseInt(studyHours, 10) || 0) / 12);
    const remStudyBonus = studyCompletedBonus ? Math.floor(remStudyBase / 3) : 0;
    const remReading = Math.max(0, parseInt(booksRead, 10) || 0) * 4;
    const totalRemissionDays = remWork + remStudyBase + remStudyBonus + remReading;

    // Art. 128 LEP: tempo remido é computado como pena cumprida para todos os efeitos
    const totalCreditDays = detractionDays + totalRemissionDays;

    // Dias já decorridos desde a data-base até hoje
    const todayIso = toDateKey(new Date());
    const elapsedDays = Math.max(0, diffDaysInclusive(startDate, todayIso) - 1);
    const totalFulfilledToday = Math.min(totalSentenceDays, elapsedDays + totalCreditDays);
    const remainingSentenceDays = Math.max(0, totalSentenceDays - totalFulfilledToday);

    // Término da pena = data-base + pena total - detração - remição
    const endDateIso = addDaysToIso(startDate, Math.max(0, totalSentenceDays - totalCreditDays));

    // Progressão de Regime (Art. 112 LEP)
    const progMeta =
      PROGRESSION_FRACTIONS.find((p) => p.id === progressionId) || PROGRESSION_FRACTIONS[0];
    const daysRequiredForProgression = Math.ceil(totalSentenceDays * progMeta.pct);
    const calendarDaysUntilProgression = Math.max(0, daysRequiredForProgression - totalCreditDays);
    const progressionDateIso = addDaysToIso(startDate, calendarDaysUntilProgression);
    const daysRemainingToProgression = Math.max(0, daysRequiredForProgression - totalFulfilledToday);
    const progressionPctDone = Math.min(
      100,
      Math.round((totalFulfilledToday / Math.max(1, daysRequiredForProgression)) * 100)
    );

    // Livramento Condicional (Art. 83 CP)
    const paroleMeta = PAROLE_OPTIONS.find((p) => p.id === paroleId) || PAROLE_OPTIONS[0];
    const paroleAllowed = paroleMeta.id !== 'vedado';
    const daysRequiredForParole = paroleAllowed
      ? Math.ceil(totalSentenceDays * paroleMeta.ratio)
      : 0;
    const paroleDateIso = paroleAllowed
      ? addDaysToIso(startDate, Math.max(0, daysRequiredForParole - totalCreditDays))
      : '';
    const daysRemainingToParole = paroleAllowed
      ? Math.max(0, daysRequiredForParole - totalFulfilledToday)
      : 0;

    return {
      totalSentenceDays,
      detractionDays,
      remWork,
      remStudyBase,
      remStudyBonus,
      remReading,
      totalRemissionDays,
      totalCreditDays,
      elapsedDays,
      totalFulfilledToday,
      remainingSentenceDays,
      endDateIso,
      progMeta,
      daysRequiredForProgression,
      progressionDateIso,
      daysRemainingToProgression,
      progressionPctDone,
      paroleMeta,
      paroleAllowed,
      daysRequiredForParole,
      paroleDateIso,
      daysRemainingToParole,
    };
  }, [
    execYears,
    execMonths,
    execDays,
    startDate,
    detractionMode,
    detractionDaysInput,
    detractionStart,
    detractionEnd,
    workDays,
    studyHours,
    studyCompletedBonus,
    booksRead,
    progressionId,
    paroleId,
  ]);

  const applyDosimetriaToExecucao = () => {
    const { years, months, days } = daysToYmd(dosimetria.finalDays);
    setExecYears(String(years));
    setExecMonths(String(months));
    setExecDays(String(days));
    setSubMode('execucao');
  };

  const toggleCircumstance = (id: string) => {
    setUnfavorableIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const plainSummary = useMemo(() => {
    const header = [
      'CÁLCULO PENAL — TORRES & SILVA ADVOGADOS',
      caseLabel ? `Processo / Réu: ${caseLabel}` : null,
      '',
    ]
      .filter((x) => x !== null)
      .join('\n');

    if (subMode === 'dosimetria') {
      return [
        header,
        '=== DOSIMETRIA TRIFÁSICA DA PENA (ART. 68 CP) ===',
        `Pena em abstrato: ${formatYmd(dosimetria.minD)} a ${formatYmd(dosimetria.maxD)}`,
        `1ª Fase (Art. 59 CP — ${unfavorableIds.length} desfavorável(is)): ${formatYmd(dosimetria.phase1Days)}`,
        `2ª Fase (${aggravatingCount} agrav. / ${mitigatingCount} aten.${dosimetria.sumula231Applied ? ' — Súmula 231 STJ' : ''}): ${formatYmd(dosimetria.phase2Days)}`,
        `3ª Fase (Aumento: ${increaseFrac} | Diminuição: ${decreaseFrac}): ${formatYmd(dosimetria.finalDays)} (${dosimetria.finalDays} dias)`,
        '',
        `Regime Inicial Estimado: ${dosimetria.initialRegime}`,
        `Fundamento: ${dosimetria.regimeReason}`,
      ].join('\n');
    }

    return [
      header,
      '=== EXECUÇÃO PENAL (DETRAÇÃO, REMIÇÃO E PROGRESSÃO) ===',
      `Pena Total Imposta: ${formatYmd(execucao.totalSentenceDays)} (${execucao.totalSentenceDays} dias)`,
      `Data-base / Início do cumprimento: ${formatBrDate(startDate)}`,
      `Detração (Art. 42 CP): ${execucao.detractionDays} dia(s)`,
      `Remição Total (Art. 126 LEP): ${execucao.totalRemissionDays} dia(s) [Trabalho: ${execucao.remWork}d | Estudo: ${execucao.remStudyBase + execucao.remStudyBonus}d | Leitura: ${execucao.remReading}d]`,
      `Pena Cumprida + Créditos até hoje: ${formatYmd(execucao.totalFulfilledToday)} (${execucao.totalFulfilledToday} dias)`,
      `Pena Restante: ${formatYmd(execucao.remainingSentenceDays)}`,
      '',
      `Progressão de Regime (${execucao.progMeta.id}% — Art. 112 LEP):`,
      `• Requisito objetivo: ${formatYmd(execucao.daysRequiredForProgression)} (${execucao.daysRequiredForProgression} dias)`,
      `• Data prevista p/ Progressão: ${formatBrDate(execucao.progressionDateIso)}`,
      execucao.paroleAllowed
        ? `• Livramento Condicional (${execucao.paroleMeta.id}): ${formatBrDate(execucao.paroleDateIso)}`
        : '• Livramento Condicional: Vedado por lei',
      `• Previsão de Término da Pena: ${formatBrDate(execucao.endDateIso)}`,
    ].join('\n');
  }, [
    caseLabel,
    subMode,
    dosimetria,
    unfavorableIds.length,
    aggravatingCount,
    mitigatingCount,
    increaseFrac,
    decreaseFrac,
    execucao,
    startDate,
  ]);

  return (
    <div className="space-y-5">
      {/* Card de Leitura Automática de Sentença / Acórdão Penal com IA */}
      <AiDocumentExtractorCard<PenalExtractedData>
        area="penal"
        title="Ler Sentença Criminal, Acórdão ou Guia SEEU com IA"
        subtitle="Suba o PDF, DOCX ou foto da sentença/acórdão (ou cole o trecho da dosimetria) para preencher automaticamente as 3 fases, pena definitiva, detração, remição e fração de progressão."
        placeholderText="Cole aqui a sentença penal ou guia de execução (ex.: Fixo a pena definitiva em 5 anos e 4 meses de reclusão, regime inicial semiaberto, réu primário, preso desde 12/03/2025...)"
        onExtracted={(ai) => {
          if (ai.caseLabel) setCaseLabel(ai.caseLabel);
          if (ai.subMode === 'dosimetria' || ai.subMode === 'execucao') setSubMode(ai.subMode);
          if (typeof ai.minYears === 'number') setMinYears(String(ai.minYears));
          if (typeof ai.minMonths === 'number') setMinMonths(String(ai.minMonths));
          if (typeof ai.maxYears === 'number') setMaxYears(String(ai.maxYears));
          if (typeof ai.maxMonths === 'number') setMaxMonths(String(ai.maxMonths));
          if (Array.isArray(ai.unfavorableIds)) setUnfavorableIds(ai.unfavorableIds);
          if (typeof ai.aggravatingCount === 'number') setAggravatingCount(String(ai.aggravatingCount));
          if (typeof ai.mitigatingCount === 'number') setMitigatingCount(String(ai.mitigatingCount));
          if (typeof ai.isRecidivist === 'boolean') setIsRecidivist(ai.isRecidivist);
          if (ai.increaseFrac) setIncreaseFrac(ai.increaseFrac);
          if (ai.decreaseFrac) setDecreaseFrac(ai.decreaseFrac);
          if (typeof ai.execYears === 'number') setExecYears(String(ai.execYears));
          if (typeof ai.execMonths === 'number') setExecMonths(String(ai.execMonths));
          if (typeof ai.execDays === 'number') setExecDays(String(ai.execDays));
          if (ai.startDate && /^\d{4}-\d{2}-\d{2}$/.test(ai.startDate)) setStartDate(ai.startDate);
          if (typeof ai.detractionDays === 'number') {
            setDetractionMode('days');
            setDetractionDaysInput(String(ai.detractionDays));
          }
          if (typeof ai.workDays === 'number') setWorkDays(String(ai.workDays));
          if (typeof ai.studyHours === 'number') setStudyHours(String(ai.studyHours));
          if (typeof ai.booksRead === 'number') setBooksRead(String(ai.booksRead));
          if (ai.progressionId) setProgressionId(ai.progressionId);
          if (ai.paroleId) setParoleId(ai.paroleId);
        }}
      />

      {/* Barra de ações da Calculadora Penal */}
      <div className="no-print flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubMode('dosimetria')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              subMode === 'dosimetria'
                ? 'bg-slate-900 dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-sm'
                : 'bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Scale className="h-3.5 w-3.5" />
            <span>Dosimetria Trifásica (Art. 68 CP)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('execucao')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              subMode === 'execucao'
                ? 'bg-slate-900 dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] shadow-sm'
                : 'bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>Execução Penal: Detração, Remição &amp; Progressão</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(plainSummary);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copiado!' : 'Copiar p/ Petição'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-sm cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {subMode === 'dosimetria' ? (
        <>
          {/* 4 KPIs Dosimetria */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-900 dark:border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Pena Definitiva (3ª Fase)
              </span>
              <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {formatYmd(dosimetria.finalDays)}
              </span>
              <span className="text-xs text-slate-400">{dosimetria.finalDays} dias totais</span>
            </div>

            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Pena-Base (1ª Fase)
              </span>
              <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {formatYmd(dosimetria.phase1Days)}
              </span>
              <span className="text-xs text-slate-400">
                {unfavorableIds.length} circunstância(s) desfavorável(is)
              </span>
            </div>

            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-amber-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Pena Intermediária (2ª Fase)
              </span>
              <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {formatYmd(dosimetria.phase2Days)}
              </span>
              <span className="text-xs text-slate-400">
                {dosimetria.sumula231Applied ? 'Limitada ao mínimo (Súmula 231 STJ)' : 'Agravantes e atenuantes'}
              </span>
            </div>

            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Regime Inicial (Art. 33 CP)
              </span>
              <span className="block text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                {dosimetria.initialRegime}
              </span>
              <span className="text-xs text-slate-400">
                {dosimetria.canSubstitutePrd ? 'Possível PRD (Art. 44 CP)' : 'Sem PRD por tempo/reinc.'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Formulário Dosimetria */}
            <div className="xl:col-span-7 bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Shield className="h-4 w-4 text-[#b8975a]" />
                  <span>Parâmetros da Dosimetria (Art. 68 CP)</span>
                </h2>
                <button
                  type="button"
                  onClick={applyDosimetriaToExecucao}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#b8975a]/15 hover:bg-[#b8975a]/25 text-[#8c6b39] dark:text-[#e2c690] text-[11px] font-bold cursor-pointer"
                >
                  <span>Simular Progressão desta Pena</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Réu / Processo (opcional)
                </label>
                <input
                  type="text"
                  value={caseLabel}
                  onChange={(e) => setCaseLabel(e.target.value)}
                  placeholder="Ex: Wilton Rony Correia — 1550613-38.2026.8.26.0454"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              {/* Pena em abstrato */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Pena Mínima (Anos)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="40"
                    value={minYears}
                    onChange={(e) => setMinYears(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Pena Mínima (Meses)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="11"
                    value={minMonths}
                    onChange={(e) => setMinMonths(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Pena Máxima (Anos)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="40"
                    value={maxYears}
                    onChange={(e) => setMaxYears(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Pena Máxima (Meses)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="11"
                    value={maxMonths}
                    onChange={(e) => setMaxMonths(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
              </div>

              {/* 1ª Fase */}
              <div className="space-y-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    1ª Fase — Circunstâncias Judiciais Desfavoráveis (Art. 59 CP)
                  </span>
                  <select
                    value={phase1Rule}
                    onChange={(e) => setPhase1Rule(e.target.value as 'stj_1_8' | 'min_1_6')}
                    className="px-2 py-1 text-[11px] rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                  >
                    <option value="stj_1_8">Critério STJ: 1/8 do intervalo (Máx − Mín)</option>
                    <option value="min_1_6">Critério Alternativo: 1/6 da pena mínima</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {JUDICIAL_CIRCUMSTANCES.map((c) => {
                    const active = unfavorableIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleCircumstance(c.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-red-500/15 border-red-500/40 text-red-700 dark:text-red-300'
                            : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {active ? '✕ ' : '+ '}
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2ª Fase */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    2ª Fase: Agravantes (+1/6 cada)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="6"
                    value={aggravatingCount}
                    onChange={(e) => setAggravatingCount(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    2ª Fase: Atenuantes (−1/6 cada)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="6"
                    value={mitigatingCount}
                    onChange={(e) => setMitigatingCount(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRecidivist}
                    onChange={(e) => setIsRecidivist(e.target.checked)}
                    className="accent-[#b8975a] h-4 w-4"
                  />
                  <span className="font-semibold">Réu reincidente</span>
                </label>
              </div>

              {/* 3ª Fase */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    3ª Fase: Causa de Aumento (Majorante)
                  </label>
                  <select
                    value={increaseFrac}
                    onChange={(e) => setIncreaseFrac(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    {FRACTION_OPTIONS.map((f) => (
                      <option key={f.id} value={f.id}>
                        +{f.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    3ª Fase: Causa de Diminuição (ex.: Tráfico Priv. / Tentativa)
                  </label>
                  <select
                    value={decreaseFrac}
                    onChange={(e) => setDecreaseFrac(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    {FRACTION_OPTIONS.map((f) => (
                      <option key={f.id} value={f.id}>
                        −{f.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Quadro Explicativo da Dosimetria */}
            <div className="xl:col-span-5 bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2.5">
                Memória da Dosimetria Trifásica
              </h3>

              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-bold uppercase text-slate-500">1ª Fase — Pena-Base</span>
                  <div className="flex justify-between items-baseline mt-1">
                    <span className="text-slate-600 dark:text-slate-300">
                      Mínimo ({formatYmd(dosimetria.minD)}) + {formatYmd(dosimetria.phase1Add)}
                    </span>
                    <strong className="text-slate-900 dark:text-white">
                      {formatYmd(dosimetria.phase1Days)}
                    </strong>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-bold uppercase text-slate-500">2ª Fase — Pena Intermediária</span>
                  <div className="flex justify-between items-baseline mt-1">
                    <span className="text-slate-600 dark:text-slate-300">
                      {aggravatingCount} agrav. / {mitigatingCount} aten.
                    </span>
                    <strong className="text-slate-900 dark:text-white">
                      {formatYmd(dosimetria.phase2Days)}
                    </strong>
                  </div>
                  {dosimetria.sumula231Applied && (
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400 mt-1">
                      Súmula 231 STJ: atenuante não reduz a pena abaixo do mínimo legal na 2ª fase.
                    </span>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-[#b8975a]/10 border border-[#b8975a]/40">
                  <span className="text-[10px] font-bold uppercase text-[#8c6b39] dark:text-[#e2c690]">
                    3ª Fase — Pena Definitiva
                  </span>
                  <div className="flex justify-between items-baseline mt-1">
                    <span className="text-slate-700 dark:text-slate-200">
                      +{increaseFrac} / −{decreaseFrac}
                    </span>
                    <strong className="text-base text-slate-900 dark:text-white">
                      {formatYmd(dosimetria.finalDays)}
                    </strong>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                    Regime Inicial &amp; Substituição
                  </span>
                  <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                    Regime {dosimetria.initialRegime}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">{dosimetria.regimeReason}</p>
                  {dosimetria.canSubstitutePrd && (
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 pt-1">
                      ✓ Pena ≤ 4 anos e réu primário: verificar cabimento de substituição por Restritivas de Direitos (Art. 44 CP — se crime sem violência/grave ameaça).
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* 4 KPIs Execução Penal */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Data Prevista — Progressão ({execucao.progMeta.id}%)
              </span>
              <span className="block text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                {formatBrDate(execucao.progressionDateIso)}
              </span>
              <span className="text-xs text-slate-400">
                {execucao.daysRemainingToProgression === 0
                  ? 'Requisito objetivo JÁ atingido!'
                  : `faltam ${formatYmd(execucao.daysRemainingToProgression)}`}
              </span>
            </div>

            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Detração + Remição Total
              </span>
              <span className="block text-2xl sm:text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
                {execucao.totalCreditDays} dias
              </span>
              <span className="text-xs text-slate-400">
                {execucao.detractionDays}d detração + {execucao.totalRemissionDays}d remição
              </span>
            </div>

            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-sky-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Livramento Condicional
              </span>
              <span className="block text-2xl sm:text-3xl font-bold text-sky-600 dark:text-sky-400 mt-1">
                {execucao.paroleAllowed ? formatBrDate(execucao.paroleDateIso) : 'Vedado'}
              </span>
              <span className="text-xs text-slate-400">
                {execucao.paroleAllowed
                  ? `fração ${execucao.paroleMeta.id} (${execucao.daysRequiredForParole} dias)`
                  : 'vedação legal (Art. 83 CP)'}
              </span>
            </div>

            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-700 dark:border-t-slate-400 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Término Previsto da Pena
              </span>
              <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
                {formatBrDate(execucao.endDateIso)}
              </span>
              <span className="text-xs text-slate-400">
                restam {formatYmd(execucao.remainingSentenceDays)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Formulário Execução Penal */}
            <div className="xl:col-span-7 bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <Calendar className="h-4 w-4 text-[#b8975a]" />
                <span>Dados da Execução Penal (LEP + Pacote Anticrime)</span>
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Pena Total (Anos)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={execYears}
                    onChange={(e) => setExecYears(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-bold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Meses
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="11"
                    value={execMonths}
                    onChange={(e) => setExecMonths(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Dias
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="29"
                    value={execDays}
                    onChange={(e) => setExecDays(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Data-base / Prisão *
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
              </div>

              {/* Detração */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Detração Penal (Art. 42 CP — Prisão Provisória)
                  </span>
                  <div className="flex gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setDetractionMode('days')}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                        detractionMode === 'days'
                          ? 'bg-[#b8975a] text-[#111111]'
                          : 'bg-white dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      Em dias
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetractionMode('period')}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                        detractionMode === 'period'
                          ? 'bg-[#b8975a] text-[#111111]'
                          : 'bg-white dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      Por datas
                    </button>
                  </div>
                </div>
                {detractionMode === 'days' ? (
                  <input
                    type="number"
                    min="0"
                    value={detractionDaysInput}
                    onChange={(e) => setDetractionDaysInput(e.target.value)}
                    placeholder="Ex: 45 dias presos provisoriamente"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Prisão provisória (início)</label>
                      <input
                        type="date"
                        value={detractionStart}
                        onChange={(e) => setDetractionStart(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Soltura (fim)</label>
                      <input
                        type="date"
                        value={detractionEnd}
                        onChange={(e) => setDetractionEnd(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Remição (Art. 126 LEP) */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-3">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-[#b8975a]" />
                  <span>Remição da Pena (Art. 126 LEP &amp; Res. CNJ 391/2021)</span>
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Dias Trabalhados (3:1)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={workDays}
                      onChange={(e) => setWorkDays(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                    />
                    <span className="text-[10px] text-emerald-600 font-semibold">
                      = {execucao.remWork} dia(s) remido(s)
                    </span>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Horas Estudadas (12h:1)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={studyHours}
                      onChange={(e) => setStudyHours(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                    />
                    <span className="text-[10px] text-emerald-600 font-semibold">
                      = {execucao.remStudyBase + execucao.remStudyBonus} dia(s) remido(s)
                    </span>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Livros Lidos (4 dias/obra)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={booksRead}
                      onChange={(e) => setBooksRead(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                    />
                    <span className="text-[10px] text-emerald-600 font-semibold">
                      = {execucao.remReading} dia(s) remido(s)
                    </span>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={studyCompletedBonus}
                    onChange={(e) => setStudyCompletedBonus(e.target.checked)}
                    className="accent-emerald-600 h-4 w-4"
                  />
                  <span>
                    Acréscimo de <strong>+1/3 por conclusão</strong> de ensino fundamental, médio ou superior (Art. 126, §5º, LEP)
                  </span>
                </label>
              </div>

              {/* Frações */}
              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Fração de Progressão de Regime (Art. 112 LEP — Pacote Anticrime)
                  </label>
                  <select
                    value={progressionId}
                    onChange={(e) =>
                      setProgressionId(e.target.value as (typeof PROGRESSION_FRACTIONS)[number]['id'])
                    }
                    className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    {PROGRESSION_FRACTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    Fração de Livramento Condicional (Art. 83 CP)
                  </label>
                  <select
                    value={paroleId}
                    onChange={(e) =>
                      setParoleId(e.target.value as (typeof PAROLE_OPTIONS)[number]['id'])
                    }
                    className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    {PAROLE_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Painel de Resultados da Execução */}
            <div className="xl:col-span-5 bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2.5">
                Atestado / Projeção de Pena
              </h3>

              {/* Barra de Progresso até Progressão */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Progresso p/ Progressão ({execucao.progMeta.id}%)
                  </span>
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {execucao.progressionPctDone}%
                  </strong>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: `${execucao.progressionPctDone}%` }}
                    className="h-full bg-emerald-500 transition-all"
                  />
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Pena total imposta</span>
                  <strong>{formatYmd(execucao.totalSentenceDays)} ({execucao.totalSentenceDays}d)</strong>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Tempo decorrido desde {formatBrDate(startDate)}</span>
                  <strong>{execucao.elapsedDays} dias</strong>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Detração (Art. 42 CP)</span>
                  <strong className="text-[#8c6b39] dark:text-[#e2c690]">+{execucao.detractionDays} dias</strong>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Remição total (Art. 126 LEP)</span>
                  <strong className="text-emerald-600 dark:text-emerald-400">+{execucao.totalRemissionDays} dias</strong>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Cumprido + Créditos até hoje</span>
                  <strong>{formatYmd(execucao.totalFulfilledToday)}</strong>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Requisito p/ Progressão ({execucao.progMeta.id}%)</span>
                  <strong>{formatYmd(execucao.daysRequiredForProgression)}</strong>
                </div>
                <div className="flex justify-between py-2 rounded-lg px-2.5 bg-emerald-500/10">
                  <span className="font-bold text-emerald-800 dark:text-emerald-300">Data Prevista p/ Progressão</span>
                  <strong className="text-emerald-700 dark:text-emerald-300">
                    {formatBrDate(execucao.progressionDateIso)}
                  </strong>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/50 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  O cálculo penal segue a contagem do art. 10 do CP e Art. 128 da LEP (remição somada como pena cumprida). Confira eventuais faltas graves ou unificações na guia de recolhimento (SEEU).
                </span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
