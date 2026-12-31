'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Search,
  Check,
  RotateCcw,
  Pencil,
  Trash2,
  MessageCircle,
  Copy,
  Download,
  X,
  Database,
  Sparkles,
  Wallet,
  Calendar,
  Repeat,
  Landmark,
  Receipt,
  UserCheck,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { formatWhatsAppUrl, parseLocalDate, toDateKey } from '@/lib/businessDays';
import { DEFAULT_PARTNERS, loadOfficeConfig, TORRES_SILVA_FULL_CONFIG } from '@/lib/officeConfig';
import {
  attachCardDeductionMeta,
  buildPartnerAdvanceLabel,
  buildPartnerAdvanceOptions,
  computeMonthlyAccountability,
  isCardDiscountIncludedInOfficeExpenses,
  isCashOutflowType,
  isPartnerCardInstallmentLabel,
  parseCardDeductionMeta,
  type PartnerAdvanceOption,
} from '@/lib/partnerAdvances';
import ContratosMensaisTab from '@/components/advogado/ContratosMensaisTab';
import BankStatementImportModal from '@/components/advogado/BankStatementImportModal';
import NfseEmitModal from '@/components/advogado/NfseEmitModal';
import PrestacaoContasPanel from '@/components/advogado/PrestacaoContasPanel';
import {
  attachEntryNfse,
  parseEntryNfse,
  type IssuedNfseRecord,
} from '@/lib/nfse/types';
import {
  buildBankTxTag,
  type ReconciledTransactionItem,
} from '@/lib/bankStatementParser';
import {
  buildMonthlyDueDates,
  computeContractEndDate,
  parseMoneyInput,
  type RetainerContract,
} from '@/lib/retainerPlans';
import {
  buildSuggestedFeeDescription,
  loadUnifiedClientDirectory,
  normalizeClientName,
  type UnifiedClientRecord,
} from '@/lib/unifiedClientDirectory';
import type { FinancialEntry, FinancialEntryType } from '@/lib/types';

const STORAGE_KEY = 'ts_advbox_financial_entries_v1';
const RETAINERS_STORAGE_KEY = 'ts_advbox_retainer_contracts_v1';
const PIX_STORAGE_KEY = 'ts_advbox_pix_key_v1';

const TYPE_LABELS: Record<FinancialEntryType, string> = {
  entrada: 'Entrada',
  parcela: 'Parcela',
  exito: 'Êxito',
  alvara: 'Alvará (MLE)',
  despesa: 'Despesa',
  adiantamento: 'Adiantamento Sócio',
  desconto_cartao: 'Cartão PJ (Sócio)',
};

function normalizeDbEntryType(
  rawType: unknown,
  installmentLabel?: unknown,
  notes?: unknown
): FinancialEntryType {
  const t = String(rawType || '');
  const label = String(installmentLabel || '');
  const notesStr = typeof notes === 'string' ? notes : '';
  if (
    t === 'desconto_cartao' ||
    isPartnerCardInstallmentLabel(label) ||
    Boolean(parseCardDeductionMeta(notesStr).meta)
  ) {
    return 'desconto_cartao';
  }
  if (t === 'adiantamento' || /^adiantamento\b/i.test(label)) {
    return 'adiantamento';
  }
  if (t === 'alvara' || /alvar[aá]\s*\(mle\)/i.test(label)) {
    return 'alvara';
  }
  if (t === 'entrada' || t === 'parcela' || t === 'exito' || t === 'despesa') {
    return t;
  }
  return 'parcela';
}

const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function getMonthKey(dateStr: string): string {
  return (dateStr || '').slice(0, 7); // YYYY-MM
}

function addMonthsToDateKey(dateKey: string, monthsToAdd: number): string {
  const dt = parseLocalDate(dateKey);
  const target = new Date(dt.getFullYear(), dt.getMonth() + monthsToAdd, dt.getDate());
  return toDateKey(target);
}

function buildSampleEntries(): FinancialEntry[] {
  const now = new Date();
  const ym = (offsetMonths: number, day: number) => {
    const d = new Date(now.getFullYear(), now.getMonth() + offsetMonths, day);
    return toDateKey(d);
  };
  const nowIso = now.toISOString();

  return [
    {
      id: 'fin-sample-1',
      client_name: 'Joana Prado Menezes',
      client_whatsapp: '(11) 99876-5432',
      process_number: '0803390-05.2026.8.26.0100',
      description: 'Honorários Contratuais - Parcela 1/3',
      entry_type: 'parcela',
      amount: 1200,
      due_date: ym(0, 3),
      paid_at: ym(0, 3),
      status: 'pago',
      installment_label: 'Parcela 1/3',
      created_at: nowIso,
    },
    {
      id: 'fin-sample-2',
      client_name: 'Felipe Araújo Castro',
      client_whatsapp: '(11) 98765-1122',
      process_number: '5009412-66.2026.4.03.6100',
      description: 'Honorários Ação Previdenciária - Parcela 2/4',
      entry_type: 'parcela',
      amount: 950,
      due_date: ym(0, 5),
      paid_at: null,
      status: 'pendente',
      installment_label: 'Parcela 2/4',
      created_at: nowIso,
    },
    {
      id: 'fin-sample-3',
      client_name: 'Mariana Albuquerque Teixeira',
      client_whatsapp: '(11) 97744-8899',
      process_number: '0801432-17.2026.8.26.0001',
      description: 'Custas e diligência de correspondência',
      entry_type: 'despesa',
      amount: 185,
      due_date: ym(0, 9),
      paid_at: ym(0, 9),
      status: 'pago',
      installment_label: '',
      created_at: nowIso,
    },
    {
      id: 'fin-sample-4',
      client_name: 'Roberto Nunes Farias',
      client_whatsapp: '(11) 96655-3344',
      process_number: '1002877-40.2026.8.26.0100',
      description: 'Entrada — Honorários Recurso Ordinário',
      entry_type: 'entrada',
      amount: 3500,
      due_date: ym(0, 28),
      paid_at: null,
      status: 'pendente',
      installment_label: 'Entrada',
      created_at: nowIso,
    },
    {
      id: 'fin-sample-5',
      client_name: 'Luciana Mota Rezende',
      client_whatsapp: '(11) 95511-2233',
      process_number: '0809004-21.2026.8.26.0001',
      description: 'Êxito trabalhista (30% acordo)',
      entry_type: 'exito',
      amount: 4800,
      due_date: ym(-1, 18),
      paid_at: ym(-1, 18),
      status: 'pago',
      installment_label: 'Êxito',
      created_at: nowIso,
    },
  ];
}

function deriveEntryStatus(
  e: FinancialEntry,
  todayKey: string
): 'recebido' | 'atrasado' | 'a_receber' | 'paga' | 'a_pagar' | 'retirado' | 'programado' | 'desconto' {
  if (e.entry_type === 'desconto_cartao') {
    return 'desconto';
  }
  if (e.entry_type === 'adiantamento') {
    return e.status === 'pago' ? 'retirado' : 'programado';
  }
  if (e.entry_type === 'despesa') {
    return e.status === 'pago' ? 'paga' : 'a_pagar';
  }
  if (e.status === 'pago') return 'recebido';
  if (e.due_date < todayKey) return 'atrasado';
  return 'a_receber';
}

