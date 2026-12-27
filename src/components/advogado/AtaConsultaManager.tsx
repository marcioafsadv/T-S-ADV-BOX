'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Mic,
  Square,
  Save,
  Printer,
  Copy,
  Check,
  History,
  Plus,
  Trash2,
  X,
  Database,
  MessageCircle,
  ShieldCheck,
  ClipboardList,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { formatWhatsAppUrl } from '@/lib/businessDays';
import {
  loadUnifiedClientDirectory,
  type UnifiedClientRecord,
} from '@/lib/unifiedClientDirectory';
import type { ConsultationMinute, ConsultationQuestionItem } from '@/lib/types';

const STORAGE_KEY = 'ts_advbox_consultation_minutes_v1';

const QUESTION_SCRIPTS: Record<string, string[]> = {
  Trabalhista: [
    'Qual era a empresa, cargo exercido e datas de admissão e demissão?',
    'A carteira de trabalho (CTPS) foi assinada corretamente desde o primeiro dia?',
    'Qual era o salário real recebido (incluindo valores "por fora", comissões ou adicionais)?',
    'Qual era a jornada real de trabalho (entrada, intervalo de almoço, saída, sábados/feriados)?',
    'Houve pagamento correto das verbas rescisórias, FGTS + 40% e entrega das guias?',
    'Existia exposição a agentes insalubres ou perigosos? Usava EPI?',
    'Sofreu assédio moral, acidente de trabalho ou doença ocupacional?',
    'Possui testemunhas, conversas de WhatsApp, holerites ou cartões de ponto?',
  ],
  Previdenciário: [
    'Qual benefício pretende requerer ou revisar (aposentadoria, auxílio-doença, BPC/LOAS, pensão)?',
    'Qual a idade atual e tempo total aproximado de contribuição no CNIS?',
    'Já fez pedido administrativo no Meu INSS? Qual foi o resultado e a data?',
    'Possui período rural, atividade especial (insalubre/perigosa) ou tempo sem registro?',
    'Em caso de incapacidade: qual a doença (CID), desde quando e quais laudos/exames possui?',
    'Qual a composição e renda familiar (para BPC/LOAS)?',
    'Tem senha do Gov.br para acesso ao Meu INSS e extração do CNIS?',
  ],
  Consumidor: [
    'Qual foi a empresa envolvida e qual produto ou serviço foi contratado?',
    'Quando ocorreu o problema (cobrança indevida, defeito, negativação, cancelamento)?',
    'Houve prejuízo financeiro direto? Qual valor exato e há comprovantes?',
    'Houve inscrição indevida em SPC/Serasa ou bloqueio de serviço essencial?',
    'O cliente tentou resolver no SAC, Procon ou Consumidor.gov? Quais os protocolos?',
    'Possui contrato, nota fiscal, faturas, prints ou gravações do atendimento?',
  ],
  Aéreo: [
    'Qual a companhia aérea, número do voo e código da reserva?',
    'Data, horário e trecho (origem, conexões e destino final)?',
    'O que aconteceu: atraso, cancelamento, overbooking ou bagagem extraviada/danificada?',
    'Com quantas horas de atraso chegou ao destino final?',
    'A companhia deu assistência (alimentação, hotel, transporte, comunicação) e em que momento?',
    'Teve gastos extras? Guardou notas fiscais e comprovantes?',
    'Perdeu compromisso importante, diária de hotel, evento ou dia de trabalho?',
    'Registrou reclamação na companhia, RIB ou Consumidor.gov? Qual o protocolo?',
  ],
  Cível: [
    'Qual é a relação jurídica entre as partes (contrato, cobrança, indenização, imóvel)?',
    'Quando ocorreram os fatos principais e há algum prazo prescricional próximo?',
    'Qual o valor envolvido ou prejuízo estimado (danos materiais e morais)?',
    'Existe contrato escrito, distrato, notificação extrajudicial ou boletim de ocorrência?',
    'Já houve tentativa de acordo amigável? Qual foi a resposta da parte contrária?',
    'Quais provas documentais e testemunhas estão disponíveis?',
  ],
  Família: [
    'Qual a demanda principal (divórcio, pensão alimentícia, guarda, regulamentação de visitas, inventário)?',
    'Há filhos menores ou incapazes? Quais as idades e com quem residem?',
    'Qual a renda aproximada das partes e as despesas mensais dos filhos?',
    'Existem bens a partilhar (imóveis, veículos, contas, dívidas) e qual o regime de bens?',
    'Há possibilidade de acordo consensual ou o caso será litigioso?',
    'Existe situação de urgência ou medida protetiva necessária?',
  ],
};

