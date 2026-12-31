'use client';

import { useState, useMemo, useRef } from 'react';
import {
  X,
  Upload,
  Landmark,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  FileSpreadsheet,
  RefreshCw,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import {
  parseBankStatementFile,
  reconcileBankTransactions,
  type ReconciledTransactionItem,
} from '@/lib/bankStatementParser';
import type { UnifiedClientRecord } from '@/lib/unifiedClientDirectory';
import type { FinancialEntry, FinancialEntryType } from '@/lib/types';

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

interface BankStatementImportModalProps {
  existingEntries: FinancialEntry[];
  unifiedClients: UnifiedClientRecord[];
  onClose: () => void;
  onConfirmReconciliation: (items: ReconciledTransactionItem[]) => Promise<{
    settledCount: number;
    createdCount: number;
  }>;
}

export default function BankStatementImportModal({
  existingEntries,
  unifiedClients,
  onClose,
  onConfirmReconciliation,
}: BankStatementImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [items, setItems] = useState<ReconciledTransactionItem[]>([]);
  const [parseError, setParseError] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [viewFilter, setViewFilter] = useState<'todos' | 'selecionados' | 'baixas' | 'duplicatas'>('todos');
  const [applying, setApplying] = useState(false);

  const processFileContent = (name: string, text: string) => {
    setParseError('');
    const parsed = parseBankStatementFile(name, text);
    if (parsed.length === 0) {
      setParseError(
        'Nenhuma movimentação válida foi encontrada neste arquivo. Certifique-se de exportar o extrato oficial em formato OFX ou CSV (Nubank PJ: Extrato → Exportar → OFX ou CSV).'
      );
      setItems([]);
      setFileName(name);
      return;
    }

    const reconciled = reconcileBankTransactions({
      transactions: parsed,
      existingEntries,
      unifiedClients,
    });
    setFileName(name);
    setItems(reconciled);
    setViewFilter('todos');
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    try {
      // Lê como UTF-8; se detectar caracteres corrompidos típicos de Latin-1 (OFX antigo), relê em ISO-8859-1
      let text = await file.text();
      if (text.includes('\uFFFD')) {
        const buffer = await file.arrayBuffer();
        text = new TextDecoder('iso-8859-1').decode(buffer);
      }
      processFileContent(file.name, text);
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Erro ao ler arquivo do extrato.');
    }
  };

  const summary = useMemo(() => {
    const selected = items.filter((i) => i.selected);
    const settles = selected.filter((i) => i.action === 'settle_existing');
    const newCredits = selected.filter((i) => i.action === 'create_new' && i.tx.amount > 0);
    const newDebits = selected.filter((i) => i.action === 'create_new' && i.tx.amount < 0);
    const duplicates = items.filter((i) => i.action === 'skip_duplicate');

    return {
      totalFound: items.length,
      selectedCount: selected.length,
      settleCount: settles.length,
      settleAmount: settles.reduce((s, i) => s + Math.abs(i.tx.amount), 0),
      newCreditCount: newCredits.length,
      newCreditAmount: newCredits.reduce((s, i) => s + i.tx.amount, 0),
      newDebitCount: newDebits.length,
      newDebitAmount: newDebits.reduce((s, i) => s + Math.abs(i.tx.amount), 0),
      duplicateCount: duplicates.length,
    };
  }, [items]);

  const visibleItems = useMemo(() => {
    return items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (viewFilter === 'selecionados') return item.selected;
        if (viewFilter === 'baixas') return item.action === 'settle_existing';
        if (viewFilter === 'duplicatas') return item.action === 'skip_duplicate';
        return true;
      });
  }, [items, viewFilter]);

  const updateItem = (idx: number, patch: Partial<ReconciledTransactionItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const handleConfirm = async () => {
    const selected = items.filter((i) => i.selected);
    if (selected.length === 0 || applying) return;
    setApplying(true);
    try {
      const res = await onConfirmReconciliation(selected);
      alert(
        `Conciliação bancária concluída com sucesso!\n\n` +
          `• ${res.settledCount} lançamento(s) em aberto baixado(s) automaticamente\n` +
          `• ${res.createdCount} novo(s) lançamento(s) importado(s) do extrato`
      );
      onClose();
    } catch (err: unknown) {
      alert('Erro ao aplicar conciliação: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/65 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white dark:bg-[#161616] rounded-2xl max-w-5xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[92vh]">
        {/* Cabeçalho */}
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30">
                <Landmark className="h-3 w-3" />
                Nubank PJ &amp; Bancos (OFX / CSV)
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">
                Passo 1 • Conciliação Gratuita
              </span>
            </div>
            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mt-1.5">
              Importar &amp; Conciliar Extrato Bancário
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Exporte o extrato no app ou web do <strong>Nubank PJ</strong> (<em>Extrato → Exportar → OFX ou CSV</em>) e arraste aqui. O sistema cruza automaticamente com parcelas em aberto e bloqueia duplicatas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Corpo */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Área de Upload */}
          {items.length === 0 ? (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragOver(false);
                  const dropped = e.dataTransfer.files?.[0] || null;
                  handleFileSelected(dropped);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-8 text-center transition-all cursor-pointer ${
                  isDragOver
                    ? 'border-[#b8975a] bg-[#b8975a]/10'
                    : 'border-slate-300 dark:border-slate-700 hover:border-[#b8975a] bg-slate-50/70 dark:bg-slate-900/40'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".ofx,.csv,text/csv,application/x-ofx"
                  className="hidden"
                  onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
                />
                <div className="mx-auto h-12 w-12 rounded-2xl bg-purple-500/15 text-purple-600 dark:text-purple-300 flex items-center justify-center mb-3">
                  <Upload className="h-6 w-6" />
                </div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  Arraste o extrato OFX ou CSV do Nubank PJ aqui, ou clique para selecionar
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Compatível com Nubank PJ, Banco Inter, Cora, Itaú, Bradesco, Santander, Banco do Brasil e Sicredi.
                </p>
                <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#b8975a] text-[#111111] text-xs font-bold shadow-sm">
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Escolher arquivo (.OFX ou .CSV)</span>
                </div>
              </div>

              {parseError && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}

              {/* Guia rápido Nubank PJ */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                  <span className="font-bold text-slate-900 dark:text-white block mb-1">
                    1. Baixa automática de parcelas
                  </span>
                  <span className="text-slate-500">
                    Quando um PIX recebido bate com uma mensalidade ou parcela em aberto (mesmo valor), damos baixa nela sem duplicar.
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                  <span className="font-bold text-slate-900 dark:text-white block mb-1">
                    2. Anti-duplicidade inteligente
                  </span>
                  <span className="text-slate-500">
                    Cada transação guarda o ID único do Nubank. Você pode reimportar o extrato do mês inteiro sem risco de duplicar nada.
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                  <span className="font-bold text-slate-900 dark:text-white block mb-1">
                    3. Vínculo com clientes &amp; processos
                  </span>
                  <span className="text-slate-500">
                    Cruza o nome do pagador com sua base de clientes, Pasta do Cliente e Processos Ativos automaticamente.
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Barra do arquivo carregado + KPIs da conciliação */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs">
                  <FileSpreadsheet className="h-4 w-4 text-[#b8975a]" />
                  <span className="font-bold text-slate-900 dark:text-white">{fileName}</span>
                  <span className="text-slate-500">• {summary.totalFound} movimentação(ões) lida(s)</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setItems([]);
                    setFileName('');
                    setParseError('');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Trocar arquivo</span>
                </button>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                    Baixas Automáticas
                  </span>
                  <span className="block text-lg font-bold text-emerald-700 dark:text-emerald-300">
                    {summary.settleCount} ({formatCurrency(summary.settleAmount)})
                  </span>
                  <span className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80">
                    parcelas em aberto conciliadas
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-[#b8975a]/10 border border-[#b8975a]/30">
                  <span className="text-[10px] font-bold uppercase text-[#8c6b39] dark:text-[#e2c690]">
                    Novas Receitas
                  </span>
                  <span className="block text-lg font-bold text-[#8c6b39] dark:text-[#e2c690]">
                    {summary.newCreditCount} ({formatCurrency(summary.newCreditAmount)})
                  </span>
                  <span className="text-[10px] text-slate-500">entradas a importar como recebidas</span>
                </div>

                <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] font-bold uppercase text-slate-500">
                    Novas Despesas
                  </span>
                  <span className="block text-lg font-bold text-slate-800 dark:text-slate-100">
                    {summary.newDebitCount} ({formatCurrency(summary.newDebitAmount)})
                  </span>
                  <span className="text-[10px] text-slate-500">saídas a importar como pagas</span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-bold uppercase text-slate-500">
                    Duplicatas Ignoradas
                  </span>
                  <span className="block text-lg font-bold text-slate-600 dark:text-slate-300">
                    {summary.duplicateCount}
                  </span>
                  <span className="text-[10px] text-slate-400">já constam no seu financeiro</span>
                </div>
              </div>

              {/* Filtros rápidos da revisão */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['todos', `Todos (${items.length})`],
                      ['selecionados', `Selecionados (${summary.selectedCount})`],
                      ['baixas', `Baixas automáticas (${items.filter((i) => i.action === 'settle_existing').length})`],
                      ['duplicatas', `Já lançados (${summary.duplicateCount})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setViewFilter(id)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                        viewFilter === id
                          ? 'bg-[#111111] text-[#e2c690] dark:bg-[#b8975a] dark:text-[#111111]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) =>
                        prev.map((it) =>
                          it.action === 'skip_duplicate' || it.tx.isInternalTransfer
                            ? it
                            : { ...it, selected: true }
                        )
                      )
                    }
                    className="font-semibold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                  >
                    Marcar todos novos/baixas
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.map((it) => ({ ...it, selected: false })))}
                    className="font-semibold text-slate-500 hover:underline cursor-pointer"
                  >
                    Desmarcar todos
                  </button>
                </div>
              </div>

              {/* Tabela de revisão editável */}
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900/80 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3 w-8">Inc.</th>
                      <th className="py-2.5 px-2">Data</th>
                      <th className="py-2.5 px-2">Ação / Status</th>
                      <th className="py-2.5 px-2">Cliente / Favorecido</th>
                      <th className="py-2.5 px-2">Descrição</th>
                      <th className="py-2.5 px-2">Tipo</th>
                      <th className="py-2.5 px-3 text-right">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleItems.map(({ item, idx }) => {
                      const isCredit = item.tx.amount > 0;
                      const isDup = item.action === 'skip_duplicate';
                      const isSettle = item.action === 'settle_existing';

                      return (
                        <tr
                          key={`${item.tx.fitId}-${idx}`}
                          className={`transition-colors ${
                            !item.selected
                              ? 'opacity-55 bg-slate-50/40 dark:bg-slate-900/20'
                              : isSettle
                                ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                                : 'bg-white dark:bg-transparent'
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                updateItem(idx, {
                                  selected: checked,
                                  action: checked && isDup ? 'create_new' : item.action,
                                });
                              }}
                              className="accent-[#b8975a] h-4 w-4 cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-2 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {item.tx.date.split('-').reverse().join('/')}
                          </td>
                          <td className="py-2.5 px-2 min-w-[165px]">
                            {isSettle ? (
                              <div className="space-y-1">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Baixa automática
                                </span>
                                <span className="block text-[10px] text-slate-500 leading-tight">
                                  {item.matchedEntryLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateItem(idx, { action: 'create_new', matchedEntryId: null })}
                                  className="text-[10px] text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                                >
                                  Criar como novo em vez de baixar
                                </button>
                              </div>
                            ) : isDup ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  Já lançado
                                </span>
                                <span className="block text-[10px] text-slate-400 leading-tight">
                                  {item.duplicateReason}
                                </span>
                              </div>
                            ) : item.tx.isInternalTransfer ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                Interna / RDB
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
                                <Sparkles className="h-3 w-3" />
                                Novo lançamento
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 min-w-[170px]">
                            <input
                              type="text"
                              value={item.clientName}
                              disabled={isSettle}
                              onChange={(e) => updateItem(idx, { clientName: e.target.value })}
                              className="w-full px-2 py-1 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a] disabled:opacity-65"
                            />
                            {item.processNumber && (
                              <span className="block text-[10px] font-mono text-slate-400 mt-0.5 truncate max-w-[180px]">
                                Proc: {item.processNumber}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 min-w-[190px]">
                            <input
                              type="text"
                              value={item.description}
                              disabled={isSettle}
                              onChange={(e) => updateItem(idx, { description: e.target.value })}
                              className="w-full px-2 py-1 text-xs rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a] disabled:opacity-65"
                            />
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <select
                              value={item.entryType}
                              disabled={isSettle}
                              onChange={(e) =>
                                updateItem(idx, { entryType: e.target.value as FinancialEntryType })
                              }
                              className="px-2 py-1 text-[11px] rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none disabled:opacity-65"
                            >
                              {isCredit ? (
                                <>
                                  <option value="parcela">Parcela</option>
                                  <option value="entrada">Entrada</option>
                                  <option value="exito">Êxito</option>
                                  <option value="alvara">Alvará (MLE)</option>
                                </>
                              ) : (
                                <>
                                  <option value="despesa">Despesa</option>
                                  <option value="adiantamento">Adiantamento Sócio</option>
                                </>
                              )}
                            </select>
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${
                              isCredit
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <span className="inline-flex items-center gap-0.5">
                              {isCredit ? (
                                <ArrowDownLeft className="h-3 w-3" />
                              ) : (
                                <ArrowUpRight className="h-3 w-3 text-red-500" />
                              )}
                              {isCredit
                                ? formatCurrency(item.tx.amount)
                                : `- ${formatCurrency(Math.abs(item.tx.amount))}`}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Rodapé */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/40 rounded-b-2xl">
          <span className="text-[11px] text-slate-500">
            {items.length > 0
              ? `${summary.selectedCount} item(ns) pronto(s) para conciliar no seu financeiro (Supabase).`
              : 'Seus arquivos são processados com segurança direto no seu navegador.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Cancelar
            </button>
            {items.length > 0 && (
              <button
                type="button"
                disabled={applying || summary.selectedCount === 0}
                onClick={handleConfirm}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {applying
                    ? 'Conciliando...'
                    : `Confirmar Conciliação (${summary.selectedCount})`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
