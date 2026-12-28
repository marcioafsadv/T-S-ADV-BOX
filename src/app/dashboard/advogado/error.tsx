'use client';

import { useEffect } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';

export default function AdvogadoDashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    const msg = String(error?.message || '');
    const isChunkMismatch =
      /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
        msg
      );

    if (isChunkMismatch) {
      try {
        const key = 'ts_route_error_reload_ts';
        const last = Number(sessionStorage.getItem(key) || '0');
        if (Date.now() - last > 15_000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    }
  }, [error]);

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-lg text-center space-y-4">
        <div className="h-12 w-12 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-serif font-bold text-slate-900 dark:text-white">
            Atualização detectada no painel
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            O sistema recebeu uma nova atualização ou encontrou uma instabilidade temporária ao abrir esta aba. Recarregue a página para continuar normalmente.
          </p>
        </div>
        {error?.message && (
          <p className="text-[11px] font-mono text-slate-500 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 break-words">
            {error.message}
          </p>
        )}
        <div className="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
          >
            Tentar novamente
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Recarregar Painel</span>
          </button>
        </div>
      </div>
    </div>
  );
}
