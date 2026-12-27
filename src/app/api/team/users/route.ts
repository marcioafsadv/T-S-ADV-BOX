import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export type TeamOfficeRole =
  | 'socio_admin'
  | 'advogado'
  | 'estagiario'
  | 'assistente'
  | 'financeiro';

const VALID_OFFICE_ROLES: TeamOfficeRole[] = [
  'socio_admin',
  'advogado',
  'estagiario',
  'assistente',
  'financeiro',
];

function sanitizeAvatarUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('data:image/') && s.length <= 180000) return s;
  if (/^https?:\/\//i.test(s) && s.length <= 1024) return s;
  return '';
}

function getSupabaseClients() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jeupiqasngjfdurrdbjs.supabase.co';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!serviceKey || !anonKey) {
    throw new Error('Variáveis do Supabase não configuradas no servidor.');
  }

  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  return { anonClient, adminClient };
}

async function authenticateLawyer(request: Request) {
  const { anonClient, adminClient } = getSupabaseClients();
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { error: NextResponse.json({ error: 'Sessão não autenticada.' }, { status: 401 }) };
  }

  const { data: authData, error: authErr } = await anonClient.auth.getUser(token);
  if (authErr || !authData?.user) {
    return { error: NextResponse.json({ error: 'Token de sessão inválido.' }, { status: 401 }) };
  }

  const caller = authData.user;
  const { data: dbCaller } = await adminClient
    .from('users')
    .select('id, role, full_name, email')
    .eq('id', caller.id)
    .maybeSingle();

  const callerRole = dbCaller?.role || caller.user_metadata?.role || 'lawyer';
  if (callerRole === 'client') {
    return {
      error: NextResponse.json(
        { error: 'Acesso restrito a advogados e administradores do escritório.' },
        { status: 403 }
      ),
    };
  }

  return { caller, adminClient };
}

