import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  getServerSupabaseClients,
  readConnectorsVault,
  writeConnectorsVault,
} from '@/lib/connectorsServer';
import {
  buildClientAgreementMessage,
  buildClientHearingWhatsAppMessage,
  parseDossier,
  serializeDossier,
  type ClientNotificationLogItem,
} from '@/lib/deadlineDetails';
import { parseFolderProfile } from '@/lib/clientFolderProfile';
import { buildClientNotificationEmailHtml, sendSmtpEmail } from '@/lib/emailServer';
import type { ClientFolder, PrazoFatal } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ReminderPreviewItem {
  deadlineId: string;
  category: 'acordo' | 'audiencia';
  daysUntilDue: number;
  dueDateBr: string;
  processNumber: string;
  clientName: string;
  clientEmail: string | null;
  subject: string;
  status: 'sent' | 'would_send' | 'skipped_no_email' | 'skipped_already_sent' | 'error';
  detail?: string;
}

function getSaoPauloDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function extractDeadlineDateKey(rawIso: string): string {
  const s = String(rawIso || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) {
    const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  }
  return getSaoPauloDateKey(dt);
}

function diffCalendarDaysKeys(fromKey: string, toKey: string): number {
  const [y1, m1, d1] = fromKey.split('-').map(Number);
  const [y2, m2, d2] = toKey.split('-').map(Number);
  if (!y1 || !y2) return 9999;
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

function formatDateKeyBr(dateKey: string): string {
  const [y, m, d] = dateKey.split('-');
  if (!y || !m || !d) return dateKey;
  return `${d}/${m}/${y}`;
}

function normalizeName(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

async function runDailyReminders(options: {
  dryRun: boolean;
  forceRunWhenDisabled: boolean;
  triggerSource: 'vercel_cron' | 'manual_lawyer';
}) {
  const { adminClient, serviceKey } = getServerSupabaseClients();
  const vault = await readConnectorsVault(adminClient, serviceKey);
  const smtp = vault.emailSmtp;
  const autoCfg = smtp.autoReminders || {
    enabled: false,
    agreementDaysBefore: [3, 0],
    hearingDaysBefore: [2, 0],
    copyOfficeEmail: smtp.fromEmail || 'contato@torresesilvaadvocacia.com.br',
  };

  if (!options.forceRunWhenDisabled && !autoCfg.enabled) {
    const skippedSummary = `Cron 08h (${getSaoPauloDateKey()}): acionado pela Vercel, mas o robô está desativado em Conectores.`;
    if (options.triggerSource === 'vercel_cron') {
      const nextVault = {
        ...vault,
        emailSmtp: {
          ...vault.emailSmtp,
          autoReminders: {
            ...autoCfg,
            lastAutoRunAt: new Date().toISOString(),
            lastAutoRunSummary: skippedSummary,
          },
        },
      };
      await writeConnectorsVault(adminClient, serviceKey, nextVault).catch(() => {});
    }
    return {
      success: true,
      skipped: true,
      reason: 'Automação diária desativada em Configurações → Conectores.',
      today: getSaoPauloDateKey(),
      sentCount: 0,
      items: [] as ReminderPreviewItem[],
    };
  }

  const smtpConfigured = Boolean(smtp.host?.trim() && smtp.user?.trim() && smtp.password?.trim());
  if (!smtpConfigured && !options.dryRun) {
    return {
      success: false,
      error:
        'SMTP (UOL Host) não configurado. Informe a senha do e-mail profissional em Configurações → Conectores.',
      today: getSaoPauloDateKey(),
      sentCount: 0,
      items: [] as ReminderPreviewItem[],
    };
  }

  const todayKey = getSaoPauloDateKey();
  const agreementDaysSet = new Set(
    Array.isArray(autoCfg.agreementDaysBefore) ? autoCfg.agreementDaysBefore : [3, 0]
  );
  const hearingDaysSet = new Set(
    Array.isArray(autoCfg.hearingDaysBefore) ? autoCfg.hearingDaysBefore : [2, 0]
  );

  // Carrega todos os dados necessários em paralelo
  const [deadlinesRes, lawsuitsRes, clientsRes, foldersRes] = await Promise.all([
    adminClient
      .from('prazos_fatais')
      .select('*')
      .eq('status', 'PENDENTE')
      .order('data_fatal', { ascending: true }),
    adminClient.from('lawsuits').select('id, process_number, court, client_id'),
    adminClient
      .from('clients')
      .select('id, users(full_name, email, phone)'),
    adminClient.from('client_folders').select('*'),
  ]);

  const deadlines = (deadlinesRes.data || []) as PrazoFatal[];
  const lawsuits = (lawsuitsRes.data || []) as Array<{
    id: string;
    process_number: string;
    court?: string | null;
    client_id?: string | null;
  }>;

  const clientById = new Map<string, { name: string; email: string; phone: string }>();
  const clientByNormName = new Map<string, { name: string; email: string; phone: string }>();

  for (const row of (clientsRes.data || []) as Array<Record<string, unknown>>) {
    const rawU = row.users as
      | { full_name?: string; email?: string; phone?: string }
      | Array<{ full_name?: string; email?: string; phone?: string }>
      | null;
    const u = Array.isArray(rawU) ? rawU[0] : rawU;
    const entry = {
      name: String(u?.full_name || '').trim(),
      email: String(u?.email || '').trim(),
      phone: String(u?.phone || '').trim(),
    };
    clientById.set(String(row.id), entry);
    if (entry.name) {
      clientByNormName.set(normalizeName(entry.name), entry);
    }
  }

  // Fallback de e-mail salvo no perfil da Pasta do Cliente (Ficha Cadastral)
  const folderEmailByNormName = new Map<string, string>();
  for (const folder of (foldersRes.data || []) as ClientFolder[]) {
    const profile = parseFolderProfile(folder);
    const email = (profile.email || '').trim();
    if (email && folder.client_name) {
      folderEmailByNormName.set(normalizeName(folder.client_name), email);
    }
  }

  const lawsuitByDigits = new Map<
    string,
    { process_number: string; court?: string | null; client_id?: string | null }
  >();
  for (const ls of lawsuits) {
    const digits = String(ls.process_number || '').replace(/\D/g, '');
    if (digits) lawsuitByDigits.set(digits, ls);
  }

  const results: ReminderPreviewItem[] = [];
  let sentCount = 0;

  for (const dl of deadlines) {
    const dlTipo: 'PRAZO' | 'AUDIENCIA' =
      dl.tipo === 'AUDIENCIA' ||
      /audi[êe]ncia|concilia[çc][ãa]o|instru[çc][ãa]o|per[íi]cia/i.test(dl.titulo || '')
        ? 'AUDIENCIA'
        : 'PRAZO';
    const dossier = parseDossier(dl.observacoes, dlTipo);
    const isAgreement = Boolean(dossier.isSettlementPayment);
    const isHearing = !isAgreement && dlTipo === 'AUDIENCIA';

    if (!isAgreement && !isHearing) continue;

    const dueKey = extractDeadlineDateKey(dl.data_fatal);
    if (!dueKey) continue;

    const daysUntilDue = diffCalendarDaysKeys(todayKey, dueKey);
    const shouldTrigger = isAgreement
      ? agreementDaysSet.has(daysUntilDue)
      : hearingDaysSet.has(daysUntilDue);

    if (!shouldTrigger) continue;

    const dueDateBr = formatDateKeyBr(dueKey);
    const digits = String(dl.processo_numero || '').replace(/\D/g, '');
    const matchedLawsuit = digits ? lawsuitByDigits.get(digits) : undefined;
    const matchedClientById = matchedLawsuit?.client_id
      ? clientById.get(String(matchedLawsuit.client_id))
      : undefined;

    const fallbackClientName =
      matchedClientById?.name || dl.cliente_nome || 'Cliente';
    const normClient = normalizeName(fallbackClientName);
    const matchedClientByName = normClient ? clientByNormName.get(normClient) : undefined;
    const folderEmail = normClient ? folderEmailByNormName.get(normClient) : undefined;

    // Também tenta encontrar por prefixo do título (ex.: "Q TAL BAR E RESTAURANTE - ...")
    let titleMatchedEmail = '';
    if (!dossier.clientEmail && !matchedClientById?.email && !matchedClientByName?.email && !folderEmail) {
      const firstSegment = normalizeName((dl.titulo || '').split(' - ')[0] || '');
      if (firstSegment.length >= 4) {
        for (const [k, v] of folderEmailByNormName.entries()) {
          if (k.includes(firstSegment) || firstSegment.includes(k)) {
            titleMatchedEmail = v;
            break;
          }
        }
        if (!titleMatchedEmail) {
          for (const [k, v] of clientByNormName.entries()) {
            if (v.email && (k.includes(firstSegment) || firstSegment.includes(k))) {
              titleMatchedEmail = v.email;
              break;
            }
          }
        }
      }
    }

    const resolvedEmail = (
      dossier.clientEmail ||
      matchedClientById?.email ||
      matchedClientByName?.email ||
      folderEmail ||
      titleMatchedEmail ||
      ''
    ).trim();

    const urgencyPrefix =
      daysUntilDue === 0
        ? 'HOJE'
        : daysUntilDue === 1
          ? 'AMANHÃ'
          : `EM ${daysUntilDue} DIAS`;

    const subject = isAgreement
      ? `[${urgencyPrefix}] Lembrete de Pagamento de Acordo (${dueDateBr}${dossier.settlementAmount ? ` — ${dossier.settlementAmount}` : ''}) — Torres & Silva Advogados`
      : `[${urgencyPrefix}] Lembrete de Audiência (${dueDateBr}${dl.horario ? ` às ${dl.horario}` : ''}) — Processo ${dl.processo_numero}`;

    const dedupeId = `auto-email-${todayKey}-${daysUntilDue}d`;
    const alreadySent = (dossier.notifications || []).some(
      (n) =>
        n.id === dedupeId ||
        (n.channel === 'email' &&
          n.sentAt &&
          extractDeadlineDateKey(n.sentAt) === todayKey)
    );

    if (alreadySent) {
      results.push({
        deadlineId: dl.id,
        category: isAgreement ? 'acordo' : 'audiencia',
        daysUntilDue,
        dueDateBr,
        processNumber: dl.processo_numero,
        clientName: fallbackClientName,
        clientEmail: resolvedEmail || null,
        subject,
        status: 'skipped_already_sent',
        detail: 'Já notificado por e-mail hoje.',
      });
      continue;
    }

    if (!resolvedEmail || !resolvedEmail.includes('@')) {
      results.push({
        deadlineId: dl.id,
        category: isAgreement ? 'acordo' : 'audiencia',
        daysUntilDue,
        dueDateBr,
        processNumber: dl.processo_numero,
        clientName: fallbackClientName,
        clientEmail: null,
        subject,
        status: 'skipped_no_email',
        detail: 'Cliente sem e-mail cadastrado na Ficha Cadastral.',
      });
      continue;
    }

    if (options.dryRun) {
      results.push({
        deadlineId: dl.id,
        category: isAgreement ? 'acordo' : 'audiencia',
        daysUntilDue,
        dueDateBr,
        processNumber: dl.processo_numero,
        clientName: fallbackClientName,
        clientEmail: resolvedEmail,
        subject,
        status: 'would_send',
        detail: `Pronto para envio (${urgencyPrefix}).`,
      });
      continue;
    }

    try {
      const messageBody = isAgreement
        ? buildClientAgreementMessage({
            clientName: fallbackClientName,
            processNumber: dl.processo_numero,
            dateBr: dueDateBr,
            amountLabel: dossier.settlementAmount,
            beneficiary: dossier.settlementBeneficiary,
            installmentLabel: dossier.settlementInstallment,
            paymentInfo: dossier.settlementPaymentInfo,
          })
        : buildClientHearingWhatsAppMessage({
            clientName: fallbackClientName,
            processNumber: dl.processo_numero,
            title: dl.titulo,
            dateIso: dl.data_fatal,
            time: dl.horario,
            dossier,
          });

      const html = buildClientNotificationEmailHtml({
        to: resolvedEmail,
        subject,
        category: isAgreement ? 'acordo' : 'audiencia',
        clientName: fallbackClientName,
        processNumber: dl.processo_numero,
        court: matchedLawsuit?.court || undefined,
        eventDateBr: dueDateBr,
        eventTime: dl.horario || undefined,
        meetingLink: dossier.meetingLink || undefined,
        amountLabel: dossier.settlementAmount || undefined,
        beneficiary: dossier.settlementBeneficiary || undefined,
        installmentLabel: dossier.settlementInstallment || undefined,
        paymentInfo: dossier.settlementPaymentInfo || undefined,
        messageBody,
        officeName: smtp.fromName || 'Torres & Silva Advogados Associados',
        senderSignature: vault.whatsapp.signature || 'Equipe Torres & Silva Advogados',
      });

      const ccEmail = (autoCfg.copyOfficeEmail || '').trim();
      await sendSmtpEmail({
        smtp,
        to: resolvedEmail,
        cc: ccEmail && ccEmail.toLowerCase() !== resolvedEmail.toLowerCase() ? ccEmail : undefined,
        subject,
        text: `${messageBody}\n\n--\n${vault.whatsapp.signature || 'Equipe Torres & Silva Advogados'}`,
        html,
      });

      const newLog: ClientNotificationLogItem = {
        id: dedupeId,
        channel: 'email',
        recipient: resolvedEmail,
        subject,
        sentAt: new Date().toISOString(),
        sentBy: options.triggerSource === 'vercel_cron' ? 'Robô Diário 08h' : 'Disparo Manual (Conectores)',
        category: isAgreement ? 'acordo' : 'audiencia',
      };

      const nextDossier = {
        ...dossier,
        clientEmail: dossier.clientEmail || resolvedEmail,
        notifications: [newLog, ...(dossier.notifications || [])],
      };

      await adminClient
        .from('prazos_fatais')
        .update({ observacoes: serializeDossier(nextDossier) })
        .eq('id', dl.id);

      sentCount++;
      results.push({
        deadlineId: dl.id,
        category: isAgreement ? 'acordo' : 'audiencia',
        daysUntilDue,
        dueDateBr,
        processNumber: dl.processo_numero,
        clientName: fallbackClientName,
        clientEmail: resolvedEmail,
        subject,
        status: 'sent',
        detail: `Enviado via ${smtp.fromEmail || smtp.user}`,
      });
    } catch (sendErr: unknown) {
      results.push({
        deadlineId: dl.id,
        category: isAgreement ? 'acordo' : 'audiencia',
        daysUntilDue,
        dueDateBr,
        processNumber: dl.processo_numero,
        clientName: fallbackClientName,
        clientEmail: resolvedEmail,
        subject,
        status: 'error',
        detail: sendErr instanceof Error ? sendErr.message : 'Erro SMTP ao enviar.',
      });
    }
  }

  const summaryText = options.dryRun
    ? `Simulação (${todayKey}): ${results.filter((r) => r.status === 'would_send').length} aviso(s) pronto(s) para envio, ${results.filter((r) => r.status === 'skipped_already_sent').length} já enviado(s), ${results.filter((r) => r.status === 'skipped_no_email').length} sem e-mail.`
    : `Execução (${todayKey}): ${sentCount} e-mail(s) enviado(s), ${results.filter((r) => r.status === 'skipped_already_sent').length} já avisado(s), ${results.filter((r) => r.status === 'skipped_no_email').length} sem e-mail.`;

  if (!options.dryRun) {
    const nowIso = new Date().toISOString();
    const nextVault = {
      ...vault,
      emailSmtp: {
        ...vault.emailSmtp,
        autoReminders: {
          ...autoCfg,
          lastRunAt: nowIso,
          lastRunSource: options.triggerSource,
          lastRunSummary: summaryText,
          lastRunSentCount: sentCount,
          ...(options.triggerSource === 'vercel_cron'
            ? {
                lastAutoRunAt: nowIso,
                lastAutoRunSummary: summaryText,
              }
            : {}),
        },
      },
    };
    await writeConnectorsVault(adminClient, serviceKey, nextVault).catch(() => {});
  }

  return {
    success: true,
    dryRun: options.dryRun,
    today: todayKey,
    sentCount,
    summary: summaryText,
    items: results,
  };
}

/**
 * GET /api/cron/daily-reminders
 * Chamado automaticamente pela Vercel Cron todo dia às 08:00 (Horário de Brasília / 11:00 UTC).
 */
export async function GET(request: Request) {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const authHeader = request.headers.get('authorization') || '';
  const userAgent = (request.headers.get('user-agent') || '').toLowerCase();
  const isVercelCronHeader =
    request.headers.get('x-vercel-cron') === '1' ||
    Boolean(request.headers.get('x-vercel-cron-schedule')) ||
    userAgent.startsWith('vercel-cron/');

  let authorized = false;
  if (cronSecret) {
    if (authHeader === `Bearer ${cronSecret}`) authorized = true;
  } else if (isVercelCronHeader) {
    authorized = true;
  }

  if (!authorized) {
    const lawyerAuth = await authenticateLawyerRequest(request);
    if (!lawyerAuth.ok) {
      return NextResponse.json({ error: 'Não autorizado para executar rotina automática.' }, { status: 401 });
    }
  }

  try {
    const result = await runDailyReminders({
      dryRun: false,
      forceRunWhenDisabled: false,
      triggerSource: 'vercel_cron',
    });
    return NextResponse.json(result, { status: result.success ? 200 : 500 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno no robô de lembretes.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

/**
 * POST /api/cron/daily-reminders
 * Execução ou simulação manual sob demanda feita pelo advogado em Configurações → Conectores.
 */
export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as { dryRun?: boolean };
    const result = await runDailyReminders({
      dryRun: Boolean(body.dryRun),
      forceRunWhenDisabled: true,
      triggerSource: 'manual_lawyer',
    });
    return NextResponse.json(result, { status: result.success ? 200 : 502 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao executar varredura de lembretes.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
