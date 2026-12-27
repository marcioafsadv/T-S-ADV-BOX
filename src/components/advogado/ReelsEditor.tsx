'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Upload,
  Download,
  Play,
  Pause,
  Plus,
  Trash2,
  Scissors,
  MonitorSmartphone,
  Captions,
  Film,
  Square,
} from 'lucide-react';
import type { ReelSubtitleBlock } from '@/lib/types';

const CANVAS_W = 720;
const CANVAS_H = 1280;

type TitlePos = 'top' | 'middle' | 'bottom';
type StripStyle = 'dourado' | 'cobre' | 'preto' | 'branco' | 'nenhuma';
type BgStyle = 'blur' | 'black' | 'cover';

const STRIP_COLORS: Record<StripStyle, { bg: string | null; defaultText: string }> = {
  dourado: { bg: 'rgba(184, 151, 90, 0.94)', defaultText: '#111111' },
  cobre: { bg: 'rgba(197, 118, 58, 0.94)', defaultText: '#ffffff' },
  preto: { bg: 'rgba(17, 17, 17, 0.88)', defaultText: '#e2c690' },
  branco: { bg: 'rgba(255, 255, 255, 0.94)', defaultText: '#111111' },
  nenhuma: { bg: null, defaultText: '#ffffff' },
};

const INITIAL_SUBTITLES: ReelSubtitleBlock[] = [
  { id: 'sub-1', start: 0.5, end: 4.0, text: 'Foi demitido sem receber suas horas extras?' },
  { id: 'sub-2', start: 4.2, end: 8.5, text: 'Guarde seus holerites, conversas e registros de ponto.' },
  { id: 'sub-3', start: 8.7, end: 13.0, text: 'Você tem até 2 anos após a saída para buscar seus direitos.' },
  { id: 'sub-4', start: 13.2, end: 17.5, text: 'Ficou com dúvida? Fale com a Torres & Silva Advogados.' },
];

