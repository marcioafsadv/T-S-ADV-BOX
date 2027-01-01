'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Check,
  CheckCircle2,
  FileCheck2,
  Handshake,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { toDateKey } from '@/lib/businessDays';
import {
  computeFileSha256,
  computeSettlementSplit,
  createEmptyDossier,
  serializeDossier,
  type DeadlineFulfillmentAudit,
} from '@/lib/deadlineDetails';
import { uploadDocumentSmart } from '@/lib/signedCloudUpload';
import { normalizeClientName } from '@/lib/unifiedClientDirectory';
import type { ClientFolder, FolderFileItem, ProcessoAtivo } from '@/lib/types';

interface LawsuitSettlementFormProps {
  lawsuit: ProcessoAtivo;
  lawyerName: string;
  lawyerEmail: string;
  onSaved: () => Promise<void> | void;
}

export default function LawsuitSettlementForm({
  lawsuit,
  lawyerName,
  lawyerEmail,
  onSaved,
}: LawsuitSettlementFormProps) {
  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const clientName = (lawsuit.client_name || lawsuit.active_parties || 'Cliente').trim();

  const [description, setDescription] = useState('Acordo Judicial — Quitação / Repasse ao Cliente');
  const [settlementDate, setSettlementDate] = useState(todayKey);
  const [grossAmount, setGrossAmount] = useState('');
  const [payerName, setPayerName] = useState(lawsuit.passive_parties || '');
  const [installmentLabel, setInstallmentLabel] = useState('Parcela Única');

  const [feeMode, setFeeMode] = useState<'valor_fixo' | 'percentual'>('valor_fixo');
  const [feePercent, setFeePercent] = useState('30');
  const [fixedFeeAmount, setFixedFeeAmount] = useState('');
  const [feeLabel, setFeeLabel] = useState('Tabela OAB/SP (Honorários Contratuais)');

  // Modo: já concluído (histórico/já repassado) vs pendente (acompanhar depósito futuro)
  const [alreadyCompleted, setAlreadyCompleted] = useState(true);
  const [depositFile, setDepositFile] = useState<File | null>(null);
  const [transferFile, setTransferFile] = useState<File | null>(null);
  const [mirrorToFolder, setMirrorToFolder] = useState(true);
  const [launchFinancial, setLaunchFinancial] = useState(false);
  const [notes, setNotes] = useState('');

  const [driveConnected, setDriveConnected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const checkDrive = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;
        const res = await fetch('/api/connectors/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          googleDrive?: { connected?: boolean; autoSyncClientFolders?: boolean };
        };
        if (!cancelled && json?.googleDrive) {
          setDriveConnected(
            Boolean(json.googleDrive.connected && json.googleDrive.autoSyncClientFolders)
          );
        }
      } catch {
        // segue sem travar
      }
    };
    void checkDrive();
    return () => {
      cancelled = true;
    };
  }, []);

  const split = useMemo(
    () =>
      computeSettlementSplit(grossAmount, Number(feePercent.replace(',', '.')) || 0, {
        feeMode,
        fixedFeeRaw: fixedFeeAmount,
        feeLabel,
      }),
    [grossAmount, feePercent, feeMode, fixedFeeAmount, feeLabel]
  );

  const mirrorReceiptsToClientFolder = async (
    items: Array<{
      file: File;
      standardName: string;
      docTag: string;
      url: string;
      driveFileId?: string;
      driveFolderUrl?: string;
      storageProvider: 'google_drive' | 'local';
    }>
  ) => {
    if (!isSupabaseConfigured || items.length === 0) return;

    const targetNorm = normalizeClientName(clientName);
    const { data: folders } = await supabase
      .from('client_folders')
      .select('*')
      .order('updated_at', { ascending: false });

    const matched = ((folders || []) as ClientFolder[]).find(
      (f) => normalizeClientName(f.client_name) === targetNorm
    );

    const nowIso = new Date().toISOString();
    const newFolderItems: FolderFileItem[] = items.map((it, idx) => ({
      id: `acordo-doc-${Date.now()}-${idx}`,
      originalName: it.file.name,
      standardName: it.standardName,
      sizeKb: Math.max(1, Math.round(it.file.size / 1024)),
      checklistItemId: null,
      uploadedAt: nowIso,
      kind: 'document',
      lawsuitId: lawsuit.id,
      lawsuitNumber: lawsuit.process_number,
      docTag: it.docTag,
      clientVisible: true,
      driveFileId: it.driveFileId,
      driveWebViewLink: it.url,
      driveFolderUrl: it.driveFolderUrl,
      storageProvider: it.storageProvider,
    }));

    if (matched) {
      const existingFiles = Array.isArray(matched.files) ? matched.files : [];
      await supabase
        .from('client_folders')
        .update({
          files: [...existingFiles, ...newFolderItems],
          updated_at: nowIso,
        })
        .eq('id', matched.id);
    } else {
      await supabase.from('client_folders').insert([
        {
          client_name: clientName,
          client_whatsapp: '',
          case_type: lawsuit.lawsuit_class || 'Cível / Família',
          checklist: [],
          files: newFolderItems,
          notes: '',
        },
      ]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (split.gross <= 0) {
      setFeedback({ ok: false, text: 'Informe o valor total recebido no acordo.' });
      return;
    }
    if (!settlementDate) {
      setFeedback({ ok: false, text: 'Informe a data do acordo / depósito.' });
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const subFolderName = `Processo ${lawsuit.process_number}`;

      let depositReceiptUrl = '';
      let depositReceiptName = '';
      let depositDriveFileId = '';
      let transferReceiptUrl = '';
      let transferReceiptName = '';
      let transferDriveFileId = '';
      let firstSha = '';
      let firstSizeKb = 0;

      const mirroredItems: Array<{
        file: File;
        standardName: string;
        docTag: string;
        url: string;
        driveFileId?: string;
        driveFolderUrl?: string;
        storageProvider: 'google_drive' | 'local';
      }> = [];

      if (alreadyCompleted && depositFile) {
        const ext = depositFile.name.match(/(\.[a-zA-Z0-9]{1,6})$/)?.[1] || '.pdf';
        const stdName = `Comprovante Deposito Acordo - ${lawsuit.process_number} (${split.grossFormatted.replace(/\s+/g, '')})${ext}`;
        const uploaded = await uploadDocumentSmart({
          file: depositFile,
          preferGoogleDrive: driveConnected,
          folderName: clientName,
          subFolderName,
          standardFileName: stdName,
          supabasePrefix: `acordos/${lawsuit.id}`,
          shareWithClient: true,
        });
        depositReceiptUrl = uploaded.driveWebViewLink;
        depositReceiptName = stdName;
        depositDriveFileId = uploaded.driveFileId || '';
        firstSha = await computeFileSha256(depositFile).catch(() => '');
        firstSizeKb = Math.max(1, Math.round(depositFile.size / 1024));

        mirroredItems.push({
          file: depositFile,
          standardName: stdName,
          docTag: 'Comprovante / Depósito Acordo',
          url: uploaded.driveWebViewLink,
          driveFileId: uploaded.driveFileId,
          driveFolderUrl: uploaded.driveFolderUrl,
          storageProvider: uploaded.storageProvider === 'google_drive' ? 'google_drive' : 'local',
        });
      }

      if (alreadyCompleted && transferFile) {
        const ext = transferFile.name.match(/(\.[a-zA-Z0-9]{1,6})$/)?.[1] || '.pdf';
        const stdName = `Comprovante Repasse Cliente - ${clientName} (${split.clientNetFormatted.replace(/\s+/g, '')})${ext}`;
        const uploaded = await uploadDocumentSmart({
          file: transferFile,
          preferGoogleDrive: driveConnected,
          folderName: clientName,
          subFolderName,
          standardFileName: stdName,
          supabasePrefix: `acordos/${lawsuit.id}`,
          shareWithClient: true,
        });
        transferReceiptUrl = uploaded.driveWebViewLink;
        transferReceiptName = stdName;
        transferDriveFileId = uploaded.driveFileId || '';
        if (!firstSha) {
          firstSha = await computeFileSha256(transferFile).catch(() => '');
          firstSizeKb = Math.max(1, Math.round(transferFile.size / 1024));
        }

        mirroredItems.push({
          file: transferFile,
          standardName: stdName,
          docTag: 'Comprovante / Repasse ao Cliente',
          url: uploaded.driveWebViewLink,
          driveFileId: uploaded.driveFileId,
          driveFolderUrl: uploaded.driveFolderUrl,
          storageProvider: uploaded.storageProvider === 'google_drive' ? 'google_drive' : 'local',
        });
      }

      // 1. Espelha os comprovantes na Pasta do Cliente / GED do Processo (visível na Área do Cliente!)
      if (mirrorToFolder && mirroredItems.length > 0) {
        await mirrorReceiptsToClientFolder(mirroredItems);
      }

      // 2. Monta o dossiê completo do Acordo / Repasse
      const dossier = createEmptyDossier('PRAZO');
      dossier.isSettlementPayment = true;
      dossier.settlementSide = 'reclamante'; // Cliente credor (recebimento no escritório + repasse ao cliente)
      dossier.settlementFeeMode = feeMode;
      dossier.settlementFeePercent = split.feePercent;
      dossier.settlementFixedFeeAmount = feeMode === 'valor_fixo' ? fixedFeeAmount.trim() : '';
      dossier.settlementFeeLabel = split.feeLabel;
      dossier.settlementAmount = split.grossFormatted;
      dossier.settlementBeneficiary = payerName.trim() || lawsuit.passive_parties || 'Parte Contrária';
      dossier.settlementInstallment = installmentLabel.trim() || 'Parcela Única';
      dossier.settlementPaymentInfo = 'Conta do Escritório — Torres & Silva Advogados';
      dossier.originNote = notes.trim();

      if (alreadyCompleted) {
        dossier.settlementDepositReceived = true;
        dossier.settlementDepositReceivedAt = `${settlementDate}T12:00:00.000Z`;
        dossier.settlementDepositReceiptUrl = depositReceiptUrl;
        dossier.settlementDepositReceiptName = depositReceiptName;
        dossier.settlementDepositDriveFileId = depositDriveFileId;

        dossier.settlementClientTransferred = true;
        dossier.settlementClientTransferredAt = `${settlementDate}T12:00:00.000Z`;
        dossier.settlementClientTransferReceiptUrl = transferReceiptUrl;
        dossier.settlementClientTransferReceiptName = transferReceiptName;
        dossier.settlementClientTransferDriveFileId = transferDriveFileId;
        dossier.settlementFeeLaunched = launchFinancial;

        const audit: DeadlineFulfillmentAudit = {
          protocolNumber: `ACORDO-${settlementDate}`,
          receiptUrl: transferReceiptUrl || depositReceiptUrl || '',
          receiptFileName: transferReceiptName || depositReceiptName || 'Comprovante de Acordo',
          receiptSizeKb: firstSizeKb,
          receiptSha256: firstSha,
          completedBy: lawyerName || 'Advogado',
          completedByEmail: lawyerEmail || '',
          completedAt: nowIso,
          completionNotes:
            notes.trim() ||
            `Acordo recebido (${split.grossFormatted}) | ${split.feeLabel}: ${split.officeFeeFormatted} | Repasse ao cliente: ${split.clientNetFormatted}.`,
          declaredWithoutReceipt: !depositReceiptUrl && !transferReceiptUrl,
          auditStatus: 'auditado_ok',
          auditedBy: lawyerName || 'Advogado',
          auditedByEmail: lawyerEmail || '',
          auditedAt: nowIso,
          auditNotes: 'Registrado com prestação de contas completa no processo.',
          history: [
            {
              id: `ev-${Date.now()}`,
              action: 'concluido',
              actor: lawyerName || 'Advogado',
              actorEmail: lawyerEmail || '',
              at: nowIso,
              detail: `Acordo ${split.grossFormatted} | Escritório: ${split.officeFeeFormatted} | Cliente: ${split.clientNetFormatted}`,
            },
          ],
        };
        dossier.fulfillment = audit;
      }

      const finalTitle = `${description.trim() || 'Acordo Judicial'} — ${split.grossFormatted} (Repasse ${split.clientNetFormatted})`;

      // 3. Salva em `prazos_fatais` (sincronizado com Prazos & Audiências e Área do Cliente)
      if (isSupabaseConfigured) {
        const { error: prazoErr } = await supabase.from('prazos_fatais').insert([
          {
            processo_numero: lawsuit.process_number,
            titulo: finalTitle,
            data_fatal: settlementDate,
            prioridade: alreadyCompleted ? 'MEDIA' : 'ALTA',
            status: alreadyCompleted ? 'CONCLUIDO' : 'PENDENTE',
            tipo: 'PRAZO',
            cliente_nome: clientName,
            protocolo_comprovante_url: transferReceiptUrl || depositReceiptUrl || null,
            observacoes: serializeDossier(dossier),
          },
        ]);
        if (prazoErr) throw prazoErr;

        // 4. Opcional: lança os honorários do escritório em `financial_entries`
        if (alreadyCompleted && launchFinancial && split.officeFee > 0) {
          await supabase.from('financial_entries').insert([
            {
              client_name: clientName,
              client_whatsapp: '',
              process_number: lawsuit.process_number,
              description: `Honorários de Acordo (${split.feeLabel}) — ${clientName}`,
              entry_type: 'exito',
              amount: split.officeFee,
              due_date: settlementDate,
              paid_at: settlementDate,
              status: 'pago',
              installment_label: installmentLabel.trim() || 'Acordo',
              notes: `Valor bruto recebido: ${split.grossFormatted} | Repasse cliente: ${split.clientNetFormatted} | ${notes.trim()}`,
            },
          ]);
        }
      }

      setGrossAmount('');
      setFixedFeeAmount('');
      setDepositFile(null);
      setTransferFile(null);
      setNotes('');
      await onSaved();

      setFeedback({
        ok: true,
        text: alreadyCompleted
          ? `Acordo e repasse (${split.grossFormatted} → Cliente ${split.clientNetFormatted} / Escritório ${split.officeFeeFormatted}) registrados com sucesso${
              mirroredItems.length > 0 ? ' e comprovantes liberados na Pasta & Área do Cliente!' : '!'
            }`
          : `Acordo de ${split.grossFormatted} agendado para acompanhamento em ${new Date(
              settlementDate + 'T12:00:00'
            ).toLocaleDateString('pt-BR')}!`,
      });
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao registrar acordo e repasse.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white dark:bg-[#161a24] p-5 rounded-2xl border border-[#b8975a]/40 shadow-xs space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="p-2 rounded-xl bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]">
            <Handshake className="h-4 w-4" />
          </span>
          <div>
            <h5 className="text-xs font-extrabold text-slate-800 dark:text-white uppercase tracking-wider">
              Registrar Acordo, Honorários &amp; Repasse ao Cliente
            </h5>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Funciona para Cível, Família (Tabela OAB / valor fixo) e Trabalhista (percentual %) com duplo comprovante.
            </p>
          </div>
        </div>
        <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          ✓ Visível na Pasta &amp; Área do Cliente
        </span>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
            feedback.ok
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Dados básicos do acordo */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-6">
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
            Descrição do Acordo *
          </label>
          <input
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex.: Acordo — Quitação de Alimentos em Atraso"
            className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
          />
        </div>

        <div className="md:col-span-3">
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
            Data do Acordo / Depósito *
          </label>
          <input
            type="date"
            required
            value={settlementDate}
            onChange={(e) => setSettlementDate(e.target.value)}
            className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
          />
        </div>

        <div className="md:col-span-3">
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
            Parcela / Referência
          </label>
          <input
            type="text"
            value={installmentLabel}
            onChange={(e) => setInstallmentLabel(e.target.value)}
            placeholder="Parcela Única ou 1/3"
            className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
          />
        </div>

        <div className="md:col-span-5">
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
            Valor Total Recebido da Parte Contrária (R$) *
          </label>
          <input
            type="text"
            required
            value={grossAmount}
            onChange={(e) => setGrossAmount(e.target.value)}
            placeholder="Ex.: 4.000,00"
            className="w-full px-3 py-2 rounded-xl text-sm font-bold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
          />
        </div>

        <div className="md:col-span-7">
          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
            Parte Pagadora (Origem do Depósito)
          </label>
          <input
            type="text"
            value={payerName}
            onChange={(e) => setPayerName(e.target.value)}
            placeholder="Ex.: Allan Laureano de Carvalho"
            className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
          />
        </div>
      </div>

      {/* Modalidade dos Honorários: Valor Fixo (Tabela OAB) vs Percentual (%) */}
      <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <Banknote className="h-3.5 w-3.5 text-[#b8975a]" />
            Cálculo dos Honorários do Escritório
          </span>

          <div className="inline-flex p-0.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setFeeMode('valor_fixo')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                feeMode === 'valor_fixo'
                  ? 'bg-[#0f172a] text-[#e2c690]'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Valor Fixo / Tabela OAB (R$)
            </button>
            <button
              type="button"
              onClick={() => setFeeMode('percentual')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                feeMode === 'percentual'
                  ? 'bg-[#0f172a] text-[#e2c690]'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Percentual (%)
            </button>
          </div>
        </div>

        {feeMode === 'valor_fixo' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Valor dos Honorários (R$) *
              </label>
              <input
                type="text"
                required
                value={fixedFeeAmount}
                onChange={(e) => setFixedFeeAmount(e.target.value)}
                placeholder="Ex.: 2.606,88"
                className="w-full px-3 py-2 rounded-xl text-sm font-bold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Base / Referência (visível na prestação de contas)
              </label>
              <input
                type="text"
                value={feeLabel}
                onChange={(e) => setFeeLabel(e.target.value)}
                placeholder="Ex.: Tabela OAB/SP — Item 6.10 (Execução de Alimentos)"
                className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Percentual de Êxito (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={feePercent}
                onChange={(e) => setFeePercent(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm font-bold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Descrição dos Honorários
              </label>
              <input
                type="text"
                value={feeLabel}
                onChange={(e) => setFeeLabel(e.target.value)}
                placeholder={`Honorários de Êxito (${feePercent}%)`}
                className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>
          </div>
        )}

        {/* Resumo em tempo real da divisão */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
          <div className="p-3 rounded-xl bg-white dark:bg-[#161a24] border border-slate-200/80 dark:border-slate-800">
            <span className="block text-[9px] font-extrabold uppercase tracking-wider text-slate-400">
              Valor Recebido (Bruto)
            </span>
            <span className="block text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
              {split.grossFormatted}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
            <span className="block text-[9px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              Repasse Líquido ao Cliente ({split.clientPercent}%)
            </span>
            <span className="block text-sm font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
              {split.clientNetFormatted}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-[#b8975a]/15 border border-[#b8975a]/35">
            <span className="block text-[9px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
              Honorários Escritório ({split.feePercent}%)
            </span>
            <span className="block text-sm font-extrabold text-[#8c6b39] dark:text-[#e2c690] mt-0.5 tabular-nums">
              {split.officeFeeFormatted}
            </span>
          </div>
        </div>
      </div>

      {/* Situação: Já concluído (anexar os 2 comprovantes agora) vs Pendente (acompanhar futuro) */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAlreadyCompleted(true)}
            className={`flex-1 min-w-[200px] p-3 rounded-xl border text-left transition-all cursor-pointer ${
              alreadyCompleted
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
            }`}
          >
            <span className="flex items-center gap-1.5 text-xs font-extrabold">
              <CheckCircle2 className="h-4 w-4" />
              Já recebido e repassado (Concluir agora)
            </span>
            <span className="block text-[10px] opacity-80 mt-0.5">
              Anexe já os comprovantes de recebimento e repasse para a pasta do cliente.
            </span>
          </button>

          <button
            type="button"
            onClick={() => setAlreadyCompleted(false)}
            className={`flex-1 min-w-[200px] p-3 rounded-xl border text-left transition-all cursor-pointer ${
              !alreadyCompleted
                ? 'bg-[#0f172a] border-[#b8975a]/50 text-[#e2c690]'
                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
            }`}
          >
            <span className="flex items-center gap-1.5 text-xs font-extrabold">
              <Handshake className="h-4 w-4" />
              Acompanhar vencimento futuro (Pendente)
            </span>
            <span className="block text-[10px] opacity-80 mt-0.5">
              Entra na agenda de Prazos &amp; Audiências para conferir o depósito no dia.
            </span>
          </button>
        </div>

        {alreadyCompleted && (
          <div className="space-y-3 p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Comprovante 1: Depósito da Parte Contrária */}
              <div className="p-3 rounded-xl bg-white dark:bg-[#161a24] border border-slate-200 dark:border-slate-800 space-y-2">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  1. Comprovante do Depósito / PIX Recebido ({split.grossFormatted})
                </span>
                <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-[#b8975a]/50 hover:bg-[#b8975a]/10 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors">
                  {depositFile ? (
                    <>
                      <FileCheck2 className="h-4 w-4 text-emerald-500 shrink-0" />
                      <span className="truncate">{depositFile.name}</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 text-[#b8975a] shrink-0" />
                      <span>Anexar comprovante recebido (PDF/JPG/PNG)</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="application/pdf,.pdf,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setDepositFile(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {/* Comprovante 2: Repasse ao Cliente */}
              <div className="p-3 rounded-xl bg-white dark:bg-[#161a24] border border-slate-200 dark:border-slate-800 space-y-2">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  2. Comprovante de Repasse ao Cliente ({split.clientNetFormatted})
                </span>
                <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-emerald-500/45 hover:bg-emerald-500/10 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors">
                  {transferFile ? (
                    <>
                      <FileCheck2 className="h-4 w-4 text-emerald-500 shrink-0" />
                      <span className="truncate">{transferFile.name}</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>Anexar comprovante de repasse (PDF/JPG/PNG)</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="application/pdf,.pdf,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setTransferFile(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={mirrorToFolder}
                  onChange={(e) => setMirrorToFolder(e.target.checked)}
                  className="h-4 w-4 accent-[#b8975a] cursor-pointer"
                />
                <span>Espelhar comprovantes no GED do Processo e liberar na Área do Cliente</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={launchFinancial}
                  onChange={(e) => setLaunchFinancial(e.target.checked)}
                  className="h-4 w-4 accent-emerald-600 cursor-pointer"
                />
                <span>
                  Lançar honorários ({split.officeFeeFormatted}) como Pago no Controle Financeiro
                </span>
              </label>
            </div>
          </div>
        )}
      </div>

      <div>
        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
          Observações da Prestação de Contas (opcional)
        </label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Ex.: Acordo celebrado para quitação de alimentos em atraso, honorários conforme Tabela OAB/SP..."
          className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
        />
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-200/80 dark:border-slate-800">
        <button
          type="submit"
          disabled={saving || split.gross <= 0}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0f172a] hover:bg-slate-800 dark:bg-[#b8975a] dark:hover:bg-[#e2c690] text-[#e2c690] dark:text-[#111111] text-xs font-extrabold shadow-sm transition-all cursor-pointer disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          <span>
            {saving
              ? 'Salvando e enviando comprovantes...'
              : alreadyCompleted
                ? 'Registrar Acordo & Comprovantes'
                : 'Agendar Acompanhamento de Acordo'}
          </span>
        </button>
      </div>
    </form>
  );
}
