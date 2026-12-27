'use client';

import { useMemo, useRef, useState } from 'react';
import { Move, ZoomIn, ZoomOut, CheckCircle2, MousePointerClick } from 'lucide-react';
import {
  SIGNER_ROLE_LABELS,
  maskCpfCnpj,
  splitDocumentTextIntoPages,
  type SignaturePlacement,
  type SignatureSigner,
} from '@/lib/signatureTypes';
import type { OfficeSettings } from '@/lib/types';

export type RenderableSigner = Pick<
  SignatureSigner,
  | 'id'
  | 'name'
  | 'role'
  | 'status'
  | 'signed_at_br'
  | 'signature_image'
  | 'rubric_image'
  | 'rubric_on_other_pages'
  | 'signature_placement'
> & {
  cpf_cnpj?: string;
  cpf_confirmed?: string;
  masked_cpf?: string;
};

interface PaginatedDocumentViewProps {
  documentText: string;
  office: Partial<OfficeSettings>;
  existingSigners: RenderableSigner[];
  // Modo interativo (durante a assinatura do signatário atual)
  interactive?: boolean;
  activeSignerName?: string;
  activeSignatureImage?: string;
  activeRubricImage?: string;
  activeRubricOnOtherPages?: boolean;
  activePlacement?: SignaturePlacement;
  onPlacementChange?: (next: SignaturePlacement) => void;
}

/**
 * Renderiza os parágrafos de uma página; se detectar dois blocos finais de assinatura
 * ("_____\nNOME\n(Papel)"), exibe-os lado a lado em 2 colunas exatamente como em contratos oficiais.
 */