function formatTimeSec(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${tenths}`;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export default function ReelsEditor() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rafRef = useRef<number | null>(null);

  // AudioContext reutilizável para captura de áudio durante exportação WebM
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  // Estado do vídeo
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoName, setVideoName] = useState<string>('');
  const [duration, setDuration] = useState<number>(20);
  const [currentTime, setCurrentTime] = useState<number>(2.0);
  const [trimStart, setTrimStart] = useState<number>(0);
  const [trimEnd, setTrimEnd] = useState<number>(18);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Título e visual
  const [titleText, setTitleText] = useState<string>('Seus direitos trabalhistas em 60 segundos');
  const [titlePos, setTitlePos] = useState<TitlePos>('top');
  const [titleSize, setTitleSize] = useState<number>(42);
  const [titleColor, setTitleColor] = useState<string>('#ffffff');
  const [stripStyle, setStripStyle] = useState<StripStyle>('cobre');
  const [watermark, setWatermark] = useState<string>('@torressilvaadv');
  const [bgStyle, setBgStyle] = useState<BgStyle>('blur');

  // Legendas
  const [subtitles, setSubtitles] = useState<ReelSubtitleBlock[]>(INITIAL_SUBTITLES);

  // Exportação
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);

  // Cleanup do ObjectURL ao desmontar ou trocar vídeo
  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  // Função de desenho de 1 frame no Canvas 720×1280
  const drawFrame = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      const video = videoRef.current;
      const hasVideo = !!videoUrl && video && video.readyState >= 2 && video.videoWidth > 0;

      if (hasVideo && video) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;

        if (bgStyle === 'blur') {
          // Fundo desfocado preenchendo 9:16
          const coverScale = Math.max(CANVAS_W / vw, CANVAS_H / vh);
          const cw = vw * coverScale;
          const ch = vh * coverScale;
          ctx.save();
          ctx.filter = 'blur(24px) brightness(0.42)';
          ctx.drawImage(video, (CANVAS_W - cw) / 2, (CANVAS_H - ch) / 2, cw, ch);
          ctx.restore();

          // Vídeo principal nítido centralizado
          const containScale = Math.min(CANVAS_W / vw, CANVAS_H / vh);
          const fw = vw * containScale;
          const fh = vh * containScale;
          ctx.drawImage(video, (CANVAS_W - fw) / 2, (CANVAS_H - fh) / 2, fw, fh);
        } else if (bgStyle === 'cover') {
          const coverScale = Math.max(CANVAS_W / vw, CANVAS_H / vh);
          const cw = vw * coverScale;
          const ch = vh * coverScale;
          ctx.drawImage(video, (CANVAS_W - cw) / 2, (CANVAS_H - ch) / 2, cw, ch);
        } else {
          ctx.fillStyle = '#090b10';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          const containScale = Math.min(CANVAS_W / vw, CANVAS_H / vh);
          const fw = vw * containScale;
          const fh = vh * containScale;
          ctx.drawImage(video, (CANVAS_W - fw) / 2, (CANVAS_H - fh) / 2, fw, fh);
        }
      } else {
        // Quadro de exemplo elegante Torres & Silva
        const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
        grad.addColorStop(0, '#0f141e');
        grad.addColorStop(0.5, '#1c1814');
        grad.addColorStop(1, '#090b0f');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Moldura central simulando vídeo 16:9
        ctx.fillStyle = 'rgba(184, 151, 90, 0.12)';
        drawRoundedRect(ctx, 48, 430, CANVAS_W - 96, 380, 24);
        ctx.fill();
        ctx.strokeStyle = 'rgba(184, 151, 90, 0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#e2c690';
        ctx.font = 'bold 28px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('TORRES & SILVA ADVOGADOS', CANVAS_W / 2, 595);

        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.font = '20px Arial, sans-serif';
        ctx.fillText('Clique em "Carregar vídeo" para editar seu Reels', CANVAS_W / 2, 642);
      }

      // Gradiente sutil no rodapé para legibilidade da legenda e marca d'água
      const bottomGrad = ctx.createLinearGradient(0, CANVAS_H - 380, 0, CANVAS_H);
      bottomGrad.addColorStop(0, 'rgba(0,0,0,0)');
      bottomGrad.addColorStop(1, 'rgba(0,0,0,0.65)');
      ctx.fillStyle = bottomGrad;
      ctx.fillRect(0, CANVAS_H - 380, CANVAS_W, 380);

      // 1. Título por cima
      if (titleText.trim()) {
        ctx.save();
        ctx.font = `800 ${titleSize}px Arial, Helvetica, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const maxTextW = CANVAS_W - 140;
        const lines = wrapTextLines(ctx, titleText, maxTextW);
        const lineHeight = titleSize * 1.24;
        const boxPadX = 36;
        const boxPadY = 22;
        const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 180);
        const boxW = Math.min(CANVAS_W - 80, widest + boxPadX * 2);
        const boxH = lines.length * lineHeight + boxPadY * 2;

        const baseY =
          titlePos === 'top' ? 190 : titlePos === 'middle' ? (CANVAS_H - boxH) / 2 : CANVAS_H - 360 - boxH;

        const stripBg = STRIP_COLORS[stripStyle].bg;
        if (stripBg) {
          ctx.fillStyle = stripBg;
          drawRoundedRect(ctx, (CANVAS_W - boxW) / 2, baseY, boxW, boxH, 20);
          ctx.fill();
        } else {
          ctx.shadowColor = 'rgba(0,0,0,0.85)';
          ctx.shadowBlur = 12;
        }

        ctx.fillStyle = titleColor;
        lines.forEach((line, idx) => {
          const ly = baseY + boxPadY + lineHeight * idx + lineHeight / 2;
          ctx.fillText(line, CANVAS_W / 2, ly);
        });
        ctx.restore();
      }

      // 2. Legenda sincronizada no tempo atual
      const activeSub = subtitles.find((s) => timeSec >= s.start && timeSec <= s.end && s.text.trim());
      if (activeSub) {
        ctx.save();
        const subFontSize = 30;
        ctx.font = `700 ${subFontSize}px Arial, Helvetica, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const subLines = wrapTextLines(ctx, activeSub.text, CANVAS_W - 140);
        const lineH = subFontSize * 1.3;
        const padX = 28;
        const padY = 18;
        const widest = Math.max(...subLines.map((l) => ctx.measureText(l).width), 140);
        const boxW = Math.min(CANVAS_W - 88, widest + padX * 2);
        const boxH = subLines.length * lineH + padY * 2;
        const boxY = CANVAS_H - 245 - boxH / 2;

        ctx.fillStyle = 'rgba(10, 12, 16, 0.84)';
        drawRoundedRect(ctx, (CANVAS_W - boxW) / 2, boxY, boxW, boxH, 16);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        subLines.forEach((line, idx) => {
          const ly = boxY + padY + lineH * idx + lineH / 2;
          ctx.fillText(line, CANVAS_W / 2, ly);
        });
        ctx.restore();
      }

      // 3. Marca d'água (@escritorio)
      if (watermark.trim()) {
        ctx.save();
        ctx.font = '600 22px Arial, Helvetica, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 8;
        ctx.fillText(watermark.trim(), CANVAS_W - 36, CANVAS_H - 44);
        ctx.restore();
      }
    },
    [videoUrl, bgStyle, titleText, titlePos, titleSize, titleColor, stripStyle, subtitles, watermark]
  );

  // Redesenha sempre que parâmetros ou tempo mudam
  useEffect(() => {
    drawFrame(currentTime);
  }, [drawFrame, currentTime]);

  // Loop de reprodução da prévia
  useEffect(() => {
    if (!isPlaying || isExporting) return;

    let lastTs = performance.now();
    const tick = (nowTs: number) => {
      const video = videoRef.current;
      if (videoUrl && video && !video.paused) {
        const t = video.currentTime;
        if (t >= trimEnd) {
          video.pause();
          video.currentTime = trimStart;
          setCurrentTime(trimStart);
          setIsPlaying(false);
          return;
        }
        setCurrentTime(t);
        drawFrame(t);
      } else {
        // Modo exemplo sem vídeo: avança o relógio suavemente
        const delta = (nowTs - lastTs) / 1000;
        lastTs = nowTs;
        setCurrentTime((prev) => {
          const next = prev + delta;
          if (next >= trimEnd) {
            setIsPlaying(false);
            return trimStart;
          }
          return next;
        });
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, isExporting, videoUrl, trimStart, trimEnd, drawFrame]);

  const handleLoadVideo = (file: File | null) => {
    if (!file) return;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    setVideoName(file.name);
    setIsPlaying(false);
  };

  const handleVideoLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    const dur = Math.max(1, video.duration || 15);
    setDuration(dur);
    setTrimStart(0);
    setTrimEnd(Number(dur.toFixed(1)));
    setCurrentTime(0);
    video.currentTime = 0;
  };

  const handleSeek = (nextSec: number) => {
    const clamped = Math.max(0, Math.min(duration, nextSec));
    setCurrentTime(clamped);
    const video = videoRef.current;
    if (video && videoUrl) {
      video.currentTime = clamped;
    }
  };

  const handleTogglePlay = async () => {
    const video = videoRef.current;
    if (isPlaying) {
      video?.pause();
      setIsPlaying(false);
      return;
    }

    const startAt = currentTime < trimStart || currentTime >= trimEnd ? trimStart : currentTime;
    setCurrentTime(startAt);
    if (video && videoUrl) {
      video.currentTime = startAt;
      try {
        await video.play();
      } catch {
        // ignora autoplay block
      }
    }
    setIsPlaying(true);
  };

  const handleAddSubtitleAtCurrent = () => {
    const start = Number(currentTime.toFixed(1));
    const end = Number(Math.min(duration, start + 3.0).toFixed(1));
    setSubtitles((prev) => [
      ...prev,
      {
        id: `sub-${Date.now()}`,
        start,
        end,
        text: 'Nova legenda aqui...',
      },
    ]);
  };

  const handleExportWebM = async () => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas) return;

    if (!videoUrl || !video) {
      alert('Carregue um vídeo primeiro usando o botão "Carregar vídeo" para exportar seu Reels em WebM.');
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      alert('Seu navegador não suporta MediaRecorder. Use Google Chrome ou Microsoft Edge.');
      return;
    }

    const clipDuration = Math.max(0.5, trimEnd - trimStart);
    setIsPlaying(false);
    setIsExporting(true);
    setExportProgress(0);

    try {
      // Captura vídeo do canvas a 30fps
      const canvasStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      // Conecta áudio original do vídeo via Web Audio API (uma única vez por elemento <video>)
      try {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioContext();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') await ctx.resume();

        if (!audioSourceRef.current) {
          audioSourceRef.current = ctx.createMediaElementSource(video);
          audioDestRef.current = ctx.createMediaStreamDestination();
          audioSourceRef.current.connect(audioDestRef.current);
          audioSourceRef.current.connect(ctx.destination);
        }
        if (audioDestRef.current) {
          audioDestRef.current.stream.getAudioTracks().forEach((t) => tracks.push(t));
        }
      } catch (audioErr) {
        console.warn('Exportando sem faixa de áudio:', audioErr);
      }

      const combinedStream = new MediaStream(tracks);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
          ? 'video/webm;codecs=vp8,opus'
          : 'video/webm';

      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 4_500_000,
      });
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        if (blob.size > 0) {
          const dlUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = dlUrl;
          const base = (videoName || 'reels-torres-silva').replace(/\.[^.]+$/, '');
          a.download = `${base}-9x16.webm`;
          a.click();
          URL.revokeObjectURL(dlUrl);
        }
        setIsExporting(false);
        setExportProgress(0);
      };

      video.currentTime = trimStart;
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
      });

      recorder.start(250);
      await video.play();

      const renderExportFrame = () => {
        if (!recorderRef.current || recorderRef.current.state !== 'recording') return;
        const t = video.currentTime;
        setCurrentTime(t);
        drawFrame(t);

        const pct = Math.min(100, Math.max(0, Math.round(((t - trimStart) / clipDuration) * 100)));
        setExportProgress(pct);

        if (t >= trimEnd || video.ended) {
          video.pause();
          recorderRef.current.stop();
          return;
        }
        requestAnimationFrame(renderExportFrame);
      };

      requestAnimationFrame(renderExportFrame);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro durante exportação do vídeo: ' + msg);
      setIsExporting(false);
      setExportProgress(0);
    }
  };

  const handleCancelExport = () => {
    videoRef.current?.pause();
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
    setIsExporting(false);
    setExportProgress(0);
  };

  const clipDuration = Math.max(0, trimEnd - trimStart);

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Elemento de vídeo oculto que alimenta o Canvas */}
      <video
        ref={videoRef}
        src={videoUrl || undefined}
        onLoadedMetadata={handleVideoLoadedMetadata}
        onSeeked={() => drawFrame(videoRef.current?.currentTime || currentTime)}
        playsInline
        crossOrigin="anonymous"
        className="hidden"
      />

      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Editor de Vídeo Curto / Reels (9:16)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Corte o trecho ideal, adicione título, legendas sincronizadas e marca d&apos;água do escritório e exporte no formato vertical direto pelo navegador.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isExporting}
            className="inline-flex items-center gap-2 text-xs font-bold px-4 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            <span>{videoUrl ? 'Trocar vídeo' : 'Carregar vídeo'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => {
              handleLoadVideo(e.target.files?.[0] || null);
              e.target.value = '';
            }}
          />

          {isExporting ? (
            <button
              onClick={handleCancelExport}
              className="inline-flex items-center gap-2 text-xs font-bold px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Exportando {exportProgress}% (Cancelar)</span>
            </button>
          ) : (
            <button
              onClick={handleExportWebM}
              className="inline-flex items-center gap-2 text-xs font-bold px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 shadow-md cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Exportar WebM</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-red-500/10 text-red-500">
            <Scissors className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Duração Final</span>
            <span className="text-xl font-bold text-slate-900 dark:text-white">
              {clipDuration.toFixed(1).replace('.', ',')} s
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-[#b8975a]/15 text-[#b8975a]">
            <MonitorSmartphone className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Formato</span>
            <span className="text-xl font-bold text-slate-900 dark:text-white">9:16 • 720×1280</span>
          </div>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-500">
            <Captions className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Blocos de Legenda</span>
            <span className="text-xl font-bold text-slate-900 dark:text-white">{subtitles.length}</span>
          </div>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-500">
            <Film className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Arquivo de Saída</span>
            <span className="text-xl font-bold text-slate-900 dark:text-white">WebM (30fps)</span>
          </div>
        </div>
      </div>

      {/* Área Principal: Prévia 9:16 (esquerda) + Linha do Tempo, Título e Legendas (direita) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Esquerda: Prévia 9:16 */}
        <div className="xl:col-span-4 bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-serif font-bold text-slate-900 dark:text-white">Prévia 9:16</span>
            <span className="text-[11px] text-slate-400 truncate max-w-[180px]">
              {videoName || 'quadro de exemplo'}
            </span>
          </div>

          <div className="relative mx-auto w-full max-w-[310px] aspect-[9/16] rounded-2xl overflow-hidden bg-black border border-slate-800 shadow-xl">
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              className="w-full h-full object-contain block"
            />
          </div>

          {/* Barra Play / Tempo */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              onClick={handleTogglePlay}
              disabled={isExporting}
              className="h-9 w-9 rounded-full bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-50"
              aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
            </button>
            <div className="flex-1">
              <input
                type="range"
                min={0}
                max={duration}
                step={0.1}
                value={currentTime}
                onChange={(e) => handleSeek(Number(e.target.value))}
                className="w-full accent-[#b8975a] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] font-mono text-slate-500">
                <span>{formatTimeSec(currentTime)}</span>
                <span>{formatTimeSec(duration)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Direita: Timeline + Título + Legendas */}
        <div className="xl:col-span-8 space-y-5">
          {/* Linha do Tempo e Corte */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">Linha do tempo</h2>
              <span className="text-[11px] text-slate-400">
                clique na faixa para ir ao ponto • área destacada será exportada
              </span>
            </div>

            {/* Faixa visual interativa */}
            <div
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                handleSeek(ratio * duration);
              }}
              className="relative h-20 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden cursor-pointer select-none"
            >
              {/* Região recortada */}
              <div
                style={{
                  left: `${(trimStart / duration) * 100}%`,
                  width: `${Math.max(1, ((trimEnd - trimStart) / duration) * 100)}%`,
                }}
                className="absolute top-0 bottom-0 bg-[#b8975a]/15 border-x-2 border-[#b8975a]"
              />

              {/* Faixa do título */}
              <div
                style={{
                  left: `${(trimStart / duration) * 100}%`,
                  width: `${Math.max(2, ((trimEnd - trimStart) / duration) * 100)}%`,
                }}
                className="absolute top-2 h-6 px-2 rounded bg-[#111111] text-[#e2c690] text-[10px] font-bold flex items-center truncate"
              >
                T • {titleText || 'Sem título'}
              </div>

              {/* Blocos de legenda */}
              {subtitles.map((sub) => {
                const leftPct = (sub.start / duration) * 100;
                const widthPct = Math.max(2, ((sub.end - sub.start) / duration) * 100);
                return (
                  <div
                    key={sub.id}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    title={sub.text}
                    className="absolute bottom-2 h-7 px-1.5 rounded bg-amber-500/25 border border-amber-600/40 text-amber-950 dark:text-amber-200 text-[10px] font-medium flex items-center truncate"
                  >
                    {sub.text}
                  </div>
                );
              })}

              {/* Agulha do tempo atual */}
              <div
                style={{ left: `${(currentTime / duration) * 100}%` }}
                className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-10"
              />
            </div>

            {/* Sliders Início e Fim do Corte */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-500 font-semibold">Início do corte</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatTimeSec(trimStart)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.5, trimEnd - 0.5)}
                  step={0.1}
                  value={trimStart}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setTrimStart(val);
                    if (currentTime < val) handleSeek(val);
                  }}
                  className="w-full accent-[#b8975a] cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-500 font-semibold">Fim do corte</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatTimeSec(trimEnd)}
                  </span>
                </div>
                <input
                  type="range"
                  min={Math.min(duration, trimStart + 0.5)}
                  max={duration}
                  step={0.1}
                  value={trimEnd}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setTrimEnd(val);
                    if (currentTime > val) handleSeek(val);
                  }}
                  className="w-full accent-[#b8975a] cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Título + Legendas lado a lado */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Título por cima e Aparência */}
            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
              <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">Título por cima</h2>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Texto</label>
                <input
                  type="text"
                  value={titleText}
                  onChange={(e) => setTitleText(e.target.value)}
                  placeholder="Ex: Demitido sem justa causa? Veja seus direitos"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Posição</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'top', label: 'Topo' },
                      { id: 'middle', label: 'Meio' },
                      { id: 'bottom', label: 'Base' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setTitlePos(p.id)}
                      className={`py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                        titlePos === p.id
                          ? 'bg-[#111111] text-[#e2c690] border-[#b8975a]'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Tamanho ({titleSize})
                  </label>
                  <input
                    type="range"
                    min={28}
                    max={60}
                    value={titleSize}
                    onChange={(e) => setTitleSize(Number(e.target.value))}
                    className="w-full accent-[#b8975a]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Cor</label>
                  <input
                    type="color"
                    value={titleColor}
                    onChange={(e) => setTitleColor(e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-transparent cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Faixa</label>
                  <select
                    value={stripStyle}
                    onChange={(e) => {
                      const next = e.target.value as StripStyle;
                      setStripStyle(next);
                      setTitleColor(STRIP_COLORS[next].defaultText);
                    }}
                    className="w-full px-2 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="cobre">Cobre</option>
                    <option value="dourado">Dourado T&S</option>
                    <option value="preto">Preto</option>
                    <option value="branco">Branco</option>
                    <option value="nenhuma">Sem faixa</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Marca d&apos;água</label>
                  <input
                    type="text"
                    value={watermark}
                    onChange={(e) => setWatermark(e.target.value)}
                    placeholder="@torressilvaadv"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Fundo (vídeo horiz.)</label>
                  <select
                    value={bgStyle}
                    onChange={(e) => setBgStyle(e.target.value as BgStyle)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="blur">Desfocado</option>
                    <option value="black">Preto sólido</option>
                    <option value="cover">Preencher 9:16</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Blocos de Legenda */}
            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-serif font-bold text-slate-900 dark:text-white">Legendas</h2>
                <span className="text-[11px] text-slate-400">tempo em segundos</span>
              </div>

              <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
                {subtitles.map((sub) => (
                  <div key={sub.id} className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={sub.start}
                      onChange={(e) =>
                        setSubtitles((prev) =>
                          prev.map((s) => (s.id === sub.id ? { ...s, start: Number(e.target.value) } : s))
                        )
                      }
                      title="Início (s)"
                      className="w-14 px-2 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={sub.end}
                      onChange={(e) =>
                        setSubtitles((prev) =>
                          prev.map((s) => (s.id === sub.id ? { ...s, end: Number(e.target.value) } : s))
                        )
                      }
                      title="Fim (s)"
                      className="w-14 px-2 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                    <input
                      type="text"
                      value={sub.text}
                      onChange={(e) =>
                        setSubtitles((prev) =>
                          prev.map((s) => (s.id === sub.id ? { ...s, text: e.target.value } : s))
                        )
                      }
                      onFocus={() => handleSeek(sub.start + 0.1)}
                      placeholder="Texto da legenda..."
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                    <button
                      type="button"
                      onClick={() => setSubtitles((prev) => prev.filter((s) => s.id !== sub.id))}
                      className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                      title="Remover bloco"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={handleAddSubtitleAtCurrent}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-bold rounded-lg bg-slate-100 dark:bg-slate-900 hover:bg-[#b8975a]/20 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[#b8975a]" />
                <span>Bloco no tempo atual ({currentTime.toFixed(1)}s)</span>
              </button>

              <p className="text-[10px] text-slate-400 leading-relaxed">
                Exporta em <strong>WebM</strong> diretamente no navegador (aceito no Instagram/WhatsApp/YouTube Shorts). A exportação grava em tempo real acompanhando a duração do corte.
              </p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
