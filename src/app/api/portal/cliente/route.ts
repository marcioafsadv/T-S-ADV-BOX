import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  computeSettlementSplit,
  isClaimantSettlement,
  parseDossier,
  resolveFulfillment,
} from '@/lib/deadlineDetails';
import { parseEntryNfse } from '@/lib/nfse/types';
import {
  mergeWithOfficeDefaults,
  TORRES_SILVA_FULL_CONFIG,
} from '@/lib/officeConfig';
import { parseFolderProfile } from '@/lib/clientFolderProfile';
import { isCashOutflowType } from '@/lib/partnerAdvances';
import { normalizeClientName } from '@/lib/unifiedClientDirectory';
import { readLawsuitRelationsMap } from '@/lib/lawsuitIncidentsServer';
import type { ClientFolder, FolderFileItem, PrazoFatal } from '@/lib/types';

function getSupabaseClients() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jeupiqasngjfdurrdbjs.supabase.co';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!serviceKey || !anonKey) {
    throw new Error('Variáveis do Supabase não configuradas no servidor.');
  }

  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  return { anonClient, adminClient };
}

function isHearingDeadline(d: Pick<PrazoFatal, 'tipo' | 'titulo'>): boolean {
  if (d.tipo === 'AUDIENCIA') return true;
  return /audi[êe]ncia|concilia[çc][ãa]o|instru[çc][ãa]o|per[íi]cia/i.test(d.titulo || '');
}

function normalizeDigits(val?: string | null): string {
  return String(val || '').replace(/\D/g, '');
}

function namesMatchClient(a?: string | null, b?: string | null): boolean {
  const na = normalizeClientName(a || '');
  const nb = normalizeClientName(b || '');
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 8 && nb.length >= 8 && (na.includes(nb) || nb.includes(na))) {
    return true;
  }
  return false;
}

async function resolveAuthenticatedClient(request: Request) {
  const { anonClient, adminClient } = getSupabaseClients();
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { error: NextResponse.json({ error: 'Sessão não autenticada.' }, { status: 401 }) };
  }

  const { data: authData, error: authErr } = await anonClient.auth.getUser(token);
  if (authErr || !authData?.user) {
    return { error: NextResponse.json({ error: 'Sessão expirada ou inválida.' }, { status: 401 }) };
  }

  const authUser = authData.user;

  const { data: dbUser } = await adminClient
    .from('users')
    .select('id, full_name, email, phone, role')
    .eq('id', authUser.id)
    .maybeSingle();

  const role = String(dbUser?.role || authUser.user_metadata?.role || 'client');
  const userEmail = String(authUser.email || dbUser?.email || '').trim().toLowerCase();
  const userFullName = String(
    dbUser?.full_name || authUser.user_metadata?.full_name || userEmail.split('@')[0] || 'Cliente'
  ).trim();
  const userPhone = String(dbUser?.phone || authUser.user_metadata?.phone || '').trim();
  const userCpfCnpj = String(authUser.user_metadata?.cpf_cnpj || '').trim();

  // 1. Coleta TODOS os registros de public.clients que pertencem a este mesmo cliente
  // (cobre tanto o vínculo direto por user_id quanto cadastros importados via DJEN/Excel com mesmo e-mail, CPF/CNPJ ou nome completo)
  const matchedClientIds = new Set<string>();
  let primaryClientRow: {
    id: string;
    user_id?: string | null;
    cpf_cnpj?: string | null;
    client_type?: string | null;
  } | null = null;

  const { data: allClientsData, error: clientsErr } = await adminClient
    .from('clients')
    .select('id, user_id, cpf_cnpj, client_type');

  if (clientsErr) {
    console.error('Erro ao buscar clients no portal do cliente:', clientsErr);
  }

  const { data: allUsersData, error: usersErr } = await adminClient
    .from('users')
    .select('id, full_name, email, phone, role');

  if (usersErr) {
    console.error('Erro ao buscar users no portal do cliente:', usersErr);
  }

  const usersById = new Map<
    string,
    { id: string; full_name?: string | null; email?: string | null; phone?: string | null; role?: string | null }
  >();
  for (const u of allUsersData || []) {
    usersById.set(String(u.id), u);
  }

  const targetDigits = normalizeDigits(userCpfCnpj);

  for (const c of allClientsData || []) {
    const cid = String(c.id);
    const uid = c.user_id ? String(c.user_id) : '';
    const linkedUser = uid ? usersById.get(uid) : undefined;
    const cDigits = normalizeDigits(c.cpf_cnpj);

    const byUserId = uid === authUser.id;
    const byEmail =
      Boolean(userEmail) &&
      Boolean(linkedUser?.email) &&
      String(linkedUser?.email).trim().toLowerCase() === userEmail;
    const byCpf =
      targetDigits.length >= 11 && cDigits.length >= 11 && cDigits === targetDigits;
    const byName =
      Boolean(linkedUser?.full_name) &&
      namesMatchClient(linkedUser?.full_name, userFullName);

    if (byUserId || byEmail || byCpf || byName) {
      matchedClientIds.add(cid);
      if (byUserId || !primaryClientRow) {
        primaryClientRow = c;
      }
    }
  }

  return {
    adminClient,
    authUser,
    role,
    matchedClientIds,
    clientProfile: {
      userId: authUser.id,
      clientId: primaryClientRow?.id || null,
      fullName: userFullName,
      email: userEmail,
      phone: userPhone,
      cpfCnpj: String(primaryClientRow?.cpf_cnpj || userCpfCnpj || '').trim(),
      clientType: primaryClientRow?.client_type === 'corporate' ? 'corporate' : 'individual',
      lgpdConsent: Boolean(authUser.user_metadata?.lgpd_consent ?? true),
    },
  };
}