export default function HonorariosManager() {
  const now = useMemo(() => new Date(), []);
  const todayKey = toDateKey(now);
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [activeView, setActiveView] = useState<'lancamentos' | 'contratos'>('lancamentos');
  const [entries, setEntries] = useState<FinancialEntry[]>([]);
  const [retainerContracts, setRetainerContracts] = useState<RetainerContract[]>([]);
  const [retainerStorageMode, setRetainerStorageMode] = useState<'supabase' | 'local'>('local');
  const [openNewContractModal, setOpenNewContractModal] = useState(false);
  const [showBankImportModal, setShowBankImportModal] = useState(false);
  const [nfseModalEntry, setNfseModalEntry] = useState<FinancialEntry | null>(null);
  const [officeName, setOfficeName] = useState(TORRES_SILVA_FULL_CONFIG.office_name);
  const [partnerOptions, setPartnerOptions] = useState<PartnerAdvanceOption[]>(() =>
    buildPartnerAdvanceOptions(DEFAULT_PARTNERS)
  );
  const [unifiedClients, setUnifiedClients] = useState<UnifiedClientRecord[]>([]);
  const [selectedClientKey, setSelectedClientKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');

  // Chave PIX salva para cobrança no WhatsApp
  const [pixKey, setPixKey] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem(PIX_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Filtros
  const [monthFilter, setMonthFilter] = useState(currentMonthKey);
  const [allMonths, setAllMonths] = useState(false);
  const [statusFilter, setStatusFilter] = useState<
    'todos' | 'atrasado' | 'a_receber' | 'recebido' | 'alvara' | 'despesas' | 'adiantamentos' | 'descontos_cartao'
  >('todos');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modal Novo / Editar
  const [showModal, setShowModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FinancialEntry | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    client_name: '',
    client_whatsapp: '',
    process_number: '',
    description: '',
    entry_type: 'parcela' as FinancialEntryType,
    amount: '',
    due_date: todayKey,
    status: 'pendente' as 'pendente' | 'pago',
    installmentsCount: '1',
    notes: '',
  });

  const saveLocal = (next: FinancialEntry[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignora
    }
  };

  const saveLocalRetainers = (next: RetainerContract[]) => {
    try {
      localStorage.setItem(RETAINERS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignora
    }
  };

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);

      // Puxa nome, sócios e PIX padrão das Configurações do Escritório (caso PIX ainda esteja vazio)
      try {
        const { config: officeCfg } = await loadOfficeConfig();
        if (officeCfg.office_name) setOfficeName(officeCfg.office_name);
        if (officeCfg.partners && officeCfg.partners.length > 0) {
          setPartnerOptions(buildPartnerAdvanceOptions(officeCfg.partners));
        }
        if (officeCfg.pix_key) {
          setPixKey((prev) => prev || officeCfg.pix_key || '');
        }
      } catch {
        // ignora
      }

      // Carrega Contratos Recorrentes (Supabase ou fallback localStorage)
      let loadedRetainers = false;
      if (isSupabaseConfigured) {
        try {
          const { data: dbRetainers, error: retErr } = await supabase
            .from('retainer_contracts')
            .select('*')
            .order('created_at', { ascending: false });
          if (!retErr && dbRetainers) {
            setRetainerStorageMode('supabase');
            setRetainerContracts(
              dbRetainers.map((r: Record<string, unknown>) => ({
                ...(r as unknown as RetainerContract),
                monthly_value: Number(r.monthly_value || 0),
                hours_budget: r.hours_budget === null || r.hours_budget === undefined ? null : Number(r.hours_budget),
                extra_hour_rate: Number(r.extra_hour_rate || 0),
                hours_used_current_month: Number(r.hours_used_current_month || 0),
                due_day: Number(r.due_day || 26),
                duration_months: Number(r.duration_months || 12),
                late_fee_percent: Number(r.late_fee_percent ?? 20),
                interest_monthly_percent: Number(r.interest_monthly_percent ?? 1),
              }))
            );
            loadedRetainers = true;
          }
        } catch {
          // fallback local
        }
      }
      if (!loadedRetainers) {
        setRetainerStorageMode('local');
        try {
          const rawRet = localStorage.getItem(RETAINERS_STORAGE_KEY);
          if (rawRet) setRetainerContracts(JSON.parse(rawRet) as RetainerContract[]);
        } catch {
          setRetainerContracts([]);
        }
      }

      // Carrega diretório unificado de clientes (Cadastro + Pasta do Cliente + Processos Ativos)
      try {
        const dir = await loadUnifiedClientDirectory();
        setUnifiedClients(dir);
      } catch {
        // ignora
      }

      if (isSupabaseConfigured) {
        // Carrega lançamentos financeiros do Supabase
        try {
          const { data, error } = await supabase
            .from('financial_entries')
            .select('*')
            .order('due_date', { ascending: true });
          if (error) throw error;
          setStorageMode('supabase');
          setEntries(
            (data || []).map((row: Record<string, unknown>) => ({
              id: String(row.id),
              client_name: String(row.client_name || ''),
              client_whatsapp: String(row.client_whatsapp || ''),
              process_number: String(row.process_number || ''),
              description: String(row.description || ''),
              entry_type: normalizeDbEntryType(row.entry_type, row.installment_label, row.notes),
              amount: Number(row.amount || 0),
              due_date: String(row.due_date || todayKey),
              paid_at: row.paid_at ? String(row.paid_at) : null,
              status: row.status === 'pago' ? 'pago' : 'pendente',
              installment_label: String(row.installment_label || ''),
              notes: String(row.notes || ''),
              created_at: String(row.created_at || new Date().toISOString()),
            }))
          );
          setLoading(false);
          return;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('Tabela financial_entries indisponível, usando modo local:', msg);
        }
      }

      setStorageMode('local');
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) setEntries(JSON.parse(raw));
      } catch {
        setEntries([]);
      }
      setLoading(false);
    };

    loadData();
  }, [todayKey]);

  const getDerivedStatus = (e: FinancialEntry) => deriveEntryStatus(e, todayKey);

  // Relatório mensal de Prestação de Contas (Rateio 50/50 entre sócios)
  const accountabilityMonthKey = allMonths ? currentMonthKey : monthFilter;
  const accountabilityReport = useMemo(
    () =>
      computeMonthlyAccountability({
        entries,
        monthKey: accountabilityMonthKey,
        partners: partnerOptions,
      }),
    [entries, accountabilityMonthKey, partnerOptions]
  );

  // KPIs
  const kpis = useMemo(() => {
    const targetMonth = accountabilityMonthKey;
    const inMonth = entries.filter((e) => getMonthKey(e.due_date) === targetMonth);

    const recebidoMes = inMonth
      .filter((e) => !isCashOutflowType(e.entry_type) && e.status === 'pago')
      .reduce((s, e) => s + e.amount, 0);
    const recebidoCount = inMonth.filter(
      (e) => !isCashOutflowType(e.entry_type) && e.status === 'pago'
    ).length;

    const aReceberMes = inMonth
      .filter((e) => !isCashOutflowType(e.entry_type) && e.status === 'pendente' && e.due_date >= todayKey)
      .reduce((s, e) => s + e.amount, 0);
    const aReceberCount = inMonth.filter(
      (e) => !isCashOutflowType(e.entry_type) && e.status === 'pendente' && e.due_date >= todayKey
    ).length;

    // Atrasado (Total de todos os meses)
    const atrasados = entries.filter(
      (e) => !isCashOutflowType(e.entry_type) && e.status === 'pendente' && e.due_date < todayKey
    );
    const atrasadoTotal = atrasados.reduce((s, e) => s + e.amount, 0);

    const despesasMesList = inMonth.filter((e) => e.entry_type === 'despesa');
    const despesasBrutasMes = despesasMesList.reduce((s, e) => s + e.amount, 0);
    const despesasAPagar = despesasMesList.filter((e) => e.status === 'pendente').length;

    const adiantamentosMesList = inMonth.filter((e) => e.entry_type === 'adiantamento');
    const adiantamentosMes = adiantamentosMesList.reduce((s, e) => s + e.amount, 0);
    const adiantamentosPagosMes = accountabilityReport.adiantamentosPagosTotal;

    const cardDiscountsMesList = inMonth.filter((e) => e.entry_type === 'desconto_cartao');
    const descontosCartaoEmbutidos = accountabilityReport.descontosCartaoEmbutidos;
    const descontosCartaoTotalMes = cardDiscountsMesList.reduce((s, e) => s + e.amount, 0);

    // Despesa operacional real do escritório no mês (descontando parcelas pessoais de sócios embutidas na fatura)
    const despesasMes = Math.max(0, despesasBrutasMes - descontosCartaoEmbutidos);

    return {
      recebidoMes,
      recebidoCount,
      saldoDisponivel: accountabilityReport.saldoDisponivel,
      baseRateioMes: accountabilityReport.baseRateio,
      aReceberMes,
      aReceberCount,
      atrasadoTotal,
      atrasadoCount: atrasados.length,
      despesasMes,
      despesasBrutasMes,
      despesasCount: despesasMesList.length,
      despesasAPagar,
      adiantamentosMes,
      adiantamentosPagosMes,
      adiantamentosCount: adiantamentosMesList.length,
      descontosCartaoEmbutidos,
      descontosCartaoTotalMes,
      descontosCartaoCount: cardDiscountsMesList.length,
    };
  }, [entries, accountabilityMonthKey, accountabilityReport, todayKey]);

  // Gráfico últimos 6 meses
  const chartData = useMemo(() => {
    const months: { key: string; label: string; recebido: number; despesas: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const label = MONTH_SHORT[dt.getMonth()];
      const inM = entries.filter((e) => getMonthKey(e.due_date) === key);
      const recebido = inM
        .filter((e) => !isCashOutflowType(e.entry_type) && e.status === 'pago')
        .reduce((s, e) => s + e.amount, 0);
      const despesas = inM
        .filter((e) => e.entry_type === 'despesa')
        .reduce((s, e) => s + e.amount, 0);
      months.push({ key, label, recebido, despesas });
    }
    const maxVal = Math.max(1000, ...months.map((m) => Math.max(m.recebido, m.despesas)));
    const totalRecebido6m = months.reduce((s, m) => s + m.recebido, 0);
    const totalDespesas6m = months.reduce((s, m) => s + m.despesas, 0);
    const mediaMensalLiquida = (totalRecebido6m - totalDespesas6m) / 6;

    return { months, maxVal, totalRecebido6m, totalDespesas6m, mediaMensalLiquida };
  }, [entries, now]);

  // Próximos vencimentos
  const allUpcoming = useMemo(() => {
    return entries
      .filter((e) => e.status === 'pendente' && !isCashOutflowType(e.entry_type) && e.due_date >= todayKey)
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
  }, [entries, todayKey]);

  const upcoming = useMemo(() => allUpcoming.slice(0, 6), [allUpcoming]);

  // Filtrados
  const filteredEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return entries
      .filter((e) => {
        if (!allMonths && getMonthKey(e.due_date) !== monthFilter) return false;
        const st = deriveEntryStatus(e, todayKey);
        if (statusFilter === 'atrasado' && st !== 'atrasado') return false;
        if (statusFilter === 'a_receber' && st !== 'a_receber') return false;
        if (statusFilter === 'recebido' && st !== 'recebido') return false;
        if (statusFilter === 'alvara' && e.entry_type !== 'alvara') return false;
        if (statusFilter === 'despesas' && e.entry_type !== 'despesa') return false;
        if (statusFilter === 'adiantamentos' && e.entry_type !== 'adiantamento') return false;
        if (statusFilter === 'descontos_cartao' && e.entry_type !== 'desconto_cartao') return false;
        if (q) {
          const hay = `${e.client_name} ${e.process_number} ${e.description} ${e.installment_label || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
  }, [entries, allMonths, monthFilter, statusFilter, searchTerm, todayKey]);

  const filteredNetTotal = useMemo(() => {
    return filteredEntries.reduce((s, e) => {
      // Desconto de cartão já embutido na fatura (Despesa) não sai duas vezes do caixa
      if (e.entry_type === 'desconto_cartao' && isCardDiscountIncludedInOfficeExpenses(e)) {
        return s;
      }
      return s + (isCashOutflowType(e.entry_type) ? -e.amount : e.amount);
    }, 0);
  }, [filteredEntries]);

  const buildBillingMessage = (entry: FinancialEntry) => {
    const firstName = entry.client_name.split(' ')[0] || 'Cliente';
    const dueFormatted = parseLocalDate(entry.due_date).toLocaleDateString('pt-BR');
    const isOverdue = entry.due_date < todayKey;
    const pixLine = pixKey.trim() ? `\nChave PIX: ${pixKey.trim()}` : '';

    if (entry.entry_type === 'alvara') {
      const procPart = entry.process_number ? ` do processo nº ${entry.process_number}` : '';
      return `Olá, ${firstName}! Tudo bem? Aqui é do escritório Torres & Silva Advogados. Passando para informar sobre o Alvará (MLE) referente a "${entry.description}"${procPart}, no valor de ${formatCurrency(entry.amount)} (previsão/data: ${dueFormatted}). Qualquer novidade no levantamento avisamos por aqui!`;
    }

    return isOverdue
      ? `Olá, ${firstName}! Tudo bem? Aqui é do escritório Torres & Silva Advogados. Identificamos que o pagamento referente a "${entry.description}" no valor de ${formatCurrency(entry.amount)}, com vencimento em ${dueFormatted}, consta em aberto. Caso já tenha efetuado o pagamento, por gentileza nos envie o comprovante.${pixLine}`
      : `Olá, ${firstName}! Tudo bem? Passando para lembrar do vencimento de "${entry.description}" no valor de ${formatCurrency(entry.amount)} em ${dueFormatted} (Torres & Silva Advogados).${pixLine}`;
  };

  const handleCopyBilling = async (entry: FinancialEntry) => {
    const msg = buildBillingMessage(entry);
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      alert(msg);
    }
  };

  const openNewModal = () => {
    setEditingEntry(null);
    setSelectedClientKey('');
    setForm({
      client_name: '',
      client_whatsapp: '',
      process_number: '',
      description: '',
      entry_type: 'parcela',
      amount: '',
      due_date: todayKey,
      status: 'pendente',
      installmentsCount: '1',
      notes: '',
    });
    setShowModal(true);
  };

  const selectedUnifiedClient = useMemo(
    () => unifiedClients.find((c) => c.key === selectedClientKey) || null,
    [unifiedClients, selectedClientKey]
  );

  const handleSelectUnifiedClient = (key: string) => {
    setSelectedClientKey(key);
    const found = unifiedClients.find((c) => c.key === key);
    if (!found) return;
    const primaryLawsuit = found.lawsuits[0] || null;
    const suggestedDesc = buildSuggestedFeeDescription(found, primaryLawsuit);
    setForm((prev) => ({
      ...prev,
      client_name: found.fullName,
      client_whatsapp: found.phone || '',
      process_number: primaryLawsuit?.process_number || '',
      description: prev.description.trim() ? prev.description : suggestedDesc,
    }));
  };

  const openNewAdvanceModalForPartner = (partner: PartnerAdvanceOption) => {
    setEditingEntry(null);
    setSelectedClientKey('');
    setForm({
      client_name: partner.shortLabel,
      client_whatsapp: '',
      process_number: '',
      description: 'Adiantamento emergencial (conta do escritório)',
      entry_type: 'adiantamento',
      amount: '',
      due_date: todayKey,
      status: 'pago',
      installmentsCount: '1',
      notes: '',
    });
    setShowModal(true);
  };

  const openEditModal = (entry: FinancialEntry) => {
    const { cleanNotes: noNfseNotes } = parseEntryNfse(entry.notes);
    const { cleanNotes } = parseCardDeductionMeta(noNfseNotes);
    setEditingEntry(entry);
    setForm({
      client_name: entry.client_name,
      client_whatsapp: entry.client_whatsapp || '',
      process_number: entry.process_number || '',
      description: entry.description,
      entry_type: entry.entry_type,
      amount: String(entry.amount),
      due_date: entry.due_date,
      status: entry.status,
      installmentsCount: '1',
      notes: cleanNotes,
    });
    setShowModal(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.client_name.trim() || !form.description.trim()) return;
    setSaving(true);

    const parsedAmount = parseMoneyInput(form.amount);
    const nowIso = new Date().toISOString();

    try {
      if (editingEntry) {
        const existingNfse = parseEntryNfse(editingEntry.notes).nfse;
        const existingCardMeta = parseCardDeductionMeta(editingEntry.notes).meta;
        let mergedNotes = form.notes.trim();
        if (form.entry_type === 'desconto_cartao' && existingCardMeta) {
          mergedNotes = attachCardDeductionMeta(mergedNotes, existingCardMeta);
        }
        if (existingNfse) {
          mergedNotes = attachEntryNfse(mergedNotes, existingNfse);
        }
        const resolvedInstallmentLabel =
          form.entry_type === 'desconto_cartao'
            ? editingEntry.installment_label || TYPE_LABELS.desconto_cartao
            : form.entry_type === 'adiantamento'
              ? buildPartnerAdvanceLabel(form.client_name.trim())
              : form.entry_type === 'alvara'
                ? 'Alvará (MLE)'
                : editingEntry.installment_label === 'Alvará (MLE)' ||
                    /^adiantamento\b/i.test(editingEntry.installment_label || '') ||
                    isPartnerCardInstallmentLabel(editingEntry.installment_label)
                  ? TYPE_LABELS[form.entry_type]
                  : editingEntry.installment_label || TYPE_LABELS[form.entry_type];

        const updatePayload = {
          client_name: form.client_name.trim(),
          client_whatsapp:
            form.entry_type === 'adiantamento' || form.entry_type === 'desconto_cartao'
              ? ''
              : form.client_whatsapp.trim(),
          process_number:
            form.entry_type === 'adiantamento' || form.entry_type === 'desconto_cartao'
              ? ''
              : form.process_number.trim(),
          description: form.description.trim(),
          entry_type: form.entry_type,
          amount: parsedAmount,
          due_date: form.due_date,
          status: form.status,
          paid_at: form.status === 'pago' ? (editingEntry.paid_at || todayKey) : null,
          installment_label: resolvedInstallmentLabel,
          notes: mergedNotes,
          updated_at: nowIso,
        };

        if (storageMode === 'supabase') {
          let { data, error } = await supabase
            .from('financial_entries')
            .update(updatePayload)
            .eq('id', editingEntry.id)
            .select()
            .single();

          // Fallback transparente caso a constraint CHECK no banco ainda não inclua 'alvara', 'adiantamento' ou 'desconto_cartao'
          if (
            error &&
            (form.entry_type === 'alvara' ||
              form.entry_type === 'adiantamento' ||
              form.entry_type === 'desconto_cartao') &&
            /check constraint|23514|entry_type/i.test(error.message || '')
          ) {
            const fallbackRes = await supabase
              .from('financial_entries')
              .update({
                ...updatePayload,
                entry_type:
                  form.entry_type === 'adiantamento' || form.entry_type === 'desconto_cartao'
                    ? 'despesa'
                    : 'exito',
                installment_label:
                  form.entry_type === 'desconto_cartao'
                    ? resolvedInstallmentLabel
                    : form.entry_type === 'adiantamento'
                      ? buildPartnerAdvanceLabel(form.client_name.trim())
                      : 'Alvará (MLE)',
              })
              .eq('id', editingEntry.id)
              .select()
              .single();
            data = fallbackRes.data;
            error = fallbackRes.error;
          }

          if (error) throw error;
          setEntries((prev) =>
            prev.map((item) =>
              item.id === editingEntry.id
                ? {
                    ...data,
                    entry_type: normalizeDbEntryType(data.entry_type, data.installment_label, data.notes),
                    amount: Number(data.amount),
                  }
                : item
            )
          );
        } else {
          const next = entries.map((item) =>
            item.id === editingEntry.id ? { ...item, ...updatePayload } : item
          );
          setEntries(next);
          saveLocal(next);
        }
      } else {
        const count = form.entry_type === 'parcela' ? Math.max(1, Math.min(36, parseInt(form.installmentsCount, 10) || 1)) : 1;
        const rowsToCreate = Array.from({ length: count }).map((_, idx) => {
          const due = addMonthsToDateKey(form.due_date, idx);
          const label =
            form.entry_type === 'adiantamento'
              ? buildPartnerAdvanceLabel(form.client_name.trim())
              : count > 1
                ? `Parcela ${idx + 1}/${count}`
                : TYPE_LABELS[form.entry_type];
          return {
            client_name: form.client_name.trim(),
            client_whatsapp: form.entry_type === 'adiantamento' ? '' : form.client_whatsapp.trim(),
            process_number: form.entry_type === 'adiantamento' ? '' : form.process_number.trim(),
            description: count > 1 ? `${form.description.trim()} (${idx + 1}/${count})` : form.description.trim(),
            entry_type: form.entry_type,
            amount: parsedAmount,
            due_date: due,
            status: idx === 0 ? form.status : 'pendente',
            paid_at: idx === 0 && form.status === 'pago' ? (form.due_date || todayKey) : null,
            installment_label: label,
            notes: form.notes.trim(),
          };
        });

        if (storageMode === 'supabase') {
          let { data, error } = await supabase
            .from('financial_entries')
            .insert(rowsToCreate)
            .select();

          // Fallback transparente caso a constraint CHECK no banco ainda não inclua 'alvara' ou 'adiantamento'
          if (
            error &&
            (form.entry_type === 'alvara' || form.entry_type === 'adiantamento') &&
            /check constraint|23514|entry_type/i.test(error.message || '')
          ) {
            const fallbackRows = rowsToCreate.map((r) => ({
              ...r,
              entry_type: (form.entry_type === 'adiantamento' ? 'despesa' : 'exito') as 'despesa' | 'exito',
              installment_label:
                form.entry_type === 'adiantamento'
                  ? buildPartnerAdvanceLabel(r.client_name)
                  : 'Alvará (MLE)',
            }));
            const fallbackRes = await supabase
              .from('financial_entries')
              .insert(fallbackRows)
              .select();
            data = fallbackRes.data;
            error = fallbackRes.error;
          }

          if (error) throw error;
          const mapped = (data || []).map((row: Record<string, unknown>) => ({
            ...(row as unknown as FinancialEntry),
            entry_type: normalizeDbEntryType(row.entry_type, row.installment_label, row.notes),
            amount: Number(row.amount || 0),
          }));
          setEntries((prev) => [...prev, ...mapped]);
        } else {
          const created: FinancialEntry[] = rowsToCreate.map((r, i) => ({
            id: `fin-${Date.now()}-${i}`,
            ...r,
            status: r.status as 'pendente' | 'pago',
            created_at: nowIso,
          }));
          const next = [...entries, ...created];
          setEntries(next);
          saveLocal(next);
        }
      }

      setShowModal(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao salvar lançamento: ' + msg);
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePaid = async (entry: FinancialEntry) => {
    const nextStatus: 'pendente' | 'pago' = entry.status === 'pago' ? 'pendente' : 'pago';
    const nextPaidAt = nextStatus === 'pago' ? todayKey : null;

    const prev = entries;
    const next = entries.map((e) =>
      e.id === entry.id ? { ...e, status: nextStatus, paid_at: nextPaidAt } : e
    );
    setEntries(next);

    if (storageMode === 'supabase') {
      const { error } = await supabase
        .from('financial_entries')
        .update({ status: nextStatus, paid_at: nextPaidAt, updated_at: new Date().toISOString() })
        .eq('id', entry.id);
      if (error) {
        alert('Erro ao atualizar status: ' + error.message);
        setEntries(prev);
      }
    } else {
      saveLocal(next);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Deseja excluir este lançamento financeiro?')) return;
    const prev = entries;
    const next = entries.filter((e) => e.id !== id);
    setEntries(next);
    setSelectedIds((prevSel) => prevSel.filter((item) => item !== id));

    if (storageMode === 'supabase') {
      const { error } = await supabase.from('financial_entries').delete().eq('id', id);
      if (error) {
        alert('Erro ao excluir lançamento: ' + error.message);
        setEntries(prev);
      }
    } else {
      saveLocal(next);
    }
  };

  const handleBulkDelete = async () => {
    const validIds = selectedIds.filter((id) => entries.some((e) => e.id === id));
    if (validIds.length === 0) return;
    if (!confirm(`Deseja excluir ${validIds.length} lançamento(s) selecionado(s) de uma vez?`)) {
      return;
    }
    const idSet = new Set(validIds);
    const prev = entries;
    const next = entries.filter((e) => !idSet.has(e.id));
    setEntries(next);
    setSelectedIds([]);

    if (storageMode === 'supabase') {
      const { error } = await supabase.from('financial_entries').delete().in('id', validIds);
      if (error) {
        alert('Erro ao excluir lançamentos em lote: ' + error.message);
        setEntries(prev);
      }
    } else {
      saveLocal(next);
    }
  };

  const handleDeleteAllUpcoming = async () => {
    if (allUpcoming.length === 0) return;
    if (
      !confirm(
        `Deseja excluir todos os ${allUpcoming.length} próximo(s) vencimento(s) futuros em aberto?`
      )
    ) {
      return;
    }
    const ids = allUpcoming.map((e) => e.id);
    const idSet = new Set(ids);
    const prev = entries;
    const next = entries.filter((e) => !idSet.has(e.id));
    setEntries(next);
    setSelectedIds((prevSel) => prevSel.filter((id) => !idSet.has(id)));

    if (storageMode === 'supabase') {
      const { error } = await supabase.from('financial_entries').delete().in('id', ids);
      if (error) {
        alert('Erro ao excluir próximos vencimentos: ' + error.message);
        setEntries(prev);
      }
    } else {
      saveLocal(next);
    }
  };

  const toggleSelectEntry = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredEntries.map((e) => e.id);
    const allSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleExportCsv = () => {
    const headers = ['Vencimento', 'Cliente', 'Processo', 'Descrição', 'Tipo', 'Valor', 'Status'];
    const rows = filteredEntries.map((e) => [
      e.due_date,
      `"${e.client_name.replace(/"/g, '""')}"`,
      `"${(e.process_number || '').replace(/"/g, '""')}"`,
      `"${e.description.replace(/"/g, '""')}"`,
      TYPE_LABELS[e.entry_type],
      isCashOutflowType(e.entry_type) ? -e.amount : e.amount,
      getDerivedStatus(e),
    ]);
    const csv = [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `honorarios-torres-silva-${allMonths ? 'todos' : monthFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasSamples = entries.some((e) => e.id.startsWith('fin-sample-'));

  // Helper: gera e persiste parcelas mensais de um contrato recorrente em financial_entries
  const insertFinancialRows = async (
    rowsToCreate: Array<{
      client_name: string;
      client_whatsapp: string;
      process_number: string;
      description: string;
      entry_type: FinancialEntryType;
      amount: number;
      due_date: string;
      status: 'pendente' | 'pago';
      paid_at: string | null;
      installment_label: string;
      notes: string;
    }>
  ) => {
    const nowIso = new Date().toISOString();
    if (storageMode === 'supabase') {
      let { data, error } = await supabase
        .from('financial_entries')
        .insert(rowsToCreate)
        .select();

      // Fallback transparente caso algum item seja 'alvara', 'adiantamento' ou 'desconto_cartao' e o banco ainda não tenha o CHECK atualizado
      if (
        error &&
        rowsToCreate.some(
          (r) =>
            r.entry_type === 'alvara' ||
            r.entry_type === 'adiantamento' ||
            r.entry_type === 'desconto_cartao'
        ) &&
        /check constraint|23514|entry_type/i.test(error.message || '')
      ) {
        const fallbackRows = rowsToCreate.map((r) => {
          if (r.entry_type === 'alvara') {
            return { ...r, entry_type: 'exito' as const, installment_label: 'Alvará (MLE)' };
          }
          if (r.entry_type === 'adiantamento') {
            return {
              ...r,
              entry_type: 'despesa' as const,
              installment_label: buildPartnerAdvanceLabel(r.client_name),
            };
          }
          if (r.entry_type === 'desconto_cartao') {
            return {
              ...r,
              entry_type: 'despesa' as const,
              installment_label: r.installment_label || TYPE_LABELS.desconto_cartao,
            };
          }
          return r;
        });
        const fallbackRes = await supabase
          .from('financial_entries')
          .insert(fallbackRows)
          .select();
        data = fallbackRes.data;
        error = fallbackRes.error;
      }

      if (error) throw error;
      const mapped = (data || []).map((row: Record<string, unknown>) => ({
        ...(row as unknown as FinancialEntry),
        entry_type: normalizeDbEntryType(row.entry_type, row.installment_label, row.notes),
        amount: Number(row.amount || 0),
      }));
      setEntries((prev) => [...prev, ...mapped]);
    } else {
      const created: FinancialEntry[] = rowsToCreate.map((r, i) => ({
        id: `fin-ret-${Date.now()}-${i}`,
        ...r,
        created_at: nowIso,
      }));
      const next = [...entries, ...created];
      setEntries(next);
      saveLocal(next);
    }
  };

  const handleCreateRetainerContract = async (params: {
    contract: Omit<RetainerContract, 'id' | 'created_at'>;
    generateInstallments: boolean;
    markPastMonthsPaid: boolean;
  }) => {
    const nowIso = new Date().toISOString();
    let created: RetainerContract;

    if (retainerStorageMode === 'supabase') {
      const { data, error } = await supabase
        .from('retainer_contracts')
        .insert(params.contract)
        .select()
        .single();
      if (error) {
        created = { id: `ret-${Date.now()}`, ...params.contract, created_at: nowIso };
        const next = [created, ...retainerContracts];
        setRetainerContracts(next);
        saveLocalRetainers(next);
      } else {
        created = {
          ...(data as RetainerContract),
          monthly_value: Number(data.monthly_value || 0),
          hours_budget: data.hours_budget === null ? null : Number(data.hours_budget),
          extra_hour_rate: Number(data.extra_hour_rate || 0),
          hours_used_current_month: Number(data.hours_used_current_month || 0),
        };
        setRetainerContracts((prev) => [created, ...prev]);
      }
    } else {
      created = { id: `ret-${Date.now()}`, ...params.contract, created_at: nowIso };
      const next = [created, ...retainerContracts];
      setRetainerContracts(next);
      saveLocalRetainers(next);
    }

    if (params.generateInstallments) {
      const dueDates = buildMonthlyDueDates({
        startDateKey: created.start_date,
        dueDay: created.due_day,
        durationMonths: created.duration_months,
      });
      const rows = dueDates.map((due, idx) => {
        const isPast = params.markPastMonthsPaid && due < todayKey;
        return {
          client_name: created.client_name,
          client_whatsapp: created.client_whatsapp,
          process_number: '',
          description: `Mensalidade ${created.plan_name} (${idx + 1}/${dueDates.length})`,
          entry_type: 'parcela' as FinancialEntryType,
          amount: created.monthly_value,
          due_date: due,
          status: (isPast ? 'pago' : 'pendente') as 'pago' | 'pendente',
          paid_at: isPast ? due : null,
          installment_label: `${created.plan_name} ${idx + 1}/${dueDates.length}`,
          notes: `Contrato mensal ${created.plan_name} • Vigência ${created.start_date} a ${created.end_date}`,
        };
      });
      await insertFinancialRows(rows);
    }
  };

  const handleUpdateRetainerContract = async (id: string, patch: Partial<RetainerContract>) => {
    const withTs = { ...patch, updated_at: new Date().toISOString() };
    const next = retainerContracts.map((c) => (c.id === id ? { ...c, ...withTs } : c));
    setRetainerContracts(next);
    if (retainerStorageMode === 'supabase' && !id.startsWith('ret-')) {
      const { error } = await supabase.from('retainer_contracts').update(withTs).eq('id', id);
      if (error) saveLocalRetainers(next);
    } else {
      saveLocalRetainers(next);
    }
  };

  const handleDeleteRetainerContract = async (id: string) => {
    if (!confirm('Deseja excluir este contrato recorrente? (Os lançamentos financeiros já gerados permanecem intactos.)')) {
      return;
    }
    const next = retainerContracts.filter((c) => c.id !== id);
    setRetainerContracts(next);
    if (retainerStorageMode === 'supabase' && !id.startsWith('ret-')) {
      await supabase.from('retainer_contracts').delete().eq('id', id);
    } else {
      saveLocalRetainers(next);
    }
  };

  const handleRenewRetainerContract = async (contract: RetainerContract) => {
    if (
      !confirm(
        `Renovar o contrato "${contract.client_name} (${contract.plan_name})" por mais ${contract.duration_months} meses e gerar automaticamente as próximas ${contract.duration_months} mensalidades?`
      )
    ) {
      return;
    }
    const prevEnd = parseLocalDate(contract.end_date);
    const nextStart = toDateKey(new Date(prevEnd.getFullYear(), prevEnd.getMonth(), prevEnd.getDate() + 1));
    const nextEnd = computeContractEndDate(nextStart, contract.duration_months);

    await handleUpdateRetainerContract(contract.id, {
      start_date: nextStart,
      end_date: nextEnd,
      status: 'ativo',
    });

    const dueDates = buildMonthlyDueDates({
      startDateKey: nextStart,
      dueDay: contract.due_day,
      durationMonths: contract.duration_months,
    });
    const rows = dueDates.map((due, idx) => ({
      client_name: contract.client_name,
      client_whatsapp: contract.client_whatsapp,
      process_number: '',
      description: `Renovação ${contract.plan_name} (${idx + 1}/${dueDates.length})`,
      entry_type: 'parcela' as FinancialEntryType,
      amount: contract.monthly_value,
      due_date: due,
      status: 'pendente' as const,
      paid_at: null,
      installment_label: `${contract.plan_name} ${idx + 1}/${dueDates.length}`,
      notes: `Renovação contratual • Vigência ${nextStart} a ${nextEnd}`,
    }));
    await insertFinancialRows(rows);
    alert(`Contrato renovado até ${parseLocalDate(nextEnd).toLocaleDateString('pt-BR')} e ${dueDates.length} novas mensalidades lançadas!`);
  };

  const handleBillExtraHours = async (
    contract: RetainerContract,
    extraHours: number,
    extraValue: number
  ) => {
    if (
      !confirm(
        `Lançar ${extraHours}h excedentes (${formatCurrency(extraValue)}) para ${contract.client_name} na aba Lançamentos & Caixa?`
      )
    ) {
      return;
    }
    await insertFinancialRows([
      {
        client_name: contract.client_name,
        client_whatsapp: contract.client_whatsapp,
        process_number: '',
        description: `Horas excedentes ${contract.plan_name} (+${extraHours}h • ${currentMonthKey})`,
        entry_type: 'parcela',
        amount: extraValue,
        due_date: todayKey,
        status: 'pendente',
        paid_at: null,
        installment_label: `Hora Extra (${extraHours}h)`,
        notes: `Cobrança de ${extraHours}h excedentes ao budget de ${contract.hours_budget}h/mês`,
      },
    ]);
    alert('Lançamento de horas excedentes criado em Lançamentos & Caixa!');
  };

  const handleConfirmBankReconciliation = async (
    selectedItems: ReconciledTransactionItem[]
  ): Promise<{ settledCount: number; createdCount: number }> => {
    const settleItems = selectedItems.filter(
      (i) => i.action === 'settle_existing' && i.matchedEntryId
    );
    const createItems = selectedItems.filter(
      (i) => i.action !== 'settle_existing' || !i.matchedEntryId
    );

    const nowIso = new Date().toISOString();
    let settledCount = 0;

    // 1. Dá baixa automática nas parcelas em aberto conciliadas
    if (settleItems.length > 0) {
      const updatesById = new Map<string, { paid_at: string; notes: string }>();
      for (const item of settleItems) {
        const targetId = item.matchedEntryId!;
        const existing = entries.find((e) => e.id === targetId);
        const tag = buildBankTxTag(item.tx.fitId);
        const mergedNotes = existing?.notes?.includes(tag)
          ? existing.notes
          : [existing?.notes, `Conciliado via Extrato ${tag}`].filter(Boolean).join(' • ');
        updatesById.set(targetId, { paid_at: item.tx.date, notes: mergedNotes });
      }

      if (storageMode === 'supabase') {
        for (const [id, patch] of updatesById.entries()) {
          const { error } = await supabase
            .from('financial_entries')
            .update({
              status: 'pago',
              paid_at: patch.paid_at,
              notes: patch.notes,
              updated_at: nowIso,
            })
            .eq('id', id);
          if (error) throw error;
          settledCount += 1;
        }
        setEntries((prev) =>
          prev.map((e) => {
            const patch = updatesById.get(e.id);
            return patch ? { ...e, status: 'pago', paid_at: patch.paid_at, notes: patch.notes } : e;
          })
        );
      } else {
        const next = entries.map((e) => {
          const patch = updatesById.get(e.id);
          return patch ? { ...e, status: 'pago' as const, paid_at: patch.paid_at, notes: patch.notes } : e;
        });
        setEntries(next);
        saveLocal(next);
        settledCount = updatesById.size;
      }
    }

    // 2. Insere novos lançamentos (já marcados como recebidos/pagos na data do extrato)
    let createdCount = 0;
    if (createItems.length > 0) {
      const rowsToInsert = createItems.map((item) => ({
        client_name: item.clientName.trim() || item.tx.counterparty,
        client_whatsapp: item.clientWhatsapp.trim(),
        process_number: item.processNumber.trim(),
        description: item.description.trim() || item.tx.description,
        entry_type: item.entryType,
        amount: Math.abs(item.tx.amount),
        due_date: item.tx.date,
        status: 'pago' as const,
        paid_at: item.tx.date,
        installment_label:
          item.entryType === 'adiantamento'
            ? buildPartnerAdvanceLabel(item.clientName.trim() || item.tx.counterparty)
            : item.entryType === 'alvara'
              ? 'Alvará (MLE)'
              : TYPE_LABELS[item.entryType],
        notes: `Importado via Extrato Bancário (${item.tx.sourceFormat.toUpperCase()}) ${buildBankTxTag(item.tx.fitId)}`,
      }));
      await insertFinancialRows(rowsToInsert);
      createdCount = rowsToInsert.length;
    }

    return { settledCount, createdCount };
  };

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
            Controle de Honorários
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {storageMode === 'local' && entries.length === 0 && (
            <button
              onClick={() => {
                const samples = buildSampleEntries();
                setEntries(samples);
                saveLocal(samples);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#b8975a]" />
              <span>Carregar exemplos</span>
            </button>
          )}
          {hasSamples && (
            <button
              onClick={() => {
                const next = entries.filter((e) => !e.id.startsWith('fin-sample-'));
                setEntries(next);
                if (storageMode === 'local') saveLocal(next);
              }}
              className="text-xs font-semibold px-3 py-2 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 cursor-pointer"
            >
              Limpar exemplos
            </button>
          )}
          <button
            onClick={() => setShowBankImportModal(true)}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2.5 rounded-xl bg-purple-600/10 hover:bg-purple-600/20 text-purple-700 dark:text-purple-300 border border-purple-500/30 cursor-pointer transition-colors"
          >
            <Landmark className="h-3.5 w-3.5" />
            <span>Importar Extrato Nubank (OFX/CSV)</span>
          </button>
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-800 hover:border-[#b8975a] text-slate-700 dark:text-slate-300 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar Excel/CSV</span>
          </button>
          <button
            onClick={() => {
              setActiveView('contratos');
              setOpenNewContractModal(true);
            }}
            className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/40 font-bold text-xs sm:text-sm px-3.5 py-2.5 rounded-xl shadow-sm cursor-pointer"
          >
            <Repeat className="h-4 w-4" />
            <span>+ Contrato Mensal</span>
          </button>
          <button
            onClick={openNewModal}
            className="inline-flex items-center gap-2 bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-sm px-4 py-2.5 rounded-xl shadow-md cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Novo Lançamento</span>
          </button>
        </div>
      </div>

      {/* Sub-abas: Lançamentos & Caixa vs Contratos Mensais (Assessoria / Planos T&S) */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveView('lancamentos')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeView === 'lancamentos'
              ? 'bg-[#111111] text-[#e2c690] border border-[#b8975a]/50 shadow-sm'
              : 'bg-white dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50'
          }`}
        >
          <Wallet className="h-4 w-4" />
          <span>Lançamentos &amp; Caixa ({entries.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveView('contratos')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeView === 'contratos'
              ? 'bg-[#111111] text-[#e2c690] border border-[#b8975a]/50 shadow-sm'
              : 'bg-white dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50'
          }`}
        >
          <Repeat className="h-4 w-4" />
          <span>Contratos Mensais — Planos T&amp;S ({retainerContracts.length})</span>
        </button>
      </div>

      {activeView === 'contratos' ? (
        <ContratosMensaisTab
          contracts={retainerContracts}
          clients={unifiedClients}
          todayKey={todayKey}
          currentMonthKey={currentMonthKey}
          pixKey={pixKey}
          officeName={officeName}
          showNewModalExternal={openNewContractModal}
          onCloseNewModalExternal={() => setOpenNewContractModal(false)}
          onCreateContract={handleCreateRetainerContract}
          onUpdateContract={handleUpdateRetainerContract}
          onDeleteContract={handleDeleteRetainerContract}
          onRenewContract={handleRenewRetainerContract}
          onBillExtraHours={handleBillExtraHours}
        />
      ) : (
        <>

      {/* Banner Modo Local */}
      {storageMode === 'local' && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Modo local ativo:</strong> execute <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">src/lib/fase2_schema.sql</code> no SQL Editor do Supabase para salvar seus lançamentos na nuvem.
          </div>
        </div>
      )}

      {/* 5 KPIs: Recebido no Mês -> Saldo Disponível -> Despesas do Mês -> A Receber no Mês -> Atrasado (Total) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Recebido no Mês</span>
          <span className="block text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 whitespace-nowrap">
            {loading ? '...' : formatCurrency(kpis.recebidoMes)}
          </span>
          <span className="text-xs text-slate-400">{kpis.recebidoCount} lançamento(s) recebidos</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-sky-600 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Saldo Disponível</span>
          <span
            className={`block text-xl sm:text-2xl font-bold mt-1 whitespace-nowrap ${
              kpis.saldoDisponivel < 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-sky-700 dark:text-sky-400'
            }`}
          >
            {loading ? '...' : formatCurrency(kpis.saldoDisponivel)}
          </span>
          <span className="block text-xs text-slate-400">
            {kpis.adiantamentosPagosMes > 0
              ? 'Em conta (após despesas e adiant.)'
              : 'Em conta após despesas pagas'}
          </span>
          {(kpis.adiantamentosPagosMes > 0 || kpis.descontosCartaoTotalMes > 0) && (
            <span className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/25">
              Base rateio: {formatCurrency(kpis.baseRateioMes)}
            </span>
          )}
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Despesas do Mês</span>
          <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1 whitespace-nowrap">
            {loading ? '...' : formatCurrency(kpis.despesasMes)}
          </span>
          <span className="block text-xs text-slate-400">
            {kpis.descontosCartaoEmbutidos > 0
              ? `Fatura bruta ${formatCurrency(kpis.despesasBrutasMes)} (− ${formatCurrency(kpis.descontosCartaoEmbutidos)} cartão sócio)`
              : `${kpis.despesasCount} despesa(s) • ${kpis.despesasAPagar} a pagar`}
          </span>
          {(kpis.adiantamentosCount > 0 || kpis.descontosCartaoCount > 0) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {kpis.adiantamentosCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setStatusFilter(statusFilter === 'adiantamentos' ? 'todos' : 'adiantamentos')
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30 hover:bg-violet-500/25 cursor-pointer transition-colors"
                >
                  <span>Adiant. Sócios: {formatCurrency(kpis.adiantamentosMes)}</span>
                  <span>({kpis.adiantamentosCount})</span>
                </button>
              )}
              {kpis.descontosCartaoCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setStatusFilter(
                      statusFilter === 'descontos_cartao' ? 'todos' : 'descontos_cartao'
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 cursor-pointer transition-colors"
                >
                  <span>Cartão PJ: {formatCurrency(kpis.descontosCartaoTotalMes)}</span>
                  <span>({kpis.descontosCartaoCount})</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-700 dark:border-t-slate-400 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">A Receber no Mês</span>
          <span className="block text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1 whitespace-nowrap">
            {loading ? '...' : formatCurrency(kpis.aReceberMes)}
          </span>
          <span className="text-xs text-slate-400">{kpis.aReceberCount} em aberto, dentro do prazo</span>
        </div>

        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-red-500 border-x border-b border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Atrasado (Total)</span>
          <span className="block text-xl sm:text-2xl font-bold text-red-600 dark:text-red-400 mt-1 whitespace-nowrap">
            {loading ? '...' : formatCurrency(kpis.atrasadoTotal)}
          </span>
          <span className="text-xs text-slate-400">{kpis.atrasadoCount} vencido(s) sem pagamento</span>
        </div>
      </div>

      {/* Layout Principal: Lançamentos (2 cols) + Gráfico & Próximos (1 col) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Tabela de Lançamentos */}
        <div className="xl:col-span-2 bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-lg font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Wallet className="h-5 w-5 text-[#b8975a]" />
              <span>Lançamentos</span>
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="month"
                disabled={allMonths}
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 disabled:opacity-40"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allMonths}
                  onChange={(e) => setAllMonths(e.target.checked)}
                  className="accent-[#b8975a]"
                />
                <span>todos os meses</span>
              </label>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
            >
              <option value="todos">Todos os status</option>
              <option value="atrasado">Atrasados</option>
              <option value="a_receber">A receber</option>
              <option value="recebido">Recebidos</option>
              <option value="alvara">Somente Alvará (MLE)</option>
              <option value="despesas">Somente Despesas</option>
              <option value="adiantamentos">Somente Adiantamentos (Sócios)</option>
              <option value="descontos_cartao">Somente Cartão PJ (Sócios)</option>
            </select>

            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar cliente, processo ou descrição..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
            </div>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs">
              <span className="font-semibold text-red-700 dark:text-red-300">
                {selectedIds.length} lançamento(s) selecionado(s)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-2.5 py-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Limpar seleção
                </button>
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Excluir selecionados</span>
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 pr-2 w-7">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos os lançamentos visíveis"
                      checked={
                        filteredEntries.length > 0 &&
                        filteredEntries.every((e) => selectedIds.includes(e.id))
                      }
                      onChange={toggleSelectAllFiltered}
                      className="accent-[#b8975a] cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 pr-3">Vencimento</th>
                  <th className="py-2.5 pr-3">Cliente / Processo</th>
                  <th className="py-2.5 pr-3">Tipo</th>
                  <th className="py-2.5 pr-3 text-right">Valor</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      Carregando lançamentos...
                    </td>
                  </tr>
                ) : filteredEntries.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      <p>Nenhum lançamento encontrado para este período/filtro.</p>
                      {!allMonths && entries.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAllMonths(true);
                            setStatusFilter('todos');
                            setSearchTerm('');
                          }}
                          className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b8975a]/15 hover:bg-[#b8975a]/25 text-[#8c6b39] dark:text-[#e2c690] font-bold text-xs cursor-pointer"
                        >
                          Ver todos os meses ({entries.length} lançamento{entries.length > 1 ? 's' : ''})
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((entry) => {
                    const st = getDerivedStatus(entry);
                    const isExpense = entry.entry_type === 'despesa';
                    const isAdvance = entry.entry_type === 'adiantamento';
                    const isCardDiscount = entry.entry_type === 'desconto_cartao';
                    const isOutflow = isCashOutflowType(entry.entry_type);
                    const isOverdue = st === 'atrasado';
                    const waUrl = formatWhatsAppUrl(entry.client_whatsapp, buildBillingMessage(entry));
                    const { nfse: entryNfse } = parseEntryNfse(entry.notes);

                    return (
                      <tr
                        key={entry.id}
                        className={`transition-colors ${
                          isOverdue
                            ? 'bg-red-50/70 dark:bg-red-950/20'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                        }`}
                      >
                        <td className="py-3 pr-2 w-7">
                          <input
                            type="checkbox"
                            aria-label={`Selecionar ${entry.description}`}
                            checked={selectedIds.includes(entry.id)}
                            onChange={() => toggleSelectEntry(entry.id)}
                            className="accent-[#b8975a] cursor-pointer"
                          />
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap font-mono text-slate-600 dark:text-slate-300">
                          {parseLocalDate(entry.due_date).toLocaleDateString('pt-BR')}
                        </td>
                        <td className="py-3 pr-3 min-w-[180px]">
                          <span className="block font-bold text-slate-900 dark:text-white">
                            {entry.client_name}
                          </span>
                          <span className="block text-[11px] text-slate-500 truncate max-w-[260px]">
                            {entry.process_number ? `${entry.process_number} • ` : ''}
                            {entry.description}
                          </span>
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              isCardDiscount
                                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25'
                                : isAdvance
                                  ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/25'
                                  : isExpense
                                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                    : entry.entry_type === 'alvara'
                                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                      : entry.entry_type === 'exito'
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690]'
                            }`}
                          >
                            {TYPE_LABELS[entry.entry_type]}
                          </span>
                        </td>
                        <td
                          className={`py-3 pr-3 text-right whitespace-nowrap font-bold ${
                            isOverdue
                              ? 'text-red-600 dark:text-red-400'
                              : isCardDiscount
                                ? 'text-amber-700 dark:text-amber-300'
                                : isAdvance
                                  ? 'text-violet-700 dark:text-violet-300'
                                  : isExpense
                                    ? 'text-slate-600 dark:text-slate-400'
                                    : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {isOutflow ? `- ${formatCurrency(entry.amount)}` : formatCurrency(entry.amount)}
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap">
                          {st === 'recebido' && (
                            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              Recebido
                            </span>
                          )}
                          {st === 'paga' && (
                            <span className="text-[11px] font-bold text-slate-500">Paga</span>
                          )}
                          {st === 'retirado' && (
                            <span className="text-[11px] font-bold text-violet-600 dark:text-violet-400">
                              Retirado
                            </span>
                          )}
                          {st === 'desconto' && (
                            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                              Desconto rateio
                            </span>
                          )}
                          {st === 'programado' && (
                            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              Programado
                            </span>
                          )}
                          {st === 'atrasado' && (
                            <span className="text-[11px] font-bold text-red-600 dark:text-red-400">
                              • Atrasado
                            </span>
                          )}
                          {st === 'a_receber' && (
                            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              A receber
                            </span>
                          )}
                          {st === 'a_pagar' && (
                            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              A pagar
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {!isOutflow && (
                              <button
                                type="button"
                                onClick={() => setNfseModalEntry(entry)}
                                title={
                                  entryNfse
                                    ? `NFS-e nº ${entryNfse.numeroNfse} emitida (${entryNfse.environment}) — clique para ver DANFSe/XML`
                                    : 'Emitir NFS-e Nacional (Gov.br)'
                                }
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                                  entryNfse
                                    ? entryNfse.environment === 'homologacao'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 hover:bg-amber-500/25'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/25'
                                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-[#0f172a] hover:text-[#e2c690] border border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                <Receipt className="h-3 w-3" />
                                <span>
                                  {entryNfse
                                    ? entryNfse.environment === 'homologacao'
                                      ? `NF #${entryNfse.numeroNfse} (T)`
                                      : `NF #${entryNfse.numeroNfse}`
                                    : 'NF'}
                                </span>
                              </button>
                            )}
                            {!isOutflow && entry.status === 'pendente' && (
                              <>
                                <button
                                  onClick={() => handleCopyBilling(entry)}
                                  title="Copiar mensagem de cobrança"
                                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-[#b8975a] cursor-pointer"
                                >
                                  {copiedId === entry.id ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                {waUrl && (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Enviar cobrança no WhatsApp"
                                    className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 text-emerald-600 hover:text-white transition-colors"
                                  >
                                    <MessageCircle className="h-3.5 w-3.5" />
                                  </a>
                                )}
                              </>
                            )}
                            <button
                              onClick={() => handleTogglePaid(entry)}
                              title={entry.status === 'pago' ? 'Desfazer baixa' : 'Marcar como recebido/pago'}
                              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                                entry.status === 'pago'
                                  ? 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400'
                                  : 'bg-emerald-500/10 hover:bg-emerald-600 text-emerald-600 hover:text-white'
                              }`}
                            >
                              {entry.status === 'pago' ? (
                                <RotateCcw className="h-3.5 w-3.5" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              onClick={() => openEditModal(entry)}
                              title="Editar"
                              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(entry.id)}
                              title="Excluir"
                              className="p-1.5 rounded-lg hover:bg-red-500/10 text-slate-400 hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              {filteredEntries.length} lançamento(s) • saldo líquido filtrado:{' '}
              <strong className="text-slate-900 dark:text-white">{formatCurrency(filteredNetTotal)}</strong>
            </span>
            <span className="text-[11px]">
              Clique no ícone do WhatsApp ou Copiar para enviar cobrança pronta ao cliente.
            </span>
          </div>
        </div>

        {/* Coluna Direita: Gráfico 6 meses + PIX + Próximos Vencimentos */}
        <div className="space-y-5">
          {/* Gráfico Últimos 6 Meses */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white">
                Últimos 6 meses
              </h3>
              <div className="flex items-center gap-3 text-[10px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-[#b8975a]" /> Recebido
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-slate-400" /> Despesas
                </span>
              </div>
            </div>

            <div className="h-40 flex items-end justify-between gap-2 pt-4">
              {chartData.months.map((m) => {
                const recPct = Math.round((m.recebido / chartData.maxVal) * 100);
                const despPct = Math.round((m.despesas / chartData.maxVal) * 100);
                return (
                  <div key={m.key} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="text-[9px] font-semibold text-slate-500">
                      {m.recebido > 0 ? `${(m.recebido / 1000).toFixed(1)}k` : '—'}
                    </span>
                    <div className="w-full flex items-end justify-center gap-1 h-28">
                      <div
                        title={`Recebido: ${formatCurrency(m.recebido)}`}
                        style={{ height: `${Math.max(m.recebido > 0 ? 8 : 2, recPct)}%` }}
                        className="w-3.5 rounded-t bg-[#b8975a] transition-all"
                      />
                      <div
                        title={`Despesas: ${formatCurrency(m.despesas)}`}
                        style={{ height: `${Math.max(m.despesas > 0 ? 8 : 2, despPct)}%` }}
                        className="w-2.5 rounded-t bg-slate-300 dark:bg-slate-700 transition-all"
                      />
                    </div>
                    <span className="text-[10px] font-semibold uppercase text-slate-500">{m.label}</span>
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Recebido em 6 meses</span>
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(chartData.totalRecebido6m)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Despesas em 6 meses</span>
                <strong className="text-slate-700 dark:text-slate-300">
                  {formatCurrency(chartData.totalDespesas6m)}
                </strong>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">Média mensal líquida</span>
                <strong className="text-slate-900 dark:text-white">
                  {formatCurrency(chartData.mediaMensalLiquida)}
                </strong>
              </div>
            </div>
          </div>

          {/* Chave PIX para cobranças */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              Chave PIX do Escritório (para cobrança WhatsApp)
            </label>
            <input
              type="text"
              value={pixKey}
              onChange={(e) => {
                setPixKey(e.target.value);
                try {
                  localStorage.setItem(PIX_STORAGE_KEY, e.target.value);
                } catch {
                  // ignora
                }
              }}
              placeholder="CNPJ, e-mail ou celular PIX da Torres & Silva"
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
            />
          </div>

          {/* Próximos Vencimentos */}
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-serif font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[#b8975a]" />
                <span>Próximos vencimentos</span>
                {allUpcoming.length > 0 && (
                  <span className="text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                    {allUpcoming.length}
                  </span>
                )}
              </h3>
              {allUpcoming.length > 0 && (
                <button
                  type="button"
                  onClick={handleDeleteAllUpcoming}
                  title="Excluir todos os próximos vencimentos em aberto"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer transition-colors"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Excluir todos</span>
                </button>
              )}
            </div>
            {upcoming.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhum recebimento futuro em aberto.</p>
            ) : (
              <div className="space-y-2.5">
                {upcoming.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        {u.client_name}
                      </span>
                      <span className="block text-[10px] text-slate-400 truncate">
                        {parseLocalDate(u.due_date).toLocaleDateString('pt-BR')} • {u.installment_label || u.description}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {formatCurrency(u.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDelete(u.id)}
                        title="Excluir este vencimento"
                        className="p-1 rounded-md hover:bg-red-500/10 text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
                {allUpcoming.length > upcoming.length && (
                  <p className="text-[10px] text-slate-400 text-center pt-1">
                    + {allUpcoming.length - upcoming.length} vencimento(s) futuro(s) adicionais
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Prestação de Contas — Rateio 50/50 entre Sócios */}
          <PrestacaoContasPanel
            report={accountabilityReport}
            partnerOptions={partnerOptions}
            onCreateCardDeductions={insertFinancialRows}
            onOpenNewAdvanceForPartner={openNewAdvanceModalForPartner}
            onEditEntry={openEditModal}
            onDeleteEntry={handleDelete}
          />
        </div>
      </div>
        </>
      )}

      {/* Modal Novo / Editar Lançamento */}
      {showModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setShowModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-2">
              {editingEntry ? 'Editar Lançamento' : 'Novo Lançamento Financeiro'}
            </h3>

            {!editingEntry && form.entry_type !== 'adiantamento' && (
              <div className="mb-4 p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-[#b8975a]/40 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-700 dark:text-slate-200">
                  É mensalidade fixa de <strong>Plano T&amp;S (Assessoria)</strong>?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setActiveView('contratos');
                    setOpenNewContractModal(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#111111] text-[#e2c690] font-bold text-[11px] cursor-pointer shrink-0"
                >
                  Cadastrar Contrato Mensal →
                </button>
              </div>
            )}

            <form onSubmit={handleSaveEntry} className="space-y-3.5">
              {/* Tipo */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {(['entrada', 'parcela', 'exito', 'alvara', 'despesa', 'adiantamento'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      if (t === 'adiantamento') {
                        const alreadyPartner = partnerOptions.some(
                          (p) => p.shortLabel === form.client_name || p.fullName === form.client_name
                        );
                        const defaultPartner = partnerOptions[0]?.shortLabel || 'Dr. Washington';
                        setSelectedClientKey('');
                        setForm((prev) => ({
                          ...prev,
                          entry_type: 'adiantamento',
                          client_name: alreadyPartner ? prev.client_name : defaultPartner,
                          client_whatsapp: '',
                          process_number: '',
                          description:
                            prev.description.trim() || 'Adiantamento emergencial (conta do escritório)',
                          status: editingEntry ? prev.status : 'pago',
                        }));
                      } else {
                        setForm((prev) => ({
                          ...prev,
                          entry_type: t,
                          client_name:
                            prev.entry_type === 'adiantamento' && !editingEntry ? '' : prev.client_name,
                          description:
                            prev.entry_type === 'adiantamento' &&
                            prev.description === 'Adiantamento emergencial (conta do escritório)'
                              ? ''
                              : prev.description,
                        }));
                      }
                    }}
                    className={`py-2 px-2 text-[11px] font-bold rounded-lg border cursor-pointer transition-colors ${
                      form.entry_type === t
                        ? t === 'adiantamento'
                          ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                          : t === 'despesa'
                            ? 'bg-slate-800 text-white border-slate-800'
                            : t === 'alvara'
                              ? 'bg-sky-600 text-white border-sky-600'
                              : 'bg-[#b8975a] text-[#111111] border-[#b8975a]'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-[#b8975a]/50'
                    }`}
                  >
                    {TYPE_LABELS[t]}
                  </button>
                ))}
              </div>

              {form.entry_type === 'adiantamento' ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-violet-50/70 dark:bg-violet-950/25 border border-violet-200/80 dark:border-violet-800/50 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold uppercase text-violet-800 dark:text-violet-300 flex items-center gap-1.5">
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Sócio que realizou a retirada *</span>
                      </label>
                      <span className="text-[10px] font-semibold text-violet-600 dark:text-violet-400">
                        Abatido no rateio mensal
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {partnerOptions.map((partner) => {
                        const isSelected =
                          form.client_name === partner.shortLabel ||
                          form.client_name === partner.fullName;
                        return (
                          <button
                            key={partner.id}
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({ ...prev, client_name: partner.shortLabel }))
                            }
                            className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                                : 'bg-white dark:bg-[#161a24] text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-violet-400'
                            }`}
                          >
                            <span className="block text-xs font-extrabold">{partner.shortLabel}</span>
                            <span
                              className={`block text-[10px] truncate mt-0.5 ${
                                isSelected ? 'text-violet-100' : 'text-slate-400'
                              }`}
                            >
                              {partner.fullName}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                      <label className="block text-[11px] font-bold uppercase text-slate-500">
                        Motivo / Descrição do Adiantamento *
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {[
                          'Emergência pessoal',
                          'Adiantamento mensal',
                          'Retirada PIX conta PJ',
                        ].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setForm((prev) => ({ ...prev, description: preset }))}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-violet-500/15 hover:text-violet-700 dark:hover:text-violet-300 cursor-pointer transition-colors"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="text"
                      required
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      placeholder="Ex: Adiantamento emergencial, Retirada PIX..."
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-violet-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Observações p/ Prestação de Contas (opcional)
                    </label>
                    <input
                      type="text"
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="Ex: Descontar integralmente no fechamento do mês"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-violet-500"
                    />
                  </div>
                </div>
              ) : (
                <>
                  {unifiedClients.length > 0 && !editingEntry && (
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                        Importar cliente cadastrado / Pasta do Cliente (preenchimento automático)
                      </label>
                      <select
                        value={selectedClientKey}
                        onChange={(e) => handleSelectUnifiedClient(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      >
                        <option value="">Selecione um cliente para preencher WhatsApp e Processo...</option>
                        {unifiedClients.map((c) => {
                          const tags: string[] = [];
                          if (c.phone) tags.push('WhatsApp');
                          if (c.lawsuits.length > 0) {
                            tags.push(`${c.lawsuits.length} proc.`);
                          }
                          const suffix = tags.length > 0 ? ` — ${tags.join(' • ')}` : '';
                          return (
                            <option key={c.key} value={c.key}>
                              {c.fullName}
                              {suffix}
                            </option>
                          );
                        })}
                      </select>
                      {selectedUnifiedClient && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                            Dados sincronizados: {selectedUnifiedClient.sources.join(' + ')}
                          </span>
                          {selectedUnifiedClient.lawsuits.length > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] font-semibold">
                              {selectedUnifiedClient.lawsuits.length} processo(s) vinculado(s)
                            </span>
                          )}
                          {selectedUnifiedClient.opposingParty && (
                            <span className="text-slate-500 truncate max-w-[260px]">
                              vs. {selectedUnifiedClient.opposingParty}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                        {form.entry_type === 'despesa' ? 'Cliente / Centro de Custo *' : 'Nome do Cliente *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={form.client_name}
                        onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                        placeholder="Ex: Maria Aparecida"
                        className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                        WhatsApp (para cobrança)
                      </label>
                      <input
                        type="text"
                        value={form.client_whatsapp}
                        onChange={(e) => setForm({ ...form, client_whatsapp: e.target.value })}
                        placeholder="(11) 99999-9999"
                        className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Descrição *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      placeholder={
                        form.entry_type === 'alvara'
                          ? 'Ex: Alvará MLE — Levantamento de Honorários / Êxito'
                          : 'Ex: Honorários Ação Trabalhista'
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Número do Processo (opcional)
                    </label>
                    {selectedUnifiedClient && selectedUnifiedClient.lawsuits.length > 1 && (
                      <select
                        value={form.process_number}
                        onChange={(e) => {
                          const chosen = selectedUnifiedClient.lawsuits.find(
                            (ls) => ls.process_number === e.target.value
                          );
                          setForm((prev) => ({
                            ...prev,
                            process_number: e.target.value,
                            description: chosen?.lawsuit_class
                              ? `Honorários — ${chosen.lawsuit_class}`
                              : prev.description,
                          }));
                        }}
                        className="w-full mb-1.5 px-3 py-1.5 text-xs rounded-lg bg-[#b8975a]/10 border border-[#b8975a]/40 text-slate-800 dark:text-slate-100 outline-none"
                      >
                        {selectedUnifiedClient.lawsuits.map((ls) => (
                          <option key={ls.id} value={ls.process_number}>
                            {ls.process_number} — {ls.lawsuit_class || ls.court || 'Processo Ativo'}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      type="text"
                      value={form.process_number}
                      onChange={(e) => setForm({ ...form, process_number: e.target.value })}
                      placeholder="0000000-00.2026.8.26.0100"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Valor (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    placeholder="1621.00"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                  {form.amount && (
                    <span className="block text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                      = {formatCurrency(parseMoneyInput(form.amount))}
                    </span>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    {form.entry_type === 'adiantamento'
                      ? 'Data da Retirada *'
                      : form.entry_type === 'alvara'
                        ? 'Data / Previsão MLE *'
                        : '1º Vencimento *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={form.due_date}
                    onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>
                {!editingEntry && form.entry_type === 'parcela' ? (
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Qtd. Parcelas
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="36"
                      value={form.installmentsCount}
                      onChange={(e) => setForm({ ...form, installmentsCount: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Status
                    </label>
                    <select
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value as 'pendente' | 'pago' })}
                      className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <option value="pendente">
                        {form.entry_type === 'adiantamento'
                          ? 'Programado'
                          : form.entry_type === 'alvara'
                            ? 'Aguardando levantamento'
                            : 'Em aberto'}
                      </option>
                      <option value="pago">
                        {form.entry_type === 'adiantamento'
                          ? 'Retirado (pago)'
                          : form.entry_type === 'despesa'
                            ? 'Paga'
                            : form.entry_type === 'alvara'
                              ? 'Levantado (em conta)'
                              : 'Recebido'}
                      </option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-bold rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : editingEntry ? 'Salvar Alterações' : 'Cadastrar Lançamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {showBankImportModal && (
        <BankStatementImportModal
          existingEntries={entries}
          unifiedClients={unifiedClients}
          onClose={() => setShowBankImportModal(false)}
          onConfirmReconciliation={handleConfirmBankReconciliation}
        />
      )}
      {nfseModalEntry && (
        <NfseEmitModal
          entry={nfseModalEntry}
          existingNfse={parseEntryNfse(nfseModalEntry.notes).nfse}
          matchedClient={
            unifiedClients.find((c) => {
              const target = normalizeClientName(nfseModalEntry.client_name);
              const cand = normalizeClientName(c.fullName);
              return (
                Boolean(target && cand) &&
                (cand === target || cand.includes(target) || target.includes(cand))
              );
            }) || null
          }
          onClose={() => setNfseModalEntry(null)}
          onIssued={async (nfseRec: IssuedNfseRecord) => {
            const targetId = nfseModalEntry.id;
            const nextNotes = attachEntryNfse(nfseModalEntry.notes, nfseRec);
            setEntries((prev) => {
              const updated = prev.map((e) =>
                e.id === targetId ? { ...e, notes: nextNotes } : e
              );
              if (storageMode !== 'supabase') saveLocal(updated);
              return updated;
            });
            setNfseModalEntry((prev) => (prev ? { ...prev, notes: nextNotes } : null));
            if (storageMode === 'supabase' && !targetId.startsWith('fin-')) {
              await supabase
                .from('financial_entries')
                .update({ notes: nextNotes })
                .eq('id', targetId);
            }
          }}
          onClearTestNfse={async () => {
            const targetId = nfseModalEntry.id;
            const cleaned = parseEntryNfse(nfseModalEntry.notes).cleanNotes;
            setEntries((prev) => {
              const updated = prev.map((e) =>
                e.id === targetId ? { ...e, notes: cleaned } : e
              );
              if (storageMode !== 'supabase') saveLocal(updated);
              return updated;
            });
            setNfseModalEntry((prev) => (prev ? { ...prev, notes: cleaned } : null));
            if (storageMode === 'supabase' && !targetId.startsWith('fin-')) {
              await supabase
                .from('financial_entries')
                .update({ notes: cleaned })
                .eq('id', targetId);
            }
          }}
        />
      )}
    </main>
  );
}
