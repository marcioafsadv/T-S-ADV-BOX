import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import {
  detectIsCorporate,
  mapCaseTypeToLegalArea,
  parseFolderProfile,
} from '@/lib/clientFolderProfile';
import type { ClientFolder, ClienteCadastrado } from '@/lib/types';

const FOLDERS_LOCAL_KEY = 'ts_advbox_client_folders_v1';

export interface UnifiedClientLawsuit {
  id: string;
  process_number: string;
  court: string;
  comarca: string;
  lawsuit_class: string;
  status: string;
  value_of_cause?: number | null;
  active_parties?: string;
  passive_parties?: string;
}

export interface UnifiedClientRecord {
  key: string;
  clientId?: string;
  userId?: string;
  folderId?: string;
  clientType: 'individual' | 'corporate';
  fullName: string;
  cpfCnpj: string;
  rg: string;
  email: string;
  phone: string;
  address: string;
  nationality: string;
  maritalStatus: string;
  profession: string;
  caseType: string;
  area: string;
  opposingParty: string;
  avatarUrl: string;
  legalRepName: string;
  legalRepRole: string;
  legalRepCpf: string;
  legalRepRg: string;
  stateRegistration: string;
  lawsuits: UnifiedClientLawsuit[];
  sources: Array<'cadastro' | 'pasta' | 'processo'>;
}

export function normalizeClientName(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanFieldValue(val?: string | null): string {
  const s = String(val || '').trim();
  if (!s) return '';
  if (
    /^pendente$/i.test(s) ||
    /^sem\s+(telefone|e-?mail|nome|endere[çc]o)/i.test(s) ||
    /^PEND-/i.test(s) ||
    s.endsWith('.local') ||
    /^cliente\s+(geral|sem nome)$/i.test(s)
  ) {
    return '';
  }
  return s;
}

function readLocalFolders(): ClientFolder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(FOLDERS_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ClientFolder[]) : [];
  } catch {
    return [];
  }
}

function inferOpposingFromLawsuit(clientName: string, ls: UnifiedClientLawsuit): string {
  const normClient = normalizeClientName(clientName);
  const active = String(ls.active_parties || '').trim();
  const passive = String(ls.passive_parties || '').trim();
  if (!active && !passive) return '';
  const normActive = normalizeClientName(active);
  const normPassive = normalizeClientName(passive);
  if (normClient && normActive && (normActive.includes(normClient) || normClient.includes(normActive))) {
    return passive;
  }
  if (normClient && normPassive && (normPassive.includes(normClient) || normClient.includes(normPassive))) {
    return active;
  }
  return passive || '';
}

/**
 * Carrega e unifica em uma única fonte de verdade:
 * - Clientes Cadastrados (public.clients + public.users)
 * - Pasta do Cliente (public.client_folders + fallback localStorage)
 * - Processos Ativos (public.lawsuits)
 *
 * Assim, dados preenchidos em qualquer aba (WhatsApp, e-mail, CPF, endereço,
 * parte contrária e números de processo) ficam automaticamente disponíveis em todo o sistema.
 */
