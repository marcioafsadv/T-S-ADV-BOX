'use client';

import { useEffect, useState } from 'react';
import {
  X,
  Receipt,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Download,
  ExternalLink,
  Copy,
  Check,
  ShieldCheck,
  Search,
  MessageCircle,
  CloudUpload,
  Mail,
  RotateCcw,
  Upload,
  FileText,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { formatWhatsAppUrl } from '@/lib/businessDays';
import type { FinancialEntry } from '@/lib/types';
import type { UnifiedClientRecord } from '@/lib/unifiedClientDirectory';
import {
  formatCpfCnpjDisplay,
  onlyDigits,
  parseFreeformAddress,
  type IssuedNfseRecord,
  type NfseEnvironment,
} from '@/lib/nfse/types';
import { openDanfsePrintWindow } from '@/lib/nfse/danfseReport';

interface NfseEmitModalProps {
  entry: FinancialEntry;
  existingNfse: IssuedNfseRecord | null;
  matchedClient: UnifiedClientRecord | null;
  onClose: () => void;
  onIssued: (nfse: IssuedNfseRecord) => Promise<void> | void;
  onClearTestNfse?: () => Promise<void> | void;
}

interface NfseConnectorSummary {
  certUploaded: boolean;
  environment: NfseEnvironment;
  prestadorCnpj: string;
  prestadorRazaoSocial: string;
  cTribNac: string;
  cTribMun: string;
  cNbs: string;
  pTotTribSN: number;
  dpsSerie: string;
  nextDpsNumber: number;
  driveConnected: boolean;
  smtpConfigured: boolean;
}

function formatMonthYearCompetence(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  return `${m[2]}/${m[1]}`;
}

export default function NfseEmitModal({
  entry,
  existingNfse,
  matchedClient,
  onClose,
  onIssued,
  onClearTestNfse,
}: NfseEmitModalProps) {
  const [connectorInfo, setConnectorInfo] = useState<NfseConnectorSummary | null>(null);
  const [loadingCfg, setLoadingCfg] = useState(true);

  const parsedAddr = parseFreeformAddress(matchedClient?.address);
  const defaultCompetence = (entry.paid_at || entry.due_date || new Date().toISOString().slice(0, 10)).slice(
    0,
    10
  );
  const defaultCompLabel = formatMonthYearCompetence(defaultCompetence);
  const defaultDescription = entry.process_number
    ? `Honorários advocatícios referentes à prestação de serviços jurídicos — Processo nº ${entry.process_number}${defaultCompLabel ? ` (competência ${defaultCompLabel})` : ''}.`
    : `Honorários advocatícios referentes à prestação de serviços jurídicos${defaultCompLabel ? ` competência ${defaultCompLabel}` : ''}.`;

  // Dados do formulário
  const [tomadorName, setTomadorName] = useState(
    matchedClient?.fullName || entry.client_name || ''
  );
  const [tomadorCpfCnpj, setTomadorCpfCnpj] = useState(matchedClient?.cpfCnpj || '');
  const [tomadorEmail, setTomadorEmail] = useState(matchedClient?.email || '');
  const [tomadorPhone, setTomadorPhone] = useState(
    matchedClient?.phone || entry.client_whatsapp || ''
  );
  const [tomadorCep, setTomadorCep] = useState(parsedAddr.cep);
  const [tomadorStreet, setTomadorStreet] = useState(parsedAddr.street);
  const [tomadorNumber, setTomadorNumber] = useState(parsedAddr.number);
  const [tomadorNeighborhood, setTomadorNeighborhood] = useState(parsedAddr.neighborhood);
  const [tomadorCityName, setTomadorCityName] = useState(parsedAddr.cityName);
  const [tomadorUf, setTomadorUf] = useState(parsedAddr.uf);
  const [tomadorCityIbge, setTomadorCityIbge] = useState('');
  const [lookingUpCep, setLookingUpCep] = useState(false);

  const [competenceDate, setCompetenceDate] = useState(defaultCompetence);
  const [serviceAmount, setServiceAmount] = useState(String(entry.amount || ''));
  const [description, setDescription] = useState(defaultDescription);
  const [saveToDrive, setSaveToDrive] = useState(true);
  const [sendEmailToClient, setSendEmailToClient] = useState(Boolean(matchedClient?.email));

  // Modo do modal: emitir nova via Gov.br OU anexar NF já emitida fora do sistema
  const [modalMode, setModalMode] = useState<'emit' | 'upload_existing'>('emit');
  const [existingFile, setExistingFile] = useState<File | null>(null);
  const [existingNumero, setExistingNumero] = useState('');
  const [existingChave, setExistingChave] = useState('');
  const [archivingExisting, setArchivingExisting] = useState(false);

  // Emissão e resultado
  const [emitting, setEmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [issuedNfse, setIssuedNfse] = useState<IssuedNfseRecord | null>(existingNfse);
  const [issuedXml, setIssuedXml] = useState<string | null>(null);
  const [issuedPdfB64, setIssuedPdfB64] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadConnectorStatus = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token || cancelled) return;
        const res = await fetch('/api/connectors/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as {
          googleDrive?: { connected?: boolean };
          emailSmtp?: { configured?: boolean };
          nfseNacional?: {
            certUploaded?: boolean;
            environment?: NfseEnvironment;
            prestadorCnpj?: string;
            prestadorRazaoSocial?: string;
            cTribNac?: string;
            cTribMun?: string;
            cNbs?: string;
            pTotTribSN?: number;
            dpsSerie?: string;
            nextDpsNumber?: number;
          };
        };
        if (cancelled) return;
        const n = json.nfseNacional;
        setConnectorInfo({
          certUploaded: Boolean(n?.certUploaded),
          environment: n?.environment || 'homologacao',
          prestadorCnpj: n?.prestadorCnpj || '55698582000113',
          prestadorRazaoSocial: n?.prestadorRazaoSocial || 'Torres & Silva Advogados Associados',
          cTribNac: n?.cTribNac || '171401',
          cTribMun: n?.cTribMun || '001',
          cNbs: n?.cNbs || '113019000',
          pTotTribSN: Number(n?.pTotTribSN ?? 4.5),
          dpsSerie: n?.dpsSerie || '00001',
          nextDpsNumber: Number(n?.nextDpsNumber || 1),
          driveConnected: Boolean(json.googleDrive?.connected),
          smtpConfigured: Boolean(json.emailSmtp?.configured),
        });
      } catch {
        // ignora
      } finally {
        if (!cancelled) setLoadingCfg(false);
      }
    };
    void loadConnectorStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-consulta ViaCEP quando o cliente já tem CEP cadastrado mas ainda sem código IBGE
  useEffect(() => {
    const clean = onlyDigits(parsedAddr.cep);
    if (clean.length !== 8 || existingNfse) return;
    let cancelled = false;
    fetch(`https://viacep.com.br/ws/${clean}/json/`)
      .then((r) => r.json())
      .then((data: { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string; ibge?: string }) => {
        if (cancelled || data.erro) return;
        if (data.logradouro) setTomadorStreet((prev) => prev || data.logradouro || '');
        if (data.bairro) setTomadorNeighborhood(data.bairro);
        if (data.localidade) setTomadorCityName(data.localidade);
        if (data.uf) setTomadorUf(data.uf);
        if (data.ibge) setTomadorCityIbge(data.ibge);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLookupCep = async () => {
    const clean = onlyDigits(tomadorCep);
    if (clean.length !== 8) {
      setErrorMsg('Informe um CEP com 8 dígitos para buscar o endereço e o código IBGE.');
      return;
    }
    setLookingUpCep(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`);
      const data = (await res.json()) as {
        erro?: boolean;
        logradouro?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
        ibge?: string;
      };
      if (data.erro) {
        setErrorMsg('CEP não encontrado no ViaCEP.');
        return;
      }
      if (data.logradouro) setTomadorStreet(data.logradouro);
      if (data.bairro) setTomadorNeighborhood(data.bairro);
      if (data.localidade) setTomadorCityName(data.localidade);
      if (data.uf) setTomadorUf(data.uf);
      if (data.ibge) setTomadorCityIbge(data.ibge);
    } catch {
      setErrorMsg('Não foi possível consultar o CEP agora.');
    } finally {
      setLookingUpCep(false);
    }
  };

  const handleEmit = async () => {
    setErrorMsg(null);
    setErrorDetail(null);
    setWarnings([]);

    const docDigits = onlyDigits(tomadorCpfCnpj);
    if (docDigits.length !== 11 && docDigits.length !== 14) {
      setErrorMsg('Informe o CPF (11 dígitos) ou CNPJ (14 dígitos) do cliente tomador.');
      return;
    }
    const amt = Number(String(serviceAmount).replace(',', '.'));
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Informe um valor válido maior que R$ 0,00.');
      return;
    }
    if (!description.trim() || description.trim().length < 5) {
      setErrorMsg('Informe a descrição do serviço prestado.');
      return;
    }

    setEmitting(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        throw new Error('Sessão expirada. Faça login novamente.');
      }

      const res = await fetch('/api/nfse/emit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          entryId: entry.id,
          clientFolderId: matchedClient?.folderId || undefined,
          lawsuitNumber: entry.process_number || undefined,
          competenceDate,
          serviceAmount: amt,
          description: description.trim(),
          tomador: {
            name: tomadorName.trim(),
            cpfCnpj: docDigits,
            email: tomadorEmail.trim() || undefined,
            phone: tomadorPhone.trim() || undefined,
            cep: onlyDigits(tomadorCep) || undefined,
            street: tomadorStreet.trim() || undefined,
            number: tomadorNumber.trim() || undefined,
            neighborhood: tomadorNeighborhood.trim() || undefined,
            cityIbge: onlyDigits(tomadorCityIbge) || undefined,
            cityName: tomadorCityName.trim() || undefined,
            uf: tomadorUf.trim().toUpperCase() || undefined,
          },
          saveToDrive: saveToDrive && Boolean(connectorInfo?.driveConnected),
          sendEmailToClient:
            sendEmailToClient &&
            Boolean(connectorInfo?.smtpConfigured) &&
            tomadorEmail.includes('@'),
        }),
      });

      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        sefinRaw?: string;
        nfse?: IssuedNfseRecord;
        xmlContent?: string;
        danfsePdfBase64?: string | null;
        driveWarning?: string | null;
        emailWarning?: string | null;
      };

      if (!res.ok || !json.success || !json.nfse) {
        if (json.sefinRaw) setErrorDetail(json.sefinRaw);
        throw new Error(json.error || 'Falha ao emitir NFS-e na Sefin Nacional (Gov.br).');
      }

      const warnList = [json.driveWarning, json.emailWarning].filter(
        (w): w is string => Boolean(w)
      );
      setWarnings(warnList);
      setIssuedNfse(json.nfse);
      setIssuedXml(json.xmlContent || null);
      setIssuedPdfB64(json.danfsePdfBase64 || null);
      await onIssued(json.nfse);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao emitir NFS-e.');
    } finally {
      setEmitting(false);
    }
  };

  const handleArchiveExistingNf = async () => {
    setErrorMsg(null);
    setErrorDetail(null);
    setWarnings([]);

    if (!existingFile) {
      setErrorMsg('Selecione o arquivo PDF ou XML da Nota Fiscal já emitida.');
      return;
    }

    setArchivingExisting(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sessão expirada. Faça login novamente.');

      const fd = new FormData();
      fd.append('file', existingFile);
      if (existingNumero.trim()) fd.append('numeroNfse', existingNumero.trim());
      if (existingChave.trim()) fd.append('chaveAcesso', existingChave.trim());
      fd.append('competenceDate', competenceDate);
      fd.append('serviceAmount', String(serviceAmount || entry.amount || 0));
      fd.append('tomadorName', tomadorName.trim() || entry.client_name);
      fd.append('tomadorCpfCnpj', onlyDigits(tomadorCpfCnpj));
      fd.append('tomadorEmail', tomadorEmail.trim());
      fd.append('tomadorPhone', tomadorPhone.trim());
      fd.append('description', description.trim());
      if (matchedClient?.folderId) fd.append('clientFolderId', matchedClient.folderId);
      if (entry.process_number) fd.append('lawsuitNumber', entry.process_number);

      const res = await fetch('/api/nfse/archive-existing', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });

      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        nfse?: IssuedNfseRecord;
        driveWarning?: string | null;
      };

      if (!res.ok || !json.success || !json.nfse) {
        throw new Error(json.error || 'Falha ao arquivar Nota Fiscal já emitida.');
      }

      if (json.driveWarning) setWarnings([json.driveWarning]);
      setIssuedNfse(json.nfse);
      await onIssued(json.nfse);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao arquivar Nota Fiscal.');
    } finally {
      setArchivingExisting(false);
    }
  };

  const handleDownloadXml = () => {
    if (!issuedXml || !issuedNfse) return;
    const blob = new Blob([issuedXml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NFSe_${issuedNfse.numeroNfse}_${issuedNfse.competenceDate}.xml`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadOfficialPdf = () => {
    if (!issuedPdfB64 || !issuedNfse) return;
    const bytes = Uint8Array.from(atob(issuedPdfB64), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DANFSe_${issuedNfse.numeroNfse}_${issuedNfse.competenceDate}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const portalConsultaUrl = issuedNfse
    ? issuedNfse.environment === 'homologacao'
      ? `https://www.producaorestrita.nfse.gov.br/ConsultaPublica/?tpc=2&chave=${encodeURIComponent(issuedNfse.chaveAcesso)}`
      : `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${encodeURIComponent(issuedNfse.chaveAcesso)}`
    : '';

  const whatsappShareUrl =
    issuedNfse && (entry.client_whatsapp || tomadorPhone)
      ? formatWhatsAppUrl(
          entry.client_whatsapp || tomadorPhone,
          `Olá ${issuedNfse.tomadorName}, segue a Nota Fiscal de Serviços Eletrônica (NFS-e nº ${issuedNfse.numeroNfse}) referente aos honorários no valor de ${issuedNfse.amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.\n\nChave de Acesso: ${issuedNfse.chaveAcesso}\nConsulta oficial Gov.br: ${portalConsultaUrl}${issuedNfse.drivePdfUrl ? `\nDANFSe: ${issuedNfse.drivePdfUrl}` : ''}`
        )
      : '';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-auto">
        {/* Cabeçalho */}
        <div className="px-5 py-4 bg-[#0f172a] text-white border-b border-[#b8975a]/35 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Receipt className="h-5 w-5 text-[#e2c690] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-base font-serif font-semibold truncate">
                {issuedNfse
                  ? `NFS-e nº ${issuedNfse.numeroNfse} Emitida`
                  : 'Emitir NFS-e Nacional (Gov.br)'}
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                {entry.client_name} · {entry.amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {issuedNfse ? (
            /* VISÃO DE NFS-e JÁ EMITIDA */
            <div className="space-y-4">
              <div
                className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs ${
                  issuedNfse.environment === 'homologacao'
                    ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-bold">
                    {issuedNfse.environment === 'homologacao'
                      ? 'NFS-e autorizada em ambiente de HOMOLOGAÇÃO (Testes — sem validade fiscal)'
                      : 'NFS-e autorizada em PRODUÇÃO pela Sefin Nacional (Gov.br)!'}
                  </p>
                  <p className="text-[11px] opacity-90">
                    DPS nº {issuedNfse.numeroDps} (Série {issuedNfse.serieDps}) · Emitida em{' '}
                    {new Date(issuedNfse.issuedAt).toLocaleString('pt-BR')}
                  </p>
                </div>
              </div>

              {warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  {warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}

              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Chave de Acesso NFS-e
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(issuedNfse.chaveAcesso).catch(() => {});
                      setCopiedKey(true);
                      setTimeout(() => setCopiedKey(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-[#b8975a] cursor-pointer"
                  >
                    {copiedKey ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedKey ? 'Copiada' : 'Copiar chave'}</span>
                  </button>
                </div>
                <p className="font-mono text-[11px] font-bold text-slate-900 dark:text-white break-all bg-white dark:bg-slate-950 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800">
                  {issuedNfse.chaveAcesso}
                </p>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <span className="block text-[10px] uppercase text-slate-400 font-bold">Tomador</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {issuedNfse.tomadorName}
                    </span>
                    <span className="block font-mono text-[11px] text-slate-500">
                      {formatCpfCnpjDisplay(issuedNfse.tomadorCpfCnpj)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase text-slate-400 font-bold">Valor Líquido</span>
                    <span className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                      {issuedNfse.amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                    </span>
                  </div>
                </div>

                {issuedNfse.emailedTo && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                    E-mail enviado automaticamente para {issuedNfse.emailedTo}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openDanfsePrintWindow(issuedNfse)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] text-xs font-bold cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir / PDF DANFSe v2.0</span>
                </button>

                {issuedPdfB64 && (
                  <button
                    type="button"
                    onClick={handleDownloadOfficialPdf}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>PDF Oficial Gov.br</span>
                  </button>
                )}

                {issuedXml && (
                  <button
                    type="button"
                    onClick={handleDownloadXml}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Baixar XML</span>
                  </button>
                )}

                <a
                  href={portalConsultaUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Portal Gov.br</span>
                </a>

                {issuedNfse.driveFolderUrl && (
                  <a
                    href={issuedNfse.driveFolderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 text-xs font-bold"
                  >
                    <CloudUpload className="h-3.5 w-3.5" />
                    <span>Pasta no Drive</span>
                  </a>
                )}

                {whatsappShareUrl && (
                  <a
                    href={whatsappShareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white border border-emerald-500/30 text-xs font-bold transition-colors"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>WhatsApp</span>
                  </a>
                )}

                {issuedNfse.environment === 'homologacao' && onClearTestNfse && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearTestNfse();
                      setIssuedNfse(null);
                      setIssuedXml(null);
                      setIssuedPdfB64(null);
                      setWarnings([]);
                      setErrorMsg(null);
                      setErrorDetail(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-600 text-amber-800 dark:text-amber-200 hover:text-white border border-amber-500/40 text-xs font-bold cursor-pointer transition-colors"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Limpar Teste / Emitir NF Oficial</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* FORMULÁRIO DE EMISSÃO OU ANEXO DE NF JÁ EMITIDA */
            <div className="space-y-4">
              {/* Seletor de Modo */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setModalMode('emit');
                    setErrorMsg(null);
                    setErrorDetail(null);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    modalMode === 'emit'
                      ? 'bg-[#0f172a] text-[#e2c690] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Receipt className="h-3.5 w-3.5" />
                  <span>Emitir agora (Gov.br)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalMode('upload_existing');
                    setErrorMsg(null);
                    setErrorDetail(null);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    modalMode === 'upload_existing'
                      ? 'bg-[#0f172a] text-[#e2c690] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Anexar NF já emitida (PDF/XML)</span>
                </button>
              </div>

              {modalMode === 'upload_existing' ? (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-100">
                      Arquivo da NFS-e já emitida (PDF da DANFSe ou XML) *
                    </label>
                    <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#b8975a] bg-white dark:bg-[#14171f] cursor-pointer transition-colors">
                      {existingFile ? (
                        <>
                          <FileText className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-xs font-bold text-slate-900 dark:text-white text-center break-all">
                            {existingFile.name}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {Math.max(1, Math.round(existingFile.size / 1024))} KB · Clique para trocar
                          </span>
                        </>
                      ) : (
                        <>
                          <Upload className="h-6 w-6 text-[#b8975a]" />
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Clique para selecionar o PDF ou XML da Nota Fiscal
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Número e Chave de Acesso são lidos automaticamente (ou preencha abaixo)
                          </span>
                        </>
                      )}
                      <input
                        type="file"
                        accept=".pdf,.xml,application/pdf,application/xml,text/xml"
                        className="hidden"
                        onChange={(e) => setExistingFile(e.target.files?.[0] || null)}
                      />
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Nº da NFS-e (opcional — lê automático)
                        </label>
                        <input
                          type="text"
                          value={existingNumero}
                          onChange={(e) => setExistingNumero(e.target.value)}
                          placeholder="Ex.: 1"
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Data de Competência
                        </label>
                        <input
                          type="date"
                          value={competenceDate}
                          onChange={(e) => setCompetenceDate(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Chave de Acesso (opcional — lê automático do PDF/XML)
                        </label>
                        <input
                          type="text"
                          value={existingChave}
                          onChange={(e) => setExistingChave(e.target.value)}
                          placeholder="Deixe vazio para extração automática"
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={archivingExisting || !existingFile}
                      onClick={() => void handleArchiveExistingNf()}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
                    >
                      {archivingExisting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CloudUpload className="h-4 w-4" />
                      )}
                      <span>
                        {archivingExisting
                          ? 'Lendo e arquivando na Pasta...'
                          : 'Arquivar NF na Pasta do Cliente'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
              {loadingCfg ? (
                <div className="py-4 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#b8975a]" />
                  <span>Verificando conector NFS-e Nacional (Gov.br)...</span>
                </div>
              ) : !connectorInfo?.certUploaded ? (
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                  <div className="font-bold flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                    <span>Certificado e-CNPJ A1 ainda não configurado</span>
                  </div>
                  <p>
                    Para emitir NFS-e direto pelo Gov.br sem mensalidade, suba o arquivo{' '}
                    <strong>.pfx</strong> do e-CNPJ A1 da Torres &amp; Silva em{' '}
                    <strong>Configurações → Conectores → NFS-e Nacional (Gov.br)</strong>.
                  </p>
                  <a
                    href="/dashboard/advogado/configuracoes"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f172a] text-[#e2c690] font-bold text-xs"
                  >
                    <span>Ir para Configurações → Conectores</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              ) : (
                <div
                  className={`px-3.5 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    connectorInfo.environment === 'producao'
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : 'bg-amber-50/80 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    {connectorInfo.environment === 'producao'
                      ? 'PRODUÇÃO — Validade Fiscal Real (Gov.br)'
                      : 'HOMOLOGAÇÃO — Ambiente de Testes (sem validade fiscal)'}
                  </span>
                  <span className="text-[11px] font-mono">
                    Série {connectorInfo.dpsSerie} · DPS #{connectorInfo.nextDpsNumber}
                  </span>
                </div>
              )}

              {/* Dados do Tomador */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Tomador do Serviço (Cliente)
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Nome / Razão Social *
                    </label>
                    <input
                      type="text"
                      value={tomadorName}
                      onChange={(e) => setTomadorName(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      CPF ou CNPJ *
                    </label>
                    <input
                      type="text"
                      value={tomadorCpfCnpj}
                      onChange={(e) => setTomadorCpfCnpj(e.target.value)}
                      placeholder="00.000.000/0001-00 ou 000.000.000-00"
                      className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      E-mail do Cliente
                    </label>
                    <input
                      type="email"
                      value={tomadorEmail}
                      onChange={(e) => setTomadorEmail(e.target.value)}
                      placeholder="cliente@email.com"
                      className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      CEP (opcional — preenche endereço e IBGE)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={tomadorCep}
                        onChange={(e) => setTomadorCep(e.target.value)}
                        placeholder="08500-405"
                        className="flex-1 px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                      />
                      <button
                        type="button"
                        disabled={lookingUpCep}
                        onClick={() => void handleLookupCep()}
                        className="px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold hover:border-[#b8975a] cursor-pointer"
                        title="Buscar endereço e código IBGE pelo CEP"
                      >
                        {lookingUpCep ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Search className="h-3.5 w-3.5 text-[#b8975a]" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Telefone / WhatsApp
                    </label>
                    <input
                      type="text"
                      value={tomadorPhone}
                      onChange={(e) => setTomadorPhone(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                    />
                  </div>

                  {(tomadorStreet || tomadorCityIbge) && (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Logradouro
                        </label>
                        <input
                          type="text"
                          value={tomadorStreet}
                          onChange={(e) => setTomadorStreet(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            Nº
                          </label>
                          <input
                            type="text"
                            value={tomadorNumber}
                            onChange={(e) => setTomadorNumber(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            Bairro
                          </label>
                          <input
                            type="text"
                            value={tomadorNeighborhood}
                            onChange={(e) => setTomadorNeighborhood(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Cidade / UF
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={tomadorCityName}
                            onChange={(e) => setTomadorCityName(e.target.value)}
                            className="flex-1 px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                          />
                          <input
                            type="text"
                            maxLength={2}
                            value={tomadorUf}
                            onChange={(e) => setTomadorUf(e.target.value.toUpperCase())}
                            className="w-14 px-2 py-2 text-xs font-mono text-center rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Cód. IBGE Município
                        </label>
                        <input
                          type="text"
                          value={tomadorCityIbge}
                          onChange={(e) => setTomadorCityIbge(e.target.value)}
                          placeholder="3523909"
                          className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Dados do Serviço */}
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Serviço &amp; Valor
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Valor do Serviço (R$) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={serviceAmount}
                      onChange={(e) => setServiceAmount(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono font-bold rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Data de Competência *
                    </label>
                    <input
                      type="date"
                      value={competenceDate}
                      onChange={(e) => setCompetenceDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Descrição do Serviço na NFS-e *
                    </label>
                    <textarea
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-[#b8975a] resize-none"
                    />
                  </div>
                </div>

                {/* Automações pós-emissão */}
                <div className="flex flex-wrap gap-4 pt-1 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveToDrive}
                      disabled={!connectorInfo?.driveConnected}
                      onChange={(e) => setSaveToDrive(e.target.checked)}
                      className="accent-emerald-600"
                    />
                    <CloudUpload className="h-3.5 w-3.5 text-emerald-600" />
                    <span className={!connectorInfo?.driveConnected ? 'text-slate-400' : ''}>
                      Salvar XML + DANFSe na Pasta do Cliente (Drive)
                    </span>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sendEmailToClient}
                      disabled={!connectorInfo?.smtpConfigured || !tomadorEmail.includes('@')}
                      onChange={(e) => setSendEmailToClient(e.target.checked)}
                      className="accent-emerald-600"
                    />
                    <Mail className="h-3.5 w-3.5 text-[#b8975a]" />
                    <span
                      className={
                        !connectorInfo?.smtpConfigured || !tomadorEmail.includes('@')
                          ? 'text-slate-400'
                          : ''
                      }
                    >
                      Enviar por E-mail ao Cliente
                    </span>
                  </label>
                </div>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                  {errorDetail && (
                    <pre className="text-[10px] font-mono bg-white/80 dark:bg-slate-950/80 p-2 rounded-lg overflow-x-auto whitespace-pre-wrap break-all text-rose-900 dark:text-rose-200 border border-rose-200/70 dark:border-rose-900">
                      {errorDetail}
                    </pre>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={emitting || !connectorInfo?.certUploaded}
                  onClick={() => void handleEmit()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {emitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Receipt className="h-4 w-4" />
                  )}
                  <span>
                    {emitting
                      ? 'Transmitindo ao Gov.br...'
                      : connectorInfo?.environment === 'producao'
                        ? 'Emitir NFS-e (Produção)'
                        : 'Emitir NFS-e (Homologação)'}
                  </span>
                </button>
              </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
