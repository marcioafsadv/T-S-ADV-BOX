import { supabase } from './supabaseClient';

export interface SignedCloudUploadResult {
  publicUrl: string;
  path: string;
}

/**
 * Envia arquivos diretamente do navegador para o Supabase Storage usando URL assinada pelo servidor.
 * - Contorna o limite de 4,5 MB das APIs serverless da Vercel (suporta até 50 MB, ideal para Cópia Integral)
 * - Garante criação/configuração automática do bucket `process-documents` sem erros de RLS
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
    publicUrl?: string;
  };

  if (!signRes.ok || !signJson.success || !signJson.path || !signJson.token) {
    throw new Error(signJson.error || 'Falha ao autorizar envio do arquivo na nuvem.');
  }

  const { error: uploadErr } = await supabase.storage
    .from(signJson.bucket || 'process-documents')
    .uploadToSignedUrl(signJson.path, signJson.token, file, {
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    });

  if (uploadErr) {
    throw new Error(`Falha no upload para a nuvem: ${uploadErr.message}`);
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
