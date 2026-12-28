'use client';

import { useState, useRef } from 'react';
import {
  Sparkles,
  Upload,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ClipboardPaste,
  X,
} from 'lucide-react';
import type {
  CalculatorAiArea,
  CalculatorAiResponse,
  CalculatorExtractedPayload,
} from '@/lib/calculatorAiTypes';

interface AiDocumentExtractorCardProps<T extends CalculatorExtractedPayload> {
  area: CalculatorAiArea;
  title: string;
  subtitle: string;
  placeholderText: string;
  onExtracted: (data: T) => void;
}

/** Comprime fotos grandes (> 1.5 MB) para não estourar limite de upload Serverless na Vercel */
async function maybeCompressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 1_500_000) return file;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(file);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(file);
      img.onload = () => {
        const maxDim = 1800;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(file);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob) return resolve(file);
            resolve(new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.84
        );
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export default function AiDocumentExtractorCard<T extends CalculatorExtractedPayload>({
  area,
  title,
  subtitle,
  placeholderText,
  onExtracted,
}: AiDocumentExtractorCardProps<T>) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [lastFileName, setLastFileName] = useState('');
  const [resultInfo, setResultInfo] = useState<{
    engine: 'gemini' | 'local';
    model?: string;
    fieldsFilled: number;
    resumo?: string;
    warning?: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [needsApiKey, setNeedsApiKey] = useState(false);

  const runExtraction = async (payload: { file?: File; rawText?: string }) => {
    setLoading(true);
    setErrorMsg('');
    setNeedsApiKey(false);
    setResultInfo(null);

    try {
      const fd = new FormData();
      fd.append('area', area);
      if (payload.file) {
        const prepared = await maybeCompressImage(payload.file);
        fd.append('file', prepared);
        setLastFileName(payload.file.name);
      } else {
        setLastFileName('Texto colado');
      }
      if (payload.rawText) {
        fd.append('rawText', payload.rawText);
      }

      const res = await fetch('/api/ai/extract-calculator', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as CalculatorAiResponse;

      if (!res.ok || !json.success || !json.data) {
        setNeedsApiKey(!!json.needsApiKey);
        setErrorMsg(json.error || 'Não foi possível extrair os dados do documento.');
        if (json.needsApiKey) setShowPasteBox(true);
        return;
      }

      onExtracted(json.data as T);
      setResultInfo({
        engine: json.engine,
        model: json.model,
        fieldsFilled: json.fieldsFilled || 0,
        resumo: (json.data as { resumoIA?: string }).resumoIA,
        warning: json.warning,
      });
      setShowPasteBox(false);
      setPastedText('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro de conexão ao analisar documento.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const dropped = e.dataTransfer.files?.[0];
        if (dropped) runExtraction({ file: dropped });
      }}
      className={`no-print rounded-2xl p-4 border transition-all ${
        isDragOver
          ? 'border-[#b8975a] bg-[#b8975a]/15 ring-2 ring-[#b8975a]/40'
          : 'bg-gradient-to-r from-[#b8975a]/10 via-white to-white dark:from-[#b8975a]/15 dark:via-[#1a1a1a] dark:to-[#1a1a1a] border-[#b8975a]/35'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-slate-900 dark:bg-[#b8975a] text-[#e2c690] dark:text-[#111111] flex items-center justify-center shrink-0 shadow-sm">
            {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                {title}
              </span>
              <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-900 text-[#e2c690] dark:bg-[#b8975a]/25 dark:text-[#e2c690]">
                IA Jurídica • Autopreenchimento
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.txt,image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) runExtraction({ file: f });
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#b8975a] dark:hover:bg-[#e2c690] text-[#e2c690] dark:text-[#111111] text-xs font-bold shadow-sm cursor-pointer disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{loading ? 'Lendo documento...' : 'Subir PDF / DOCX / Foto'}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => setShowPasteBox((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Colar Texto</span>
          </button>
        </div>
      </div>

      {/* Caixa opcional para colar o texto do dispositivo da sentença/contrato */}
      {showPasteBox && (
        <div className="mt-3 pt-3 border-t border-[#b8975a]/25 space-y-2">
          <textarea
            rows={4}
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            placeholder={placeholderText}
            className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="button"
              disabled={loading || !pastedText.trim()}
              onClick={() => runExtraction({ rawText: pastedText })}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Interpretar e Preencher Campos</span>
            </button>
          </div>
        </div>
      )}

      {/* Erro ou aviso de chave Gemini */}
      {errorMsg && (
        <div className="mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <div className="space-y-1">
              <p>{errorMsg}</p>
              {needsApiKey && (
                <p className="text-[11px]">
                  Chave gratuita em{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-bold"
                  >
                    aistudio.google.com/apikey
                  </a>{' '}
                  → adicione <code className="px-1 rounded bg-amber-200/60 dark:bg-amber-900/60">GEMINI_API_KEY</code> no <code className="px-1 rounded bg-amber-200/60 dark:bg-amber-900/60">.env.local</code> e na Vercel.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-amber-600 hover:text-amber-800 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Resultado da IA */}
      {resultInfo && (
        <div className="mt-3 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/60 space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                {resultInfo.fieldsFilled} campo(s) preenchido(s) automaticamente!
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-emerald-300/60 text-emerald-700 dark:text-emerald-300">
                <FileText className="h-3 w-3" />
                {lastFileName} •{' '}
                {resultInfo.engine === 'gemini'
                  ? `IA ${resultInfo.model || 'Gemini'}`
                  : 'Leitor Rápido Local'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setResultInfo(null)}
              className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {resultInfo.resumo && (
            <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-relaxed">
              <strong>Leitura do documento:</strong> {resultInfo.resumo}
            </p>
          )}
          {resultInfo.warning && (
            <p className="text-[10px] text-amber-700 dark:text-amber-300">{resultInfo.warning}</p>
          )}
        </div>
      )}
    </div>
  );
}