export async function GET(request: Request) {
  try {
    const resolved = await resolveAuthenticatedClient(request);
    if ('error' in resolved) return resolved.error;

    const { adminClient, role, matchedClientIds, clientProfile } = resolved;

    // 1. Configurações do escritório (apenas campos públicos/contato/PIX)
    const { data: officeRow } = await adminClient
      .from('office_settings')
      .select('*')
      .limit(1)
      .maybeSingle();
    const officeCfg = mergeWithOfficeDefaults(officeRow || TORRES_SILVA_FULL_CONFIG);

    // 2. Processos exclusivos do cliente (NÃO usa .order('created_at') pois public.lawsuits não possui essa coluna)
    const { data: allLawsuitsData, error: lawsuitsErr } = await adminClient
      .from('lawsuits')
      .select(
        'id, process_number, court, comarca, lawsuit_class, status, client_id, value_of_cause, distribution_date, active_parties, passive_parties'
      );

    if (lawsuitsErr) {
      console.error('Erro ao buscar lawsuits no portal do cliente:', lawsuitsErr);
    }

    const relationsMap = await readLawsuitRelationsMap(adminClient);

    const clientNormName = normalizeClientName(clientProfile.fullName);
    const hasReliableName = clientNormName.split(' ').filter((t) => t.length >= 2).length >= 2;

    const allLawsuitsRows = (allLawsuitsData || []) as Array<Record<string, unknown>>;
    const directlyMatched = allLawsuitsRows.filter((l) => {
      const cid = l.client_id ? String(l.client_id) : '';
      if (cid && matchedClientIds.has(cid)) return true;

      if (!hasReliableName) return false;
      const activeNorm = normalizeClientName(String(l.active_parties || ''));
      const passiveNorm = normalizeClientName(String(l.passive_parties || ''));
      return Boolean(
        (activeNorm && (activeNorm.includes(clientNormName) || clientNormName.includes(activeNorm))) ||
          (passiveNorm && (passiveNorm.includes(clientNormName) || clientNormName.includes(passiveNorm)))
      );
    });

    // Inclui automaticamente qualquer processo incidente vinculado a um processo principal deste cliente
    const matchedIdsSet = new Set(directlyMatched.map((l) => String(l.id)));
    let addedNew = true;
    while (addedNew) {
      addedNew = false;
      for (const l of allLawsuitsRows) {
        const lid = String(l.id);
        if (matchedIdsSet.has(lid)) continue;
        const parentId = relationsMap[lid]?.parent_lawsuit_id || null;
        if (parentId && matchedIdsSet.has(parentId)) {
          matchedIdsSet.add(lid);
          addedNew = true;
        }
      }
    }

    const lawsuitsRaw = allLawsuitsRows.filter((l) => matchedIdsSet.has(String(l.id)));

    const lawsuitIds = lawsuitsRaw.map((l) => String(l.id));
    const lawsuitNumbers = lawsuitsRaw.map((l) => String(l.process_number || '')).filter(Boolean);
    const cleanLawsuitDigits = new Set(
      lawsuitNumbers.map((n) => n.replace(/\D/g, '')).filter((d) => d.length >= 15)
    );

    // 3. Andamentos (timeline_events) apenas dos processos do cliente (com fallback seguro de ordenação)
    const timelineByLawsuit = new Map<
      string,
      Array<{
        id: string;
        title: string;
        description_leiga: string;
        event_date: string;
        status: string;
      }>
    >();

    if (lawsuitIds.length > 0) {
      let { data: eventsData, error: evErr } = await adminClient
        .from('timeline_events')
        .select('*')
        .in('lawsuit_id', lawsuitIds)
        .order('created_at', { ascending: false });

      if (evErr) {
        const fallbackEv = await adminClient
          .from('timeline_events')
          .select('*')
          .in('lawsuit_id', lawsuitIds);
        eventsData = fallbackEv.data;
        evErr = fallbackEv.error;
      }

      for (const ev of eventsData || []) {
        const lid = String(ev.lawsuit_id);
        if (!timelineByLawsuit.has(lid)) timelineByLawsuit.set(lid, []);
        timelineByLawsuit.get(lid)!.push({
          id: String(ev.id),
          title: String(ev.title || 'Movimentação processual'),
          description_leiga: String(ev.description_leiga || ''),
          event_date: String(ev.event_date || ''),
          status: String(ev.status || 'done'),
        });
      }
    }

    // 4. Próximas Audiências (pendentes) + Acordos & Repasses ao Cliente (pendentes e concluídos)
    const hearingsByProcDigits = new Map<
      string,
      Array<{
        id: string;
        titulo: string;
        data_fatal: string;
        horario: string | null;
        modality: 'telepresencial' | 'presencial';
        meetingLink: string;
        meetingId: string;
        meetingPassword: string;
        locationAddress: string;
      }>
    >();

    const settlementsByProcDigits = new Map<
      string,
      Array<{
        id: string;
        titulo: string;
        data_fatal: string;
        status: string;
        installment: string;
        payerName: string;
        grossFormatted: string;
        officeFeeFormatted: string;
        clientNetFormatted: string;
        feeMode: 'percentual' | 'valor_fixo';
        feePercent: number;
        clientPercent: number;
        feeLabel: string;
        depositReceived: boolean;
        depositReceiptUrl: string | null;
        depositReceiptName: string;
        depositDriveFileId: string | null;
        clientTransferred: boolean;
        transferReceiptUrl: string | null;
        transferReceiptName: string;
        transferDriveFileId: string | null;
        notes: string;
      }>
    >();

    if (lawsuitNumbers.length > 0) {
      const { data: prazosData } = await adminClient
        .from('prazos_fatais')
        .select('id, processo_numero, titulo, data_fatal, horario, status, tipo, protocolo_comprovante_url, observacoes')
        .neq('status', 'CANCELADO')
        .order('data_fatal', { ascending: false });

      for (const raw of (prazosData || []) as PrazoFatal[]) {
        const procDigits = String(raw.processo_numero || '').replace(/\D/g, '');
        const matchesProc =
          lawsuitNumbers.includes(raw.processo_numero) ||
          (procDigits.length >= 15 && cleanLawsuitDigits.has(procDigits));
        if (!matchesProc) continue;

        const key = procDigits || raw.processo_numero;

        if (raw.status === 'PENDENTE' && isHearingDeadline(raw)) {
          const dossier = parseDossier(raw.observacoes, 'AUDIENCIA');
          if (!hearingsByProcDigits.has(key)) hearingsByProcDigits.set(key, []);
          hearingsByProcDigits.get(key)!.push({
            id: raw.id,
            titulo: raw.titulo,
            data_fatal: raw.data_fatal,
            horario: raw.horario || null,
            modality: dossier.modality,
            meetingLink: dossier.meetingLink || '',
            meetingId: dossier.meetingId || '',
            meetingPassword: dossier.meetingPassword || '',
            locationAddress: dossier.locationAddress || '',
          });
          continue;
        }

        const dossier = parseDossier(raw.observacoes, raw.tipo || 'PRAZO');
        if (dossier.isSettlementPayment && isClaimantSettlement(dossier)) {
          const split = computeSettlementSplit(
            dossier.settlementAmount,
            dossier.settlementFeePercent ?? 30,
            {
              feeMode: dossier.settlementFeeMode,
              fixedFeeRaw: dossier.settlementFixedFeeAmount,
              feeLabel: dossier.settlementFeeLabel,
            }
          );
          const fulfillment = resolveFulfillment(raw);
          const depositUrl = dossier.settlementDepositReceiptUrl || null;
          const transferUrl =
            dossier.settlementClientTransferReceiptUrl ||
            (raw.status === 'CONCLUIDO' ? fulfillment?.receiptUrl || null : null);

          if (!settlementsByProcDigits.has(key)) settlementsByProcDigits.set(key, []);
          settlementsByProcDigits.get(key)!.push({
            id: raw.id,
            titulo: raw.titulo,
            data_fatal: raw.data_fatal,
            status: raw.status,
            installment: dossier.settlementInstallment || '',
            payerName: dossier.settlementBeneficiary || '',
            grossFormatted: split.grossFormatted,
            officeFeeFormatted: split.officeFeeFormatted,
            clientNetFormatted: split.clientNetFormatted,
            feeMode: split.feeMode,
            feePercent: split.feePercent,
            clientPercent: split.clientPercent,
            feeLabel: split.feeLabel,
            depositReceived: Boolean(dossier.settlementDepositReceived || depositUrl || raw.status === 'CONCLUIDO'),
            depositReceiptUrl: depositUrl,
            depositReceiptName: dossier.settlementDepositReceiptName || 'Comprovante de Depósito',
            depositDriveFileId: dossier.settlementDepositDriveFileId || null,
            clientTransferred: Boolean(dossier.settlementClientTransferred || transferUrl || raw.status === 'CONCLUIDO'),
            transferReceiptUrl: transferUrl,
            transferReceiptName: dossier.settlementClientTransferReceiptName || 'Comprovante de Repasse',
            transferDriveFileId: dossier.settlementClientTransferDriveFileId || null,
            notes: dossier.originNote || '',
          });
        }
      }
    }

    const lawsuits = lawsuitsRaw.map((l) => {
      const lid = String(l.id);
      const procNumber = String(l.process_number || '');
      const procDigits = procNumber.replace(/\D/g, '') || procNumber;
      const rel = relationsMap[lid];
      return {
        id: lid,
        process_number: procNumber,
        court: String(l.court || ''),
        comarca: String(l.comarca || ''),
        lawsuit_class: String(l.lawsuit_class || ''),
        status: rel?.display_status || String(l.status || 'Ativo'),
        value_of_cause: l.value_of_cause ? String(l.value_of_cause) : null,
        distribution_date: l.distribution_date ? String(l.distribution_date) : null,
        active_parties: l.active_parties ? String(l.active_parties) : null,
        passive_parties: l.passive_parties ? String(l.passive_parties) : null,
        parent_lawsuit_id: rel?.parent_lawsuit_id || null,
        incident_type: rel?.incident_type || null,
        is_secret: Boolean(rel?.is_secret),
        incident_notes: rel?.incident_notes || null,
        timeline: timelineByLawsuit.get(lid) || [],
        hearings: hearingsByProcDigits.get(procDigits) || [],
        settlements: settlementsByProcDigits.get(procDigits) || [],
      };
    });

    // 5. Pasta do Cliente exclusiva (match por email/CPF no profile ou nome exato normalizado)
    const { data: foldersData } = await adminClient
      .from('client_folders')
      .select('*')
      .order('updated_at', { ascending: false });

    const targetDocDigits = normalizeDigits(clientProfile.cpfCnpj);
    let matchedFolder: ClientFolder | null = null;
    for (const rawFolder of (foldersData || []) as ClientFolder[]) {
      const profile = parseFolderProfile(rawFolder);
      const emailMatch =
        clientProfile.email &&
        profile.email &&
        profile.email.trim().toLowerCase() === clientProfile.email;
      const docMatch =
        targetDocDigits.length >= 11 &&
        normalizeDigits(profile.cpfCnpj) === targetDocDigits;
      const nameMatch = namesMatchClient(rawFolder.client_name, clientProfile.fullName);

      if (emailMatch || docMatch || nameMatch) {
        matchedFolder = rawFolder;
        break;
      }
    }

    // Documentos regulares da Pasta do Cliente e Notas Fiscais são visíveis por padrão (`clientVisible !== false`).
    // Cálculos trabalhistas, pré-processos e controles internos de assessoria permanecem sempre ocultos do cliente.
    const folderFiles: FolderFileItem[] = Array.isArray(matchedFolder?.files)
      ? matchedFolder!.files
      : [];
    const folderSharedFiles = folderFiles
      .filter((f) => {
        if (
          f.kind === 'clt_calculation' ||
          f.kind === 'pre_lawsuit_case' ||
          f.kind === 'contract_advisory' ||
          f.kind === 'contract_deadline'
        ) {
          return false;
        }
        return f.clientVisible !== false;
      })
      .map((f) => ({
        id: f.id,
        standardName: f.standardName || f.originalName,
        originalName: f.originalName,
        sizeKb: Number(f.sizeKb || 0),
        checklistItemId: f.checklistItemId || null,
        uploadedAt: f.uploadedAt,
        kind: f.kind || 'document',
        lawsuitId: f.lawsuitId || null,
        lawsuitNumber: f.lawsuitNumber || null,
        docTag: f.docTag || null,
        downloadUrl: f.driveWebViewLink || null,
        hasDriveFile: Boolean(f.driveFileId),
        canOpen: Boolean(f.driveWebViewLink || f.driveFileId),
        nfseSnapshot: f.kind === 'nfse_invoice' ? f.nfseSnapshot || null : null,
      }));

    // Também inclui documentos vinculados diretamente aos processos do cliente em `public.documents`
    const lawsuitDocs: typeof folderSharedFiles = [];
    if (lawsuitIds.length > 0) {
      const { data: dbLawsuitDocs } = await adminClient
        .from('documents')
        .select('id, lawsuit_id, file_name, file_url, file_type, file_size, uploaded_at')
        .in('lawsuit_id', lawsuitIds);

      const existingNames = new Set(
        folderSharedFiles.map((x) => (x.originalName || x.standardName || '').trim().toLowerCase())
      );

      for (const d of dbLawsuitDocs || []) {
        const fname = String(d.file_name || 'Documento do processo');
        if (existingNames.has(fname.trim().toLowerCase())) continue;
        const sizeNum = parseInt(String(d.file_size || '0').replace(/\D/g, ''), 10) || 0;
        const matchedLs = lawsuits.find((l) => l.id === String(d.lawsuit_id));
        lawsuitDocs.push({
          id: `ldoc-${d.id}`,
          standardName: fname,
          originalName: fname,
          sizeKb: sizeNum,
          checklistItemId: null,
          uploadedAt: String(d.uploaded_at || ''),
          kind: 'document',
          lawsuitId: String(d.lawsuit_id || '') || null,
          lawsuitNumber: matchedLs?.process_number || null,
          docTag: 'Autos / Processo',
          downloadUrl: d.file_url ? String(d.file_url) : null,
          hasDriveFile: false,
          canOpen: Boolean(d.file_url),
          nfseSnapshot: null,
        });
      }
    }

    const sharedFiles = [...folderSharedFiles, ...lawsuitDocs];

    // Vincula os documentos do GED diretamente em cada processo correspondente (principais e incidentes)
    const lawsuitsWithDocs = lawsuits.map((ls) => {
      const lsDigits = ls.process_number.replace(/\D/g, '');
      const lsShortDigits = lsDigits.slice(0, 13); // ex: 0010208552024 (bate até com nomes abreviados)
      const matchedDocs = sharedFiles.filter((file) => {
        if (file.lawsuitId && file.lawsuitId === ls.id) return true;
        const fileProcDigits = String(file.lawsuitNumber || '').replace(/\D/g, '');
        if (lsDigits.length >= 15 && fileProcDigits.length >= 15 && fileProcDigits === lsDigits) {
          return true;
        }
        if (lsShortDigits.length >= 11) {
          const nameDigits = `${file.standardName || ''} ${file.originalName || ''}`.replace(/\D/g, '');
          if (nameDigits.includes(lsShortDigits)) return true;
        }
        return false;
      });
      return {
        ...ls,
        documents: matchedDocs,
      };
    });

    // Cálculos Trabalhistas (PJe-Calc) salvos na Pasta do Cliente (visíveis ao cliente, salvo se ocultados manualmente)
    const calculations = folderFiles
      .filter(
        (f) =>
          f.kind === 'clt_calculation' &&
          Boolean(f.calculationSnapshot) &&
          f.clientVisible !== false
      )
      .map((f) => {
        const snap = f.calculationSnapshot as Record<string, unknown>;
        return {
          ...snap,
          fileId: f.id,
        };
      })
      .sort((a, b) =>
        String((b as { savedAt?: string }).savedAt || '').localeCompare(
          String((a as { savedAt?: string }).savedAt || '')
        )
      );

    // Documentos já enviados pelo cliente em `documentos_recebidos`
    const { data: uploadedRaw } = await adminClient
      .from('documentos_recebidos')
      .select('id, cliente_nome, documento_tipo, arquivo_url, tamanho_kb, status_validacao, processo_vinculado_id, created_at')
      .order('created_at', { ascending: false });

    const clientUploads = (uploadedRaw || [])
      .filter((doc) => {
        const matchesLawsuit =
          doc.processo_vinculado_id && lawsuitIds.includes(String(doc.processo_vinculado_id));
        const matchesName = namesMatchClient(doc.cliente_nome, clientProfile.fullName);
        return Boolean(matchesLawsuit || matchesName);
      })
      .map((doc) => ({
        id: String(doc.id),
        documento_tipo: String(doc.documento_tipo || 'Documento'),
        arquivo_url: String(doc.arquivo_url || ''),
        tamanho_kb: Number(doc.tamanho_kb || 0),
        status_validacao: String(doc.status_validacao || 'PENDENTE'),
        created_at: String(doc.created_at || ''),
      }));

    // 6. Honorários & Parcelas exclusivos do cliente (NUNCA despesas do escritório, adiantamentos de sócios ou cartão PJ)
    const { data: entriesRaw } = await adminClient
      .from('financial_entries')
      .select('*')
      .order('due_date', { ascending: true });

    const clientFinancials = (entriesRaw || [])
      .filter((row: Record<string, unknown>) => {
        const rawType = String(row.entry_type || 'parcela');
        const label = String(row.installment_label || '');
        // Garante que nenhuma despesa, adiantamento ou desconto de sócio jamais apareça
        if (
          rawType === 'despesa' ||
          rawType === 'adiantamento' ||
          rawType === 'desconto_cartao' ||
          /^adiantamento\b/i.test(label) ||
          /^cart[aã]o\s*pj\b/i.test(label)
        ) {
          return false;
        }
        const entryType =
          rawType === 'entrada' || rawType === 'parcela' || rawType === 'exito' || rawType === 'alvara'
            ? rawType
            : 'parcela';
        if (isCashOutflowType(entryType)) return false;

        const rowProcDigits = String(row.process_number || '').replace(/\D/g, '');
        const byProc = rowProcDigits.length >= 15 && cleanLawsuitDigits.has(rowProcDigits);
        const byName = namesMatchClient(String(row.client_name || ''), clientProfile.fullName);
        return byProc || byName;
      })
      .map((row: Record<string, unknown>) => {
        const { nfse } = parseEntryNfse(typeof row.notes === 'string' ? row.notes : '');
        return {
          id: String(row.id),
          description: String(row.description || 'Honorários Advocatícios'),
          process_number: String(row.process_number || ''),
          entry_type: String(row.entry_type || 'parcela'),
          amount: Number(row.amount || 0),
          due_date: String(row.due_date || ''),
          paid_at: row.paid_at ? String(row.paid_at) : null,
          status: row.status === 'pago' ? 'pago' : 'pendente',
          installment_label: String(row.installment_label || ''),
          nfse: nfse || null,
        };
      });

    return NextResponse.json({
      success: true,
      role,
      client: clientProfile,
      office: {
        office_name: officeCfg.office_name,
        phone: officeCfg.phone,
        email: officeCfg.email,
        website: officeCfg.website || '',
        logo_url: officeCfg.logo_url || '/logo-torres-silva.jpg',
        pix_key: officeCfg.pix_key || '',
        bank_name: officeCfg.bank_name || '',
        bank_agency: officeCfg.bank_agency || '',
        bank_account: officeCfg.bank_account || '',
        cnpj: officeCfg.cnpj || '',
      },
      lawsuits: lawsuitsWithDocs,
      folder: matchedFolder
        ? {
            id: matchedFolder.id,
            case_type: matchedFolder.case_type || 'Geral',
            checklist: Array.isArray(matchedFolder.checklist) ? matchedFolder.checklist : [],
            sharedFiles,
          }
        : {
            id: null,
            case_type: 'Geral',
            checklist: [],
            sharedFiles,
          },
      clientUploads,
      calculations,
      financials: clientFinancials,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const resolved = await resolveAuthenticatedClient(request);
    if ('error' in resolved) return resolved.error;

    const { adminClient, clientProfile } = resolved;
    const formData = await request.formData();
    const file = formData.get('file');
    const checklistItemId = String(formData.get('checklistItemId') || '').trim() || null;
    const docLabel = String(formData.get('docLabel') || '').trim();
    const lawsuitId = String(formData.get('lawsuitId') || '').trim() || null;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Selecione um arquivo para envio.' }, { status: 400 });
    }

    if (file.size > 12 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'O arquivo ultrapassa o limite máximo de 12 MB.' },
        { status: 400 }
      );
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `portal-clientes/${clientProfile.clientId || clientProfile.userId}/${Date.now()}_${safeName}`;
    const arrayBuf = await file.arrayBuffer();
    const fileBuffer = Buffer.from(arrayBuf);

    // Garante bucket e envia o arquivo
    let publicUrl = '';
    const { error: uploadErr } = await adminClient.storage
      .from('process-documents')
      .upload(storagePath, fileBuffer, {
        contentType: file.type || 'application/octet-stream',
        upsert: false,
      });

    if (!uploadErr) {
      const { data: urlData } = adminClient.storage
        .from('process-documents')
        .getPublicUrl(storagePath);
      publicUrl = urlData?.publicUrl || '';
    }

    const sizeKb = Math.max(1, Math.round(file.size / 1024));
    const nowIso = new Date().toISOString();
    const displayLabel = docLabel || file.name;

    // 1. Registra em documentos_recebidos (aparece na fila de validação do advogado)
    let uploadedRecordId = `up-${Date.now()}`;
    const { data: insertedDoc } = await adminClient
      .from('documentos_recebidos')
      .insert({
        cliente_nome: clientProfile.fullName,
        documento_tipo: displayLabel,
        arquivo_url: publicUrl || file.name,
        tamanho_kb: sizeKb,
        status_validacao: 'PENDENTE',
        processo_vinculado_id: lawsuitId,
      })
      .select('id')
      .maybeSingle();

    if (insertedDoc?.id) {
      uploadedRecordId = String(insertedDoc.id);
    }

    // 2. Vincula automaticamente na Pasta do Cliente (`client_folders`) e marca o checklist se aplicável
    const { data: foldersData } = await adminClient
      .from('client_folders')
      .select('*')
      .order('updated_at', { ascending: false });

    const targetDocDigits = normalizeDigits(clientProfile.cpfCnpj);
    const matchedFolder =
      ((foldersData || []) as ClientFolder[]).find((rawFolder) => {
        const profile = parseFolderProfile(rawFolder);
        const emailMatch =
          clientProfile.email &&
          profile.email &&
          profile.email.trim().toLowerCase() === clientProfile.email;
        const docMatch =
          targetDocDigits.length >= 11 &&
          normalizeDigits(profile.cpfCnpj) === targetDocDigits;
        return Boolean(
          emailMatch || docMatch || namesMatchClient(rawFolder.client_name, clientProfile.fullName)
        );
      }) || null;

    if (matchedFolder) {
      const existingFiles: FolderFileItem[] = Array.isArray(matchedFolder.files)
        ? matchedFolder.files
        : [];
      const existingChecklist = Array.isArray(matchedFolder.checklist)
        ? matchedFolder.checklist
        : [];

      const newFileItem: FolderFileItem = {
        id: `cli-file-${Date.now()}`,
        originalName: file.name,
        standardName: docLabel ? `${docLabel} — ${file.name}` : file.name,
        sizeKb,
        checklistItemId,
        uploadedAt: nowIso,
        kind: 'document',
        clientVisible: true,
        driveWebViewLink: publicUrl || undefined,
        storageProvider: 'local',
        docTag: 'Enviado pelo Cliente',
      };

      const nextChecklist = checklistItemId
        ? existingChecklist.map((c) => (c.id === checklistItemId ? { ...c, checked: true } : c))
        : existingChecklist;

      await adminClient
        .from('client_folders')
        .update({
          files: [newFileItem, ...existingFiles],
          checklist: nextChecklist,
          updated_at: nowIso,
        })
        .eq('id', matchedFolder.id);
    }

    return NextResponse.json({
      success: true,
      uploaded: {
        id: uploadedRecordId,
        documento_tipo: displayLabel,
        arquivo_url: publicUrl || file.name,
        tamanho_kb: sizeKb,
        status_validacao: 'PENDENTE',
        created_at: nowIso,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