export async function loadUnifiedClientDirectory(): Promise<UnifiedClientRecord[]> {
  let dbClientsRaw: Array<Record<string, unknown>> = [];
  let dbFoldersRaw: ClientFolder[] = [];
  let dbLawsuitsRaw: Array<Record<string, unknown>> = [];

  if (isSupabaseConfigured) {
    const [clientsRes, foldersRes, lawsuitsRes] = await Promise.allSettled([
      supabase
        .from('clients')
        .select('id, user_id, cpf_cnpj, address, client_type, created_at, users(id, full_name, email, phone, lgpd_consent)'),
      supabase
        .from('client_folders')
        .select('*')
        .order('updated_at', { ascending: false }),
      supabase
        .from('lawsuits')
        .select('id, process_number, court, comarca, lawsuit_class, status, client_id, value_of_cause, active_parties, passive_parties'),
    ]);

    if (clientsRes.status === 'fulfilled' && !clientsRes.value.error && Array.isArray(clientsRes.value.data)) {
      dbClientsRaw = clientsRes.value.data as Array<Record<string, unknown>>;
    }
    if (foldersRes.status === 'fulfilled' && !foldersRes.value.error && Array.isArray(foldersRes.value.data)) {
      dbFoldersRaw = foldersRes.value.data as ClientFolder[];
    }
    if (lawsuitsRes.status === 'fulfilled' && !lawsuitsRes.value.error && Array.isArray(lawsuitsRes.value.data)) {
      dbLawsuitsRaw = lawsuitsRes.value.data as Array<Record<string, unknown>>;
    }
  }

  // Mescla pastas locais caso existam registros não sincronizados ainda
  const localFolders = readLocalFolders();
  const folderIdsSeen = new Set(dbFoldersRaw.map((f) => f.id));
  const allFolders: ClientFolder[] = [
    ...dbFoldersRaw,
    ...localFolders.filter((lf) => !folderIdsSeen.has(lf.id)),
  ];

  const records: UnifiedClientRecord[] = [];
  const byClientId = new Map<string, UnifiedClientRecord>();
  const byNormName = new Map<string, UnifiedClientRecord>();

  const registerRecord = (rec: UnifiedClientRecord) => {
    records.push(rec);
    if (rec.clientId) byClientId.set(rec.clientId, rec);
    const norm = normalizeClientName(rec.fullName);
    if (norm && !byNormName.has(norm)) byNormName.set(norm, rec);
  };

  // 1. Base: public.clients + public.users
  const clientsMapped: ClienteCadastrado[] = [];
  for (const row of dbClientsRaw) {
    const rawU = row.users as
      | { id?: string; full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }
      | { id?: string; full_name?: string; email?: string; phone?: string; lgpd_consent?: boolean }[]
      | null;
    const u = Array.isArray(rawU) ? rawU[0] : rawU;
    const fullName = String(u?.full_name || '').trim() || 'Cliente';
    const cpfCnpj = cleanFieldValue(String(row.cpf_cnpj || ''));
    const email = cleanFieldValue(u?.email || '');
    const phone = cleanFieldValue(u?.phone || '');
    const address = cleanFieldValue(String(row.address || ''));
    const isCorp = detectIsCorporate(fullName, cpfCnpj, String(row.client_type || ''));
    const clientId = String(row.id);

    clientsMapped.push({
      id: clientId,
      client_name: fullName,
      client_email: email,
      client_phone: phone,
      cpf_cnpj: cpfCnpj,
      address,
      client_type: isCorp ? 'corporate' : 'individual',
      lgpd_consent: !!u?.lgpd_consent,
      created_at: String(row.created_at || ''),
    });

    registerRecord({
      key: `client:${clientId}`,
      clientId,
      userId: u?.id ? String(u.id) : row.user_id ? String(row.user_id) : undefined,
      clientType: isCorp ? 'corporate' : 'individual',
      fullName,
      cpfCnpj,
      rg: '',
      email,
      phone,
      address,
      nationality: 'brasileiro(a)',
      maritalStatus: 'casado(a)',
      profession: '',
      caseType: '',
      area: 'Cível',
      opposingParty: '',
      avatarUrl: '',
      legalRepName: '',
      legalRepRole: 'sócio(a) administrador(a)',
      legalRepCpf: '',
      legalRepRg: '',
      stateRegistration: '',
      lawsuits: [],
      sources: ['cadastro'],
    });
  }

  // 2. Enriquecimento com Pasta do Cliente (client_folders)
  for (const folder of allFolders) {
    const normFolderName = normalizeClientName(folder.client_name);
    const provisionalProfile = parseFolderProfile(folder, null);

    let existing: UnifiedClientRecord | undefined =
      (provisionalProfile.linkedClientId ? byClientId.get(provisionalProfile.linkedClientId) : undefined) ||
      (normFolderName ? byNormName.get(normFolderName) : undefined);

    // Fallback por correspondência aproximada de nome (ex.: razão social abreviada)
    if (!existing && normFolderName.length >= 8) {
      existing = records.find((r) => {
        const rn = normalizeClientName(r.fullName);
        return rn.length >= 8 && (rn.includes(normFolderName) || normFolderName.includes(rn));
      });
    }

    const fallbackClient = existing?.clientId
      ? clientsMapped.find((c) => c.id === existing?.clientId) || null
      : null;
    const prof = parseFolderProfile(folder, fallbackClient);
    const folderPhone = cleanFieldValue(prof.phone || folder.client_whatsapp);
    const folderEmail = cleanFieldValue(prof.email);
    const folderCpf = cleanFieldValue(prof.cpfCnpj);
    const folderAddress = cleanFieldValue(prof.address);

    if (existing) {
      if (!existing.sources.includes('pasta')) existing.sources.push('pasta');
      existing.folderId = existing.folderId || folder.id;
      existing.clientType = prof.clientType || existing.clientType;
      existing.phone = folderPhone || existing.phone;
      existing.email = folderEmail || existing.email;
      existing.cpfCnpj = folderCpf || existing.cpfCnpj;
      existing.rg = cleanFieldValue(prof.rg) || existing.rg;
      existing.address = folderAddress || existing.address;
      existing.nationality = prof.nationality || existing.nationality;
      existing.maritalStatus = prof.maritalStatus || existing.maritalStatus;
      existing.profession = prof.profession || existing.profession;
      existing.caseType = folder.case_type || existing.caseType;
      existing.area = folder.case_type ? mapCaseTypeToLegalArea(folder.case_type) : existing.area;
      existing.opposingParty = cleanFieldValue(prof.opposingParty) || existing.opposingParty;
      existing.avatarUrl = prof.avatarUrl || existing.avatarUrl;
      existing.legalRepName = prof.legalRepName || existing.legalRepName;
      existing.legalRepRole = prof.legalRepRole || existing.legalRepRole;
      existing.legalRepCpf = prof.legalRepCpf || existing.legalRepCpf;
      existing.legalRepRg = prof.legalRepRg || existing.legalRepRg;
      existing.stateRegistration = prof.stateRegistration || existing.stateRegistration;
    } else {
      const fullName = cleanFieldValue(prof.fullName || folder.client_name) || folder.client_name;
      if (!fullName) continue;
      registerRecord({
        key: `folder:${folder.id}`,
        folderId: folder.id,
        clientType: prof.clientType,
        fullName,
        cpfCnpj: folderCpf,
        rg: cleanFieldValue(prof.rg),
        email: folderEmail,
        phone: folderPhone,
        address: folderAddress,
        nationality: prof.nationality || 'brasileiro(a)',
        maritalStatus: prof.maritalStatus || 'casado(a)',
        profession: prof.profession || '',
        caseType: folder.case_type || '',
        area: folder.case_type ? mapCaseTypeToLegalArea(folder.case_type) : 'Cível',
        opposingParty: cleanFieldValue(prof.opposingParty),
        avatarUrl: prof.avatarUrl || '',
        legalRepName: prof.legalRepName || '',
        legalRepRole: prof.legalRepRole || 'sócio(a) administrador(a)',
        legalRepCpf: prof.legalRepCpf || '',
        legalRepRg: prof.legalRepRg || '',
        stateRegistration: prof.stateRegistration || '',
        lawsuits: [],
        sources: ['pasta'],
      });
    }
  }

  // 3. Vinculação com Processos Ativos (public.lawsuits)
  for (const row of dbLawsuitsRaw) {
    const ls: UnifiedClientLawsuit = {
      id: String(row.id),
      process_number: String(row.process_number || '').trim(),
      court: String(row.court || '').trim(),
      comarca: String(row.comarca || '').trim(),
      lawsuit_class: String(row.lawsuit_class || '').trim(),
      status: String(row.status || 'Ativo').trim(),
      value_of_cause:
        row.value_of_cause !== null && row.value_of_cause !== undefined
          ? Number(row.value_of_cause)
          : null,
      active_parties: String(row.active_parties || '').trim(),
      passive_parties: String(row.passive_parties || '').trim(),
    };
    if (!ls.process_number) continue;

    const cid = row.client_id ? String(row.client_id) : '';
    let owner: UnifiedClientRecord | undefined = cid ? byClientId.get(cid) : undefined;

    if (!owner) {
      const activeNorm = normalizeClientName(ls.active_parties || '');
      const passiveNorm = normalizeClientName(ls.passive_parties || '');
      owner = records.find((r) => {
        const rn = normalizeClientName(r.fullName);
        if (rn.length < 6) return false;
        return (
          (activeNorm && (activeNorm.includes(rn) || rn.includes(activeNorm))) ||
          (passiveNorm && (passiveNorm.includes(rn) || rn.includes(passiveNorm)))
        );
      });
    }

    if (owner) {
      if (!owner.lawsuits.some((existingLs) => existingLs.process_number === ls.process_number)) {
        owner.lawsuits.push(ls);
      }
      if (!owner.sources.includes('processo')) owner.sources.push('processo');
      if (!owner.opposingParty) {
        const inferred = inferOpposingFromLawsuit(owner.fullName, ls);
        if (inferred) owner.opposingParty = inferred;
      }
    }
  }

  // Ordena alfabeticamente por nome
  return records.sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
}

/**
 * Formata uma sugestão de descrição de honorários com base no processo ou área da Pasta do Cliente.
 */
export function buildSuggestedFeeDescription(
  client: UnifiedClientRecord,
  selectedLawsuit?: UnifiedClientLawsuit | null
): string {
  if (selectedLawsuit?.lawsuit_class) {
    return `Honorários — ${selectedLawsuit.lawsuit_class}`;
  }
  if (client.caseType) {
    return `Honorários — ${client.caseType}`;
  }
  if (client.area && client.area !== 'Cível') {
    return `Honorários — Ação ${client.area}`;
  }
  return 'Honorários Advocatícios';
}
