import { NextResponse } from 'next/server';
import { getServerSupabaseClients } from '@/lib/connectorsServer';
import { parseFolderProfile } from '@/lib/clientFolderProfile';
import { normalizeClientName } from '@/lib/unifiedClientDirectory';
import {
  downloadDriveFileBuffer,
  refreshGoogleAccessTokenIfNeeded,
} from '@/lib/googleDriveServer';
import type { ClientFolder, FolderFileItem } from '@/lib/types';

export const runtime = 'nodejs';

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

export async function GET(request: Request) {
  try {
    const { anonClient, adminClient, serviceKey } = getServerSupabaseClients();
    const { searchParams } = new URL(request.url);
    const fileId = String(searchParams.get('fileId') || '').trim();
    const authHeader = request.headers.get('authorization') || '';
    const token =
      authHeader.replace(/^Bearer\s+/i, '').trim() ||
      String(searchParams.get('token') || '').trim();

    if (!token) {
      return NextResponse.json({ error: 'Sessão não autenticada.' }, { status: 401 });
    }
    if (!fileId) {
      return NextResponse.json({ error: 'fileId é obrigatório.' }, { status: 400 });
    }

    const { data: authData, error: authErr } = await anonClient.auth.getUser(token);
    if (authErr || !authData?.user) {
      return NextResponse.json({ error: 'Sessão expirada ou inválida.' }, { status: 401 });
    }

    const authUser = authData.user;
    const { data: dbUser } = await adminClient
      .from('users')
      .select('id, full_name, email, role')
      .eq('id', authUser.id)
      .maybeSingle();

    const userEmail = String(authUser.email || dbUser?.email || '').trim().toLowerCase();
    const userFullName = String(
      dbUser?.full_name || authUser.user_metadata?.full_name || ''
    ).trim();
    const userCpfDigits = normalizeDigits(String(authUser.user_metadata?.cpf_cnpj || ''));

    // 1. Localiza a pasta do cliente autenticado
    const { data: foldersData } = await adminClient
      .from('client_folders')
      .select('*')
      .order('updated_at', { ascending: false });

    let matchedFolder: ClientFolder | null = null;
    for (const rawFolder of (foldersData || []) as ClientFolder[]) {
      const profile = parseFolderProfile(rawFolder);
      const emailMatch =
        Boolean(userEmail) &&
        Boolean(profile.email) &&
        profile.email.trim().toLowerCase() === userEmail;
      const docMatch =
        userCpfDigits.length >= 11 && normalizeDigits(profile.cpfCnpj) === userCpfDigits;
      const nameMatch = namesMatchClient(rawFolder.client_name, userFullName);
      if (emailMatch || docMatch || nameMatch) {
        matchedFolder = rawFolder;
        break;
      }
    }

    // 2. Procura o arquivo autorizado na pasta do cliente (ou em public.documents)
    const folderFiles: FolderFileItem[] = Array.isArray(matchedFolder?.files)
      ? matchedFolder!.files
      : [];

    const matchedFile = folderFiles.find(
      (f) =>
        f.id === fileId &&
        f.clientVisible !== false &&
        f.kind !== 'clt_calculation' &&
        f.kind !== 'pre_lawsuit_case' &&
        f.kind !== 'contract_advisory' &&
        f.kind !== 'contract_deadline'
    );

    if (matchedFile) {
      // Caso A: arquivo no Google Drive do escritório -> faz proxy seguro no servidor sem exigir login Google do cliente!
      if (matchedFile.driveFileId) {
        const { accessToken } = await refreshGoogleAccessTokenIfNeeded(adminClient, serviceKey);
        const downloaded = await downloadDriveFileBuffer({
          accessToken,
          fileId: matchedFile.driveFileId,
          maxBytes: 35 * 1024 * 1024,
        });
        const safeFilename = (matchedFile.standardName || downloaded.name || 'documento.pdf')
          .replace(/["\r\n]/g, '');

        return new NextResponse(new Uint8Array(downloaded.buffer), {
          status: 200,
          headers: {
            'Content-Type': downloaded.mimeType || 'application/pdf',
            'Content-Disposition': `inline; filename="${safeFilename}"`,
            'Cache-Control': 'private, max-age=300',
          },
        });
      }

      // Caso B: arquivo em Supabase Storage ou URL pública -> redireciona direto
      if (matchedFile.driveWebViewLink) {
        return NextResponse.redirect(matchedFile.driveWebViewLink);
      }

      return NextResponse.json(
        {
          error:
            'Este documento ainda não possui cópia na nuvem. Peça ao escritório para clicar em "Subir p/ Nuvem" na aba GED do processo.',
        },
        { status: 404 }
      );
    }

    // Caso C: arquivo vindo de `public.documents` (`ldoc-<id>`)
    if (fileId.startsWith('ldoc-')) {
      const realDocId = fileId.slice('ldoc-'.length);
      const { data: dbDoc } = await adminClient
        .from('documents')
        .select('id, file_url')
        .eq('id', realDocId)
        .maybeSingle();

      if (dbDoc?.file_url) {
        return NextResponse.redirect(String(dbDoc.file_url));
      }
    }

    return NextResponse.json(
      { error: 'Documento não encontrado ou sem permissão de visualização.' },
      { status: 404 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao abrir documento.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
