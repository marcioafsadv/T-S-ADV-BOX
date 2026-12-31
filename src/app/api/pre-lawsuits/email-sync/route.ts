import { NextResponse } from 'next/server';
import { ImapFlow, type MessageStructureObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import {
  authenticateLawyerRequest,
  callGeminiGenerateContent,
  readConnectorsVault,
  resolveActiveGeminiConfig,
} from '@/lib/connectorsServer';
import {
  ensureOfficeDriveHierarchy,
  findOrCreateDriveFolder,
  refreshGoogleAccessTokenIfNeeded,
  uploadBufferToGoogleDrive,
} from '@/lib/googleDriveServer';
import {
  classifyPreLawsuitAttachmentSlot,
  DEFAULT_COSTA_FONSECA_SENDERS,
  extractCaseHeuristicFromEmail,
  extractFilesFromZipBuffer,
  isLikelyEmailSignatureNoise,
  matchesAuthorizedSender,
  normalizeTextLoose,
  resolveImapConfigFromSmtp,
  sanitizeDriveSegment,
} from '@/lib/preLawsuitEmailIntake';
import type {
  ClientFolder,
  FolderFileItem,
  PreLawsuitAttachment,
  PreLawsuitCaseData,
  PreLawsuitDocSlot,
} from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const VALID_SLOTS: PreLawsuitDocSlot[] = [
  'ata_sentenca',
  'contrato_honorarios',
  'procuracao',
  'peticao_inicial_origem',
  'conversas_whatsapp',
  'notificacao_cobranca',
  'calculo_planilha',
  'peticao_gerada',
  'outros',
];

const SHORT_SLOT_LABELS: Record<PreLawsuitDocSlot, string> = {
  ata_sentenca: 'Ata Sentenca',
  contrato_honorarios: 'Contrato Honorarios',
  procuracao: 'Procuracao',
  peticao_inicial_origem: 'Inicial Origem',
  conversas_whatsapp: 'WhatsApp',
  notificacao_cobranca: 'Notificacao',
  calculo_planilha: 'Calculo',
  peticao_gerada: 'Peticao Gerada',
  outros: 'Documento',
};

const ESSENTIAL_SLOTS: PreLawsuitDocSlot[] = [
  'ata_sentenca',
  'contrato_honorarios',
  'procuracao',
  'peticao_inicial_origem',
  'conversas_whatsapp',
];

function collectAttachmentNamesFromStructure(
  node: MessageStructureObject | undefined,
  acc: Array<{ name: string; size: number; type: string; disposition: string }> = []
): Array<{ name: string; size: number; type: string; disposition: string }> {
  if (!node) return acc;
  if (Array.isArray(node.childNodes) && node.childNodes.length > 0) {
    for (const child of node.childNodes) {
      collectAttachmentNamesFromStructure(child, acc);
    }
    return acc;
  }

  const disp = String(node.disposition || '').toLowerCase();
  const dispParams = (node.dispositionParameters || {}) as Record<string, string>;
  const params = (node.parameters || {}) as Record<string, string>;
  const fileName = String(dispParams.filename || params.name || '').trim();
  const mimeType = String(node.type || '').toLowerCase();
  const size = Number(node.size || 0);

  if (
    fileName &&
    !isLikelyEmailSignatureNoise({
      fileName,
      contentType: mimeType,
      sizeBytes: size,
      contentDisposition: disp,
    })
  ) {
    acc.push({ name: fileName, size, type: mimeType, disposition: disp });
  }
  return acc;
}

function decodeSnippetForScan(raw: Buffer | undefined): string {
  if (!raw || raw.length === 0) return '';
  return raw
    .toString('latin1')
    .replace(/=\r?\n/g, '')
    .replace(/[^\x20-\x7E\xC0-\xFF\n\r]/g, ' ')
    .slice(0, 14000);
}

async function refineCaseWithGeminiText(params: {
  subject: string;
  bodyText: string;
  attachmentNames: string[];
  clientName: string;
  heuristic: ReturnType<typeof extractCaseHeuristicFromEmail>;
}): Promise<{
  opposingPartyName: string;
  opposingPartyCpfCnpj: string | null;
  originProcessNumber: string | null;
  estimatedValue: string | null;
  finePercent: string | null;
  shortNotes: string | null;
  slotsByFileName: Record<string, PreLawsuitDocSlot>;
} | null> {
  try {
    const activeGemini = await resolveActiveGeminiConfig();
    if (!activeGemini.apiKey) return null;

    const prompt = `Você é um assistente jurídico do escritório Torres & Silva Advogados Associados fazendo triagem de um e-mail enviado pela equipe do cliente "${params.clientName}" (Costa & Fonseca) com um novo caso de Execução de Título Extrajudicial (cobrança de honorários por ausência em audiência / desistência / destituição).

DADOS DO E-MAIL:
- Assunto: ${params.subject}
- Corpo (trecho): ${(params.bodyText || '').slice(0, 3500)}
- Anexos: ${JSON.stringify(params.attachmentNames)}

SUA TAREFA:
Retorne EXCLUSIVAMENTE um JSON válido (sem markdown) extraindo:
1. "opposingPartyName": NOME COMPLETO DO EXECUTADO / EX-RECLAMANTE PESSOA FÍSICA (em MAIÚSCULAS). REGRAS CRÍTICAS:
   - O Executado na execução de honorários do Costa & Fonseca é SEMPRE a PESSOA FÍSICA (ex-reclamante/ex-cliente trabalhista que assinou o contrato de honorários e faltou à audiência ou desistiu da ação).
   - NUNCA coloque a empresa Reclamada da ação trabalhista (ex.: nomes terminados em "LTDA", "S.A.", "S/A", "ME", "EPP", "EIRELI", "COMÉRCIO", "INDÚSTRIA", "RESTAURANTE", "SUPERMERCADO").
   - NUNCA coloque "COSTA & FONSECA", "ALONSO COSTA", o nome das funcionárias remetentes (Luana, Fabrício, Rosiene, Caroline), nem palavras como "EXECUTAR", "ATA", "CONTRATO", "CERTIDÃO", "RECLAMADO", "RECLAMANTE".
   - Se o nome completo da pessoa física não estiver explícito no assunto ou corpo, extraia o nome da pessoa a partir dos nomes dos anexos (removendo palavras como ATA, CONTRATO, PRINT, CONVERSAS, CERTIDÃO).
2. "opposingPartyCpfCnpj": CPF/CNPJ do executado se constar no texto (nunca o CNPJ 18.325.147/0001-17 do Costa & Fonseca), ou null.
3. "originProcessNumber": número CNJ do processo trabalhista de origem se constar, ou null.
4. "estimatedValue": valor da causa/multa se constar (ex.: "R$ 5.420,00"), ou null.
5. "finePercent": percentual de multa se citado (ex.: "15%" ou "30%"), ou null.
6. "shortNotes": resumo em 1 frase do ocorrido (ex.: "Ausência injustificada à audiência — arquivamento TRT"), ou null.
7. "slotsByFileName": mapa ligando cada nome exato de arquivo da lista de anexos a um destes slots:
   "ata_sentenca" | "contrato_honorarios" | "procuracao" | "peticao_inicial_origem" | "conversas_whatsapp" | "notificacao_cobranca" | "calculo_planilha" | "outros"

JSON EXATO:
{
  "opposingPartyName": "string | null",
  "opposingPartyCpfCnpj": "string | null",
  "originProcessNumber": "string | null",
  "estimatedValue": "string | null",
  "finePercent": "string | null",
  "shortNotes": "string | null",
  "slotsByFileName": { "nome_arquivo.pdf": "ata_sentenca" }
}`;

    const call = await callGeminiGenerateContent({
      apiKey: activeGemini.apiKey,
      preferredModel: activeGemini.preferredModel,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.05,
        responseMimeType: 'application/json',
      },
      timeoutMs: 18000,
    });

    if (!call.ok || !call.json) return null;
    const rawOut = String(
      (
        call.json as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        }
      )?.candidates?.[0]?.content?.parts?.[0]?.text || ''
    )
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    const parsed = JSON.parse(rawOut) as Record<string, unknown>;
    const aiName =
      typeof parsed.opposingPartyName === 'string' && parsed.opposingPartyName.trim().length >= 4
        ? parsed.opposingPartyName.trim().toUpperCase()
        : params.heuristic.opposingPartyName;

    const slotsOut: Record<string, PreLawsuitDocSlot> = {};
    if (parsed.slotsByFileName && typeof parsed.slotsByFileName === 'object') {
      for (const [k, v] of Object.entries(parsed.slotsByFileName as Record<string, unknown>)) {
        if (typeof v === 'string' && VALID_SLOTS.includes(v as PreLawsuitDocSlot)) {
          slotsOut[k] = v as PreLawsuitDocSlot;
        }
      }
    }

    return {
      opposingPartyName: aiName,
      opposingPartyCpfCnpj:
        typeof parsed.opposingPartyCpfCnpj === 'string' && parsed.opposingPartyCpfCnpj.trim()
          ? parsed.opposingPartyCpfCnpj.trim()
          : params.heuristic.opposingPartyCpfCnpj,
      originProcessNumber:
        typeof parsed.originProcessNumber === 'string' && parsed.originProcessNumber.trim()
          ? parsed.originProcessNumber.trim()
          : params.heuristic.originProcessNumber,
      estimatedValue:
        typeof parsed.estimatedValue === 'string' && parsed.estimatedValue.trim()
          ? parsed.estimatedValue.trim()
          : params.heuristic.estimatedValue,
      finePercent:
        typeof parsed.finePercent === 'string' && parsed.finePercent.trim()
          ? parsed.finePercent.trim()
          : params.heuristic.finePercent,
      shortNotes:
        typeof parsed.shortNotes === 'string' && parsed.shortNotes.trim()
          ? parsed.shortNotes.trim()
          : null,
      slotsByFileName: slotsOut,
    };
  } catch {
    return null;
  }
}

