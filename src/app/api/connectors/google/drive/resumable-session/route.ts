import { NextResponse } from 'next/server';
import { authenticateLawyerRequest, writeConnectorsVault } from '@/lib/connectorsServer';
import {
  createResumableDriveUploadSession,
  ensureDriveFileLinkReadable,
  ensureOfficeDriveHierarchy,
  findOrCreateDriveFolder,
  refreshGoogleAccessTokenIfNeeded,
} from '@/lib/googleDriveServer';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await request.json()) as {
      action?: 'init' | 'finalize';
      // Para action === 'init'
      scope?: 'client_folder' | 'ged';
      folderName?: string;
      subFolderName?: string;
      fileName?: string;
      mimeType?: string;
      fileSize?: number;
      // Para action === 'finalize'
      fileId?: string;
      shareWithClient?: boolean;
    };

    const { accessToken, vault } = await refreshGoogleAccessTokenIfNeeded(
      auth.adminClient,
      auth.serviceKey
    );

    if (body.action === 'finalize') {
      const fileId = String(body.fileId || '').trim();
      if (!fileId) {
        return NextResponse.json({ error: 'fileId é obrigatório.' }, { status: 400 });
      }
      const links =
        body.shareWithClient !== false
          ? await ensureDriveFileLinkReadable({ accessToken, fileId })
          : {
              webViewLink: `https://drive.google.com/file/d/${fileId}/view`,
              previewUrl: `https://drive.google.com/file/d/${fileId}/preview`,
              downloadUrl: `https://drive.google.com/uc?export=download&id=${fileId}`,
            };

      return NextResponse.json({
        success: true,
        fileId,
        ...links,
      });
    }

    // action === 'init': cria a hierarquia de pastas e inicia sessão de upload resumível
    const scope = body.scope === 'ged' ? 'ged' : 'client_folder';
    const folderName = String(body.folderName || (scope === 'ged' ? 'Geral' : 'Cliente')).trim();
    const subFolderName = String(body.subFolderName || '').trim();
    const fileName = String(body.fileName || `documento_${Date.now()}.pdf`).trim();
    const mimeType = String(body.mimeType || 'application/octet-stream').trim();
    const fileSize = Number(body.fileSize || 0);

    let clientsFolderId = vault.googleDrive.clientsFolderId;
    let gedFolderId = vault.googleDrive.gedFolderId;

    if (!clientsFolderId || !gedFolderId) {
      const hierarchy = await ensureOfficeDriveHierarchy(
        accessToken,
        vault.googleDrive.rootFolderName || 'T&S ADV BOX'
      );
      clientsFolderId = hierarchy.clientsFolderId;
      gedFolderId = hierarchy.gedFolderId;
      vault.googleDrive.rootFolderId = hierarchy.rootFolderId;
      vault.googleDrive.rootFolderUrl = hierarchy.rootFolderUrl;
      vault.googleDrive.clientsFolderId = clientsFolderId;
      vault.googleDrive.gedFolderId = gedFolderId;
      await writeConnectorsVault(auth.adminClient, auth.serviceKey, vault);
    }

    const baseParentId = scope === 'ged' ? gedFolderId : clientsFolderId;
    const clientOrCategoryFolder = await findOrCreateDriveFolder(
      accessToken,
      folderName,
      baseParentId
    );
    const targetSubfolder = subFolderName
      ? await findOrCreateDriveFolder(accessToken, subFolderName, clientOrCategoryFolder.id)
      : clientOrCategoryFolder;

    const origin = request.headers.get('origin') || undefined;
    const { uploadUrl } = await createResumableDriveUploadSession({
      accessToken,
      parentFolderId: targetSubfolder.id,
      fileName,
      mimeType,
      fileSize,
      origin,
    });

    return NextResponse.json({
      success: true,
      uploadUrl,
      folderId: targetSubfolder.id,
      folderUrl: targetSubfolder.webViewLink,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao preparar upload no Google Drive.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
