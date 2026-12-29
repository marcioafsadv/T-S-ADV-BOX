import { NextResponse } from 'next/server';
import { authenticateLawyerRequest, writeConnectorsVault } from '@/lib/connectorsServer';
import {
  ensureOfficeDriveHierarchy,
  findOrCreateDriveFolder,
  refreshGoogleAccessTokenIfNeeded,
  uploadBufferToGoogleDrive,
} from '@/lib/googleDriveServer';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const scope = String(formData.get('scope') || 'client_folder'); // 'client_folder' | 'ged'
    const folderName = String(
      formData.get('folderName') || formData.get('clientName') || 'Geral'
    ).trim();
    const subFolderName = String(
      formData.get('subFolderName') || formData.get('subPath') || ''
    ).trim();
    const standardFileName = String(
      formData.get('standardFileName') || formData.get('standardName') || ''
    ).trim();

    if (!file) {
      return NextResponse.json({ error: 'Nenhum arquivo enviado para o Google Drive.' }, { status: 400 });
    }

    // Limite seguro para Vercel Serverless Functions (25 MB)
    if (file.size > 25 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Arquivo acima de 25 MB. Envie arquivos de até 25 MB por vez.' },
        { status: 400 }
      );
    }

    const { accessToken, vault } = await refreshGoogleAccessTokenIfNeeded(
      auth.adminClient,
      auth.serviceKey
    );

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
      folderName || (scope === 'ged' ? 'Geral' : 'Cliente'),
      baseParentId
    );

    const targetSubfolder = subFolderName
      ? await findOrCreateDriveFolder(accessToken, subFolderName, clientOrCategoryFolder.id)
      : clientOrCategoryFolder;

    const buffer = Buffer.from(await file.arrayBuffer());
    const finalFileName = standardFileName || file.name || `documento_${Date.now()}`;

    const uploaded = await uploadBufferToGoogleDrive({
      accessToken,
      parentFolderId: targetSubfolder.id,
      fileName: finalFileName,
      mimeType: file.type || 'application/octet-stream',
      buffer,
    });

    return NextResponse.json({
      success: true,
      fileId: uploaded.id,
      name: uploaded.name,
      webViewLink: uploaded.webViewLink,
      webContentLink: uploaded.webContentLink,
      sizeBytes: uploaded.sizeBytes,
      folderId: targetSubfolder.id,
      folderUrl: targetSubfolder.webViewLink,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao enviar arquivo para o Google Drive.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