function makeQuestions(area: string): ConsultationQuestionItem[] {
  const list = QUESTION_SCRIPTS[area] || QUESTION_SCRIPTS.Trabalhista;
  return list.map((q, idx) => ({
    id: `q-${area}-${idx + 1}`,
    question: q,
    checked: false,
    answer: '',
  }));
}

function createEmptyMinute(area = 'Trabalhista'): ConsultationMinute {
  return {
    id: '',
    client_name: '',
    client_cpf: '',
    client_whatsapp: '',
    client_email: '',
    opposing_party: '',
    area,
    consent_granted: false,
    client_report: '',
    questions: makeQuestions(area),
    requested_docs: '',
    next_steps: '',
    consultation_date: new Date().toISOString(),
  };
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

export default function AtaConsultaManager() {
  const [minute, setMinute] = useState<ConsultationMinute>(() => createEmptyMinute('Trabalhista'));
  const [savedList, setSavedList] = useState<ConsultationMinute[]>([]);
  const [unifiedClients, setUnifiedClients] = useState<UnifiedClientRecord[]>([]);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  // Ditado por voz (Web Speech API)
  const [isRecording, setIsRecording] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [speechError, setSpeechError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);

  const saveLocalList = (next: ConsultationMinute[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignora
    }
  };

  useEffect(() => {
    const loadMinutes = async () => {
      if (isSupabaseConfigured) {
        try {
          const { data, error } = await supabase
            .from('consultation_minutes')
            .select('*')
            .order('consultation_date', { ascending: false })
            .limit(50);
          if (error) throw error;
          setStorageMode('supabase');
          setSavedList((data || []) as ConsultationMinute[]);
          return;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('Tabela consultation_minutes indisponível, usando modo local:', msg);
        }
      }

      setStorageMode('local');
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) setSavedList(JSON.parse(raw));
      } catch {
        setSavedList([]);
      }
    };

    loadMinutes();
    loadUnifiedClientDirectory()
      .then((dir) => setUnifiedClients(dir))
      .catch(() => {});

    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  // KPIs
  const kpis = useMemo(() => {
    const now = new Date();
    const thisMonth = savedList.filter((m) => {
      const d = new Date(m.consultation_date || m.created_at || '');
      return !Number.isNaN(d.getTime()) && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
    const areaCounts = new Map<string, number>();
    thisMonth.forEach((m) => areaCounts.set(m.area, (areaCounts.get(m.area) || 0) + 1));
    const breakdown = Array.from(areaCounts.entries())
      .map(([a, c]) => `${c} ${a.toLowerCase()}`)
      .join(' • ');

    const answered = minute.questions.filter((q) => q.checked || q.answer.trim().length > 0).length;
    const totalQ = minute.questions.length;

    return {
      savedTotal: savedList.length,
      monthTotal: thisMonth.length,
      monthBreakdown: breakdown || 'nenhuma registrada no mês',
      answered,
      totalQ,
      pct: totalQ > 0 ? Math.round((answered / totalQ) * 100) : 0,
    };
  }, [savedList, minute.questions]);

  const handleToggleRecording = () => {
    setSpeechError('');
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
      setInterimText('');
      return;
    }

    if (!minute.consent_granted) {
      setSpeechError('Marque o consentimento do cliente acima antes de iniciar o ditado por voz.');
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setSpeechError('Seu navegador não suporta ditado nativo por voz. Use Google Chrome ou Microsoft Edge.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (event) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalChunk += transcript + ' ';
          } else {
            interimChunk += transcript;
          }
        }
        setInterimText(interimChunk);
        if (finalChunk.trim()) {
          setMinute((prev) => ({
            ...prev,
            client_report: prev.client_report
              ? `${prev.client_report.trimEnd()} ${finalChunk.trim()}`
              : finalChunk.trim(),
          }));
        }
      };

      rec.onerror = (ev) => {
        setSpeechError(`Erro no microfone/ditado: ${ev.error || 'verifique a permissão do microfone'}`);
        setIsRecording(false);
        setInterimText('');
      };

      rec.onend = () => {
        setIsRecording(false);
        setInterimText('');
      };

      recognitionRef.current = rec;
      rec.start();
      setIsRecording(true);
    } catch {
      setSpeechError('Não foi possível iniciar o microfone. Verifique as permissões do navegador.');
      setIsRecording(false);
    }
  };

  const handleSwitchArea = (nextArea: string) => {
    if (nextArea === minute.area) return;
    const hasAnswers = minute.questions.some((q) => q.answer.trim().length > 0 || q.checked);
    if (hasAnswers && !confirm('Trocar a área substituirá as perguntas do roteiro atual. Deseja continuar?')) {
      return;
    }
    setMinute((prev) => ({
      ...prev,
      area: nextArea,
      questions: makeQuestions(nextArea),
    }));
  };

  const handleSaveMinute = async () => {
    if (!minute.client_name.trim()) {
      alert('Informe pelo menos o nome do cliente para salvar a ata.');
      return;
    }
    setSaving(true);
    const nowIso = new Date().toISOString();

    const payload = {
      client_name: minute.client_name.trim(),
      client_cpf: minute.client_cpf.trim(),
      client_whatsapp: minute.client_whatsapp.trim(),
      client_email: minute.client_email.trim(),
      opposing_party: minute.opposing_party.trim(),
      area: minute.area,
      consent_granted: minute.consent_granted,
      client_report: minute.client_report.trim(),
      questions: minute.questions,
      requested_docs: minute.requested_docs.trim(),
      next_steps: minute.next_steps.trim(),
      consultation_date: minute.consultation_date || nowIso,
      updated_at: nowIso,
    };

    try {
      if (storageMode === 'supabase') {
        if (minute.id && !minute.id.startsWith('ata-')) {
          const { data, error } = await supabase
            .from('consultation_minutes')
            .update(payload)
            .eq('id', minute.id)
            .select()
            .single();
          if (error) throw error;
          const updated = data as ConsultationMinute;
          setMinute(updated);
          setSavedList((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        } else {
          const { data, error } = await supabase
            .from('consultation_minutes')
            .insert(payload)
            .select()
            .single();
          if (error) throw error;
          const created = data as ConsultationMinute;
          setMinute(created);
          setSavedList((prev) => [created, ...prev]);
        }
      } else {
        const id = minute.id || `ata-${Date.now()}`;
        const saved: ConsultationMinute = { ...payload, id, created_at: minute.created_at || nowIso };
        const exists = savedList.some((m) => m.id === id);
        const next = exists ? savedList.map((m) => (m.id === id ? saved : m)) : [saved, ...savedList];
        setMinute(saved);
        setSavedList(next);
        saveLocalList(next);
      }

      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2500);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao salvar ata: ' + msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSaved = async (id: string) => {
    if (!confirm('Deseja excluir esta ata do histórico?')) return;
    const next = savedList.filter((m) => m.id !== id);
    setSavedList(next);
    if (minute.id === id) setMinute(createEmptyMinute());

    if (storageMode === 'supabase' && !id.startsWith('ata-')) {
      await supabase.from('consultation_minutes').delete().eq('id', id);
    } else {
      saveLocalList(next);
    }
  };

  const formattedPlainAta = useMemo(() => {
    const dt = minute.consultation_date ? new Date(minute.consultation_date).toLocaleString('pt-BR') : '—';
    const answeredQs = minute.questions
      .filter((q) => q.checked || q.answer.trim())
      .map((q, i) => `${i + 1}. ${q.question}\n   R: ${q.answer.trim() || '(Confirmado em consulta)'}`)
      .join('\n');

    return [
      'TORRES & SILVA ADVOGADOS — ATA DA PRIMEIRA CONSULTA',
      `Data/Hora: ${dt} | Área: ${minute.area}`,
      '',
      '1. DADOS DO CLIENTE',
      `Nome: ${minute.client_name || '—'} | CPF: ${minute.client_cpf || '—'}`,
      `WhatsApp: ${minute.client_whatsapp || '—'} | E-mail: ${minute.client_email || '—'}`,
      `Parte contrária: ${minute.opposing_party || '—'}`,
      `Consentimento LGPD / Transcrição: ${minute.consent_granted ? 'AUTORIZADO' : 'Não registrado'}`,
      '',
      '2. RELATO DO CLIENTE',
      minute.client_report || '(Sem relato registrado)',
      '',
      '3. ROTEIRO DE PERGUNTAS',
      answeredQs || '(Nenhuma pergunta respondida)',
      '',
      '4. DOCUMENTOS SOLICITADOS',
      minute.requested_docs || '—',
      '',
      '5. PRÓXIMOS PASSOS',
      minute.next_steps || '—',
    ].join('\n');
  }, [minute]);

  const waSummaryMessage = useMemo(() => {
    const firstName = minute.client_name.split(' ')[0] || 'Cliente';
    const docs = minute.requested_docs.trim() ? `\n\nDocumentos combinados:\n${minute.requested_docs.trim()}` : '';
    const steps = minute.next_steps.trim() ? `\n\nPróximos passos:\n${minute.next_steps.trim()}` : '';
    return `Olá, ${firstName}! Obrigado pelo atendimento hoje na Torres & Silva Advogados (${minute.area}). Segue o resumo do que combinamos:${docs}${steps}`;
  }, [minute]);

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho (oculto na impressão) */}
      <div className="no-print flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Ata da Primeira Consulta
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Dite o relato do cliente por voz, preencha o roteiro da área jurídica e saia da reunião com a ata e próximos passos prontos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setMinute(createEmptyMinute(minute.area))}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nova Consulta</span>
          </button>

          <button
            onClick={() => setShowHistory(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Atas ({savedList.length})</span>
          </button>

          <button
            onClick={() => {
              navigator.clipboard?.writeText(formattedPlainAta);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copiado!' : 'Copiar Ata'}</span>
          </button>

          <button
            onClick={handleSaveMinute}
            disabled={saving}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white border border-[#b8975a]/30 cursor-pointer disabled:opacity-50"
          >
            {savedFeedback ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Save className="h-3.5 w-3.5 text-[#b8975a]" />}
            <span>{savedFeedback ? 'Salva!' : 'Salvar Ata'}</span>
          </button>

          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {storageMode === 'local' && (
        <div className="no-print p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Modo local ativo:</strong> execute <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">src/lib/fase2_schema.sql</code> no Supabase para salvar as atas na nuvem.
          </div>
        </div>
      )}

      {/* 4 KPIs */}
      <div className="no-print grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Atas Salvas</span>
          <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">{kpis.savedTotal}</span>
          <span className="text-xs text-slate-400">
            {storageMode === 'supabase' ? 'salvas no Supabase' : 'no histórico deste navegador'}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Consultas no Mês</span>
          <span className="block text-3xl font-bold text-slate-900 dark:text-white mt-1">{kpis.monthTotal}</span>
          <span className="text-xs text-slate-400 truncate block">{kpis.monthBreakdown}</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Roteiro desta Consulta</span>
          <span className="block text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
            {kpis.answered}/{kpis.totalQ}
          </span>
          <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full mt-2 overflow-hidden">
            <div style={{ width: `${kpis.pct}%` }} className="h-full bg-emerald-500 transition-all" />
          </div>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Gravação / LGPD</span>
          <span
            className={`block text-2xl font-bold mt-1.5 ${
              minute.consent_granted ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {minute.consent_granted ? 'Autorizada' : 'Pendente'}
          </span>
          <span className="text-xs text-slate-400">
            {minute.consent_granted ? 'cliente consentiu com a transcrição' : 'marque o consentimento abaixo'}
          </span>
        </div>
      </div>

      {/* Área de Edição Interativa (oculta na impressão) */}
      <div className="no-print grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Esquerda: Dados + Ditado por Voz + Docs/Passos */}
        <div className="xl:col-span-6 space-y-5">
          {/* Dados do Cliente */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
            <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">Dados do Cliente</h2>

            {unifiedClients.length > 0 && (
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Importar cliente cadastrado / Pasta do Cliente (opcional)
                </label>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const found = unifiedClients.find((c) => c.key === e.target.value);
                    if (!found) return;
                    const mappedArea = QUESTION_SCRIPTS[found.area] ? found.area : minute.area;
                    setMinute((prev) => ({
                      ...prev,
                      client_name: found.fullName,
                      client_cpf: found.cpfCnpj || prev.client_cpf,
                      client_whatsapp: found.phone || prev.client_whatsapp,
                      client_email: found.email || prev.client_email,
                      opposing_party: found.opposingParty || prev.opposing_party,
                      area: mappedArea,
                      questions:
                        mappedArea !== prev.area ? makeQuestions(mappedArea) : prev.questions,
                    }));
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#b8975a]/10 border border-[#b8975a]/35 text-slate-800 dark:text-slate-100 outline-none focus:border-[#b8975a]"
                >
                  <option value="">Selecionar cliente para preencher automaticamente...</option>
                  {unifiedClients.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.fullName}
                      {c.phone ? ` — ${c.phone}` : ''}
                      {c.cpfCnpj ? ` (${c.cpfCnpj})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Nome completo *</label>
              <input
                type="text"
                value={minute.client_name}
                onChange={(e) => setMinute({ ...minute, client_name: e.target.value })}
                placeholder="Ex: Ana Beatriz Correia Lima"
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">CPF</label>
                <input
                  type="text"
                  value={minute.client_cpf}
                  onChange={(e) => setMinute({ ...minute, client_cpf: e.target.value })}
                  placeholder="000.000.000-00"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">WhatsApp</label>
                <input
                  type="text"
                  value={minute.client_whatsapp}
                  onChange={(e) => setMinute({ ...minute, client_whatsapp: e.target.value })}
                  placeholder="(11) 99999-9999"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">E-mail</label>
                <input
                  type="email"
                  value={minute.client_email}
                  onChange={(e) => setMinute({ ...minute, client_email: e.target.value })}
                  placeholder="cliente@email.com"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Parte contrária</label>
                <input
                  type="text"
                  value={minute.opposing_party}
                  onChange={(e) => setMinute({ ...minute, opposing_party: e.target.value })}
                  placeholder="Ex: Empresa X Ltda. / INSS"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>
          </section>

          {/* Relato do Cliente + Ditado por Voz */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Mic className="h-4 w-4 text-[#b8975a]" />
                <span>Relato do Cliente</span>
              </h2>
              <span className="text-[11px] text-slate-400">ditado por voz ou digitação</span>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/50 cursor-pointer">
              <input
                type="checkbox"
                checked={minute.consent_granted}
                onChange={(e) => setMinute({ ...minute, consent_granted: e.target.checked })}
                className="mt-0.5 accent-emerald-600 h-4 w-4 rounded"
              />
              <span className="text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                <strong>Consentimento LGPD:</strong> antes de gravar, pergunte em voz alta:{' '}
                <em>&ldquo;Posso transcrever nossa conversa para registrar seu relato? Fica só aqui no escritório.&rdquo;</em>{' '}
                Marque apenas se o cliente disser <strong>sim</strong>.
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleToggleRecording}
                className={`inline-flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-xl transition-all cursor-pointer ${
                  isRecording
                    ? 'bg-red-600 hover:bg-red-700 text-white animate-pulse shadow-md'
                    : 'bg-red-600/90 hover:bg-red-700 text-white shadow-sm'
                }`}
              >
                {isRecording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                <span>{isRecording ? 'Parar ditado' : 'Gravar ditado (pt-BR)'}</span>
              </button>
              <span className="text-[11px] text-slate-500">
                Ditado em pt-BR (Chrome ou Edge). O áudio não é salvo, apenas o texto.
              </span>
            </div>

            {speechError && (
              <p className="text-xs text-red-600 dark:text-red-400 font-medium">{speechError}</p>
            )}

            {interimText && (
              <div className="text-xs italic text-[#8c6b39] dark:text-[#e2c690] bg-[#b8975a]/10 px-3 py-2 rounded-lg">
                Ouvindo: {interimText}...
              </div>
            )}

            <textarea
              rows={7}
              value={minute.client_report}
              onChange={(e) => setMinute({ ...minute, client_report: e.target.value })}
              placeholder="Relate os fatos narrados pelo cliente ou clique em 'Gravar ditado' para transcrever em tempo real..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a] leading-relaxed"
            />
          </section>

          {/* Documentos Solicitados & Próximos Passos */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#b8975a]" />
                <span>Documentos Pedidos & Próximos Passos</span>
              </h2>
              {formatWhatsAppUrl(minute.client_whatsapp, waSummaryMessage) && (
                <a
                  href={formatWhatsAppUrl(minute.client_whatsapp, waSummaryMessage) || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Enviar resumo WhatsApp</span>
                </a>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Documentos solicitados ao cliente
              </label>
              <textarea
                rows={3}
                value={minute.requested_docs}
                onChange={(e) => setMinute({ ...minute, requested_docs: e.target.value })}
                placeholder="Ex: RG/CPF, comprovante de residência, CTPS digital, holerites dos últimos 12 meses..."
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Próximos passos combinados e honorários apresentados
              </label>
              <textarea
                rows={3}
                value={minute.next_steps}
                onChange={(e) => setMinute({ ...minute, next_steps: e.target.value })}
                placeholder="Ex: Enviar contrato e procuração hoje; cliente envia documentos até sexta-feira; protocolo da inicial na próxima semana."
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>
          </section>
        </div>

        {/* Direita: Roteiro de Perguntas por Área */}
        <div className="xl:col-span-6 bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <ClipboardList className="h-4 w-4 text-[#b8975a]" />
              <span>Roteiro de Perguntas</span>
            </h2>
            <span className="text-xs font-bold text-slate-500">
              {kpis.answered}/{kpis.totalQ} respondidas
            </span>
          </div>

          {/* Abas de Área */}
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(QUESTION_SCRIPTS).map((areaName) => (
              <button
                key={areaName}
                type="button"
                onClick={() => handleSwitchArea(areaName)}
                className={`px-3 py-1.5 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                  minute.area === areaName
                    ? 'bg-[#111111] text-[#e2c690] border-[#b8975a]'
                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-[#b8975a]/50'
                }`}
              >
                {areaName}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {minute.questions.map((item) => (
              <div
                key={item.id}
                className={`p-3 rounded-xl border transition-colors space-y-2 ${
                  item.checked
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/15 border-emerald-200 dark:border-emerald-900/40'
                    : 'bg-slate-50/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => {
                      setMinute((prev) => ({
                        ...prev,
                        questions: prev.questions.map((q) =>
                          q.id === item.id ? { ...q, checked: e.target.checked } : q
                        ),
                      }));
                    }}
                    className="mt-0.5 accent-emerald-600 h-4 w-4 rounded"
                  />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-snug">
                    {item.question}
                  </span>
                </label>
                <input
                  type="text"
                  value={item.answer}
                  onChange={(e) => {
                    const val = e.target.value;
                    setMinute((prev) => ({
                      ...prev,
                      questions: prev.questions.map((q) =>
                        q.id === item.id ? { ...q, answer: val, checked: val.trim().length > 0 ? true : q.checked } : q
                      ),
                    }));
                  }}
                  placeholder="Anote a resposta do cliente..."
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#141414] border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Folha Limpa de Impressão (só aparece ao imprimir / salvar PDF) */}
      <div className="hidden print:block print-only-document font-serif text-[13px] leading-relaxed space-y-4">
        <div className="border-b-2 border-[#b8975a] pb-3">
          <h1 className="text-lg font-bold uppercase tracking-widest">TORRES & SILVA ADVOGADOS ASSOCIADOS</h1>
          <p className="text-xs font-sans text-slate-600">
            ATA DA PRIMEIRA CONSULTA JURÍDICA • Área: {minute.area} •{' '}
            {minute.consultation_date ? new Date(minute.consultation_date).toLocaleString('pt-BR') : '—'}
          </p>
        </div>

        <div className="space-y-1">
          <h2 className="font-bold uppercase text-xs">1. Identificação do Cliente</h2>
          <p>
            <strong>Nome:</strong> {minute.client_name || '—'} • <strong>CPF:</strong> {minute.client_cpf || '—'}
          </p>
          <p>
            <strong>WhatsApp:</strong> {minute.client_whatsapp || '—'} • <strong>E-mail:</strong> {minute.client_email || '—'}
          </p>
          <p>
            <strong>Parte contrária:</strong> {minute.opposing_party || '—'} •{' '}
            <strong>Consentimento LGPD:</strong> {minute.consent_granted ? 'Autorizado' : 'Não registrado'}
          </p>
        </div>

        <div className="space-y-1">
          <h2 className="font-bold uppercase text-xs">2. Relato dos Fatos</h2>
          <p className="whitespace-pre-wrap text-justify">{minute.client_report || '—'}</p>
        </div>

        <div className="space-y-1.5">
          <h2 className="font-bold uppercase text-xs">3. Pontos Levantados no Roteiro ({minute.area})</h2>
          {minute.questions
            .filter((q) => q.checked || q.answer.trim())
            .map((q, idx) => (
              <p key={q.id}>
                <strong>{idx + 1}. {q.question}</strong>
                <br />
                Resposta: {q.answer.trim() || 'Confirmado durante a consulta.'}
              </p>
            ))}
        </div>

        <div className="space-y-1">
          <h2 className="font-bold uppercase text-xs">4. Documentos Solicitados</h2>
          <p className="whitespace-pre-wrap">{minute.requested_docs || '—'}</p>
        </div>

        <div className="space-y-1">
          <h2 className="font-bold uppercase text-xs">5. Próximos Passos</h2>
          <p className="whitespace-pre-wrap">{minute.next_steps || '—'}</p>
        </div>
      </div>

      {/* Modal Histórico de Atas */}
      {showHistory && (
        <div className="no-print fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[85vh] flex flex-col">
            <button
              onClick={() => setShowHistory(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">
              Histórico de Atas de Consulta
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Clique em &ldquo;Abrir&rdquo; para revisar, complementar ou imprimir uma consulta anterior.
            </p>

            <div className="overflow-y-auto space-y-2.5 flex-1">
              {savedList.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-10">Nenhuma ata salva ainda.</p>
              ) : (
                savedList.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#b8975a]/20 text-[#8c6b39] dark:text-[#e2c690]">
                          {item.area}
                        </span>
                        <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {item.client_name}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {item.opposing_party ? `vs ${item.opposing_party} • ` : ''}
                        {(item.consultation_date || item.created_at)
                          ? new Date(item.consultation_date || item.created_at || '').toLocaleString('pt-BR')
                          : '—'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          setMinute(item);
                          setShowHistory(false);
                        }}
                        className="px-3 py-1.5 text-xs font-bold rounded-lg bg-[#b8975a] text-[#111111] cursor-pointer"
                      >
                        Abrir
                      </button>
                      <button
                        onClick={() => handleDeleteSaved(item.id)}
                        className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
