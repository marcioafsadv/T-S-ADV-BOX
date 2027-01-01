'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Copy,
  Check,
  Printer,
  Download,
  Save,
  History,
  Building2,
  UserCheck,
  UserRound,
  Briefcase,
  X,
  Trash2,
  Settings,
  PenTool,
  MessageCircle,
  ExternalLink,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { formatWhatsAppUrl, toDateKey } from '@/lib/businessDays';
import {
  buildSignerWhatsAppMessage,
  type SignatureEnvelope,
  type SignerRole,
} from '@/lib/signatureTypes';
import {
  loadOfficeConfig,
  saveOfficeConfig,
  TORRES_SILVA_FULL_CONFIG,
} from '@/lib/officeConfig';
import {
  detectIsCorporate,
  mapCaseTypeToLegalArea,
  parseFolderProfile,
  type ClientFolderProfile,
} from '@/lib/clientFolderProfile';
import {
  renderContractPlainText,
  renderProcuracaoPlainText,
  renderHipossuficienciaPlainText,
  formatLongDatePt,
  buildFeeClauseParagraphs,
  buildObligationClauseText,
  buildPixBlockLines,
  buildSpecialPowersList,
} from '@/lib/documentTemplates';
import {
  COMPANY_TYPE_OPTIONS,
  getCorporatePlanById,
  TS_CORPORATE_PLANS,
} from '@/lib/corporateAdvisoryPlans';
import CorporateAdvisoryContractPreview from '@/components/advogado/CorporateAdvisoryContractPreview';
import type {
  ClienteCadastrado,
  ClientFolder,
  DocumentFormPayload,
  GeneratedDocumentRecord,
  OfficeSettings,
} from '@/lib/types';

const FOLDERS_LOCAL_KEY = 'ts_advbox_client_folders_v1';

interface ImportableClientOption {
  key: string; // 'folder:<id>' ou 'client:<id>'
  label: string;
  sourceBadge: string;
  avatarUrl?: string;
  clientType: 'individual' | 'corporate';
  fullName: string;
  nationality: string;
  maritalStatus: string;
  profession: string;
  rg: string;
  cpfCnpj: string;
  email: string;
  phone: string;
  address: string;
  legalRepName: string;
  legalRepRole: string;
  legalRepCpf: string;
  legalRepRg: string;
  stateRegistration: string;
  area?: string;
  opposingParty?: string;
}

const DOC_HISTORY_STORAGE_KEY = 'ts_advbox_generated_docs_v1';

const DEFAULT_OFFICE: OfficeSettings = TORRES_SILVA_FULL_CONFIG;

const AREAS = [
  'Cível',
  'Consumidor',
  'Trabalhista',
  'Previdenciário',
  'Bancário',
  'Aéreo',
  'Família',
  'Empresarial',
  'Imobiliário',
];

function buildInitialPayload(office: OfficeSettings): DocumentFormPayload {
  const today = toDateKey(new Date());
  return {
    clientType: 'individual',
    contractSubtype: 'assessoria_empresarial',
    companyType: 'Sociedade Limitada (Ltda.)',
    clientName: '',
    nationality: 'brasileiro(a)',
    maritalStatus: 'casado(a)',
    profession: '',
    cpfCnpj: '',
    rg: '',
    clientEmail: '',
    clientPhone: '',
    clientAddress: '',
    legalRepName: '',
    legalRepRole: 'sócio(a) e administrador(a)',
    legalRepNationality: 'brasileiro(a)',
    legalRepMaritalStatus: 'casado(a)',
    legalRepCpf: '',
    legalRepRg: '',
    legalRepAddress: '',
    stateRegistration: '',
    advisoryPlanId: 'classic',
    advisoryTermMonths: 3,
    advisoryStartDate: today,
    advisoryDueDay: 10,
    advisoryExtraHourOverride: '',
    office,
    area: 'Cível',
    opposingParty: '',
    caseDescription: '',
    feeModel: 'misto',
    feeTotalValue: 'R$ 6.256,51',
    feePercent: '20',
    feeFixedValue: 'R$ 2.000,00',
    feeSuccessValue: 'R$ 4.256,51',
    feeSuccessRubric: 'indenização por danos morais',
    feeInstallments:
      'impreterivelmente no ato do protocolo/distribuição da petição inicial perante o Poder Judiciário, mediante apresentação do respectivo comprovante de distribuição',
    oabTableRef: 'Item 4.1 (Procedimento Ordinário) da Tabela de Honorários da OAB/SP vigente em 2026',
    limitSuccessToAward: true,
    forum: office.city_uf || 'Itu/SP',
    documentDate: today,
    specialPowers: {
      acordo: true,
      receberQuitar: true,
      desistirRenunciar: true,
      substabelecer: true,
      justicaGratuita: true,
      orgaosPublicosInss: false,
    },
  };
}

