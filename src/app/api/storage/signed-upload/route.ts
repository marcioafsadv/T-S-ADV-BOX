import { NextResponse } from 'next/server';
import { authenticateLawyerRequest } from '@/lib/connectorsServer';

export const runtime = 'nodejs';

const BUCKET_ID = 'process-documents';
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { adminClient } = auth;

  try {
    const body = (await request.json()) as {
      fileName?: string;
      folderPrefix?: string;
      contentType?: string;
    };

    const rawName = String(body.fileName || 'documento.pdf').trim();
    const safeName = rawName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 140) || 'documento.pdf';

    const rawPrefix = String(body.folderPrefix || 'ged-processos')
      .replace(/[^a-zA-Z0-9/_-]+/g, '_')
      .replace(/^\/+|\/+$/g, '')
      .slice(0, 120);

    const storagePath = `${rawPrefix || 'ged-processos'}/${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 7)}_${safeName}`;

    // Garante que o bucket exista, seja público para leitura e aceite arquivos grandes (até 50 MB)
    const { data: buckets } = await adminClient.storage.listBuckets();
    const existingBucket = Array.isArray(buckets)
      ? buckets.find((b) => b.id === BUCKET_ID || b.name === BUCKET_ID)
      : null;

    if (!existingBucket) {
      const { error: createErr } = await adminClient.storage.createBucket(BUCKET_ID, {
        public: true,
        fileSizeLimit: MAX_FILE_SIZE_BYTES,
        allowedMimeTypes: null,
      });
      if (createErr) {
        throw new Error(`Não foi possível criar o bucket ${BUCKET_ID}: ${createErr.message}`);
      }
    } else {
      // Garante que o bucket aceite qualquer MIME (PDF, DOCX, imagens) e arquivos até 50 MB
      await adminClient.storage
        .updateBucket(BUCKET_ID, {
          public: true,
          fileSizeLimit: MAX_FILE_SIZE_BYTES,
          allowedMimeTypes: null,
        })
        .catch(() => {});
    }

    const { data: signedData, error: signErr } = await adminClient.storage
      .from(BUCKET_ID)
      .createSignedUploadUrl(storagePath);

    if (signErr || !signedData?.token) {
      throw new Error(signErr?.message || 'Não foi possível gerar URL assinada de upload.');
    }

    const { data: pubData } = adminClient.storage.from(BUCKET_ID).getPublicUrl(storagePath);

    return NextResponse.json({
      success: true,
      bucket: BUCKET_ID,
      path: signedData.path || storagePath,
      token: signedData.token,
      signedUrl: signedData.signedUrl,
      publicUrl: pubData?.publicUrl || '',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
