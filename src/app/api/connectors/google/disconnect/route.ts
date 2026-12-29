import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  DEFAULT_CONNECTORS_VAULT,
  readConnectorsVault,
  writeConnectorsVault,
} from '@/lib/connectorsServer';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    const tokenToRevoke = vault.googleDrive.refreshToken || vault.googleDrive.accessToken;

    if (tokenToRevoke) {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: AbortSignal.timeout(8000),
      }).catch(() => {});
    }

    vault.googleDrive = {
      ...DEFAULT_CONNECTORS_VAULT.googleDrive,
      rootFolderName: vault.googleDrive.rootFolderName || 'T&S ADV BOX',
      autoSyncClientFolders: vault.googleDrive.autoSyncClientFolders,
      autoSyncGed: vault.googleDrive.autoSyncGed,
      autoSyncCalendar: vault.googleDrive.autoSyncCalendar,
      connected: false,
    };

    await writeConnectorsVault(auth.adminClient, auth.serviceKey, vault);

    return NextResponse.json({
      success: true,
      message: 'Google Drive desconectado. Os arquivos já salvos no seu Drive permanecem intactos.',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao desconectar Google Drive.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