function renderPageBlocks(pageText: string) {
  const blocks = pageText.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const sigStartIdx = blocks.findIndex((b) => b.startsWith('____'));

  if (sigStartIdx < 0) {
    return (
      <div className="space-y-3">
        {blocks.map((blk, i) => {
          const isTitle =
            i === 0 &&
            blk.length < 110 &&
            blk === blk.toLocaleUpperCase('pt-BR') &&
            /CONTRATO|PROCURA|DECLARA|TERMO|ACORDO/i.test(blk);
          const isClause = /^CL[ÁA]USULA|^PODERES:/i.test(blk);
          return (
            <p
              key={i}
              className={
                isTitle
                  ? 'text-center font-bold text-[15px] tracking-wide uppercase mb-4'
                  : isClause
                    ? 'font-bold uppercase text-xs pt-2'
                    : 'text-justify whitespace-pre-wrap'
              }
            >
              {blk}
            </p>
          );
        })}
      </div>
    );
  }

  const bodyBlocks = blocks.slice(0, sigStartIdx);
  const sigBlocks = blocks.slice(sigStartIdx);

  // Agrupa cada bloco de linha de assinatura ["_____", "NOME", "(Papel)"]
  const signatureColumns: string[][] = [];
  let currentGroup: string[] = [];
  for (const item of sigBlocks) {
    if (item.startsWith('____') && currentGroup.length > 0) {
      signatureColumns.push(currentGroup);
      currentGroup = [item];
    } else {
      currentGroup.push(item);
    }
  }
  if (currentGroup.length > 0) signatureColumns.push(currentGroup);

  return (
    <div className="space-y-3">
      {bodyBlocks.map((blk, i) => {
        const isTitle =
          i === 0 &&
          blk.length < 110 &&
          blk === blk.toLocaleUpperCase('pt-BR') &&
          /CONTRATO|PROCURA|DECLARA|TERMO|ACORDO/i.test(blk);
        const isClause = /^CL[ÁA]USULA|^PODERES:/i.test(blk);
        const isDateLine = /^[A-Za-zÀ-ÿ\s]+\/[A-Z]{2},\s+\d{1,2}\s+de\s+/i.test(blk);
        return (
          <p
            key={i}
            className={
              isTitle
                ? 'text-center font-bold text-[15px] tracking-wide uppercase mb-4'
                : isClause
                  ? 'font-bold uppercase text-xs pt-2'
                  : isDateLine
                    ? 'text-center pt-4'
                    : 'text-justify whitespace-pre-wrap'
            }
          >
            {blk}
          </p>
        );
      })}

      {/* Linhas de assinatura lado a lado (ex: Contratante à esquerda, Contratada à direita) */}
      <div
        className={`pt-14 grid gap-8 text-center font-sans ${
          signatureColumns.length >= 2 ? 'grid-cols-2' : 'grid-cols-1 max-w-sm mx-auto'
        }`}
      >
        {signatureColumns.map((lines, colIdx) => {
          const filtered = lines.filter((l) => !l.startsWith('____'));
          return (
            <div key={colIdx} className="border-t border-slate-800 pt-2 space-y-0.5">
              {filtered.map((line, li) => (
                <p
                  key={li}
                  className={
                    li === 0
                      ? 'text-xs font-bold uppercase text-slate-900'
                      : 'text-[11px] text-slate-600'
                  }
                >
                  {line}
                </p>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function PaginatedDocumentView({
  documentText,
  office,
  existingSigners,
  interactive = false,
  activeSignerName,
  activeSignatureImage,
  activeRubricImage,
  activeRubricOnOtherPages = true,
  activePlacement,
  onPlacementChange,
}: PaginatedDocumentViewProps) {
  const pages = useMemo(() => splitDocumentTextIntoPages(documentText), [documentText]);
  const officeName = office.office_name || 'TORRES & SILVA ADVOGADOS ASSOCIADOS';

  const draggingRef = useRef<{ pageNum: number; container: HTMLDivElement } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const placement: SignaturePlacement = activePlacement || {
    page: pages.length,
    xPct: 50,
    yPct: 78,
    widthPct: 28,
  };

  const updateFromClientXY = (
    clientX: number,
    clientY: number,
    pageNum: number,
    container: HTMLDivElement
  ) => {
    if (!onPlacementChange) return;
    const rect = container.getBoundingClientRect();
    const rawX = ((clientX - rect.left) / rect.width) * 100;
    const rawY = ((clientY - rect.top) / rect.height) * 100;
    onPlacementChange({
      page: pageNum,
      xPct: Math.max(10, Math.min(90, Number(rawX.toFixed(1)))),
      yPct: Math.max(8, Math.min(90, Number(rawY.toFixed(1)))),
      widthPct: placement.widthPct,
    });
  };

  // Signatários já assinados que NÃO têm posicionamento livre (mostrados em grade fallback na última página)
  const unplacedSignedSigners = existingSigners.filter(
    (s) => s.status === 'assinado' && s.signature_image && !s.signature_placement
  );

  return (
    <div className="space-y-5">
      {/* Barra de Controle de Posicionamento (somente no modo interativo quando já há assinatura) */}
      {interactive && activeSignatureImage && onPlacementChange && (
        <div className="no-print sticky top-[62px] z-20 p-3 rounded-xl bg-[#111111] text-white border border-[#b8975a]/50 shadow-lg flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <MousePointerClick className="h-4 w-4 text-[#e2c690] shrink-0" />
            <span>
              <strong>Posicione sua assinatura:</strong> clique em cima da linha desejada no contrato ou arraste o quadro dourado (Pág.{' '}
              <strong>
                {placement.page}/{pages.length}
              </strong>
              ).
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[10px] uppercase text-slate-400 font-bold">Tamanho:</span>
            <button
              type="button"
              onClick={() =>
                onPlacementChange({
                  ...placement,
                  widthPct: Math.max(14, placement.widthPct - 4),
                })
              }
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
              title="Diminuir assinatura"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <input
              type="range"
              min={14}
              max={48}
              value={placement.widthPct}
              onChange={(e) =>
                onPlacementChange({
                  ...placement,
                  widthPct: Number(e.target.value),
                })
              }
              className="w-20 accent-[#b8975a] cursor-pointer"
            />
            <button
              type="button"
              onClick={() =>
                onPlacementChange({
                  ...placement,
                  widthPct: Math.min(48, placement.widthPct + 4),
                })
              }
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
              title="Aumentar assinatura"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>

            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded bg-emerald-500/20 text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> Posição ativa
            </span>
          </div>
        </div>
      )}

      {/* Folhas A4 Paginadas */}
      {pages.map((pageText, idx) => {
        const pageNum = idx + 1;
        const isLastPage = pageNum === pages.length;

        // Assinaturas já concluídas posicionadas nesta página
        const placedSignersHere = existingSigners.filter(
          (s) =>
            s.status === 'assinado' &&
            s.signature_image &&
            s.signature_placement &&
            s.signature_placement.page === pageNum
        );

        // Rubricas das demais páginas (canto inferior esquerdo de todas as páginas EXCETO a página onde o signatário assinou!)
        const existingRubricsHere = existingSigners.filter((s) => {
          if (s.status !== 'assinado' || !s.rubric_image || !s.rubric_on_other_pages) return false;
          const sigPage = s.signature_placement?.page || pages.length;
          return pageNum !== sigPage;
        });

        const showActiveRubricHere =
          interactive &&
          !!activeRubricImage &&
          activeRubricOnOtherPages &&
          pages.length > 1 &&
          pageNum !== placement.page;

        const showActiveSigHere =
          interactive && !!activeSignatureImage && placement.page === pageNum;

        return (
          <div
            key={pageNum}
            onClick={(e) => {
              if (!interactive || !activeSignatureImage || isDragging) return;
              updateFromClientXY(e.clientX, e.clientY, pageNum, e.currentTarget);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current || draggingRef.current.pageNum !== pageNum) return;
              updateFromClientXY(e.clientX, e.clientY, pageNum, draggingRef.current.container);
            }}
            onPointerUp={() => {
              if (draggingRef.current) {
                draggingRef.current = null;
                setTimeout(() => setIsDragging(false), 60);
              }
            }}
            className={`relative overflow-hidden bg-white text-slate-900 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between min-h-[25.5cm] select-none ${
              idx > 0 ? 'break-before-page' : ''
            } ${interactive && activeSignatureImage ? 'cursor-crosshair ring-1 ring-[#b8975a]/30 hover:ring-[#b8975a]' : ''}`}
          >
            {/* Selo discreto de página (oculto na impressão) */}
            <div className="no-print absolute top-2.5 right-3 z-20 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100/90 text-slate-500 border border-slate-200">
              Página {pageNum} de {pages.length}
            </div>

            {/* Marca d'água Oficial */}
            <img
              src={office.watermark_image_url || '/timbrado-watermark.png'}
              alt=""
              className="pointer-events-none select-none absolute left-1/2 top-[54%] -translate-x-1/2 -translate-y-1/2 w-[340px] max-w-[66%] opacity-85 z-0"
            />

            {/* Cabeçalho Timbrado Oficial */}
            <div className="relative z-10 px-6 sm:px-10 pt-5 pointer-events-none">
              <img
                src={office.header_image_url || '/timbrado-header.png'}
                alt={officeName}
                className="w-full h-auto block"
              />
            </div>

            {/* Corpo da Página */}
            <div className="relative z-10 flex-1 px-8 sm:px-12 py-6 font-serif text-[13px] leading-relaxed">
              {renderPageBlocks(pageText)}

              {/* Fallback para assinaturas concluídas sem coordenadas manuais */}
              {isLastPage && unplacedSignedSigners.length > 0 && (
                <div className="mt-8 pt-5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-5 font-sans">
                  {unplacedSignedSigners.map((s) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 text-center space-y-1"
                    >
                      <div className="h-14 flex items-center justify-center">
                        <img
                          src={s.signature_image}
                          alt={`Assinatura de ${s.name}`}
                          className="max-h-12 max-w-[190px] object-contain"
                        />
                      </div>
                      <div className="border-t border-slate-400 pt-1">
                        <p className="text-xs font-bold uppercase text-slate-900">{s.name}</p>
                        <p className="text-[10px] text-slate-600">
                          {SIGNER_ROLE_LABELS[s.role] || 'Signatário'} •{' '}
                          {s.masked_cpf || maskCpfCnpj(s.cpf_confirmed || s.cpf_cnpj)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ASSINATURAS JÁ CONCLUÍDAS POSICIONADAS LIVREMENTE NESTA PÁGINA */}
            {placedSignersHere.map((s) => {
              const pos = s.signature_placement!;
              return (
                <div
                  key={s.id}
                  style={{
                    left: `${pos.xPct}%`,
                    top: `${pos.yPct}%`,
                    width: `${pos.widthPct}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                  className="absolute z-20 pointer-events-none flex flex-col items-center"
                >
                  <img
                    src={s.signature_image}
                    alt={`Assinatura de ${s.name}`}
                    className="w-full h-auto max-h-28 object-contain mix-blend-multiply"
                  />
                </div>
              );
            })}

            {/* ASSINATURA INTERATIVA DO SIGNATÁRIO ATUAL (ARRASTÁVEL) */}
            {showActiveSigHere && (
              <div
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const pageEl = e.currentTarget.parentElement as HTMLDivElement | null;
                  if (!pageEl) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  draggingRef.current = { pageNum, container: pageEl };
                  setIsDragging(true);
                }}
                style={{
                  left: `${placement.xPct}%`,
                  top: `${placement.yPct}%`,
                  width: `${placement.widthPct}%`,
                  transform: 'translate(-50%, -50%)',
                }}
                title="Arraste para posicionar exatamente sobre a linha de assinatura"
                className="no-print absolute z-30 cursor-grab active:cursor-grabbing touch-none group"
              >
                <div className="relative rounded-lg border-2 border-dashed border-[#b8975a] bg-[#b8975a]/5 p-1 shadow-md">
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[#111111] text-[#e2c690] inline-flex items-center gap-1 shadow">
                    <Move className="h-2.5 w-2.5" />
                    {activeSignerName ? activeSignerName.split(' ')[0] : 'Sua assinatura'} (arraste)
                  </span>
                  <img
                    src={activeSignatureImage}
                    alt="Sua assinatura posicionada"
                    className="w-full h-auto max-h-28 object-contain pointer-events-none mix-blend-multiply"
                  />
                </div>
              </div>
            )}

            {/* RUBRICAS NO CANTO INFERIOR ESQUERDO DAS DEMAIS PÁGINAS */}
            {(existingRubricsHere.length > 0 || showActiveRubricHere) && (
              <div className="relative z-20 px-8 sm:px-12 pb-2 flex items-end gap-4 pointer-events-none">
                {existingRubricsHere.map((s) => (
                  <div key={`rub-${s.id}`} className="flex flex-col items-center">
                    <img
                      src={s.rubric_image}
                      alt={`Rubrica de ${s.name}`}
                      className="h-11 max-w-[96px] object-contain mix-blend-multiply"
                    />
                    <span className="text-[8px] font-sans text-slate-400 uppercase tracking-wide">
                      Rubrica • {s.name.split(' ')[0]}
                    </span>
                  </div>
                ))}

                {showActiveRubricHere && activeRubricImage && (
                  <div className="flex flex-col items-center rounded-md border border-dashed border-[#b8975a]/70 bg-[#b8975a]/5 px-2 py-1">
                    <img
                      src={activeRubricImage}
                      alt="Prévia da sua rubrica"
                      className="h-11 max-w-[96px] object-contain mix-blend-multiply"
                    />
                    <span className="text-[8px] font-sans font-bold text-[#8c6b39] uppercase tracking-wide">
                      Sua rubrica (canto inf. esq.)
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Rodapé Oficial Timbrado */}
            <div className="relative z-10 w-full mt-2 pointer-events-none">
              <img
                src={office.footer_image_url || '/timbrado-footer.png'}
                alt={officeName}
                className="w-full h-auto block"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