export async function GET(request: Request) {
  try {
    const auth = await authenticateLawyer(request);
    if ('error' in auth) return auth.error;
    const { caller, adminClient } = auth;

    const [authListRes, dbUsersRes, lawsuitsCountRes, clientsCountRes, gedCountRes] =
      await Promise.all([
        adminClient.auth.admin.listUsers({ page: 1, perPage: 200 }),
        adminClient.from('users').select('id, full_name, email, phone, role, created_at'),
        adminClient.from('lawsuits').select('id', { count: 'exact', head: true }),
        adminClient.from('clients').select('id', { count: 'exact', head: true }),
        adminClient.from('ged_documentos').select('id', { count: 'exact', head: true }),
      ]);

    const dbUserMap = new Map<
      string,
      { id: string; full_name?: string; email?: string; phone?: string; role?: string }
    >();
    (dbUsersRes.data || []).forEach((u) => dbUserMap.set(u.id, u));

    const authUsers = authListRes.data?.users || [];
    const teamMembers = authUsers
      .filter((u) => {
        const dbU = dbUserMap.get(u.id);
        const r = dbU?.role || u.user_metadata?.role || '';
        return r !== 'client';
      })
      .map((u) => {
        const dbU = dbUserMap.get(u.id);
        const bannedUntil = (u as { banned_until?: string | null }).banned_until;
        const isBanned = bannedUntil ? new Date(bannedUntil).getTime() > Date.now() : false;
        const rawOfficeRole = String(u.user_metadata?.office_role || 'socio_admin');
        const officeRole: TeamOfficeRole = VALID_OFFICE_ROLES.includes(
          rawOfficeRole as TeamOfficeRole
        )
          ? (rawOfficeRole as TeamOfficeRole)
          : 'advogado';

        return {
          id: u.id,
          full_name: dbU?.full_name || String(u.user_metadata?.full_name || u.email || 'Usuário'),
          email: u.email || dbU?.email || '',
          phone: dbU?.phone || String(u.user_metadata?.phone || ''),
          oab: String(u.user_metadata?.oab || ''),
          avatar_url: sanitizeAvatarUrl(u.user_metadata?.avatar_url),
          office_role: officeRole,
          active: !isBanned,
          is_current_user: u.id === caller.id,
          last_sign_in_at: u.last_sign_in_at || null,
          created_at: u.created_at,
        };
      })
      .sort((a, b) => {
        if (a.is_current_user) return -1;
        if (b.is_current_user) return 1;
        if (a.active !== b.active) return a.active ? -1 : 1;
        return a.full_name.localeCompare(b.full_name, 'pt-BR');
      });

    return NextResponse.json({
      success: true,
      currentUserId: caller.id,
      members: teamMembers,
      usage: {
        activeUsers: teamMembers.filter((m) => m.active).length,
        totalUsers: teamMembers.length,
        lawsuits: lawsuitsCountRes.count ?? 0,
        clients: clientsCountRes.count ?? 0,
        gedDocuments: gedCountRes.error ? 0 : (gedCountRes.count ?? 0),
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await authenticateLawyer(request);
    if ('error' in auth) return auth.error;
    const { adminClient } = auth;

    const body = await request.json();
    const fullName = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const phone = String(body.phone || '').trim();
    const oab = String(body.oab || '').trim();
    const avatarUrl = sanitizeAvatarUrl(body.avatar_url);
    const rawRole = String(body.office_role || 'advogado');
    const officeRole: TeamOfficeRole = VALID_OFFICE_ROLES.includes(rawRole as TeamOfficeRole)
      ? (rawRole as TeamOfficeRole)
      : 'advogado';

    if (!fullName || !email || password.length < 6) {
      return NextResponse.json(
        { error: 'Informe nome completo, e-mail válido e senha com no mínimo 6 caracteres.' },
        { status: 400 }
      );
    }

    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role: 'lawyer',
        office_role: officeRole,
        oab,
        phone,
        avatar_url: avatarUrl,
      },
    });

    if (createErr || !created?.user) {
      throw new Error(createErr?.message || 'Não foi possível criar o usuário.');
    }

    // Garante sincronização em public.users
    await adminClient
      .from('users')
      .upsert(
        {
          id: created.user.id,
          email,
          full_name: fullName,
          phone,
          role: 'lawyer',
        },
        { onConflict: 'id' }
      );

    return NextResponse.json({
      success: true,
      member: {
        id: created.user.id,
        full_name: fullName,
        email,
        phone,
        oab,
        avatar_url: avatarUrl,
        office_role: officeRole,
        active: true,
        is_current_user: false,
        last_sign_in_at: null,
        created_at: created.user.created_at,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await authenticateLawyer(request);
    if ('error' in auth) return auth.error;
    const { caller, adminClient } = auth;

    const body = await request.json();
    const targetUserId = String(body.user_id || caller.id);

    if (body.active === false && targetUserId === caller.id) {
      return NextResponse.json(
        { error: 'Por segurança, você não pode desativar o seu próprio usuário enquanto está logado.' },
        { status: 400 }
      );
    }

    const { data: existingAuth, error: fetchErr } =
      await adminClient.auth.admin.getUserById(targetUserId);
    if (fetchErr || !existingAuth?.user) {
      return NextResponse.json({ error: 'Usuário não encontrado.' }, { status: 404 });
    }

    const currentMeta = existingAuth.user.user_metadata || {};
    const nextFullName =
      body.full_name !== undefined ? String(body.full_name).trim() : currentMeta.full_name || '';
    const nextEmail =
      body.email !== undefined ? String(body.email).trim().toLowerCase() : existingAuth.user.email;
    const nextPhone =
      body.phone !== undefined ? String(body.phone).trim() : String(currentMeta.phone || '');
    const nextOab =
      body.oab !== undefined ? String(body.oab).trim() : String(currentMeta.oab || '');
    const nextAvatarUrl =
      body.avatar_url !== undefined
        ? sanitizeAvatarUrl(body.avatar_url)
        : sanitizeAvatarUrl(currentMeta.avatar_url);
    const nextOfficeRole =
      body.office_role !== undefined && VALID_OFFICE_ROLES.includes(body.office_role)
        ? body.office_role
        : currentMeta.office_role || 'advogado';

    const authUpdate: {
      email?: string;
      email_confirm?: boolean;
      password?: string;
      ban_duration?: string;
      user_metadata: Record<string, unknown>;
    } = {
      user_metadata: {
        ...currentMeta,
        full_name: nextFullName,
        role: currentMeta.role || 'lawyer',
        office_role: nextOfficeRole,
        oab: nextOab,
        phone: nextPhone,
        avatar_url: nextAvatarUrl,
      },
    };

    if (nextEmail && nextEmail !== existingAuth.user.email) {
      authUpdate.email = nextEmail;
      authUpdate.email_confirm = true;
    }

    if (body.password && String(body.password).length > 0) {
      if (String(body.password).length < 6) {
        return NextResponse.json(
          { error: 'A nova senha deve possuir no mínimo 6 caracteres.' },
          { status: 400 }
        );
      }
      authUpdate.password = String(body.password);
    }

    if (typeof body.active === 'boolean') {
      // Boa prática SaaS: desativa via banimento reversível preservando auditoria/histórico
      authUpdate.ban_duration = body.active ? 'none' : '876000h';
    }

    const { error: updAuthErr } = await adminClient.auth.admin.updateUserById(
      targetUserId,
      authUpdate
    );
    if (updAuthErr) throw updAuthErr;

    // Espelha nome, e-mail e telefone em public.users
    const dbPatch: Record<string, string> = {};
    if (nextFullName) dbPatch.full_name = nextFullName;
    if (nextEmail) dbPatch.email = nextEmail;
    if (body.phone !== undefined) dbPatch.phone = nextPhone;

    if (Object.keys(dbPatch).length > 0) {
      await adminClient.from('users').update(dbPatch).eq('id', targetUserId);
    }

    return NextResponse.json({
      success: true,
      message: 'Dados do usuário atualizados com sucesso!',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
