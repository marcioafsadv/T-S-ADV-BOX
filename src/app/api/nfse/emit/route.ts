import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  readConnectorsVault,
  writeConnectorsVault,
} from '@/lib/connectorsServer';
import {
  buildDpsXml,
  decodeNfseXmlGZipB64,
  signDpsXmlAndCompress,
  type DpsLayoutVersion,
} from '@/lib/nfse/dpsXmlBuilder';
import {
  parseA1PfxCertificate,
  readEncryptedPfxFromVault,
  transmitDpsToSefinNacional,
  tryFetchOfficialDanfsePdf,
} from '@/lib/nfse/nfseClientServer';
import { buildDanfseHtmlDocument } from '@/lib/nfse/danfseReport';
import {
  onlyDigits,
  type IssuedNfseRecord,
  type NfseEmitRequestInput,
} from '@/lib/nfse/types';
import type { FolderFileItem } from '@/lib/types';
import {
  ensureOfficeDriveHierarchy,
  findOrCreateDriveFolder,
  refreshGoogleAccessTokenIfNeeded,
  uploadBufferToGoogleDrive,
} from '@/lib/googleDriveServer';
import { buildClientNotificationEmailHtml, sendSmtpEmail } from '@/lib/emailServer';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await request.json().catch(() => null)) as NfseEmitRequestInput | null;
    if (!body || !body.tomador) {
      return NextResponse.json(
        { success: false, error: 'Dados do tomador e do serviço são obrigatórios.' },
        { status: 400 }
      );
    }

    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    const nfseCfg = vault.nfseNacional;

    if (!nfseCfg.certUploaded || !nfseCfg.certPassword) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Certificado e-CNPJ A1 não configurado. Vá em Configurações → Conectores → NFS-e Nacional (Gov.br) e envie seu arquivo .pfx.',
        },
        { status: 400 }
      );
    }

    const pfxBuffer = await readEncryptedPfxFromVault(auth.adminClient, auth.serviceKey);
    if (!pfxBuffer) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Certificado A1 não encontrado no cofre. Reenvie o arquivo .pfx em Configurações → Conectores.',
        },
        { status: 400 }
      );
    }

    const cert = parseA1PfxCertificate(pfxBuffer, nfseCfg.certPassword);
    if (cert.isExpired) {
      return NextResponse.json(
        {
          success: false,
          error: `Certificado digital A1 vencido em ${new Date(cert.validTo).toLocaleDateString('pt-BR')}.`,
        },
        { status: 400 }
      );
    }

    // 1-3. Monta, assina e transmite DPS com auto-adaptação de versão entre SefinNacional 1.6.0 (v1.01) e 1.8.0 (v1.02)
    const dpsNumber = Math.max(1, Number(nfseCfg.nextDpsNumber || 1));
    const versionOrder: DpsLayoutVersion[] =
      nfseCfg.environment === 'producao' ? ['1.01', '1.02', '1.00'] : ['1.02', '1.01', '1.00'];

    let built = buildDpsXml({
      config: nfseCfg,
      input: body,
      dpsNumber,
      layoutVersion: versionOrder[0],
    });
    let signed = signDpsXmlAndCompress({
      built,
      privateKeyPem: cert.privateKeyPem,
      certificateBase64Der: cert.certificateBase64Der,
    });
    let tx = await transmitDpsToSefinNacional({
      cert,
      environment: nfseCfg.environment || 'homologacao',
      dpsXmlGZipB64: signed.dpsXmlGZipB64,
    });

    for (let i = 1; i < versionOrder.length && !tx.ok; i++) {
      const isVersionMismatch = Boolean(
        tx.errors?.some(
          (e) =>
            e.codigo === 'E1235' &&
            /TVerNFSe|'versao' attribute is invalid/i.test(e.complemento || tx.rawText || '')
        )
      );
      if (!isVersionMismatch) break;

      built = buildDpsXml({
        config: nfseCfg,
        input: body,
        dpsNumber,
        layoutVersion: versionOrder[i],
      });
      signed = signDpsXmlAndCompress({
        built,
        privateKeyPem: cert.privateKeyPem,
        certificateBase64Der: cert.certificateBase64Der,
      });
      tx = await transmitDpsToSefinNacional({
        cert,
        environment: nfseCfg.environment || 'homologacao',
        dpsXmlGZipB64: signed.dpsXmlGZipB64,
      });
    }

    if (!tx.ok) {
      const errorList =
        tx.errors && tx.errors.length > 0
          ? tx.errors
              .map((e) => {
                const base = `${e.codigo ? `[${e.codigo}] ` : ''}${e.descricao || ''}`;
                const extra = [
                  e.complemento || '',
                  e.parametros && e.parametros.length > 0 ? e.parametros.join(', ') : '',
                ]
                  .filter(Boolean)
                  .join(' — ');
                return extra ? `${base} (${extra})` : base;
              })
              .join(' | ')
          : tx.rawText || `HTTP ${tx.statusCode}`;

      return NextResponse.json(
        {
          success: false,
          statusCode: tx.statusCode,
          error: `A Sefin Nacional (Gov.br) rejeitou a DPS: ${errorList}`,
          sefinErrors: tx.errors || [],
          sefinRaw: tx.rawText || '',
        },
        { status: 422 }
      );
    }

    // 4. Descompacta o XML oficial da NFS-e autorizada
    let nfseXml = signed.signedXml;
    let numeroNfse = String(dpsNumber);
    let chaveAcesso = tx.chaveAcesso || '';
    let issuedAt = tx.dataHoraProcessamento || new Date().toISOString();

    if (tx.nfseXmlGZipB64) {
      try {
        const decoded = decodeNfseXmlGZipB64(tx.nfseXmlGZipB64);
        nfseXml = decoded.xml;
        if (decoded.numeroNfse) numeroNfse = decoded.numeroNfse;
        if (decoded.chaveAcesso && !chaveAcesso) chaveAcesso = decoded.chaveAcesso;
        if (decoded.dhProc) issuedAt = decoded.dhProc;
      } catch {
        // mantém metadados retornados no JSON
      }
    }

    // 5. Incrementa o contador de DPS no cofre após autorização
    vault.nfseNacional = {
      ...nfseCfg,
      nextDpsNumber: dpsNumber + 1,
    };
    await writeConnectorsVault(auth.adminClient, auth.serviceKey, vault);

    // 6. Tenta baixar o PDF oficial da DANFSe no ADN (best-effort)
    const officialPdfBuf = chaveAcesso
      ? await tryFetchOfficialDanfsePdf({
          cert,
          environment: nfseCfg.environment || 'homologacao',
          chaveAcesso,
        })
      : null;

    const addrParts = [body.tomador.street, body.tomador.number, body.tomador.neighborhood]
      .filter(Boolean)
      .join(', ');

    const record: IssuedNfseRecord = {
      environment: nfseCfg.environment || 'homologacao',
      chaveAcesso: chaveAcesso || built.idDps,
      numeroNfse,
      numeroDps: built.numeroDps,
      serieDps: built.serieDps,
      idDps: built.idDps,
      issuedAt,
      competenceDate: body.competenceDate,
      amount: Number(body.serviceAmount),
      tomadorName: body.tomador.name.trim(),
      tomadorCpfCnpj: onlyDigits(body.tomador.cpfCnpj),
      tomadorEmail: body.tomador.email?.trim() || undefined,
      tomadorCity: body.tomador.cityName?.trim() || undefined,
      tomadorUf: body.tomador.uf?.trim().toUpperCase() || undefined,
      tomadorAddress: addrParts || undefined,
      tomadorCep: onlyDigits(body.tomador.cep) || undefined,
      description: body.description.trim(),
      cTribNac: onlyDigits(body.cTribNac || nfseCfg.cTribNac || '171401'),
      cTribMun: (body.cTribMun ?? nfseCfg.cTribMun ?? '001').trim(),
      cNbs: onlyDigits(body.cNbs ?? nfseCfg.cNbs ?? '113019000'),
      pTotTribSN: Number(body.pTotTribSN ?? nfseCfg.pTotTribSN ?? 4.5),
      prestadorCnpj: nfseCfg.prestadorCnpj,
      prestadorRazaoSocial: nfseCfg.prestadorRazaoSocial,
      prestadorMunicipio: nfseCfg.prestadorMunicipioNome,
      prestadorUf: nfseCfg.prestadorUf,
      prestadorEndereco: nfseCfg.prestadorEndereco,
      prestadorCep: nfseCfg.prestadorCep,
      prestadorEmail: nfseCfg.prestadorEmail,
      prestadorTelefone: nfseCfg.prestadorTelefone,
      status: 'autorizada',
    };

    // 7. Salva XML oficial (+ DANFSe PDF ou HTML) automaticamente na Pasta do Cliente no Google Drive
    let driveWarning: string | null = null;
    let uploadedDanfseFileId: string | undefined;
    let uploadedDanfseSizeKb = 12;
    if (body.saveToDrive && vault.googleDrive.connected) {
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
          body.tomador.name.trim().slice(0, 90) || 'Cliente',
          clientsFolderId
        );
        const nfFolder = await findOrCreateDriveFolder(
          accessToken,
          'Notas Fiscais (NFS-e)',
          clientFolder.id
        );

        const envPrefix = record.environment === 'homologacao' ? 'HOMOLOG_' : '';
        const baseFileName = `${envPrefix}NFSe_${numeroNfse}_${body.competenceDate}`;

        const xmlUp = await uploadBufferToGoogleDrive({
          accessToken,
          parentFolderId: nfFolder.id,
          fileName: `${baseFileName}.xml`,
          mimeType: 'application/xml',
          buffer: Buffer.from(nfseXml, 'utf8'),
        });
        record.driveXmlUrl = xmlUp.webViewLink;
        record.driveFolderUrl = nfFolder.webViewLink;

        if (officialPdfBuf) {
          const pdfUp = await uploadBufferToGoogleDrive({
            accessToken,
            parentFolderId: nfFolder.id,
            fileName: `${baseFileName}_DANFSe.pdf`,
            mimeType: 'application/pdf',
            buffer: officialPdfBuf,
          });
          record.drivePdfUrl = pdfUp.webViewLink;
          uploadedDanfseFileId = pdfUp.id;
          uploadedDanfseSizeKb = Math.max(1, Math.round(officialPdfBuf.length / 1024));
        } else {
          const htmlDoc = buildDanfseHtmlDocument(record);
          const htmlBuf = Buffer.from(htmlDoc, 'utf8');
          const htmlUp = await uploadBufferToGoogleDrive({
            accessToken,
            parentFolderId: nfFolder.id,
            fileName: `${baseFileName}_DANFSe.html`,
            mimeType: 'text/html',
            buffer: htmlBuf,
          });
          record.drivePdfUrl = htmlUp.webViewLink;
          uploadedDanfseFileId = htmlUp.id;
          uploadedDanfseSizeKb = Math.max(1, Math.round(htmlBuf.length / 1024));
        }
      } catch (drvErr: unknown) {
        driveWarning =
          drvErr instanceof Error
            ? `NFS-e emitida, mas falhou ao salvar no Google Drive: ${drvErr.message}`
            : 'NFS-e emitida, mas não foi possível salvar no Google Drive.';
      }
    }

    // 7.5. Governança Jurídica: arquiva automaticamente a NFS-e oficial (Produção) na Pasta do Cliente (client_folders)
    // já marcada com `clientVisible: true` para futura Área do Cliente com acesso exclusivo.
    let archivedInFolder = false;
    if (record.environment === 'producao') {
      try {
        const normName = (s: string) =>
          s
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();

        const targetNameNorm = normName(record.tomadorName);
        const targetDocDigits = onlyDigits(record.tomadorCpfCnpj);

        let targetRow: { id: string; client_name: string; files: FolderFileItem[] | null } | null =
          null;

        if (body.clientFolderId) {
          const { data } = await auth.adminClient
            .from('client_folders')
            .select('id, client_name, files')
            .eq('id', body.clientFolderId)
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
              if (fn && targetNameNorm && (fn === targetNameNorm || fn.includes(targetNameNorm) || targetNameNorm.includes(fn))) {
                return true;
              }
              if (targetDocDigits.length >= 11) {
                const notesDigits = onlyDigits(String(row.notes || ''));
                if (notesDigits.includes(targetDocDigits)) return true;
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

        const compParts = record.competenceDate.match(/^(\d{4})-(\d{2})/);
        const compLabel = compParts ? `${compParts[2]}/${compParts[1]}` : record.competenceDate;
        const moneyLabel = record.amount.toLocaleString('pt-BR', {
          style: 'currency',
          currency: 'BRL',
        });
        const nowIso = new Date().toISOString();

        const nfseFileItem: FolderFileItem = {
          id: `nfse-${record.chaveAcesso.slice(-16)}`,
          kind: 'nfse_invoice',
          checklistItemId: null,
          docTag: 'Nota Fiscal (NFS-e)',
          originalName: `NFSe_${numeroNfse}_${record.competenceDate}.${officialPdfBuf ? 'pdf' : 'html'}`,
          standardName: `NFS-e nº ${numeroNfse} (${compLabel}) — ${moneyLabel}`,
          sizeKb: uploadedDanfseSizeKb,
          uploadedAt: nowIso,
          driveFileId: uploadedDanfseFileId,
          driveWebViewLink: record.drivePdfUrl || record.driveXmlUrl,
          driveFolderUrl: record.driveFolderUrl,
          storageProvider: record.drivePdfUrl ? 'google_drive' : 'local',
          lawsuitNumber: body.lawsuitNumber || null,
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
            client_name: record.tomadorName,
            client_whatsapp: body.tomador.phone || '',
            case_type: targetDocDigits.length === 14 ? 'Empresarial / Pessoa Jurídica' : 'Cível Geral',
            checklist: [],
            notes: `Pasta criada automaticamente pela Governança Fiscal (NFS-e nº ${numeroNfse}).`,
            files: [nfseFileItem],
            created_at: nowIso,
            updated_at: nowIso,
          });
          archivedInFolder = true;
        }
      } catch {
        // arquivamento best-effort — não bloqueia retorno da NF autorizada
      }
    }

    // 8. Envia e-mail ao cliente (se solicitado e SMTP configurado)
    let emailWarning: string | null = null;
    if (body.sendEmailToClient && body.tomador.email?.includes('@')) {
      try {
        const smtp = vault.emailSmtp;
        if (!smtp.host || !smtp.user || !smtp.password) {
          emailWarning = 'SMTP não configurado em Configurações → Conectores para envio automático.';
        } else {
          const moneyStr = record.amount.toLocaleString('pt-BR', {
            style: 'currency',
            currency: 'BRL',
          });
          const portalUrl =
            record.environment === 'homologacao'
              ? `https://www.producaorestrita.nfse.gov.br/ConsultaPublica/?tpc=2&chave=${encodeURIComponent(record.chaveAcesso)}`
              : `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${encodeURIComponent(record.chaveAcesso)}`;

          const subject = `Nota Fiscal de Serviços Eletrônica (NFS-e nº ${numeroNfse}) — ${nfseCfg.prestadorRazaoSocial}`;
          const messageBody =
            `Prezado(a) ${record.tomadorName},\n\n` +
            `Segue a Nota Fiscal de Serviços Eletrônica (NFS-e Padrão Nacional) emitida pelo escritório ${nfseCfg.prestadorRazaoSocial}:\n\n` +
            `• Número da NFS-e: ${numeroNfse}\n` +
            `• Valor: ${moneyStr}\n` +
            `• Competência: ${record.competenceDate.split('-').reverse().join('/')}\n` +
            `• Descrição: ${record.description}\n` +
            `• Chave de Acesso: ${record.chaveAcesso}\n\n` +
            `Consulta oficial no Portal Nacional Gov.br:\n${portalUrl}` +
            (record.drivePdfUrl ? `\n\nLink do documento (DANFSe):\n${record.drivePdfUrl}` : '');

          const html = buildClientNotificationEmailHtml({
            to: body.tomador.email.trim(),
            subject,
            category: 'aviso_geral',
            clientName: record.tomadorName,
            messageBody,
            officeName: nfseCfg.prestadorRazaoSocial,
            senderSignature: vault.whatsapp.signature || 'Equipe Torres & Silva Advogados',
          });

          await sendSmtpEmail({
            smtp,
            to: body.tomador.email.trim(),
            subject,
            text: messageBody,
            html,
          });
          record.emailedTo = body.tomador.email.trim();
        }
      } catch (mailErr: unknown) {
        emailWarning =
          mailErr instanceof Error
            ? `NFS-e emitida, mas falhou ao enviar e-mail ao cliente: ${mailErr.message}`
            : 'NFS-e emitida, mas não foi possível enviar e-mail ao cliente.';
      }
    }

    return NextResponse.json({
      success: true,
      nfse: record,
      archivedInFolder,
      xmlContent: nfseXml,
      danfsePdfBase64: officialPdfBuf ? officialPdfBuf.toString('base64') : null,
      driveWarning,
      emailWarning,
    });
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : 'Erro interno ao emitir NFS-e Nacional (Gov.br).';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
