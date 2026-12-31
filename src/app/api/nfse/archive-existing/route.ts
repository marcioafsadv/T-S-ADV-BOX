import { NextResponse } from 'next/server';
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
import { onlyDigits, type IssuedNfseRecord } from '@/lib/nfse/types';
import type { FolderFileItem } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 45;

function parseXmlMetadata(xml: string): {
  numeroNfse?: string;
  chaveAcesso?: string;
  competenceDate?: string;
  issuedAt?: string;
  amount?: number;
  tomadorName?: string;
  tomadorCpfCnpj?: string;
  description?: string;
} {
  const tag = (name: string) => {
    const m = xml.match(new RegExp(`<${name}[^>]*>([^<]+)</${name}>`, 'i'));
    return m ? m[1].trim() : undefined;
  };
  const idMatch = xml.match(/<infNFSe[^>]+Id="NFS([^"]+)"/i);
  const vServRaw = tag('vServ') || tag('vLiq');
  const parsedAmount = vServRaw ? Number(vServRaw.replace(',', '.')) : undefined;
  const tomaBlock = xml.match(/<toma>([\s\S]*?)<\/toma>/i)?.[1] || '';
  const tomaTag = (name: string) => {
    const m = tomaBlock.match(new RegExp(`<${name}[^>]*>([^<]+)</${name}>`, 'i'));
    return m ? m[1].trim() : undefined;
  };

  return {
    numeroNfse: tag('nNFSe') || tag('nDFSe'),
    chaveAcesso: idMatch ? idMatch[1].trim() : tag('chNFSe'),
    competenceDate: tag('dCompet'),
    issuedAt: tag('dhProc') || tag('dhEmi'),
    amount: Number.isFinite(parsedAmount) ? parsedAmount : undefined,
    tomadorName: tomaTag('xNome'),
    tomadorCpfCnpj: tomaTag('CNPJ') || tomaTag('CPF'),
    description: tag('xDescServ'),
  };
}

