'use client';

import { useRef, useState, useEffect, useCallback } from 'react';
import {
  Eraser,
  PenTool,
  Type,
  Upload,
  BookmarkCheck,
  Sparkles,
  Check,
  Trash2,
} from 'lucide-react';
import { processUploadedSignatureImage } from '@/lib/signatureTypes';

const SAVED_SIG_STORAGE_KEY = 'ts_advbox_saved_signer_assets_v1';

interface SavedSigBundle {
  signatureImage: string;
  rubricImage: string;
  savedAt: string;
}

export interface SignaturePadValue {
  mode: 'draw' | 'type' | 'upload';
  dataUrl: string;
  typedName: string;
  rubricDataUrl: string;
  rubricOnOtherPages: boolean;
}

interface SignaturePadProps {
  defaultName: string;
  onChange: (data: SignaturePadValue) => void;
}

export default function SignaturePad({ defaultName, onChange }: SignaturePadProps) {
  const [mode, setMode] = useState<'draw' | 'upload' | 'type'>('draw');
  const [typedName, setTypedName] = useState(defaultName);
  const [hasDrawn, setHasDrawn] = useState(false);

  // Imagem principal (modo upload ou desenhada)
  const [drawnDataUrl, setDrawnDataUrl] = useState('');
  const [uploadedDataUrl, setUploadedDataUrl] = useState('');
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true);
  const [processingUpload, setProcessingUpload] = useState(false);

  // Rubrica para canto inferior esquerdo das demais páginas
  const [rubricDataUrl, setRubricDataUrl] = useState('');
  const [rubricOnOtherPages, setRubricOnOtherPages] = useState(true);
  const [processingRubric, setProcessingRubric] = useState(false);

  // Assinatura/Rubrica salva no navegador (reuso em 1 clique!)
  const [savedBundle, setSavedBundle] = useState<SavedSigBundle | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVED_SIG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedSigBundle;
        if (parsed?.signatureImage) {
          const timer = setTimeout(() => setSavedBundle(parsed), 0);
          return () => clearTimeout(timer);
        }
      }
    } catch {
      // ignora
    }
  }, []);

  const renderTypedSignatureDataUrl = useCallback((name: string, compact = false): string => {
    const clean = name.trim();
    if (!clean || typeof document === 'undefined') return '';
    const canvas = document.createElement('canvas');
    canvas.width = compact ? 220 : 640;
    canvas.height = compact ? 110 : 180;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0f172a';
    ctx.font = compact
      ? 'italic 46px "Brush Script MT", "Segoe Script", "Georgia", cursive'
      : 'italic 54px "Brush Script MT", "Segoe Script", "Georgia", cursive';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(clean.slice(0, compact ? 8 : 42), canvas.width / 2, canvas.height / 2 + 4);
    return canvas.toDataURL('image/png');
  }, []);

  const currentDataUrl =
    mode === 'upload'
      ? uploadedDataUrl
      : mode === 'type'
        ? renderTypedSignatureDataUrl(typedName, false)
        : drawnDataUrl;

  useEffect(() => {
    onChange({
      mode,
      dataUrl: currentDataUrl,
      typedName,
      rubricDataUrl,
      rubricOnOtherPages,
    });
  }, [mode, currentDataUrl, typedName, rubricDataUrl, rubricOnOtherPages, onChange]);

  const getCoords = (
    e: React.PointerEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement
  ): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getCoords(e, canvas);
    lastPointRef.current = pt;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.beginPath();
      ctx.fillStyle = '#0f172a';
      ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pt = getCoords(e, canvas);
    const prev = lastPointRef.current || pt;

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    const canvas = canvasRef.current;
    if (canvas) {
      setDrawnDataUrl(canvas.toDataURL('image/png'));
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasDrawn(false);
    setDrawnDataUrl('');
  };

  const handleUploadMainSignature = async (file: File | null) => {
    if (!file) return;
    setProcessingUpload(true);
    try {
      const processed = await processUploadedSignatureImage(file, removeWhiteBg);
      setUploadedDataUrl(processed);
      setMode('upload');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao processar imagem da assinatura.');
    } finally {
      setProcessingUpload(false);
    }
  };

  const handleUploadRubric = async (file: File | null) => {
    if (!file) return;
    setProcessingRubric(true);
    try {
      const processed = await processUploadedSignatureImage(file, removeWhiteBg);
      setRubricDataUrl(processed);
      setRubricOnOtherPages(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao processar imagem da rubrica.');
    } finally {
      setProcessingRubric(false);
    }
  };

  const handleGenerateInitialsRubric = () => {
    const initials = (typedName || defaultName || 'TS')
      .split(/\s+/)
      .filter((w) => w.length > 2 || w.length === 1)
      .slice(0, 4)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    const url = renderTypedSignatureDataUrl(initials || 'OK', true);
    if (url) {
      setRubricDataUrl(url);
      setRubricOnOtherPages(true);
    }
  };

  const handleSaveToBrowser = () => {
    if (!currentDataUrl) return;
    const bundle: SavedSigBundle = {
      signatureImage: currentDataUrl,
      rubricImage: rubricDataUrl,
      savedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(SAVED_SIG_STORAGE_KEY, JSON.stringify(bundle));
      setSavedBundle(bundle);
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2200);
    } catch {
      alert('Não foi possível salvar neste navegador.');
    }
  };

  const handleLoadSavedFromBrowser = () => {
    if (!savedBundle) return;
    setUploadedDataUrl(savedBundle.signatureImage);
    if (savedBundle.rubricImage) {
      setRubricDataUrl(savedBundle.rubricImage);
      setRubricOnOtherPages(true);
    }
    setMode('upload');
  };

  return (
    <div className="space-y-4">
      {/* Atalho 1-clique caso já exista assinatura salva neste navegador */}
      {savedBundle && (
        <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={savedBundle.signatureImage}
              alt="Assinatura salva"
              className="h-9 max-w-[110px] object-contain bg-white rounded border border-emerald-200 px-1.5 py-0.5 shrink-0"
            />
            <div className="text-xs min-w-0">
              <span className="font-bold text-emerald-900 block">
                Sua assinatura gravada está pronta!
              </span>
              <span className="text-[11px] text-emerald-700">
                {savedBundle.rubricImage ? 'Com rubrica incluída' : 'Clique para aplicar sem precisar subir de novo'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLoadSavedFromBrowser}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            <BookmarkCheck className="h-3.5 w-3.5" />
            <span>Usar Assinatura Salva</span>
          </button>
        </div>
      )}

      {/* Alternador em 3 Abas: Desenhar | Subir Assinatura/Rubrica | Tipográfica */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold">
        <button
          type="button"
          onClick={() => setMode('draw')}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg transition-all cursor-pointer ${
            mode === 'draw'
              ? 'bg-[#111111] text-[#e2c690] shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <PenTool className="h-3.5 w-3.5 shrink-0" />
          <span>Desenhar na Tela</span>
        </button>

        <button
          type="button"
          onClick={() => setMode('upload')}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg transition-all cursor-pointer ${
            mode === 'upload'
              ? 'bg-[#111111] text-[#e2c690] shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Upload className="h-3.5 w-3.5 shrink-0" />
          <span>Subir Assinatura / Rubrica</span>
        </button>

        <button
          type="button"
          onClick={() => setMode('type')}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg transition-all cursor-pointer ${
            mode === 'type'
              ? 'bg-[#111111] text-[#e2c690] shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Type className="h-3.5 w-3.5 shrink-0" />
          <span>Assinatura Tipográfica</span>
        </button>
      </div>

      {/* MODO 1: DESENHAR NA TELA */}
      {mode === 'draw' && (
        <div className="space-y-2">
          <div className="relative rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-white overflow-hidden">
            <canvas
              ref={canvasRef}
              width={640}
              height={190}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="w-full h-[160px] touch-none cursor-crosshair block"
            />
            {!hasDrawn && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400">
                <PenTool className="h-5 w-5 mb-1 opacity-50" />
                <span className="text-xs font-medium">
                  Assine aqui com o dedo (celular) ou mouse
                </span>
              </div>
            )}
            <div className="pointer-events-none absolute inset-x-8 bottom-6 border-b border-slate-300/80" />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Traço manuscrito capturado com fundo transparente.</span>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 font-bold text-slate-600 hover:text-red-600 cursor-pointer"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span>Limpar</span>
            </button>
          </div>
        </div>
      )}

      {/* MODO 2: SUBIR ASSINATURA GRAVADA */}
      {mode === 'upload' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={removeWhiteBg}
                onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                className="accent-[#b8975a] h-4 w-4 rounded"
              />
              <span>
                <strong>Remover fundo branco automaticamente</strong> (deixa transparente sobre a linha do contrato)
              </span>
            </label>
          </div>

          <div className="rounded-xl border-2 border-dashed border-slate-300 hover:border-[#b8975a] bg-slate-50/70 p-4 transition-colors">
            {uploadedDataUrl ? (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex-1 flex flex-col items-center justify-center bg-white rounded-xl border border-slate-200 p-4 w-full">
                  <img
                    src={uploadedDataUrl}
                    alt="Assinatura importada"
                    className="max-h-24 max-w-full object-contain"
                  />
                  <div className="mt-2 w-48 border-t border-slate-300 pt-1 text-center text-[10px] text-slate-400">
                    Assinatura pronta para posicionar no contrato
                  </div>
                </div>
                <div className="flex sm:flex-col gap-2 shrink-0">
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-[#e2c690] text-xs font-bold cursor-pointer hover:bg-slate-800">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Trocar imagem</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        handleUploadMainSignature(e.target.files?.[0] || null);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setUploadedDataUrl('')}
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remover</span>
                  </button>
                </div>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center py-6 text-center cursor-pointer space-y-1.5">
                <Upload className="h-7 w-7 text-[#b8975a]" />
                <span className="text-xs font-bold text-slate-800">
                  {processingUpload
                    ? 'Processando assinatura e removendo fundo...'
                    : 'Clique aqui para subir sua assinatura gravada (PNG, JPG ou WEBP)'}
                </span>
                <span className="text-[11px] text-slate-500">
                  Você pode subir sua assinatura digitalizada ou foto em papel branco — o sistema limpa o fundo sozinho.
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    handleUploadMainSignature(e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        </div>
      )}

      {/* MODO 3: ASSINATURA TIPOGRÁFICA */}
      {mode === 'type' && (
        <div className="space-y-2.5">
          <input
            type="text"
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            placeholder="Digite seu nome completo para assinatura"
            className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
          />
          <div className="rounded-xl border border-slate-200 bg-white p-5 text-center">
            <span
              className="block text-3xl sm:text-4xl text-slate-900 leading-tight break-words"
              style={{
                fontFamily: '"Brush Script MT", "Segoe Script", Georgia, cursive',
                fontStyle: 'italic',
              }}
            >
              {typedName.trim() || 'Sua Assinatura'}
            </span>
            <div className="mt-2 mx-auto max-w-xs border-t border-slate-300 pt-1 text-[10px] text-slate-400 uppercase tracking-wider">
              Prévia da assinatura tipográfica
            </div>
          </div>
        </div>
      )}

      {/* BLOCO DE RUBRICA (CANTO INFERIOR ESQUERDO DAS DEMAIS PÁGINAS) + SALVAR NO NAVEGADOR */}
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-bold text-slate-800 block">
              Rubrica nas Demais Páginas (Canto Inferior Esquerdo)
            </span>
            <span className="text-[11px] text-slate-500">
              Suba sua rubrica gravada ou gere automaticamente pelas suas iniciais — ela será aplicada no rodapé esquerdo de todas as páginas anteriores à assinatura.
            </span>
          </div>

          {currentDataUrl && (
            <button
              type="button"
              onClick={handleSaveToBrowser}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-[#b8975a] text-[11px] font-bold text-slate-700 cursor-pointer shrink-0"
            >
              {savedFeedback ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Memorizada!</span>
                </>
              ) : (
                <>
                  <BookmarkCheck className="h-3.5 w-3.5 text-[#8c6b39]" />
                  <span>Memorizar p/ próximas vezes</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {rubricDataUrl && (
            <div className="h-12 w-24 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-1 shrink-0">
              <img
                src={rubricDataUrl}
                alt="Rubrica"
                className="max-h-10 max-w-full object-contain"
              />
            </div>
          )}

          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:border-[#b8975a] text-xs font-semibold text-slate-700 cursor-pointer">
            <Upload className="h-3.5 w-3.5 text-[#8c6b39]" />
            <span>
              {processingRubric
                ? 'Processando...'
                : rubricDataUrl
                  ? 'Trocar imagem da rubrica'
                  : 'Subir imagem da rubrica'}
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                handleUploadRubric(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />
          </label>

          <button
            type="button"
            onClick={handleGenerateInitialsRubric}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:border-[#b8975a] text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#8c6b39]" />
            <span>Gerar rubrica das iniciais</span>
          </button>

          {rubricDataUrl && (
            <button
              type="button"
              onClick={() => setRubricDataUrl('')}
              className="text-xs font-semibold text-slate-400 hover:text-red-500 cursor-pointer"
            >
              Remover rubrica
            </button>
          )}
        </div>

        {rubricDataUrl && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={rubricOnOtherPages}
              onChange={(e) => setRubricOnOtherPages(e.target.checked)}
              className="accent-[#b8975a] h-4 w-4 rounded"
            />
            <span>
              Aplicar esta rubrica automaticamente no <strong>canto inferior esquerdo</strong> de cada uma das demais páginas
            </span>
          </label>
        )}
      </div>
    </div>
  );
}
