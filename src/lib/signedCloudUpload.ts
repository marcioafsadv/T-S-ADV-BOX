import { supabase } from './supabaseClient';

export interface SignedCloudUploadResult {
  publicUrl: string;
  path: string;
}

export interface DirectDriveUploadResult {
  fileId: string;
  webViewLink: string;
  folderUrl?: string;
}

export interface UnifiedCloudUploadResult {
  storageProvider: 'google_drive' | 'supabase';
  driveFileId?: string;
  driveWebViewLink: string;
  driveFolderUrl?: string;
}

/**
 * Envia o arquivo DIRETAMENTE do navegador para o Google Drive via sessão resumível.
 * - Suporta arquivos grandes (17 MB, 50 MB, 200 MB+) sem passar pela Vercel (sem limite de 4,5 MB)
 * - Salva na pasta oficial do cliente no Google Drive do escritório
 * - Libera permissão de leitura por link para o Portal do Cliente visualizar sem precisar de login Google
 */
export async function uploadFileDirectToGoogleDrive(params: {
  file: File;
  scope?: 'client_folder' | 'ged';
  folderName: string;
  subFolderName?: string;
  standardFileName: string;
  shareWithClient?: boolean;
}): Promise<DirectDriveUploadResult> {
  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token;
  if (!token) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }

  const mimeType = params.file.type || 'application/pdf';

  // 1. Inicia sessão de upload resumível no servidor (JSON pequeno)
  const initRes = await fetch('/api/connectors/google/drive/resumable-session', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'init',
      scope: params.scope || 'client_folder',
      folderName: params.folderName,
      subFolderName: params.subFolderName || '',
      fileName: params.standardFileName || params.file.name,
      mimeType,
      fileSize: params.file.size,
    }),
  });

  const initJson = (await initRes.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    uploadUrl?: string;
    folderUrl?: string;
  };

  if (!initRes.ok || !initJson.success || !initJson.uploadUrl) {
    throw new Error(initJson.error || 'Não foi possível iniciar o envio direto para o Google Drive.');
  }

  // 2. Faz PUT do binário diretamente para o Google Drive (sem passar pelo servidor da Vercel)
  const putRes = await fetch(initJson.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
    },
    body: params.file,
  });

  if (!putRes.ok) {
    const errBody = await putRes.text().catch(() => '');
    throw new Error(
      `Google Drive recusou o envio (HTTP ${putRes.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`
    );
  }

  const uploadedJson = (await putRes.json().catch(() => ({}))) as {
    id?: string;
    webViewLink?: string;
  };

  if (!uploadedJson.id) {
    throw new Error('O Google Drive concluiu o envio mas não retornou o ID do arquivo.');
  }

  // 3. Finaliza liberando visualização por link para o Portal do Cliente (JSON pequeno)
  let webViewLink =
    uploadedJson.webViewLink || `https://drive.google.com/file/d/${uploadedJson.id}/view`;
  try {
    const finRes = await fetch('/api/connectors/google/drive/resumable-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: 'finalize',
        fileId: uploadedJson.id,
        shareWithClient: params.shareWithClient !== false,
      }),
    });
    if (finRes.ok) {
      const finJson = (await finRes.json().catch(() => ({}))) as { webViewLink?: string };
      if (finJson.webViewLink) webViewLink = finJson.webViewLink;
    }
  } catch {
    // segue com webViewLink padrão
  }

  return {
    fileId: uploadedJson.id,
    webViewLink,
    folderUrl: initJson.folderUrl,
  };
}

/**
 * Envia arquivos diretamente do navegador para o Supabase Storage usando URL assinada pelo servidor.
 */
export async function uploadFileToSignedCloud(
  file: File,
  folderPrefix: string
): Promise<SignedCloudUploadResult> {
  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token;
  if (!token) {
    throw new Error('Sessão expirada. Faça login novamente para enviar o arquivo.');
  }

  const signRes = await fetch('/api/storage/signed-upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      fileName: file.name,
      folderPrefix,
      contentType: file.type || 'application/octet-stream',
    }),
  });

  const signJson = (await signRes.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    bucket?: string;
    path?: string;
    token?: string;
    signedUrl?: string;
    publicUrl?: string;
  };

  if (!signRes.ok || !signJson.success || !signJson.path || !signJson.signedUrl) {
    throw new Error(signJson.error || 'Falha ao autorizar envio do arquivo na nuvem.');
  }

  // PUT direto na URL assinada (envia o arquivo bruto com Content-Type e retorna mensagem real de erro se falhar)
  const putRes = await fetch(signJson.signedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: file,
  });

  if (!putRes.ok) {
    let detail = `HTTP ${putRes.status}`;
    try {
      const txt = await putRes.text();
      if (txt) {
        const parsed = JSON.parse(txt) as { message?: string; error?: string };
        detail = parsed.message || parsed.error || txt.slice(0, 180);
      }
    } catch {
      // mantém HTTP status
    }
    throw new Error(`Falha no upload para a nuvem: ${detail}`);
  }

  if (!signJson.publicUrl) {
    const { data: pubData } = supabase.storage
      .from(signJson.bucket || 'process-documents')
      .getPublicUrl(signJson.path);
    return {
      path: signJson.path,
      publicUrl: pubData?.publicUrl || '',
    };
  }

  return {
    path: signJson.path,
    publicUrl: signJson.publicUrl,
  };
}

/**
 * Fluxo inteligente unificado:
 * 1) Se Google Drive estiver conectado -> envia direto do navegador para o Google Drive (qualquer tamanho!)
 * 2) Caso contrário (ou se o Drive falhar) -> envia direto para o Supabase Storage via URL assinada
 */
export async function uploadDocumentSmart(params: {
  file: File;
  preferGoogleDrive: boolean;
  folderName: string;
  subFolderName?: string;
  standardFileName: string;
  supabasePrefix: string;
  shareWithClient?: boolean;
}): Promise<UnifiedCloudUploadResult> {
  let driveErrMsg: string | null = null;

  if (params.preferGoogleDrive) {
    try {
      const driveRes = await uploadFileDirectToGoogleDrive({
        file: params.file,
        scope: 'client_folder',
        folderName: params.folderName,
        subFolderName: params.subFolderName,
        standardFileName: params.standardFileName,
        shareWithClient: params.shareWithClient !== false,
      });
      return {
        storageProvider: 'google_drive',
        driveFileId: driveRes.fileId,
        driveWebViewLink: driveRes.webViewLink,
        driveFolderUrl: driveRes.folderUrl,
      };
    } catch (err) {
      driveErrMsg = err instanceof Error ? err.message : String(err);
      console.warn('Envio direto ao Google Drive falhou; tentando Supabase Storage:', driveErrMsg);
    }
  }

  try {
    const sbRes = await uploadFileToSignedCloud(params.file, params.supabasePrefix);
    if (!sbRes.publicUrl) {
      throw new Error('URL pública não retornada após upload.');
    }
    return {
      storageProvider: 'supabase',
      driveWebViewLink: sbRes.publicUrl,
    };
  } catch (sbErr) {
    const sbMsg = sbErr instanceof Error ? sbErr.message : String(sbErr);
    throw new Error(
      driveErrMsg ? `Google Drive: ${driveErrMsg} | Nuvem: ${sbMsg}` : sbMsg
    );
  }
}