async function loadExistingFolderRow(params: {
  adminClient: ReturnType<typeof Object> & { from: (t: string) => unknown };
  folderId?: string | null;
  clientName: string;
}): Promise<ClientFolder | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = params.adminClient as any;
  if (params.folderId) {
    const { data } = await db
      .from('client_folders')
      .select('*')
      .eq('id', params.folderId)
      .maybeSingle();
    if (data) return data as ClientFolder;
  }
  const { data: allRows } = await db
    .from('client_folders')
    .select('*')
    .order('updated_at', { ascending: false });
  if (Array.isArray(allRows)) {
    const normTarget = normalizeTextLoose(params.clientName);
    const found = (allRows as ClientFolder[]).find(
      (r) =>
        normalizeTextLoose(r.client_name) === normTarget ||
        normalizeTextLoose(r.client_name).includes(normTarget) ||
        normTarget.includes(normalizeTextLoose(r.client_name))
    );
    if (found) return found;
  }
  return null;
}

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  let imapClient: ImapFlow | null = null;

  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: 'scan' | 'import_one';
      folderId?: string | null;
      clientName?: string;
      mailbox?: string;
      senders?: string[];
      includeForwarded?: boolean;
      onlyWithAttachments?: boolean;
      scanLimit?: number;
      uid?: number;
      overrideOpposingName?: string;
      useAi?: boolean;
    };

    const action = body.action || 'scan';
    const clientName = (body.clientName || 'COSTA & FONSECA').trim();
    const mailboxName = (body.mailbox || 'INBOX').trim() || 'INBOX';

    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    const smtp = vault.emailSmtp;
    if (!smtp?.user || !smtp?.password) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Configure primeiro o e-mail contato@torresesilvaadvocacia.com.br (usuário e senha) em Configurações → Conectores → E-mail Profissional.',
        },
        { status: 400 }
      );
    }

    const imapCfg = resolveImapConfigFromSmtp(smtp);
    imapClient = new ImapFlow({
      host: imapCfg.host,
      port: imapCfg.port,
      secure: imapCfg.secure,
      auth: {
        user: smtp.user,
        pass: smtp.password,
      },
      logger: false,
      connectionTimeout: 15000,
      greetingTimeout: 12000,
      socketTimeout: 35000,
    });

    await imapClient.connect();

    // Carrega a pasta do cliente no Supabase para deduplicação
    const existingFolder = await loadExistingFolderRow({
      adminClient: auth.adminClient,
      folderId: body.folderId,
      clientName,
    });
    const existingPreCases = (existingFolder?.files || []).filter(
      (f): f is FolderFileItem & { preLawsuitData: PreLawsuitCaseData } =>
        f.kind === 'pre_lawsuit_case' && Boolean(f.preLawsuitData)
    );

    const importedMessageIds = new Set<string>();
    const existingCaseByNormName = new Map<
      string,
      FolderFileItem & { preLawsuitData: PreLawsuitCaseData }
    >();

    for (const c of existingPreCases) {
      for (const mid of c.preLawsuitData.sourceEmailMessageIds || []) {
        if (mid) importedMessageIds.add(mid.trim().toLowerCase());
      }
      const normName = normalizeTextLoose(c.preLawsuitData.opposingPartyName);
      if (normName && c.preLawsuitData.status !== 'DISTRIBUIDO') {
        existingCaseByNormName.set(normName, c);
      }
    }

    // =========================================================================
    // AÇÃO 1: SCAN (LISTAR E-MAILS DA CAIXA SEM ALTERAR NADA)
    // =========================================================================
    if (action === 'scan') {
      const mailboxesRaw = await imapClient.list().catch(() => []);
      const mailboxes = mailboxesRaw
        .map((m) => m.path)
        .filter((p) => Boolean(p) && !/^(Sent|Trash|Spam|Junk|Drafts|Lixeira|Enviados|Rascunhos)$/i.test(p))
        .sort((a, b) => (a === 'INBOX' ? -1 : b === 'INBOX' ? 1 : a.localeCompare(b)));

      const lock = await imapClient.getMailboxLock(mailboxName, { readOnly: true });
      try {
        const exists = Number(imapClient.mailbox && typeof imapClient.mailbox !== 'boolean' ? imapClient.mailbox.exists : 0);
        const scanLimit = Math.min(Math.max(Number(body.scanLimit) || 150, 10), 250);
        const senders =
          Array.isArray(body.senders) && body.senders.length > 0
            ? body.senders.map((s) => s.trim().toLowerCase()).filter(Boolean)
            : DEFAULT_COSTA_FONSECA_SENDERS.map((s) => s.email);
        const includeForwarded = body.includeForwarded !== false;
        const onlyWithAttachments = body.onlyWithAttachments !== false;

        if (exists <= 0) {
          return NextResponse.json({
            success: true,
            accountEmail: smtp.user,
            imapHost: imapCfg.host,
            mailbox: mailboxName,
            mailboxes: mailboxes.length > 0 ? mailboxes : ['INBOX'],
            totalInMailbox: 0,
            scannedCount: 0,
            items: [],
          });
        }

        const startSeq = Math.max(1, exists - scanLimit + 1);
        const seqRange = `${startSeq}:${exists}`;

        const items: Array<{
          uid: number;
          messageId: string;
          dateIso: string;
          fromName: string;
          fromEmail: string;
          matchedSenderEmail: string | null;
          viaForward: boolean;
          subject: string;
          attachmentCount: number;
          attachmentNames: string[];
          guessedOpposingParty: string;
          guessedOriginProcess: string | null;
          guessedCpf: string | null;
          guessedValue: string | null;
          alreadyImported: boolean;
          willMergeWithCase: string | null;
        }> = [];

        let scannedCount = 0;

        for await (const msg of imapClient.fetch(seqRange, {
          uid: true,
          envelope: true,
          bodyStructure: true,
          source: { maxLength: 14336 },
        })) {
          scannedCount++;
          const env = msg.envelope;
          const fromEntry = env?.from?.[0];
          const fromEmail = String(fromEntry?.address || '').trim().toLowerCase();
          const fromName = String(fromEntry?.name || '').trim();
          const subject = String(env?.subject || '(Sem assunto)').trim();
          const messageId = String(env?.messageId || `imap:${mailboxName}:${msg.uid}`).trim();
          const dateIso = env?.date ? new Date(env.date).toISOString() : new Date().toISOString();

          const attachmentsMeta = collectAttachmentNamesFromStructure(msg.bodyStructure);
          if (onlyWithAttachments && attachmentsMeta.length === 0) {
            continue;
          }

          const snippet = decodeSnippetForScan(msg.source);
          const match = matchesAuthorizedSender({
            fromEmail,
            fromName,
            subject,
            bodySnippet: snippet,
            authorizedEmails: senders,
            includeForwarded,
          });

          if (!match.matched) continue;

          const attNames = attachmentsMeta.map((a) => a.name);
          const heuristic = extractCaseHeuristicFromEmail({
            subject,
            bodyText: snippet,
            attachmentNames: attNames,
          });

          const normId = messageId.toLowerCase();
          const fallbackUidId = `imap:${mailboxName}:${msg.uid}`.toLowerCase();
          const alreadyImported =
            importedMessageIds.has(normId) || importedMessageIds.has(fallbackUidId);

          const mergeTarget = existingCaseByNormName.get(
            normalizeTextLoose(heuristic.opposingPartyName)
          );

          items.push({
            uid: msg.uid,
            messageId,
            dateIso,
            fromName,
            fromEmail,
            matchedSenderEmail: match.matchedSenderEmail,
            viaForward: match.viaForward,
            subject,
            attachmentCount: attNames.length,
            attachmentNames: attNames,
            guessedOpposingParty: heuristic.opposingPartyName,
            guessedOriginProcess: heuristic.originProcessNumber,
            guessedCpf: heuristic.opposingPartyCpfCnpj,
            guessedValue: heuristic.estimatedValue,
            alreadyImported,
            willMergeWithCase: mergeTarget?.preLawsuitData.opposingPartyName || null,
          });
        }

        items.sort((a, b) => b.dateIso.localeCompare(a.dateIso));

        return NextResponse.json({
          success: true,
          accountEmail: smtp.user,
          imapHost: imapCfg.host,
          mailbox: mailboxName,
          mailboxes: mailboxes.length > 0 ? mailboxes : ['INBOX'],
          totalInMailbox: exists,
          scannedCount,
          items,
        });
      } finally {
        lock.release();
      }
    }

    // =========================================================================
    // AÇÃO 2: IMPORT_ONE (BAIXA ANEXOS, CLASSIFICA COM IA, SOBE NO DRIVE E GRAVA PASTA)
    // =========================================================================
    if (action === 'import_one') {
      const uid = Number(body.uid);
      if (!Number.isFinite(uid) || uid <= 0) {
        return NextResponse.json(
          { success: false, error: 'UID do e-mail inválido.' },
          { status: 400 }
        );
      }

      const lock = await imapClient.getMailboxLock(mailboxName, { readOnly: true });
      let rawSource: Buffer | null = null;
      try {
        const fetched = await imapClient.fetchOne(String(uid), { source: true, uid: true }, { uid: true });
        if (fetched && typeof fetched !== 'boolean' && fetched.source) {
          rawSource = Buffer.from(fetched.source);
        }
      } finally {
        lock.release();
      }

      if (!rawSource) {
        return NextResponse.json(
          { success: false, error: `E-mail UID ${uid} não encontrado na pasta ${mailboxName}.` },
          { status: 404 }
        );
      }

      const parsed = await simpleParser(rawSource);
      const subject = String(parsed.subject || '(Sem assunto)').trim();
      const bodyText = String(parsed.text || '').trim();
      const fromText = parsed.from?.text || '';
      const messageId = String(parsed.messageId || `imap:${mailboxName}:${uid}`).trim();
      const dateStr = parsed.date
        ? new Date(parsed.date).toLocaleDateString('pt-BR')
        : new Date().toLocaleDateString('pt-BR');

      const normMid = messageId.toLowerCase();
      const fallbackUidId = `imap:${mailboxName}:${uid}`.toLowerCase();
      if (importedMessageIds.has(normMid) || importedMessageIds.has(fallbackUidId)) {
        return NextResponse.json({
          success: true,
          status: 'skipped_duplicate',
          messageId,
          caseName: subject,
          uploadedCount: 0,
          driveCount: 0,
        });
      }

      // Extrai anexos válidos e descompacta arquivos .zip automaticamente
      const extractedFiles: Array<{
        fileName: string;
        mimeType: string;
        buffer: Buffer;
      }> = [];

      for (const att of parsed.attachments || []) {
        const fileName = String(att.filename || `anexo-${extractedFiles.length + 1}`).trim();
        const mimeType = String(att.contentType || 'application/octet-stream').toLowerCase();
        const buf = Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content || '');
        if (buf.length === 0) continue;

        if (
          isLikelyEmailSignatureNoise({
            fileName,
            contentType: mimeType,
            sizeBytes: buf.length,
            contentDisposition: att.contentDisposition,
          })
        ) {
          continue;
        }

        if (fileName.toLowerCase().endsWith('.zip') || mimeType.includes('zip')) {
          const unzipped = extractFilesFromZipBuffer(buf);
          for (const entry of unzipped) {
            extractedFiles.push(entry);
          }
        } else {
          extractedFiles.push({ fileName, mimeType, buffer: buf });
        }
      }

      const attNames = extractedFiles.map((f) => f.fileName);
      const heuristic = extractCaseHeuristicFromEmail({
        subject,
        bodyText,
        attachmentNames: attNames,
      });

      const aiRefined =
        body.useAi !== false
          ? await refineCaseWithGeminiText({
              subject,
              bodyText,
              attachmentNames: attNames,
              clientName,
              heuristic,
            })
          : null;

      const opposingPartyName = (
        body.overrideOpposingName?.trim() ||
        aiRefined?.opposingPartyName ||
        heuristic.opposingPartyName
      ).toUpperCase();

      const opposingPartyCpfCnpj =
        aiRefined?.opposingPartyCpfCnpj || heuristic.opposingPartyCpfCnpj;
      const originProcessNumber =
        aiRefined?.originProcessNumber || heuristic.originProcessNumber;
      const estimatedValue = aiRefined?.estimatedValue || heuristic.estimatedValue;
      const finePercent = aiRefined?.finePercent || heuristic.finePercent || '15%';

      const emailSummaryNote = [
        `[Importado do e-mail em ${dateStr}]`,
        `Assunto: ${subject}`,
        fromText ? `Remetente: ${fromText}` : '',
        aiRefined?.shortNotes ? `Resumo IA: ${aiRefined.shortNotes}` : '',
        bodyText ? `Trecho do e-mail: ${bodyText.slice(0, 600)}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      // Verifica se já existe pasta aberta para o mesmo Executado ou mesmo processo de origem
      const normOppName = normalizeTextLoose(opposingPartyName);
      const matchingExisting = existingPreCases.find((c) => {
        if (c.preLawsuitData.status === 'DISTRIBUIDO') return false;
        const sameName = normalizeTextLoose(c.preLawsuitData.opposingPartyName) === normOppName;
        const sameOrigin =
          originProcessNumber &&
          c.preLawsuitData.originProcessNumber &&
          c.preLawsuitData.originProcessNumber.replace(/\D/g, '') ===
            originProcessNumber.replace(/\D/g, '');
        return Boolean(sameName || sameOrigin);
      });

      // Prepara Google Drive se conectado
      let driveAccessToken: string | null = null;
      let targetSubFolderId: string | null = null;
      let targetSubFolderUrl: string | null =
        matchingExisting?.preLawsuitData.driveFolderUrl || null;

      const cleanOppSeg = sanitizeDriveSegment(opposingPartyName).slice(0, 48) || 'Novo Caso';
      const subFolderName = `A Distribuir - ${cleanOppSeg}`;

      if (vault.googleDrive?.connected && extractedFiles.length > 0) {
        try {
          const refreshed = await refreshGoogleAccessTokenIfNeeded(
            auth.adminClient,
            auth.serviceKey,
            vault
          );
          driveAccessToken = refreshed.accessToken;
          const hierarchy = await ensureOfficeDriveHierarchy(
            driveAccessToken,
            vault.googleDrive.rootFolderName || 'T&S ADV BOX'
          );
          const clientDriveFolder = await findOrCreateDriveFolder(
            driveAccessToken,
            sanitizeDriveSegment(clientName) || 'COSTA & FONSECA',
            hierarchy.clientsFolderId
          );
          const subFolder = await findOrCreateDriveFolder(
            driveAccessToken,
            subFolderName,
            clientDriveFolder.id
          );
          targetSubFolderId = subFolder.id;
          targetSubFolderUrl = subFolder.webViewLink;
        } catch (driveErr) {
          console.warn('Aviso Drive durante importação de e-mail:', driveErr);
        }
      }

      const existingAttKeys = new Set(
        (matchingExisting?.preLawsuitData.attachments || []).map(
          (a) => `${normalizeTextLoose(a.originalName)}::${a.sizeKb}`
        )
      );

      const addedAttachments: PreLawsuitAttachment[] = [];
      let driveCount = 0;
      const baseSeq = matchingExisting?.preLawsuitData.attachments.length || 0;

      for (let i = 0; i < extractedFiles.length; i++) {
        const f = extractedFiles[i];
        const sizeKb = Math.max(1, Math.round(f.buffer.length / 1024));
        const dedupKey = `${normalizeTextLoose(f.fileName)}::${sizeKb}`;
        if (existingAttKeys.has(dedupKey)) continue;
        existingAttKeys.add(dedupKey);

        const slot: PreLawsuitDocSlot =
          aiRefined?.slotsByFileName?.[f.fileName] ||
          classifyPreLawsuitAttachmentSlot(f.fileName);

        const extMatch = f.fileName.match(/(\.[a-zA-Z0-9]{1,8})$/);
        const ext = extMatch ? extMatch[1].toLowerCase() : '.pdf';
        const seq = String(baseSeq + addedAttachments.length + 1).padStart(2, '0');
        const shortSlot = SHORT_SLOT_LABELS[slot] || 'Doc';
        const standardName = `${seq} - ${sanitizeDriveSegment(shortSlot)} - ${cleanOppSeg}${ext}`;

        let driveMeta: Partial<PreLawsuitAttachment> = { storageProvider: 'local' };
        if (driveAccessToken && targetSubFolderId) {
          try {
            const uploaded = await uploadBufferToGoogleDrive({
              accessToken: driveAccessToken,
              parentFolderId: targetSubFolderId,
              fileName: standardName,
              mimeType: f.mimeType,
              buffer: f.buffer,
            });
            driveMeta = {
              driveFileId: uploaded.id,
              driveWebViewLink: uploaded.webViewLink,
              driveFolderUrl: targetSubFolderUrl || undefined,
              storageProvider: 'google_drive',
            };
            driveCount++;
          } catch (upErr) {
            console.warn(`Falha ao subir ${standardName} ao Drive:`, upErr);
          }
        }

        addedAttachments.push({
          id: `patt-mail-${Date.now()}-${i}`,
          slot,
          originalName: f.fileName,
          standardName,
          sizeKb,
          uploadedAt: new Date().toISOString(),
          ...driveMeta,
        });
      }

      const nowIso = new Date().toISOString();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = auth.adminClient as any;

      let updatedFolder: ClientFolder;
      let statusOutcome: 'created' | 'merged' = 'created';

      if (existingFolder) {
        let nextFiles: FolderFileItem[];

        if (matchingExisting) {
          statusOutcome = 'merged';
          nextFiles = (existingFolder.files || []).map((item) => {
            if (item.id !== matchingExisting.id || !item.preLawsuitData) return item;
            const mergedAtts = [...item.preLawsuitData.attachments, ...addedAttachments];
            const allEssential = ESSENTIAL_SLOTS.every((s) =>
              mergedAtts.some((a) => a.slot === s)
            );
            const mergedMids = Array.from(
              new Set([
                ...(item.preLawsuitData.sourceEmailMessageIds || []),
                messageId,
                `imap:${mailboxName}:${uid}`,
              ])
            );
            return {
              ...item,
              preLawsuitData: {
                ...item.preLawsuitData,
                opposingPartyCpfCnpj:
                  item.preLawsuitData.opposingPartyCpfCnpj || opposingPartyCpfCnpj,
                originProcessNumber:
                  item.preLawsuitData.originProcessNumber || originProcessNumber,
                estimatedValue: item.preLawsuitData.estimatedValue || estimatedValue,
                driveFolderUrl: targetSubFolderUrl || item.preLawsuitData.driveFolderUrl || null,
                emailNotes: item.preLawsuitData.emailNotes
                  ? `${item.preLawsuitData.emailNotes}\n\n---\n${emailSummaryNote}`
                  : emailSummaryNote,
                sourceEmailMessageIds: mergedMids,
                status:
                  item.preLawsuitData.status === 'DISTRIBUIDO'
                    ? 'DISTRIBUIDO'
                    : allEssential
                      ? 'PRONTO_PROTOCOLO'
                      : 'A_DISTRIBUIR',
                attachments: mergedAtts,
              },
            };
          });
        } else {
          const allEssential = ESSENTIAL_SLOTS.every((s) =>
            addedAttachments.some((a) => a.slot === s)
          );
          const newCaseData: PreLawsuitCaseData = {
            opposingPartyName,
            opposingPartyCpfCnpj: opposingPartyCpfCnpj || null,
            opposingPartyQualification: null,
            actionType: 'Execução de Título Extrajudicial — Honorários',
            originProcessNumber: originProcessNumber || null,
            estimatedValue: estimatedValue || null,
            finePercent: finePercent || '15%',
            emailNotes: emailSummaryNote,
            status: allEssential ? 'PRONTO_PROTOCOLO' : 'A_DISTRIBUIR',
            driveFolderUrl: targetSubFolderUrl || null,
            sourceEmailMessageIds: [messageId, `imap:${mailboxName}:${uid}`],
            attachments: addedAttachments,
          };

          const newItem: FolderFileItem = {
            id: `pre-mail-${Date.now()}-${uid}`,
            originalName: opposingPartyName,
            standardName: opposingPartyName,
            sizeKb: addedAttachments.reduce((acc, a) => acc + a.sizeKb, 0),
            checklistItemId: null,
            uploadedAt: nowIso,
            kind: 'pre_lawsuit_case',
            docTag: newCaseData.actionType,
            preLawsuitData: newCaseData,
          };

          nextFiles = [newItem, ...(existingFolder.files || [])];
        }

        const { error: updErr } = await db
          .from('client_folders')
          .update({ files: nextFiles, updated_at: nowIso })
          .eq('id', existingFolder.id);

        if (updErr) {
          throw new Error(`Erro ao atualizar pasta no Supabase: ${updErr.message}`);
        }

        updatedFolder = {
          ...existingFolder,
          files: nextFiles,
          updated_at: nowIso,
        };
      } else {
        const allEssential = ESSENTIAL_SLOTS.every((s) =>
          addedAttachments.some((a) => a.slot === s)
        );
        const newCaseData: PreLawsuitCaseData = {
          opposingPartyName,
          opposingPartyCpfCnpj: opposingPartyCpfCnpj || null,
          opposingPartyQualification: null,
          actionType: 'Execução de Título Extrajudicial — Honorários',
          originProcessNumber: originProcessNumber || null,
          estimatedValue: estimatedValue || null,
          finePercent: finePercent || '15%',
          emailNotes: emailSummaryNote,
          status: allEssential ? 'PRONTO_PROTOCOLO' : 'A_DISTRIBUIR',
          driveFolderUrl: targetSubFolderUrl || null,
          sourceEmailMessageIds: [messageId, `imap:${mailboxName}:${uid}`],
          attachments: addedAttachments,
        };

        const newItem: FolderFileItem = {
          id: `pre-mail-${Date.now()}-${uid}`,
          originalName: opposingPartyName,
          standardName: opposingPartyName,
          sizeKb: addedAttachments.reduce((acc, a) => acc + a.sizeKb, 0),
          checklistItemId: null,
          uploadedAt: nowIso,
          kind: 'pre_lawsuit_case',
          docTag: newCaseData.actionType,
          preLawsuitData: newCaseData,
        };

        const { data: createdRow, error: insErr } = await db
          .from('client_folders')
          .insert({
            client_name: clientName,
            client_whatsapp: '',
            case_type: 'Cível',
            checklist: [],
            files: [newItem],
            notes: 'Pasta criada automaticamente pela sincronização de e-mails.',
            created_at: nowIso,
            updated_at: nowIso,
          })
          .select()
          .single();

        if (insErr || !createdRow) {
          throw new Error(`Erro ao criar pasta no Supabase: ${insErr?.message || 'desconhecido'}`);
        }
        updatedFolder = createdRow as ClientFolder;
      }

      return NextResponse.json({
        success: true,
        status: statusOutcome,
        messageId,
        caseName: opposingPartyName,
        uploadedCount: addedAttachments.length,
        driveCount,
        folderUrl: targetSubFolderUrl,
        updatedFolder,
      });
    }

    return NextResponse.json({ success: false, error: 'Ação inválida.' }, { status: 400 });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'Erro interno ao sincronizar e-mails.';
    const friendly =
      /AUTH|Authentication failed|Invalid credentials|LOGIN/i.test(rawMsg)
        ? 'Falha na autenticação IMAP da conta contato@torresesilvaadvocacia.com.br. Confira a senha salva em Configurações → Conectores → E-mail Profissional.'
        : /ENOTFOUND|ETIMEDOUT|ECONNREFUSED|timeout/i.test(rawMsg)
          ? `Não foi possível conectar ao servidor IMAP (${rawMsg}). Verifique se o IMAP está habilitado na conta UOL Host.`
          : rawMsg;
    return NextResponse.json({ success: false, error: friendly }, { status: 500 });
  } finally {
    if (imapClient) {
      await imapClient.logout().catch(() => {});
    }
  }
}