async function tryExtractPdfWithGemini(buf: Buffer): Promise<{
  numeroNfse?: string;
  chaveAcesso?: string;
  competenceDate?: string;
  issuedAt?: string;
  amount?: number;
  tomadorName?: string;
  tomadorCpfCnpj?: string;
  description?: string;
} | null> {
  try {
    if (buf.length > 6 * 1024 * 1024) return null;
    const cfg = await resolveActiveGeminiConfig();
    if (!cfg.apiKey) return null;

    const res = await callGeminiGenerateContent({
      apiKey: cfg.apiKey,
      preferredModel: cfg.preferredModel,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text:
                'Extraia os metadados desta Nota Fiscal de Serviços Eletrônica (DANFSe / NFS-e) e responda EXCLUSIVAMENTE com um JSON válido no formato:\n' +
                '{"numeroNfse":"string ou null","chaveAcesso":"string (50 caracteres) ou null","competenceDate":"YYYY-MM-DD ou null","issuedAt":"ISO string ou null","amount":number ou null,"tomadorName":"string ou null","tomadorCpfCnpj":"somente digitos ou null","description":"string ou null"}',
            },
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: buf.toString('base64'),
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
      },
      timeoutMs: 18000,
    });

    if (!res.ok || !res.json) return null;
    const gJson = res.json as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const txt = String(gJson?.candidates?.[0]?.content?.parts?.[0]?.text || '')
      .replace(/^```json\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    if (!txt) return null;
    const parsed = JSON.parse(txt) as Record<string, unknown>;
    return {
      numeroNfse: typeof parsed.numeroNfse === 'string' ? parsed.numeroNfse.trim() : undefined,
      chaveAcesso: typeof parsed.chaveAcesso === 'string' ? parsed.chaveAcesso.trim() : undefined,
      competenceDate:
        typeof parsed.competenceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.competenceDate)
          ? parsed.competenceDate
          : undefined,
      issuedAt: typeof parsed.issuedAt === 'string' ? parsed.issuedAt.trim() : undefined,
      amount: typeof parsed.amount === 'number' && parsed.amount > 0 ? parsed.amount : undefined,
      tomadorName: typeof parsed.tomadorName === 'string' ? parsed.tomadorName.trim() : undefined,
      tomadorCpfCnpj:
        typeof parsed.tomadorCpfCnpj === 'string' ? onlyDigits(parsed.tomadorCpfCnpj) : undefined,
      description: typeof parsed.description === 'string' ? parsed.description.trim() : undefined,
    };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json(
        { success: false, error: 'Selecione o arquivo PDF ou XML da Nota Fiscal já emitida.' },
        { status: 400 }
      );
    }
    if (file.size > 20 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Arquivo excede o limite de 20 MB.' },
        { status: 400 }
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const lowerName = file.name.toLowerCase();
    const isXml = lowerName.endsWith('.xml') || file.type.includes('xml');
    const isPdf = lowerName.endsWith('.pdf') || file.type === 'application/pdf';

    const inputNumero = String(formData.get('numeroNfse') || '').trim();
    const inputChave = String(formData.get('chaveAcesso') || '').trim();
    const inputComp = String(formData.get('competenceDate') || '').trim();
    const inputAmount = Number(String(formData.get('serviceAmount') || '0').replace(',', '.'));
    const inputTomadorName = String(formData.get('tomadorName') || '').trim();
    const inputTomadorDoc = onlyDigits(String(formData.get('tomadorCpfCnpj') || ''));
    const inputTomadorEmail = String(formData.get('tomadorEmail') || '').trim();
    const inputTomadorPhone = String(formData.get('tomadorPhone') || '').trim();
    const inputDesc = String(formData.get('description') || '').trim();
    const clientFolderId = String(formData.get('clientFolderId') || '').trim();
    const lawsuitNumber = String(formData.get('lawsuitNumber') || '').trim();

    // Extrai automaticamente metadados do XML ou PDF quando não preenchidos manualmente
    let extracted: ReturnType<typeof parseXmlMetadata> | null = null;
    if (isXml) {
      extracted = parseXmlMetadata(buf.toString('utf8'));
    } else if (isPdf && (!inputNumero || !inputChave)) {
      extracted = await tryExtractPdfWithGemini(buf);
    }

    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    const nfseCfg = vault.nfseNacional;

    const numeroNfse = inputNumero || extracted?.numeroNfse || 'Externa';
    const competenceDate =
      (/^\d{4}-\d{2}-\d{2}$/.test(inputComp) ? inputComp : '') ||
      extracted?.competenceDate ||
      new Date().toISOString().slice(0, 10);
    const chaveAcesso =
      inputChave ||
      extracted?.chaveAcesso ||
      `EXT-${onlyDigits(nfseCfg.prestadorCnpj)}-${numeroNfse}-${Date.now()}`;
    const amount =
      Number.isFinite(inputAmount) && inputAmount > 0
        ? inputAmount
        : extracted?.amount || 0;
    const tomadorName = inputTomadorName || extracted?.tomadorName || 'Cliente';
    const tomadorCpfCnpj = inputTomadorDoc || extracted?.tomadorCpfCnpj || '';
    const description =
      inputDesc ||
      extracted?.description ||
      `Honorários advocatícios referentes à competência ${competenceDate}.`;
    const issuedAt = extracted?.issuedAt || new Date().toISOString();

    // 1. Faz upload no Google Drive em Clientes / <Cliente> / Notas Fiscais (NFS-e)
    let driveWebViewLink: string | undefined;
    let driveFolderUrl: string | undefined;
    let driveFileId: string | undefined;
    let driveWarning: string | null = null;

    if (vault.googleDrive.connected) {
      try {
        const { accessToken } = await refreshGoogleAccessTokenIfNeeded(
          auth.adminClient,
          auth.serviceKey,
          vault
        );
        let clientsFolderId = vault.googleDrive.clientsFolderId;
        if (!clientsFolderId) {
          const hierarchy = await ensureOfficeDriveHierarchy(
            accessToken,
            vault.googleDrive.rootFolderName || 'T&S ADV BOX'
          );
          clientsFolderId = hierarchy.clientsFolderId;
        }
        const clientFolder = await findOrCreateDriveFolder(
          accessToken,
          tomadorName.slice(0, 90) || 'Cliente',
          clientsFolderId
        );
        const nfFolder = await findOrCreateDriveFolder(
          accessToken,
          'Notas Fiscais (NFS-e)',
          clientFolder.id
        );

        const ext = isXml ? '.xml' : isPdf ? '.pdf' : file.name.slice(file.name.lastIndexOf('.')) || '.pdf';
        const uploadName = `NFSe_${numeroNfse.replace(/[^a-zA-Z0-9_-]/g, '')}_${competenceDate}${ext}`;

        const uploaded = await uploadBufferToGoogleDrive({
          accessToken,
          parentFolderId: nfFolder.id,
          fileName: uploadName,
          mimeType: file.type || (isXml ? 'application/xml' : 'application/pdf'),
          buffer: buf,
        });

        driveFileId = uploaded.id;
        driveWebViewLink = uploaded.webViewLink;
        driveFolderUrl = nfFolder.webViewLink;
      } catch (drvErr: unknown) {
        driveWarning =
          drvErr instanceof Error
            ? `Nota arquivada na Pasta do Cliente, mas falhou ao enviar ao Google Drive: ${drvErr.message}`
            : 'Nota arquivada, mas não foi possível subir para o Google Drive.';
      }
    }

    const record: IssuedNfseRecord = {
      environment: 'producao',
      chaveAcesso,
      numeroNfse,
      numeroDps: Number(numeroNfse) || 0,
      serieDps: '70000',
      idDps: `EXT-${chaveAcesso}`,
      issuedAt,
      competenceDate,
      amount,
      tomadorName,
      tomadorCpfCnpj,
      tomadorEmail: inputTomadorEmail || undefined,
      description,
      cTribNac: nfseCfg.cTribNac || '171401',
      cTribMun: nfseCfg.cTribMun || '001',
      cNbs: nfseCfg.cNbs || '113019000',
      pTotTribSN: Number(nfseCfg.pTotTribSN ?? 4.5),
      prestadorCnpj: nfseCfg.prestadorCnpj || '55698582000113',
      prestadorRazaoSocial: nfseCfg.prestadorRazaoSocial || 'Torres & Silva Advogados Associados',
      prestadorMunicipio: nfseCfg.prestadorMunicipioNome || 'Itu',
      prestadorUf: nfseCfg.prestadorUf || 'SP',
      prestadorEndereco:
        nfseCfg.prestadorEndereco ||
        'R CARLOS SCALET, 58, PARQUE RESIDENCIAL PRESIDENTE MEDICI',
      prestadorCep: nfseCfg.prestadorCep || '13310131',
      prestadorEmail: nfseCfg.prestadorEmail || 'contato@torresesilvaadvocacia.com.br',
      prestadorTelefone: nfseCfg.prestadorTelefone || '11955996164',
      status: 'autorizada',
      drivePdfUrl: !isXml ? driveWebViewLink : undefined,
      driveXmlUrl: isXml ? driveWebViewLink : undefined,
      driveFolderUrl,
    };

    // 2. Arquiva automaticamente na Pasta do Cliente (client_folders) com `clientVisible: true`
    let archivedInFolder = false;
    try {
      const normName = (s: string) =>
        s
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();

      const targetNameNorm = normName(tomadorName);
      let targetRow: { id: string; client_name: string; files: FolderFileItem[] | null } | null =
        null;

      if (clientFolderId) {
        const { data } = await auth.adminClient
          .from('client_folders')
          .select('id, client_name, files')
          .eq('id', clientFolderId)
          .maybeSingle();
        if (data) {
          targetRow = data as { id: string; client_name: string; files: FolderFileItem[] | null };
        }
      }

      if (!targetRow) {
        const { data: allFolders } = await auth.adminClient
          .from('client_folders')
          .select('id, client_name, notes, files')
          .order('updated_at', { ascending: false })
          .limit(300);

        if (Array.isArray(allFolders)) {
          const matched = allFolders.find((row: Record<string, unknown>) => {
            const fn = normName(String(row.client_name || ''));
            if (
              fn &&
              targetNameNorm &&
              (fn === targetNameNorm || fn.includes(targetNameNorm) || targetNameNorm.includes(fn))
            ) {
              return true;
            }
            if (tomadorCpfCnpj.length >= 11) {
              const notesDigits = onlyDigits(String(row.notes || ''));
              if (notesDigits.includes(tomadorCpfCnpj)) return true;
            }
            return false;
          });
          if (matched) {
            targetRow = matched as {
              id: string;
              client_name: string;
              files: FolderFileItem[] | null;
            };
          }
        }
      }

      const compParts = competenceDate.match(/^(\d{4})-(\d{2})/);
      const compLabel = compParts ? `${compParts[2]}/${compParts[1]}` : competenceDate;
      const moneyLabel = amount.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
      });
      const nowIso = new Date().toISOString();

      const nfseFileItem: FolderFileItem = {
        id: `nfse-${chaveAcesso.slice(-16)}`,
        kind: 'nfse_invoice',
        checklistItemId: null,
        docTag: 'Nota Fiscal (NFS-e)',
        originalName: file.name,
        standardName: `NFS-e nº ${numeroNfse} (${compLabel}) — ${moneyLabel}`,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        uploadedAt: nowIso,
        driveFileId,
        driveWebViewLink,
        driveFolderUrl,
        storageProvider: driveWebViewLink ? 'google_drive' : 'local',
        lawsuitNumber: lawsuitNumber || null,
        clientVisible: true,
        nfseSnapshot: record as unknown as Record<string, unknown>,
      };

      if (targetRow) {
        const existingFiles = Array.isArray(targetRow.files) ? targetRow.files : [];
        const alreadyExists = existingFiles.some((f) => f.id === nfseFileItem.id);
        const nextFiles = alreadyExists
          ? existingFiles.map((f) => (f.id === nfseFileItem.id ? nfseFileItem : f))
          : [nfseFileItem, ...existingFiles];

        await auth.adminClient
          .from('client_folders')
          .update({ files: nextFiles, updated_at: nowIso })
          .eq('id', targetRow.id);
        archivedInFolder = true;
      } else {
        await auth.adminClient.from('client_folders').insert({
          client_name: tomadorName,
          client_whatsapp: inputTomadorPhone,
          case_type: tomadorCpfCnpj.length === 14 ? 'Empresarial / Pessoa Jurídica' : 'Cível Geral',
          checklist: [],
          notes: `Pasta criada automaticamente ao arquivar NFS-e nº ${numeroNfse}.`,
          files: [nfseFileItem],
          created_at: nowIso,
          updated_at: nowIso,
        });
        archivedInFolder = true;
      }
    } catch {
      // best-effort
    }

    return NextResponse.json({
      success: true,
      nfse: record,
      archivedInFolder,
      driveWarning,
    });
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : 'Erro interno ao arquivar Nota Fiscal já emitida.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
