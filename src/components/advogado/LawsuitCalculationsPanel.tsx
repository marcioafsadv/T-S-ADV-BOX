'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Calculator,
  Printer,
  ExternalLink,
  Plus,
  X,
  Loader2,
  FolderOpen,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { normalizeClientName } from '@/lib/unifiedClientDirectory';
import {
  extractCalculationsFromFolder,
  setPendingCalculationToOpen,
  type SavedTrabalhistaCalculation,
} from '@/lib/trabalhista/calculationHistory';
import {
  calculateTrabalhistaLiquidation,
  formatCentsBRL,
} from '@/lib/trabalhista/calculatorEngine';
import { buildPjeCalcPrintableHtml } from '@/lib/trabalhista/pjeCalcReport';
import type { ClientFolder, ProcessoAtivo } from '@/lib/types';

interface LawsuitCalculationsPanelProps {
  lawsuit: ProcessoAtivo;
}

const FOLDERS_LOCAL_KEY = 'ts_advbox_client_folders_v1';

function printHtmlDocument(html: string) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
      }, 2000);
    }
  }, 350);
}

export default function LawsuitCalculationsPanel({
  lawsuit,
}: LawsuitCalculationsPanelProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [calculations, setCalculations] = useState<SavedTrabalhistaCalculation[]>([]);
  const [previewCalc, setPreviewCalc] = useState<{
    title: string;
    html: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadCalculations = async () => {
      try {
        let folders: ClientFolder[] = [];
        if (isSupabaseConfigured) {
          const { data } = await supabase
            .from('client_folders')
            .select('*')
            .order('updated_at', { ascending: false });
          if (Array.isArray(data)) {
            folders = data as ClientFolder[];
          }
        }
        if (folders.length === 0 && typeof window !== 'undefined') {
          try {
            const raw = localStorage.getItem(FOLDERS_LOCAL_KEY);
            if (raw) folders = JSON.parse(raw) as ClientFolder[];
          } catch {
            // ignora
          }
        }

        const procDigits = (lawsuit.process_number || '').replace(/\D/g, '');
        const candidateNames = [
          lawsuit.client_name,
          lawsuit.active_parties,
          lawsuit.passive_parties,
        ]
          .map((n) => normalizeClientName(n || ''))
          .filter((n) => n.length >= 4);

        const matchedMap = new Map<string, SavedTrabalhistaCalculation>();

        for (const folder of folders) {
          const folderCalcs = extractCalculationsFromFolder(folder);
          const folderNameNorm = normalizeClientName(folder.client_name || '');
          const folderMatchesClient = candidateNames.some(
            (cn) =>
              folderNameNorm &&
              (folderNameNorm === cn ||
                (folderNameNorm.length >= 6 &&
                  cn.length >= 6 &&
                  (folderNameNorm.includes(cn) || cn.includes(folderNameNorm))))
          );

          for (const calc of folderCalcs) {
            const calcProcDigits = (
              calc.dadosProcessuais?.numeroProcesso ||
              calc.title ||
              ''
            ).replace(/\D/g, '');
            const matchesProc =
              procDigits.length >= 15 &&
              calcProcDigits.length >= 15 &&
              calcProcDigits.includes(procDigits);
            const calcClientNorm = normalizeClientName(calc.clientName || '');
            const matchesCalcName = candidateNames.some(
              (cn) =>
                calcClientNorm &&
                (calcClientNorm === cn ||
                  (calcClientNorm.length >= 6 &&
                    cn.length >= 6 &&
                    (calcClientNorm.includes(cn) || cn.includes(calcClientNorm))))
            );

            if (matchesProc || folderMatchesClient || matchesCalcName) {
              matchedMap.set(calc.id, calc);
            }
          }
        }

        if (!cancelled) {
          const sorted = Array.from(matchedMap.values()).sort((a, b) =>
            (b.savedAt || '').localeCompare(a.savedAt || '')
          );
          setCalculations(sorted);
        }
      } catch (err) {
        console.warn('Erro ao carregar cálculos do processo:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadCalculations();
    return () => {
      cancelled = true;
    };
  }, [lawsuit.id, lawsuit.process_number, lawsuit.client_name, lawsuit.active_parties, lawsuit.passive_parties]);

  const handlePreview = (calc: SavedTrabalhistaCalculation) => {
    const res = calculateTrabalhistaLiquidation(calc.form);
    const html = buildPjeCalcPrintableHtml(calc.form, res, calc.auditLog);
    setPreviewCalc({ title: calc.title, html });
  };

  const handleReopen = (calc: SavedTrabalhistaCalculation) => {
    setPendingCalculationToOpen(calc);
    router.push('/dashboard/advogado/calculadora');
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
              <Calculator className="h-4 w-4" />
            </div>
            <div>
              <h5 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-2">
                <span>Cálculos Trabalhistas (PJe-Calc)</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  {calculations.length} salvo(s)
                </span>
              </h5>
              <p className="text-[11px] text-slate-400">
                Sincronizados automaticamente com a Pasta do Cliente
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/advogado/pastas"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:border-[#b8975a] border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>Pasta 360º</span>
            </Link>
            <Link
              href="/dashboard/advogado/calculadora"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-[11px] font-bold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Novo Cálculo CLT</span>
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="h-6 w-6 text-[#b8975a] animate-spin" />
            <span>Buscando cálculos vinculados na Pasta do Cliente...</span>
          </div>
        ) : calculations.length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 text-center space-y-2">
            <Calculator className="h-7 w-7 text-slate-300 dark:text-slate-700 mx-auto" />
            <p className="text-xs text-slate-500">
              Nenhum cálculo PJe-Calc salvo para este processo/cliente ainda.
            </p>
            <p className="text-[11px] text-slate-400">
              Ao salvar uma liquidação na <strong>Calculadora Trabalhista</strong>, a planilha aparece aqui e na Área do Cliente automaticamente.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {calculations.map((calc) => (
              <div
                key={calc.id}
                className="p-4 rounded-xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white break-words">
                      {calc.title}
                    </span>
                    {calc.savedAt && (
                      <span className="text-[10px] font-mono text-slate-400">
                        {new Date(calc.savedAt).toLocaleString('pt-BR')}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <span className="text-slate-600 dark:text-slate-300">
                      Bruto:{' '}
                      <strong className="text-slate-900 dark:text-white">
                        {formatCentsBRL(calc.summary.brutoReclamanteCents)}
                      </strong>
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Líquido:{' '}
                      <strong>{formatCentsBRL(calc.summary.liquidoReclamanteCents)}</strong>
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      Total Reclamado:{' '}
                      <strong>{formatCentsBRL(calc.summary.totalDevidoReclamadoCents)}</strong>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handlePreview(calc)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-extrabold shadow-xs cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Planilha PJe-Calc</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReopen(calc)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Reabrir</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal de Visualização & Impressão da Planilha PJe-Calc */}
      {previewCalc && (
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs z-[80] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl w-full max-w-6xl h-[90vh] border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate">
                <Printer className="h-4 w-4 text-[#b8975a] shrink-0" />
                <span className="truncate">{previewCalc.title}</span>
              </h3>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => printHtmlDocument(previewCalc.html)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold shadow-sm cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir / Salvar PDF (A4 Paisagem)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewCalc(null)}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-200 dark:bg-slate-950 p-3 overflow-hidden">
              <iframe
                title="Planilha PJe-Calc do processo"
                srcDoc={previewCalc.html}
                className="w-full h-full rounded-xl bg-white shadow-lg border border-slate-300"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