export default function DocumentGenerator() {
  const searchParams = useSearchParams();

  const [docType, setDocType] = useState<'contrato' | 'procuracao' | 'hipossuficiencia'>('contrato');
  const [form, setForm] = useState<DocumentFormPayload>(() => {
    const base = buildInitialPayload(DEFAULT_OFFICE);
    const tplParam = searchParams.get('template');
    if (tplParam === 'assessoria_pj') {
      return {
        ...base,
        clientType: 'corporate',
        contractSubtype: 'assessoria_empresarial',
        area: 'Empresarial',
        forum: 'São Paulo/SP',
      };
    }
    const leadName = searchParams.get('leadName');
    if (leadName) {
      const leadCpf = searchParams.get('leadCpf') || '';
      return {
        ...base,
        clientType: detectIsCorporate(leadName, leadCpf) ? 'corporate' : 'individual',
        clientName: leadName,
        cpfCnpj: leadCpf,
        clientEmail: searchParams.get('leadEmail') || '',
        clientPhone: searchParams.get('leadPhone') || '',
        area: searchParams.get('leadArea') || base.area,
        opposingParty: searchParams.get('leadOpp') || '',
      };
    }
    return base;
  });
  const [importOptions, setImportOptions] = useState<ImportableClientOption[]>([]);
  const [selectedClientKey, setSelectedClientKey] = useState('');
  const [selectedClientAvatar, setSelectedClientAvatar] = useState('');

  const [copied, setCopied] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [savingOffice, setSavingOffice] = useState(false);
  const [officeSavedFeedback, setOfficeSavedFeedback] = useState(false);
  const [savingHistory, setSavingHistory] = useState(false);
  const [historySavedFeedback, setHistorySavedFeedback] = useState(false);

  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<GeneratedDocumentRecord[]>([]);
  const [sendingToSign, setSendingToSign] = useState(false);
  const [createdEnvelopeModal, setCreatedEnvelopeModal] = useState<SignatureEnvelope | null>(null);
  const [copiedSignLink, setCopiedSignLink] = useState(false);

  // 1. Carregar configurações centralizadas do escritório, lista de clientes e histórico
  useEffect(() => {
    const loadAll = async () => {
      const { config: loadedOffice } = await loadOfficeConfig();

      setForm((prev) => ({
        ...prev,
        office: loadedOffice,
        forum: loadedOffice.city_uf || prev.forum || 'Itu/SP',
        feeModel: loadedOffice.default_fee_model || prev.feeModel,
        feePercent: loadedOffice.default_fee_percent || prev.feePercent,
        oabTableRef:
          loadedOffice.default_oab_table_ref !== undefined
            ? loadedOffice.default_oab_table_ref
            : prev.oabTableRef,
      }));

      const applyOptionToForm = (opt: ImportableClientOption) => {
        setSelectedClientKey(opt.key);
        setSelectedClientAvatar(opt.avatarUrl || '');
        setForm((prev) => ({
          ...prev,
          clientType: opt.clientType,
          clientName: opt.fullName || prev.clientName,
          nationality: opt.nationality || 'brasileiro(a)',
          maritalStatus: opt.maritalStatus || 'casado(a)',
          profession: opt.profession || '',
          rg: opt.rg || '',
          cpfCnpj: opt.cpfCnpj || '',
          clientEmail: opt.email || '',
          clientPhone: opt.phone || '',
          clientAddress: opt.address || '',
          legalRepName: opt.legalRepName || '',
          legalRepRole: opt.legalRepRole || 'sócio(a) administrador(a)',
          legalRepCpf: opt.legalRepCpf || '',
          legalRepRg: opt.legalRepRg || '',
          stateRegistration: opt.stateRegistration || '',
          area: opt.area || prev.area,
          opposingParty: opt.opposingParty || prev.opposingParty,
        }));
      };

      // Carrega Clientes cadastrados + Pastas do Cliente (com Ficha Completa: RG, profissão, estado civil, endereço, foto)
      let mappedClients: ClienteCadastrado[] = [];
      let loadedFolders: ClientFolder[] = [];

      if (isSupabaseConfigured) {
        try {
          const [clientsRes, foldersRes] = await Promise.all([
            supabase
              .from('clients')
              .select(`
                id,
                cpf_cnpj,
                address,
                client_type,
                created_at,
                users (
                  full_name,
                  email,
                  phone,
                  lgpd_consent
                )
              `),
            supabase
              .from('client_folders')
              .select('*')
              .order('updated_at', { ascending: false }),
          ]);

          if (clientsRes.data) {
            mappedClients = clientsRes.data.map((c: Record<string, unknown>) => {
              const rawUsers = c.users as
                | { full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }
                | { full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }[]
                | null;
              const userData = Array.isArray(rawUsers) ? rawUsers[0] : rawUsers;
              return {
                id: String(c.id),
                client_name: userData?.full_name || 'Cliente',
                client_email: userData?.email || '',
                client_phone: userData?.phone || '',
                cpf_cnpj: String(c.cpf_cnpj || ''),
                address: c.address ? String(c.address) : '',
                client_type: (c.client_type === 'corporate' ? 'corporate' : 'individual'),
                lgpd_consent: !!userData?.lgpd_consent,
                created_at: String(c.created_at || ''),
              };
            });
          }

          if (!foldersRes.error && foldersRes.data) {
            loadedFolders = foldersRes.data as ClientFolder[];
          }
        } catch (err) {
          console.warn('Erro ao buscar clientes/pastas para gerador:', err);
        }
      }

      if (loadedFolders.length === 0) {
        try {
          const rawFolders = localStorage.getItem(FOLDERS_LOCAL_KEY);
          if (rawFolders) loadedFolders = JSON.parse(rawFolders) as ClientFolder[];
        } catch {
          // ignora
        }
      }

      // Mescla Pastas do Cliente (prioridade por ter RG, profissão, estado civil, foto) + Clientes Cadastrados
      const mergedOptions: ImportableClientOption[] = [];
      const folderNamesSeen = new Set<string>();

      for (const folder of loadedFolders) {
        const nameLower = folder.client_name.trim().toLowerCase();
        const matchedCli =
          mappedClients.find((c) => c.client_name.trim().toLowerCase() === nameLower) || null;
        const prof: ClientFolderProfile = parseFolderProfile(folder, matchedCli);
        folderNamesSeen.add(nameLower);
        mergedOptions.push({
          key: `folder:${folder.id}`,
          label: `${prof.clientType === 'corporate' ? '[PJ] ' : ''}${prof.fullName || folder.client_name}${prof.cpfCnpj ? ` — ${prof.cpfCnpj}` : ''} (Pasta do Cliente)`,
          sourceBadge: 'Pasta do Cliente',
          avatarUrl: prof.avatarUrl || '',
          clientType: prof.clientType,
          fullName: prof.fullName || folder.client_name,
          nationality: prof.nationality || 'brasileiro(a)',
          maritalStatus: prof.maritalStatus || 'casado(a)',
          profession: prof.profession || '',
          rg: prof.rg || '',
          cpfCnpj: prof.cpfCnpj || '',
          email: prof.email || '',
          phone: prof.phone || '',
          address: prof.address || '',
          legalRepName: prof.legalRepName || '',
          legalRepRole: prof.legalRepRole || 'sócio(a) administrador(a)',
          legalRepCpf: prof.legalRepCpf || '',
          legalRepRg: prof.legalRepRg || '',
          stateRegistration: prof.stateRegistration || '',
          area: mapCaseTypeToLegalArea(folder.case_type),
          opposingParty: prof.opposingParty || '',
        });
      }

      for (const c of mappedClients) {
        const nameLower = c.client_name.trim().toLowerCase();
        if (folderNamesSeen.has(nameLower)) continue;
        const cleanCpf = c.cpf_cnpj && !c.cpf_cnpj.startsWith('PEND-') ? c.cpf_cnpj : '';
        const cleanEmail = c.client_email && !c.client_email.endsWith('.local') ? c.client_email : '';
        const isCorp = detectIsCorporate(c.client_name, cleanCpf, c.client_type);
        mergedOptions.push({
          key: `client:${c.id}`,
          label: `${isCorp ? '[PJ] ' : ''}${c.client_name}${cleanCpf ? ` — ${cleanCpf}` : ''}`,
          sourceBadge: 'Base de Clientes',
          clientType: isCorp ? 'corporate' : 'individual',
          fullName: c.client_name,
          nationality: 'brasileiro(a)',
          maritalStatus: 'casado(a)',
          profession: '',
          rg: '',
          cpfCnpj: cleanCpf,
          email: cleanEmail,
          phone: c.client_phone && c.client_phone !== 'Pendente' ? c.client_phone : '',
          address: c.address || '',
          legalRepName: '',
          legalRepRole: 'sócio(a) administrador(a)',
          legalRepCpf: '',
          legalRepRg: '',
          stateRegistration: '',
        });
      }

      setImportOptions(mergedOptions);

      // Se veio ?folderId= (vindo direto da Pasta do Cliente) ou ?clientId= na URL, já preenche tudo!
      const urlFolderId = searchParams.get('folderId');
      const urlClientId = searchParams.get('clientId');
      if (urlFolderId) {
        const foundOpt = mergedOptions.find((o) => o.key === `folder:${urlFolderId}`);
        if (foundOpt) applyOptionToForm(foundOpt);
      } else if (urlClientId) {
        const matchedCli = mappedClients.find((c) => c.id === urlClientId);
        const foundOpt =
          mergedOptions.find((o) => o.key === `client:${urlClientId}`) ||
          (matchedCli
            ? mergedOptions.find(
                (o) => o.fullName.trim().toLowerCase() === matchedCli.client_name.trim().toLowerCase()
              )
            : undefined);
        if (foundOpt) applyOptionToForm(foundOpt);
      }

      if (isSupabaseConfigured) {
        // Histórico salvo no Supabase
        try {
          const { data: dbDocs, error } = await supabase
            .from('generated_documents')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(30);
          if (!error && dbDocs) {
            setHistory(dbDocs as GeneratedDocumentRecord[]);
            return;
          }
        } catch {
          // fallback local
        }
      }

      // Histórico localStorage
      try {
        const rawHist = localStorage.getItem(DOC_HISTORY_STORAGE_KEY);
        if (rawHist) setHistory(JSON.parse(rawHist));
      } catch {
        // ignora
      }
    };

    loadAll();
  }, [searchParams]);

  const handleSelectClient = (key: string) => {
    setSelectedClientKey(key);
    const found = importOptions.find((c) => c.key === key);
    if (!found) {
      setSelectedClientAvatar('');
      return;
    }
    setSelectedClientAvatar(found.avatarUrl || '');
    setForm((prev) => ({
      ...prev,
      clientType: found.clientType,
      clientName: found.fullName || prev.clientName,
      nationality: found.nationality || 'brasileiro(a)',
      maritalStatus: found.maritalStatus || 'casado(a)',
      profession: found.profession || '',
      rg: found.rg || '',
      cpfCnpj: found.cpfCnpj || '',
      clientEmail: found.email || '',
      clientPhone: found.phone || '',
      clientAddress: found.address || '',
      legalRepName: found.legalRepName || '',
      legalRepRole: found.legalRepRole || 'sócio(a) administrador(a)',
      legalRepCpf: found.legalRepCpf || '',
      legalRepRg: found.legalRepRg || '',
      stateRegistration: found.stateRegistration || '',
      area: found.area || prev.area,
      opposingParty: found.opposingParty || prev.opposingParty,
    }));
  };

  const handleSaveOfficeDefaults = async () => {
    setSavingOffice(true);
    try {
      const { saved } = await saveOfficeConfig(form.office);
      setForm((prev) => ({ ...prev, office: saved }));
      setOfficeSavedFeedback(true);
      setTimeout(() => setOfficeSavedFeedback(false), 2500);
    } catch {
      setOfficeSavedFeedback(true);
      setTimeout(() => setOfficeSavedFeedback(false), 2500);
    } finally {
      setSavingOffice(false);
    }
  };

  const plainText = useMemo(
    () =>
      docType === 'contrato'
        ? renderContractPlainText(form)
        : docType === 'procuracao'
          ? renderProcuracaoPlainText(form)
          : renderHipossuficienciaPlainText(form),
    [docType, form]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert('Não foi possível copiar automaticamente. Selecione o texto no documento.');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleSendToSignature = async () => {
    if (sendingToSign) return;
    const isCorp = form.clientType === 'corporate';
    const clientBaseName = form.clientName.trim();
    if (!clientBaseName) {
      alert('Preencha o nome do cliente (ou importe da Pasta do Cliente) antes de enviar para assinatura.');
      return;
    }

    setSendingToSign(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      const isCorporateAdvisory =
        docType === 'contrato' &&
        isCorp &&
        form.contractSubtype === 'assessoria_empresarial';
      const activePlan = getCorporatePlanById(form.advisoryPlanId);
      const docTitlePrefix =
        docType === 'contrato'
          ? isCorporateAdvisory
            ? `Contrato de Assessoria Empresarial (${activePlan.displayName})`
            : 'Contrato de Honorários'
          : docType === 'procuracao'
            ? 'Procuração Ad Judicia'
            : 'Declaração de Hipossuficiência';

      const clientRole: SignerRole =
        docType === 'contrato'
          ? 'contratante'
          : docType === 'procuracao'
            ? 'outorgante'
            : 'declarante';

      const signerName =
        isCorp && form.legalRepName?.trim()
          ? `${form.legalRepName.trim()} (Rep. ${clientBaseName})`
          : clientBaseName;
      const signerCpf =
        isCorp && form.legalRepCpf?.trim() ? form.legalRepCpf.trim() : form.cpfCnpj.trim();

      const signersList: Array<{
        name: string;
        cpf_cnpj: string;
        email: string;
        whatsapp: string;
        role: SignerRole;
      }> = [
        {
          name: signerName,
          cpf_cnpj: signerCpf,
          email: form.clientEmail.trim(),
          whatsapp: form.clientPhone.trim(),
          role: clientRole,
        },
      ];

      // Em contratos, adiciona automaticamente o 1º sócio do escritório como 2º signatário
      if (docType === 'contrato') {
        const firstPartner = form.office.partners?.[0];
        signersList.push({
          name: firstPartner?.name || form.office.lawyer_name || form.office.office_name,
          cpf_cnpj: form.office.cnpj || '',
          email: form.office.email || '',
          whatsapp: form.office.phone || '',
          role: 'advogado',
        });
      }

      const res = await fetch('/api/assinador/envelopes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          title: `${docTitlePrefix} — ${clientBaseName}`,
          doc_type: docType,
          document_text: plainText,
          office_snapshot: form.office,
          client_name: clientBaseName,
          signers: signersList,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao enviar documento para assinatura.');
      setCreatedEnvelopeModal(data.envelope as SignatureEnvelope);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao enviar para o Assinador Jurídico.');
    } finally {
      setSendingToSign(false);
    }
  };

  const handleDownloadDocx = async () => {
    if (exportingDocx) return;
    setExportingDocx(true);
    try {
      const clientSlug = (form.clientName.trim() || 'Cliente').replace(/\s+/g, '_');
      const isCorporateAdvisory =
        docType === 'contrato' &&
        form.clientType === 'corporate' &&
        form.contractSubtype === 'assessoria_empresarial';
      const activePlan = getCorporatePlanById(form.advisoryPlanId);
      const docLabel =
        docType === 'contrato'
          ? isCorporateAdvisory
            ? `Contrato_Assessoria_${activePlan.shortName}`
            : 'Contrato_Honorarios'
          : docType === 'procuracao'
            ? 'Procuracao_Ad_Judicia'
            : 'Declaracao_Hipossuficiencia';
      const fileTitle = `${docLabel}_${clientSlug}_Torres_Silva`;

      const res = await fetch('/api/ged/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: fileTitle,
          content: plainText,
          includePetitionClosing: false,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Falha ao gerar arquivo .docx timbrado.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${fileTitle}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao baixar Word (.docx): ' + msg);
    } finally {
      setExportingDocx(false);
    }
  };

  const handleSaveToHistory = async () => {
    setSavingHistory(true);
    const nowIso = new Date().toISOString();
    const recordBase = {
      doc_type: docType,
      client_name: form.clientName.trim() || 'Cliente sem nome',
      client_cpf_cnpj: form.cpfCnpj.trim() || null,
      area: form.area,
      parte_contraria: form.opposingParty.trim() || null,
      payload: form,
      rendered_text: plainText,
    };

    try {
      let savedInDb = false;
      if (isSupabaseConfigured) {
        const { data: userRes } = await supabase.auth.getUser();
        const { data, error } = await supabase
          .from('generated_documents')
          .insert({ ...recordBase, created_by: userRes.user?.id || null })
          .select()
          .single();
        if (!error && data) {
          setHistory((prev) => [data as GeneratedDocumentRecord, ...prev]);
          savedInDb = true;
        }
      }

      if (!savedInDb) {
        const localRec: GeneratedDocumentRecord = {
          id: `doc-${Date.now()}`,
          ...recordBase,
          created_at: nowIso,
        };
        const next = [localRec, ...history].slice(0, 30);
        setHistory(next);
        localStorage.setItem(DOC_HISTORY_STORAGE_KEY, JSON.stringify(next));
      }

      setHistorySavedFeedback(true);
      setTimeout(() => setHistorySavedFeedback(false), 2500);
    } finally {
      setSavingHistory(false);
    }
  };

  const handleDeleteHistory = async (id: string) => {
    const next = history.filter((h) => h.id !== id);
    setHistory(next);
    if (isSupabaseConfigured && !id.startsWith('doc-')) {
      await supabase.from('generated_documents').delete().eq('id', id);
    } else {
      localStorage.setItem(DOC_HISTORY_STORAGE_KEY, JSON.stringify(next));
    }
  };

  const hl = (val: string, fallback: string) => {
    const filled = val.trim();
    return (
      <span
        className={
          filled
            ? 'underline decoration-[#b8975a]/50 decoration-dotted underline-offset-2 print:no-underline'
            : 'bg-amber-100 text-amber-900 px-1 rounded print:bg-transparent print:text-black'
        }
      >
        {filled || fallback}
      </span>
    );
  };

  const specialPowersList = buildSpecialPowersList(form);
  const longDate = formatLongDatePt(form.documentDate);
  const forumLabel = form.forum.trim() || form.office.city_uf.trim() || 'Itu/SP';
  const feeParagraphs = buildFeeClauseParagraphs(form);
  const pixLines = buildPixBlockLines(form.office);

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho (oculto na impressão) */}
      <div className="no-print flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Contrato &amp; Procuração
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Toggle Contrato / Procuração / Hipossuficiência */}
          <div className="flex flex-wrap bg-slate-200/80 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold">
            <button
              onClick={() => setDocType('contrato')}
              className={`px-3 py-2 rounded-lg transition-all cursor-pointer ${
                docType === 'contrato'
                  ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Contrato de Honorários
            </button>
            <button
              onClick={() => setDocType('procuracao')}
              className={`px-3 py-2 rounded-lg transition-all cursor-pointer ${
                docType === 'procuracao'
                  ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Procuração
            </button>
            <button
              onClick={() => setDocType('hipossuficiencia')}
              className={`px-3 py-2 rounded-lg transition-all cursor-pointer ${
                docType === 'hipossuficiencia'
                  ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Hipossuficiência
            </button>
          </div>

          <button
            onClick={() => setShowHistory(true)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Histórico ({history.length})</span>
          </button>

          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copiado!' : 'Copiar texto'}</span>
          </button>

          <button
            onClick={handleSaveToHistory}
            disabled={savingHistory}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white border border-[#b8975a]/30 cursor-pointer disabled:opacity-50"
          >
            {historySavedFeedback ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Save className="h-3.5 w-3.5 text-[#b8975a]" />}
            <span>{historySavedFeedback ? 'Salvo!' : 'Salvar'}</span>
          </button>

          <button
            onClick={handleSendToSignature}
            disabled={sendingToSign}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-md cursor-pointer disabled:opacity-60"
          >
            <PenTool className="h-3.5 w-3.5" />
            <span>{sendingToSign ? 'Enviando...' : 'Enviar p/ Assinatura'}</span>
          </button>

          <button
            onClick={handleDownloadDocx}
            disabled={exportingDocx}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-md cursor-pointer disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exportingDocx ? 'Gerando .docx...' : 'Baixar Word (.docx)'}</span>
          </button>

          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {/* Layout 2 colunas: Formulário (esquerda) + Folha A4 (direita) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* COLUNA ESQUERDA: FORMULÁRIO */}
        <div className="no-print xl:col-span-5 space-y-5">
          {/* Importar de Pasta do Cliente ou Base de Clientes */}
          {importOptions.length > 0 && (
            <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690] flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Preenchimento rápido — importar da Pasta ou Base</span>
                </label>
                {selectedClientAvatar && (
                  <img
                    src={selectedClientAvatar}
                    alt={form.clientName}
                    className="h-7 w-7 rounded-full object-cover border border-[#b8975a]"
                  />
                )}
              </div>
              <select
                value={selectedClientKey}
                onChange={(e) => handleSelectClient(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              >
                <option value="">Selecione um cliente da Pasta do Cliente ou Base...</option>
                {importOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* SEÇÃO 1: CLIENTE */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-5 w-5 rounded-md bg-[#b8975a] text-[#111111] text-[11px] font-extrabold flex items-center justify-center">
                  1
                </span>
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                  Dados do Cliente
                </h2>
              </div>

              {/* Toggle PF / PJ */}
              <div className="inline-flex bg-slate-100 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, clientType: 'individual' })}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                    form.clientType !== 'corporate'
                      ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <UserRound className="h-3 w-3" />
                  <span>PF</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      clientType: 'corporate',
                      contractSubtype: form.contractSubtype || 'assessoria_empresarial',
                      area: form.area === 'Cível' ? 'Empresarial' : form.area,
                    })
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                    form.clientType === 'corporate'
                      ? 'bg-[#111111] text-[#e2c690] shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Building2 className="h-3 w-3" />
                  <span>PJ</span>
                </button>
              </div>
            </div>

            {form.clientType === 'corporate' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-7">
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Razão Social / Nome Empresarial
                    </label>
                    <input
                      type="text"
                      value={form.clientName}
                      onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                      placeholder="Ex: Costa & Fonseca Serviços Ltda."
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Tipo de Sociedade
                    </label>
                    <select
                      value={form.companyType || 'Sociedade Limitada (Ltda.)'}
                      onChange={(e) => setForm({ ...form, companyType: e.target.value })}
                      className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    >
                      {COMPANY_TYPE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">CNPJ</label>
                    <input
                      type="text"
                      value={form.cpfCnpj}
                      onChange={(e) => setForm({ ...form, cpfCnpj: e.target.value })}
                      placeholder="00.000.000/0001-00"
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      NIRE (JUCESP) / IE (opc.)
                    </label>
                    <input
                      type="text"
                      value={form.stateRegistration || ''}
                      onChange={(e) => setForm({ ...form, stateRegistration: e.target.value })}
                      placeholder="Nº NIRE na JUCESP ou IE"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                </div>

                {/* Representante Legal */}
                <div className="p-3 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200/70 dark:border-indigo-900/40 space-y-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
                    Representante Legal (quem assina pela empresa)
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                        Nome do Representante
                      </label>
                      <input
                        type="text"
                        value={form.legalRepName || ''}
                        onChange={(e) => setForm({ ...form, legalRepName: e.target.value })}
                        placeholder="Nome do sócio administrador"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">Cargo</label>
                      <input
                        type="text"
                        value={form.legalRepRole || ''}
                        onChange={(e) => setForm({ ...form, legalRepRole: e.target.value })}
                        placeholder="sócio(a) e administrador(a)"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                        Nacionalidade
                      </label>
                      <input
                        type="text"
                        value={form.legalRepNationality || ''}
                        onChange={(e) => setForm({ ...form, legalRepNationality: e.target.value })}
                        placeholder="brasileiro(a)"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                        Estado Civil
                      </label>
                      <select
                        value={form.legalRepMaritalStatus || 'casado(a)'}
                        onChange={(e) => setForm({ ...form, legalRepMaritalStatus: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      >
                        <option value="solteiro(a)">solteiro(a)</option>
                        <option value="casado(a)">casado(a)</option>
                        <option value="divorciado(a)">divorciado(a)</option>
                        <option value="viúvo(a)">viúvo(a)</option>
                        <option value="em união estável">em união estável</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                        CPF do Representante
                      </label>
                      <input
                        type="text"
                        value={form.legalRepCpf || ''}
                        onChange={(e) => setForm({ ...form, legalRepCpf: e.target.value })}
                        placeholder="000.000.000-00"
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                        RG do Representante
                      </label>
                      <input
                        type="text"
                        value={form.legalRepRg || ''}
                        onChange={(e) => setForm({ ...form, legalRepRg: e.target.value })}
                        placeholder="00.000.000-0 SSP/SP"
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Endereço Residencial do Representante (opcional)
                    </label>
                    <input
                      type="text"
                      value={form.legalRepAddress || ''}
                      onChange={(e) => setForm({ ...form, legalRepAddress: e.target.value })}
                      placeholder="Rua, nº, bairro, cidade/SP, CEP"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">E-mail corporativo</label>
                  <input
                    type="email"
                    value={form.clientEmail}
                    onChange={(e) => setForm({ ...form, clientEmail: e.target.value })}
                    placeholder="contato@empresa.com.br"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Endereço completo da sede
                  </label>
                  <input
                    type="text"
                    value={form.clientAddress}
                    onChange={(e) => setForm({ ...form, clientAddress: e.target.value })}
                    placeholder="Rua, nº, complemento, bairro, cidade/UF, CEP"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Nome completo</label>
                  <input
                    type="text"
                    value={form.clientName}
                    onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                    placeholder="Ex: Juliana Mendes Carvalho"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Nacionalidade</label>
                    <input
                      type="text"
                      value={form.nationality}
                      onChange={(e) => setForm({ ...form, nationality: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Estado civil</label>
                    <select
                      value={form.maritalStatus}
                      onChange={(e) => setForm({ ...form, maritalStatus: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    >
                      <option value="solteiro(a)">Solteiro(a)</option>
                      <option value="casado(a)">Casado(a)</option>
                      <option value="divorciado(a)">Divorciado(a)</option>
                      <option value="viúvo(a)">Viúvo(a)</option>
                      <option value="em união estável">União estável</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Profissão</label>
                    <input
                      type="text"
                      value={form.profession}
                      onChange={(e) => setForm({ ...form, profession: e.target.value })}
                      placeholder="Ex: analista administrativo"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">CPF</label>
                    <input
                      type="text"
                      value={form.cpfCnpj}
                      onChange={(e) => setForm({ ...form, cpfCnpj: e.target.value })}
                      placeholder="000.000.000-00"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">RG (nº e órgão)</label>
                    <input
                      type="text"
                      value={form.rg}
                      onChange={(e) => setForm({ ...form, rg: e.target.value })}
                      placeholder="12.345.678-9 SSP/SP"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">E-mail</label>
                    <input
                      type="email"
                      value={form.clientEmail}
                      onChange={(e) => setForm({ ...form, clientEmail: e.target.value })}
                      placeholder="cliente@email.com"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Endereço completo</label>
                  <input
                    type="text"
                    value={form.clientAddress}
                    onChange={(e) => setForm({ ...form, clientAddress: e.target.value })}
                    placeholder="Rua, nº, complemento, bairro, cidade/UF, CEP"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
              </>
            )}
          </section>

          {/* SEÇÃO 2: ESCRITÓRIO */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-5 w-5 rounded-md bg-[#b8975a] text-[#111111] text-[11px] font-extrabold flex items-center justify-center">
                  2
                </span>
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-[#b8975a]" />
                  <span>Escritório</span>
                </h2>
              </div>

              <div className="flex items-center gap-2.5">
                <Link
                  href="/dashboard/advogado/configuracoes"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#b8975a]"
                  title="Editar identidade visual e padrões do escritório"
                >
                  <Settings className="h-3 w-3" />
                  <span>Configurações</span>
                </Link>
                <button
                  type="button"
                  onClick={handleSaveOfficeDefaults}
                  disabled={savingOffice}
                  className="text-[11px] font-semibold text-[#8c6b39] dark:text-[#e2c690] hover:underline cursor-pointer"
                >
                  {officeSavedFeedback ? '✓ Padrão salvo!' : 'Salvar como padrão'}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Nome do escritório</label>
              <input
                type="text"
                value={form.office.office_name}
                onChange={(e) => setForm({ ...form, office: { ...form.office, office_name: e.target.value } })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">CNPJ</label>
                <input
                  type="text"
                  value={form.office.cnpj}
                  onChange={(e) => setForm({ ...form, office: { ...form.office, cnpj: e.target.value } })}
                  placeholder="55.698.582/0001-13"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Registro OAB/SP (Sociedade)</label>
                <input
                  type="text"
                  value={form.office.oab_society_number || ''}
                  onChange={(e) => setForm({ ...form, office: { ...form.office, oab_society_number: e.target.value } })}
                  placeholder="54.315"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Sócios representantes (com OAB)</label>
              <input
                type="text"
                value={form.office.partners_representation || ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    office: { ...form.office, partners_representation: e.target.value },
                  })
                }
                placeholder="ANTONIO WASHINGTON DE SOUZA TORRES (OAB/SP 432.030) e MARCIO AUGUSTO FERREIRA DA SILVA (OAB/SP 385.787)"
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">E-mail</label>
                <input
                  type="email"
                  value={form.office.email}
                  onChange={(e) => setForm({ ...form, office: { ...form.office, email: e.target.value } })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Chave Pix (CNPJ)</label>
                <input
                  type="text"
                  value={form.office.pix_key || ''}
                  onChange={(e) => setForm({ ...form, office: { ...form.office, pix_key: e.target.value } })}
                  placeholder="55.698.582/0001-13"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Endereço da sede</label>
              <input
                type="text"
                value={form.office.address}
                onChange={(e) => setForm({ ...form, office: { ...form.office, address: e.target.value } })}
                placeholder="Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131"
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-2">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                Dados Bancários / PIX (Cláusula Segunda)
              </span>
              <input
                type="text"
                value={form.office.bank_name || ''}
                onChange={(e) => setForm({ ...form, office: { ...form.office, bank_name: e.target.value } })}
                placeholder="Instituição bancária"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={form.office.bank_agency || ''}
                  onChange={(e) => setForm({ ...form, office: { ...form.office, bank_agency: e.target.value } })}
                  placeholder="Agência (ex: 0001)"
                  className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
                <input
                  type="text"
                  value={form.office.bank_account || ''}
                  onChange={(e) => setForm({ ...form, office: { ...form.office, bank_account: e.target.value } })}
                  placeholder="Conta Corrente"
                  className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>
          </section>

          {/* SEÇÃO 3: CASO, HONORÁRIOS E PODERES */}
          <section className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3.5">
            <div className="flex items-center gap-2">
              <span className="h-5 w-5 rounded-md bg-[#b8975a] text-[#111111] text-[11px] font-extrabold flex items-center justify-center">
                3
              </span>
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                <Briefcase className="h-3.5 w-3.5 text-[#b8975a]" />
                <span>Caso, Honorários & Poderes</span>
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Área jurídica</label>
                <select
                  value={form.area}
                  onChange={(e) => setForm({ ...form, area: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                >
                  {AREAS.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Parte contrária</label>
                <input
                  type="text"
                  value={form.opposingParty}
                  onChange={(e) => setForm({ ...form, opposingParty: e.target.value })}
                  placeholder="Ex: Empresa X Ltda. / INSS"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>

            {docType === 'contrato' && form.clientType === 'corporate' && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-[#b8975a]/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39] dark:text-[#e2c690]">
                    Tipo de Contrato PJ
                  </span>
                  <div className="inline-flex p-0.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, contractSubtype: 'assessoria_empresarial' })}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        form.contractSubtype === 'assessoria_empresarial'
                          ? 'bg-[#0f172a] text-[#e2c690]'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      Assessoria Empresarial (Planos T&amp;S)
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, contractSubtype: 'acao_pontual' })}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        form.contractSubtype !== 'assessoria_empresarial'
                          ? 'bg-[#0f172a] text-[#e2c690]'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      Ação Pontual
                    </button>
                  </div>
                </div>

                {form.contractSubtype === 'assessoria_empresarial' && (
                  <div className="space-y-3">
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-slate-500 mb-1.5">
                        Selecione o Plano T&amp;S Contratado (preenche cláusulas e valores automaticamente)
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {TS_CORPORATE_PLANS.map((plan) => {
                          const selected = (form.advisoryPlanId || 'classic') === plan.id;
                          return (
                            <button
                              key={plan.id}
                              type="button"
                              onClick={() =>
                                setForm({
                                  ...form,
                                  advisoryPlanId: plan.id,
                                  feeFixedValue: plan.monthlyFeeFormatted,
                                })
                              }
                              className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                                selected
                                  ? 'bg-[#0f172a] text-white border-[#b8975a] ring-1 ring-[#b8975a] shadow-sm'
                                  : 'bg-white dark:bg-[#161a24] text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/60'
                              }`}
                            >
                              <span
                                className="block text-[11px] font-extrabold tracking-wide"
                                style={{ color: selected ? plan.accentColor : undefined }}
                              >
                                {plan.displayName}
                              </span>
                              <span
                                className={`block text-[10px] font-semibold mt-0.5 ${
                                  selected ? 'text-slate-300' : 'text-slate-500'
                                }`}
                              >
                                {plan.budgetLabel}
                              </span>
                              <span
                                className={`block text-xs font-extrabold mt-1 ${
                                  selected ? 'text-[#e2c690]' : 'text-[#8c6b39] dark:text-[#e2c690]'
                                }`}
                              >
                                {plan.monthlyFeeFormatted}
                                <span className="text-[9px] font-normal opacity-75">/mês</span>
                              </span>
                              <span
                                className={`block text-[9px] mt-0.5 ${
                                  selected ? 'text-slate-400' : 'text-slate-400'
                                }`}
                              >
                                {plan.budgetHours === null
                                  ? 'Sem hora excedente'
                                  : `Hora adic.: ${plan.extraHourFormatted}`}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                          Prazo Inicial (meses)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={form.advisoryTermMonths ?? 3}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              advisoryTermMonths: Math.max(1, Number(e.target.value) || 3),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                          Data de Início
                        </label>
                        <input
                          type="date"
                          value={form.advisoryStartDate || form.documentDate}
                          onChange={(e) => setForm({ ...form, advisoryStartDate: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                          Dia Vencimento
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={28}
                          value={form.advisoryDueDay ?? 10}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              advisoryDueDay: Math.max(1, Math.min(28, Number(e.target.value) || 10)),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                        Hora Adicional personalizada (opcional — deixe vazio para usar a do plano)
                      </label>
                      <input
                        type="text"
                        value={form.advisoryExtraHourOverride || ''}
                        onChange={(e) => setForm({ ...form, advisoryExtraHourOverride: e.target.value })}
                        placeholder="Ex.: R$ 527,38 (quinhentos e vinte e sete reais e trinta e oito centavos)"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {docType === 'contrato' &&
              !(form.clientType === 'corporate' && form.contractSubtype === 'assessoria_empresarial') && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Objeto resumido da ação (opcional)
                  </label>
                  <textarea
                    rows={2}
                    value={form.caseDescription}
                    onChange={(e) => setForm({ ...form, caseDescription: e.target.value })}
                    placeholder="Deixe em branco para usar o texto padrão ou descreva a ação específica..."
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Modelo de honorários</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'misto', label: 'Misto (Entrada + Êxito)' },
                        { id: 'exito', label: 'Êxito (%)' },
                        { id: 'fixo', label: 'Fixo (R$)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setForm({ ...form, feeModel: opt.id })}
                        className={`py-2 px-1 text-[11px] font-bold rounded-lg border transition-colors cursor-pointer ${
                          form.feeModel === opt.id
                            ? 'bg-[#b8975a] text-[#111111] border-[#b8975a]'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Referência Tabela OAB/SP (opcional)
                  </label>
                  <input
                    type="text"
                    value={form.oabTableRef || ''}
                    onChange={(e) => setForm({ ...form, oabTableRef: e.target.value })}
                    placeholder="Ex: Item 4.1 (Procedimento Ordinário) da Tabela de Honorários da OAB/SP vigente em 2026"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>

                {form.feeModel === 'misto' && (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">Valor Total</label>
                        <input
                          type="text"
                          value={form.feeTotalValue || ''}
                          onChange={(e) => setForm({ ...form, feeTotalValue: e.target.value })}
                          placeholder="R$ 6.256,51"
                          className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">Entrada (Inicial)</label>
                        <input
                          type="text"
                          value={form.feeFixedValue}
                          onChange={(e) => setForm({ ...form, feeFixedValue: e.target.value })}
                          placeholder="R$ 2.000,00"
                          className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">Saldo no Êxito</label>
                        <input
                          type="text"
                          value={form.feeSuccessValue || ''}
                          onChange={(e) => setForm({ ...form, feeSuccessValue: e.target.value })}
                          placeholder="R$ 4.256,51 (ou vazio p/ %)"
                          className="w-full px-2.5 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          Rubrica do êxito
                        </label>
                        <input
                          type="text"
                          value={form.feeSuccessRubric || ''}
                          onChange={(e) => setForm({ ...form, feeSuccessRubric: e.target.value })}
                          placeholder="Ex: indenização por danos morais"
                          className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          Percentual (se saldo vazio)
                        </label>
                        <input
                          type="text"
                          value={form.feePercent}
                          onChange={(e) => setForm({ ...form, feePercent: e.target.value })}
                          placeholder="20"
                          className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.limitSuccessToAward !== false}
                        onChange={(e) => setForm({ ...form, limitSuccessToAward: e.target.checked })}
                        className="accent-[#b8975a] h-4 w-4 rounded"
                      />
                      <span>Incluir Parágrafo 1º limitando saldo remanescente ao valor líquido obtido</span>
                    </label>
                  </>
                )}

                {form.feeModel === 'exito' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Percentual de êxito (%)</label>
                    <input
                      type="text"
                      value={form.feePercent}
                      onChange={(e) => setForm({ ...form, feePercent: e.target.value })}
                      placeholder="30"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                )}

                {form.feeModel === 'fixo' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Valor fixo total</label>
                    <input
                      type="text"
                      value={form.feeFixedValue}
                      onChange={(e) => setForm({ ...form, feeFixedValue: e.target.value })}
                      placeholder="R$ 3.500,00"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                )}

                {(form.feeModel === 'fixo' || form.feeModel === 'misto') && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Condição de pagamento da entrada / fixo
                    </label>
                    <input
                      type="text"
                      value={form.feeInstallments}
                      onChange={(e) => setForm({ ...form, feeInstallments: e.target.value })}
                      placeholder="Ex: no ato do protocolo da petição inicial"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                )}
              </>
            )}

            {docType === 'procuracao' && (
              <div className="space-y-2 pt-1">
                <span className="block text-[11px] font-bold uppercase text-slate-500">
                  Poderes especiais (Art. 105 CPC)
                </span>
                {(
                  [
                    { key: 'acordo', label: 'Transigir e firmar acordos' },
                    { key: 'receberQuitar', label: 'Receber valores, levantar alvarás e dar quitação' },
                    { key: 'desistirRenunciar', label: 'Desistir, renunciar e reconhecer procedência' },
                    { key: 'justicaGratuita', label: 'Declarar hipossuficiência / requerer Justiça Gratuita' },
                    { key: 'orgaosPublicosInss', label: 'Representar perante INSS, Receita e órgãos públicos' },
                    { key: 'substabelecer', label: 'Substabelecer com ou sem reservas' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={form.specialPowers[item.key]}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          specialPowers: { ...form.specialPowers, [item.key]: e.target.checked },
                        })
                      }
                      className="accent-[#b8975a] h-4 w-4 rounded"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Foro / Cidade-UF</label>
                <input
                  type="text"
                  value={form.forum}
                  onChange={(e) => setForm({ ...form, forum: e.target.value })}
                  placeholder="São Paulo/SP"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data do documento</label>
                <input
                  type="date"
                  value={form.documentDate}
                  onChange={(e) => setForm({ ...form, documentDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                />
              </div>
            </div>
          </section>
        </div>

        {/* COLUNA DIREITA: PREVIEW A4 EM TEMPO REAL COM PAPEL TIMBRADO OFICIAL T&S */}
        <div className="xl:col-span-7">
          <div className="print-only-document relative overflow-hidden bg-white text-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-lg flex flex-col justify-between min-h-[29.7cm]">
            {/* Marca d'água Oficial (Águia / Leão / Lobo ou personalizada nas Configurações) */}
            <img
              src={form.office.watermark_image_url || '/timbrado-watermark.png'}
              alt=""
              className="pointer-events-none select-none absolute left-1/2 top-[56%] -translate-x-1/2 -translate-y-1/2 w-[360px] max-w-[70%] opacity-90 z-0"
            />

            {/* Cabeçalho Timbrado Oficial */}
            <div className="relative z-10 px-6 sm:px-10 pt-5">
              <img
                src={form.office.header_image_url || '/timbrado-header.png'}
                alt={form.office.office_name || 'Torres & Silva Advogados Associados'}
                className="w-full h-auto block"
              />
            </div>

            {/* Corpo do Contrato / Procuração */}
            <div className="relative z-10 flex-1 px-8 sm:px-12 py-6 font-serif leading-relaxed text-[13.5px] space-y-4">

            {docType === 'contrato' &&
            form.clientType === 'corporate' &&
            form.contractSubtype === 'assessoria_empresarial' ? (
              <CorporateAdvisoryContractPreview form={form} hl={hl} />
            ) : docType === 'contrato' ? (
              <>
                <h2 className="text-center font-bold text-base tracking-wide uppercase mb-4">
                  CONTRATO DE PRESTAÇÃO DE SERVIÇOS JURÍDICOS E HONORÁRIOS ADVOCATÍCIOS
                </h2>

                {form.clientType === 'corporate' ? (
                  <p className="text-justify">
                    <strong>CONTRATANTE:</strong>{' '}
                    <strong>{hl(form.clientName, '[RAZÃO SOCIAL DA EMPRESA]')}</strong>, pessoa jurídica de direito privado, inscrita no CNPJ/MF sob nº{' '}
                    {hl(form.cpfCnpj, '[CNPJ]')}
                    {form.stateRegistration?.trim() ? (
                      <>
                        , registro/IE nº {hl(form.stateRegistration, '')}
                      </>
                    ) : null}
                    , com sede na {hl(form.clientAddress, '[endereço completo da sede]')}, com endereço eletrônico de e-mail:{' '}
                    {hl(form.clientEmail, '[e-mail]')}, neste ato representada por seu(sua){' '}
                    {hl(form.legalRepRole || '', 'sócio(a) administrador(a)')},{' '}
                    {hl(form.legalRepName || '', '[NOME DO REPRESENTANTE LEGAL]')}
                    {form.legalRepRg?.trim() ? (
                      <>
                        , portador(a) do RG nº {hl(form.legalRepRg, '')}
                      </>
                    ) : null}
                    , inscrito(a) no CPF/MF sob nº {hl(form.legalRepCpf || '', '[CPF DO REPRESENTANTE]')}.
                  </p>
                ) : (
                  <p className="text-justify">
                    <strong>CONTRATANTE:</strong> {hl(form.clientName, '[NOME COMPLETO DO CLIENTE]')},{' '}
                    {hl(form.nationality, 'brasileiro(a)')}, {hl(form.maritalStatus, 'casado(a)')},{' '}
                    {hl(form.profession, '[profissão]')}, portador(a) do RG nº {hl(form.rg, '[RG]')} e inscrito(a) no CPF/MF sob nº{' '}
                    {hl(form.cpfCnpj, '[CPF/CNPJ]')}, residente e domiciliado(a) na{' '}
                    {hl(form.clientAddress, '[endereço completo do cliente]')}, com endereço eletrônico de e-mail:{' '}
                    {hl(form.clientEmail, '[e-mail]')}.
                  </p>
                )}

                <p className="text-justify">
                  <strong>CONTRATADA:</strong>{' '}
                  <strong>{hl(form.office.office_name, 'TORRES & SILVA ADVOGADOS ASSOCIADOS')}</strong>, sociedade de advogados registrada na OAB/SP sob nº{' '}
                  {hl(form.office.oab_society_number || '', '54.315')}, inscrita no CNPJ/MF sob nº{' '}
                  {hl(form.office.cnpj, '55.698.582/0001-13')}, com sede na{' '}
                  {hl(form.office.address, 'Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131')}, neste ato representada por seus sócios{' '}
                  {hl(
                    form.office.partners_representation || '',
                    'ANTONIO WASHINGTON DE SOUZA TORRES (OAB/SP 432.030) e MARCIO AUGUSTO FERREIRA DA SILVA (OAB/SP 385.787)'
                  )}
                  .
                </p>

                <p className="text-justify">
                  As partes acima qualificadas estabelecem o presente contrato mediante as seguintes cláusulas e condições:
                </p>

                <div className="space-y-1.5">
                  <h3 className="font-bold uppercase text-xs">CLÁUSULA PRIMEIRA – DO OBJETO</h3>
                  <p className="text-justify">
                    O presente instrumento tem como objeto a prestação de serviços advocatícios para o patrocínio integral e defesa técnica dos interesses do(a) CONTRATANTE na seguinte demanda judicial:
                  </p>
                  <p className="text-justify">
                    {form.caseDescription.trim() ? (
                      hl(form.caseDescription, '')
                    ) : (
                      <>
                        Propositura e acompanhamento até final sentença em primeira instância de ação judicial na área de Direito{' '}
                        {hl(form.area, 'Cível')}, a ser distribuída perante a Comarca de {hl(forumLabel, 'Itu/SP')}, em face de{' '}
                        {hl(form.opposingParty, '[Parte Contrária]')}.
                      </>
                    )}
                  </p>
                </div>

                <div className="space-y-2">
                  <h3 className="font-bold uppercase text-xs">CLÁUSULA SEGUNDA – DOS HONORÁRIOS</h3>
                  {feeParagraphs.slice(0, -1).map((para, idx) => (
                    <p key={idx} className="text-justify">
                      {para}
                    </p>
                  ))}
                  <div className="p-3 rounded-lg bg-slate-50/90 border border-[#b8975a]/40 text-xs space-y-0.5 font-sans">
                    {pixLines.map((line, i) => (
                      <p key={i} className={i === 0 ? 'font-bold text-slate-900' : 'text-slate-700'}>
                        {line}
                      </p>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="font-bold uppercase text-xs mb-1">CLÁUSULA TERCEIRA – DAS CUSTAS E DESPESAS</h3>
                  <p className="text-justify">
                    Fica expressamente estabelecido que todas as custas processuais, taxas judiciais, cópias, certidões, autenticações e eventuais despesas com deslocamento ou diligências fora da comarca sede correrão por conta exclusiva do(a) CONTRATANTE, não estando incluídas no valor dos honorários contratuais.
                  </p>
                </div>

                <div>
                  <h3 className="font-bold uppercase text-xs mb-1">CLÁUSULA QUARTA – DO INADIMPLEMENTO</h3>
                  <p className="text-justify">
                    O não pagamento de qualquer das parcelas nas datas aprazadas constituirá o(a) CONTRATANTE em mora, sujeitando-o(a) à aplicação de multa moratória de 10% (dez por cento) sobre o valor da parcela em atraso, além de juros de 1% (um por cento) ao mês e correção monetária pelo índice INPC/IBGE.
                  </p>
                </div>

                <div>
                  <h3 className="font-bold uppercase text-xs mb-1">CLÁUSULA QUINTA – DA OBRIGAÇÃO DE MEIO E DA CONDIÇÃO DE ÊXITO</h3>
                  <p className="text-justify">{buildObligationClauseText(form)}</p>
                </div>

                <div>
                  <h3 className="font-bold uppercase text-xs mb-1">CLÁUSULA SEXTA – DO FORO</h3>
                  <p className="text-justify">
                    Para dirimir quaisquer dúvidas ou litígios decorrentes da interpretação ou execução deste contrato, as partes elegem o Foro da Comarca de {hl(forumLabel, 'Itu/SP')}, com renúncia expressa a qualquer outro por mais privilegiado que seja.
                  </p>
                </div>

                <p className="text-justify pt-2">
                  E, por estarem assim justas e contratadas, as partes assinam o presente instrumento em duas vias de igual teor e forma, na presença de duas testemunhas.
                </p>

                <p className="text-center pt-3">
                  {forumLabel}, {longDate}.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-10 text-center text-xs">
                  <div className="border-t border-slate-800 pt-2">
                    <p className="font-bold uppercase">
                      {form.clientName ||
                        (form.clientType === 'corporate' ? '[RAZÃO SOCIAL DA EMPRESA]' : '[NOME DO CONTRATANTE]')}
                    </p>
                    <p className="text-slate-600">
                      {form.clientType === 'corporate' && form.legalRepName?.trim()
                        ? `(Contratante • Rep. legal: ${form.legalRepName})`
                        : '(Contratante)'}
                    </p>
                  </div>
                  <div className="border-t border-slate-800 pt-2">
                    <p className="font-bold uppercase">
                      {form.office.office_name || 'TORRES & SILVA ADVOGADOS ASSOCIADOS'}
                    </p>
                    <p className="text-slate-600">(Contratada)</p>
                  </div>
                </div>
              </>
            ) : docType === 'procuracao' ? (
              <>
                <h2 className="text-center font-bold text-base tracking-wide uppercase mb-4">
                  PROCURAÇÃO AD JUDICIA ET EXTRA
                </h2>

                {form.clientType === 'corporate' ? (
                  <p className="text-justify">
                    <strong>OUTORGANTE:</strong>{' '}
                    <strong>{hl(form.clientName, '[RAZÃO SOCIAL DA EMPRESA]')}</strong>, pessoa jurídica de direito privado, inscrita no CNPJ/MF sob nº{' '}
                    {hl(form.cpfCnpj, '[CNPJ]')}
                    {form.stateRegistration?.trim() ? (
                      <>
                        , registro/IE nº {hl(form.stateRegistration, '')}
                      </>
                    ) : null}
                    , com sede na {hl(form.clientAddress, '[endereço completo da sede]')}, com endereço eletrônico de e-mail:{' '}
                    {hl(form.clientEmail, '[e-mail]')}, neste ato representada por seu(sua){' '}
                    {hl(form.legalRepRole || '', 'sócio(a) administrador(a)')},{' '}
                    {hl(form.legalRepName || '', '[NOME DO REPRESENTANTE LEGAL]')}
                    {form.legalRepRg?.trim() ? (
                      <>
                        , portador(a) do RG nº {hl(form.legalRepRg, '')}
                      </>
                    ) : null}
                    , inscrito(a) no CPF/MF sob nº {hl(form.legalRepCpf || '', '[CPF DO REPRESENTANTE]')}.
                  </p>
                ) : (
                  <p className="text-justify">
                    <strong>OUTORGANTE:</strong> {hl(form.clientName, '[NOME COMPLETO DO OUTORGANTE]')},{' '}
                    {hl(form.nationality, 'brasileiro(a)')}, {hl(form.maritalStatus, 'casado(a)')},{' '}
                    {hl(form.profession, '[profissão]')}, portador(a) do RG nº {hl(form.rg, '[RG]')} e inscrito(a) no CPF/MF sob nº{' '}
                    {hl(form.cpfCnpj, '[CPF/CNPJ]')}, residente e domiciliado(a) na{' '}
                    {hl(form.clientAddress, '[endereço completo]')}, e-mail {hl(form.clientEmail, '[e-mail]')}.
                  </p>
                )}

                <p className="text-justify">
                  <strong>OUTORGADOS:</strong>{' '}
                  {hl(
                    form.office.partners_representation || '',
                    'ANTONIO WASHINGTON DE SOUZA TORRES (OAB/SP 432.030) e MARCIO AUGUSTO FERREIRA DA SILVA (OAB/SP 385.787)'
                  )}
                  , advogados integrantes da sociedade{' '}
                  <strong>{hl(form.office.office_name, 'TORRES & SILVA ADVOGADOS ASSOCIADOS')}</strong>, registrada na OAB/SP sob nº{' '}
                  {hl(form.office.oab_society_number || '', '54.315')}, inscrita no CNPJ/MF sob nº{' '}
                  {hl(form.office.cnpj, '55.698.582/0001-13')}, com sede profissional na{' '}
                  {hl(form.office.address, 'Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131')}, e-mail{' '}
                  {hl(form.office.email, 'contato@torressilvaadvocacia.com.br')}, onde recebem intimações e notificações.
                </p>

                <div>
                  <h3 className="font-bold uppercase text-xs mb-1">PODERES:</h3>
                  <p className="text-justify">
                    Pelo presente instrumento particular de mandato, o(a) OUTORGANTE confere aos OUTORGADOS amplos e gerais poderes da cláusula <em>&ldquo;ad judicia et extra&rdquo;</em>, nos termos do art. 105 do Código de Processo Civil, para o foro em geral, em qualquer Juízo, Instância ou Tribunal, podendo propor contra quem de direito as ações competentes e defender os interesses do(a) OUTORGANTE nas contrárias, seguindo umas e outras até final decisão, usando dos recursos legais e acompanhando-os
                    {specialPowersList.length > 0 && (
                      <>
                        , bem como <strong>poderes especiais</strong> para {specialPowersList.join('; ')}
                      </>
                    )}
                    ; especialmente para atuar na demanda de Direito {hl(form.area, 'Cível')} em face de{' '}
                    {hl(form.opposingParty, '[Parte Contrária]')}, praticando todos os demais atos necessários ao bom e fiel cumprimento deste mandato.
                  </p>
                </div>

                <p className="text-center pt-6">
                  {forumLabel}, {longDate}.
                </p>

                <div className="pt-14 max-w-sm mx-auto text-center text-xs">
                  <div className="border-t border-slate-800 pt-2">
                    <p className="font-bold uppercase">
                      {form.clientName ||
                        (form.clientType === 'corporate' ? '[RAZÃO SOCIAL DA EMPRESA]' : '[NOME DO OUTORGANTE]')}
                    </p>
                    <p className="text-slate-600">
                      {form.clientType === 'corporate'
                        ? `(Outorgante • CNPJ: ${form.cpfCnpj || '___'}${form.legalRepName?.trim() ? ` • Rep. legal: ${form.legalRepName}` : ''})`
                        : `(Outorgante • CPF/CNPJ: ${form.cpfCnpj || '___'})`}
                    </p>
                  </div>
                </div>
              </>
            ) : form.clientType === 'corporate' ? (
              <>
                <h2 className="text-center font-bold text-base tracking-wide uppercase mb-6">
                  DECLARAÇÃO DE HIPOSSUFICIÊNCIA ECONÔMICA (PESSOA JURÍDICA)
                </h2>

                <p className="text-justify leading-7">
                  A pessoa jurídica <strong>{hl(form.clientName, '[RAZÃO SOCIAL DA EMPRESA]')}</strong>, inscrita no CNPJ/MF sob nº{' '}
                  {hl(form.cpfCnpj, '[CNPJ]')}, com sede na {hl(form.clientAddress, '[endereço completo da sede]')}, e-mail{' '}
                  {hl(form.clientEmail, '[e-mail]')}, neste ato representada por seu(sua){' '}
                  {hl(form.legalRepRole || '', 'sócio(a) administrador(a)')},{' '}
                  <strong>{hl(form.legalRepName || '', '[NOME DO REPRESENTANTE LEGAL]')}</strong>, inscrito(a) no CPF/MF sob nº{' '}
                  {hl(form.legalRepCpf || '', '[CPF DO REPRESENTANTE]')}, <strong>DECLARA</strong>, para todos os fins de direito e sob as penas da lei (art. 299 do Código Penal), nos termos do art. 5º, inciso LXXIV, da Constituição Federal, dos arts. 98 e seguintes do Código de Processo Civil (Lei nº 13.105/2015) e da <strong>Súmula nº 481 do Superior Tribunal de Justiça (STJ)</strong>, que atravessa momentânea insuficiência econômico-financeira, <strong>NÃO POSSUINDO</strong> condições de arcar com o pagamento das custas processuais, taxas judiciais e despesas do processo
                  {form.opposingParty.trim() ? (
                    <>
                      {' '}
                      na demanda judicial de Direito {hl(form.area, 'Cível')} em face de{' '}
                      {hl(form.opposingParty, '')},
                    </>
                  ) : null}{' '}
                  sem comprometer a continuidade de suas atividades empresariais e o cumprimento de suas obrigações essenciais.
                </p>

                <p className="text-justify leading-7">
                  Declara, ainda, estar ciente de que a concessão da gratuidade à pessoa jurídica depende de demonstração documental de sua atual incapacidade financeira, comprometendo-se a juntar os comprovantes contábeis/fiscais pertinentes, bem como autoriza os advogados constituídos da sociedade{' '}
                  <strong>{hl(form.office.office_name, 'TORRES & SILVA ADVOGADOS ASSOCIADOS')}</strong> a requererem em seu nome os benefícios da Justiça Gratuita perante o Poder Judiciário.
                </p>

                <p className="text-justify leading-7">
                  Por ser expressão da verdade, firma a presente declaração para que produza seus jurídicos e legais efeitos.
                </p>

                <p className="text-center pt-8">
                  {forumLabel}, {longDate}.
                </p>

                <div className="pt-16 max-w-sm mx-auto text-center text-xs">
                  <div className="border-t border-slate-800 pt-2">
                    <p className="font-bold uppercase">{form.clientName || '[RAZÃO SOCIAL DA EMPRESA]'}</p>
                    <p className="text-slate-600">
                      (Declarante • CNPJ: {form.cpfCnpj || '___'}
                      {form.legalRepName?.trim() ? ` • Rep. legal: ${form.legalRepName}` : ''})
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <>
                <h2 className="text-center font-bold text-base tracking-wide uppercase mb-6">
                  DECLARAÇÃO DE HIPOSSUFICIÊNCIA ECONÔMICA
                </h2>

                <p className="text-justify leading-7">
                  Eu, <strong>{hl(form.clientName, '[NOME COMPLETO DO DECLARANTE]')}</strong>,{' '}
                  {hl(form.nationality, 'brasileiro(a)')}, {hl(form.maritalStatus, 'casado(a)')},{' '}
                  {hl(form.profession, '[profissão]')}, portador(a) do RG nº {hl(form.rg, '[RG]')} e inscrito(a) no CPF/MF sob nº{' '}
                  {hl(form.cpfCnpj, '[CPF/CNPJ]')}, residente e domiciliado(a) na{' '}
                  {hl(form.clientAddress, '[endereço completo]')}, com endereço eletrônico de e-mail:{' '}
                  {hl(form.clientEmail, '[e-mail]')}, <strong>DECLARO</strong>, para todos os fins de direito e sob as penas da lei (art. 1º da Lei nº 7.115/1983 e art. 299 do Código Penal), nos termos do art. 5º, inciso LXXIV, da Constituição Federal e dos arts. 98 e 99, § 3º, do Código de Processo Civil (Lei nº 13.105/2015), que <strong>NÃO POSSUO</strong> condições financeiras de arcar com o pagamento das custas processuais, taxas judiciais, despesas do processo e honorários advocatícios de sucumbência
                  {form.opposingParty.trim() ? (
                    <>
                      {' '}
                      na demanda judicial de Direito {hl(form.area, 'Cível')} em face de{' '}
                      {hl(form.opposingParty, '')},
                    </>
                  ) : null}{' '}
                  sem prejuízo do meu próprio sustento e de minha família.
                </p>

                <p className="text-justify leading-7">
                  Declaro, ainda, estar ciente de que a presente afirmação presume-se verdadeira, sujeitando-me às sanções civis e penais cabíveis na hipótese de eventual falsidade, bem como autorizo os advogados constituídos da sociedade{' '}
                  <strong>{hl(form.office.office_name, 'TORRES & SILVA ADVOGADOS ASSOCIADOS')}</strong> a requererem em meu nome os benefícios da Justiça Gratuita perante o Poder Judiciário.
                </p>

                <p className="text-justify leading-7">
                  Por ser expressão da verdade, firmo a presente declaração para que produza seus jurídicos e legais efeitos.
                </p>

                <p className="text-center pt-8">
                  {forumLabel}, {longDate}.
                </p>

                <div className="pt-16 max-w-sm mx-auto text-center text-xs">
                  <div className="border-t border-slate-800 pt-2">
                    <p className="font-bold uppercase">{form.clientName || '[NOME DO DECLARANTE]'}</p>
                    <p className="text-slate-600">(Declarante • CPF/CNPJ: {form.cpfCnpj || '___'})</p>
                  </div>
                </div>
              </>
            )}
            </div>

            {/* Rodapé Oficial Mármore & Dourado */}
            <div className="relative z-10 w-full mt-6">
              <img
                src={form.office.footer_image_url || '/timbrado-footer.png'}
                alt={`${form.office.office_name || 'Torres & Silva'} — Contatos e Endereços`}
                className="w-full h-auto block"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Modal: Envelope Enviado para o Assinador Jurídico */}
      {createdEnvelopeModal && (() => {
        const firstSigner = createdEnvelopeModal.signers[0];
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const signUrl = firstSigner ? `${origin}/assinar/${firstSigner.token}` : '';
        const waMsg = firstSigner
          ? buildSignerWhatsAppMessage({
              signerName: firstSigner.name,
              officeName: form.office.office_name || 'Torres & Silva Advogados Associados',
              documentTitle: createdEnvelopeModal.title,
              signUrl,
              verificationCode: createdEnvelopeModal.verification_code,
            })
          : '';
        const waUrl = firstSigner ? formatWhatsAppUrl(firstSigner.whatsapp, waMsg) : null;

        return (
          <div className="no-print fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative space-y-4">
              <button
                type="button"
                onClick={() => setCreatedEnvelopeModal(null)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>

              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  <PenTool className="h-3 w-3" /> Pronto para Assinatura Eletrônica
                </span>
                <h3 className="text-lg font-serif font-bold text-slate-900 dark:text-white">
                  {createdEnvelopeModal.title}
                </h3>
                <p className="text-xs text-slate-500">
                  Código verificador:{' '}
                  <strong className="font-mono text-[#8c6b39] dark:text-[#e2c690]">
                    {createdEnvelopeModal.verification_code}
                  </strong>{' '}
                  • Hash SHA-256 gerado com sucesso.
                </p>
              </div>

              {firstSigner && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <span className="block text-[10px] font-bold uppercase text-slate-500">
                    Link exclusivo do cliente ({firstSigner.name})
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={signUrl}
                      className="flex-1 px-2.5 py-1.5 text-[11px] font-mono rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(signUrl).catch(() => {});
                        setCopiedSignLink(true);
                        setTimeout(() => setCopiedSignLink(false), 2000);
                      }}
                      className="px-3 py-1.5 text-xs font-bold rounded-lg bg-slate-900 text-[#e2c690] cursor-pointer shrink-0"
                    >
                      {copiedSignLink ? '✓ Copiado' : 'Copiar'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <a
                      href={waUrl || `https://wa.me/?text=${encodeURIComponent(waMsg)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span>Enviar Link no WhatsApp</span>
                    </a>
                    <Link
                      href={`/assinar/${firstSigner.token}`}
                      target="_blank"
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-xs font-bold text-slate-700 dark:text-slate-200"
                    >
                      <span>Abrir Link</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setCreatedEnvelopeModal(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                >
                  Continuar editando
                </button>
                <Link
                  href="/dashboard/advogado/assinador"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold"
                >
                  <span>Gerenciar no Assinador Jurídico</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal: Histórico de Documentos Gerados */}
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
              Histórico de Documentos Salvos
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Clique em um documento para recarregar os dados no editor e imprimir ou ajustar.
            </p>

            <div className="overflow-y-auto space-y-2.5 flex-1">
              {history.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-10">
                  Nenhum contrato ou procuração salvo ainda. Clique em &ldquo;Salvar&rdquo; para guardar uma cópia aqui.
                </p>
              ) : (
                history.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                            item.doc_type === 'contrato'
                              ? 'bg-[#b8975a]/20 text-[#8c6b39] dark:text-[#e2c690]'
                              : item.doc_type === 'procuracao'
                                ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {item.doc_type === 'contrato'
                            ? 'Contrato'
                            : item.doc_type === 'procuracao'
                              ? 'Procuração'
                              : 'Hipossuficiência'}
                        </span>
                        <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {item.client_name}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {item.area || 'Geral'} {item.parte_contraria ? `• vs ${item.parte_contraria}` : ''} •{' '}
                        {new Date(item.created_at).toLocaleString('pt-BR')}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          if (item.payload) {
                            const merged: DocumentFormPayload = {
                              ...buildInitialPayload(form.office),
                              ...item.payload,
                              clientType:
                                item.payload.clientType ||
                                (detectIsCorporate(item.payload.clientName || '', item.payload.cpfCnpj || '')
                                  ? 'corporate'
                                  : 'individual'),
                            };
                            setForm(merged);
                          }
                          setDocType(item.doc_type);
                          setShowHistory(false);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#b8975a] text-[#111111] hover:bg-[#e2c690] cursor-pointer"
                      >
                        Abrir
                      </button>
                      <button
                        onClick={() => handleDeleteHistory(item.id)}
                        className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                        title="Excluir do histórico"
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
