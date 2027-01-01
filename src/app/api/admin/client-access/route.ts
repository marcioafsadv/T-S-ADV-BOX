import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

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
    .select('id, role')
    .eq('id', caller.id)
    .maybeSingle();

  const callerRole = String(dbCaller?.role || caller.user_metadata?.role || 'lawyer');
  if (callerRole === 'client') {
    return {
      error: NextResponse.json(
        { error: 'Acesso restrito a advogados do escritório.' },
        { status: 403 }
      ),
    };
  }

  return { caller, adminClient };
}

async function findAuthUserByEmail(
  adminClient: ReturnType<typeof getSupabaseClients>['adminClient'],
  targetEmail: string
) {
  const normalized = targetEmail.trim().toLowerCase();
  if (!normalized) return null;
  let page = 1;
  while (page <= 10) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data?.users?.length) break;
    const found = data.users.find((u) => (u.email || '').trim().toLowerCase() === normalized);
    if (found) return found;
    if (data.users.length < 200) break;
    page += 1;
  }
  return null;
}

export async function GET(request: Request) {
  try {
    const auth = await authenticateLawyer(request);
    if ('error' in auth) return auth.error;
    const { adminClient } = auth;

    const { searchParams } = new URL(request.url);
    const email = String(searchParams.get('email') || '').trim().toLowerCase();
    const clientId = String(searchParams.get('clientId') || '').trim();

    let foundAuthUser = email ? await findAuthUserByEmail(adminClient, email) : null;

    if (!foundAuthUser && clientId) {
      const { data: clientRow } = await adminClient
        .from('clients')
        .select('id, user_id')
        .eq('id', clientId)
        .maybeSingle();

      if (clientRow?.user_id) {
        const { data: userRes } = await adminClient.auth.admin.getUserById(clientRow.user_id);
        if (userRes?.user) foundAuthUser = userRes.user;
      }
    }

    if (!foundAuthUser) {
      return NextResponse.json({
        success: true,
        hasAccess: false,
        active: false,
        email: email || '',
        lastSignInAt: null,
      });
    }

    const bannedUntil = (foundAuthUser as { banned_until?: string | null }).banned_until;
    const isBanned = bannedUntil ? new Date(bannedUntil).getTime() > Date.now() : false;

    return NextResponse.json({
      success: true,
      hasAccess: true,
      active: !isBanned,
      userId: foundAuthUser.id,
      email: foundAuthUser.email || email,
      lastSignInAt: foundAuthUser.last_sign_in_at || null,
      isPlaceholderEmail: Boolean(
        foundAuthUser.email && /@cliente\.torressilva\.local$/i.test(foundAuthUser.email)
      ),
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
    const clientId = String(body.clientId || '').trim();
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const cpfCnpj = String(body.cpfCnpj || '').trim();
    const clientType = body.clientType === 'corporate' ? 'corporate' : 'individual';
    const password = String(body.password || '');
    const action = String(body.action || 'create_or_reset');

    if (!email || !email.includes('@')) {
      return NextResponse.json(
        { error: 'Informe um e-mail válido para o acesso do cliente.' },
        { status: 400 }
      );
    }

    if (action !== 'toggle_active' && password.length < 6) {
      return NextResponse.json(
        { error: 'A senha de acesso deve ter no mínimo 6 caracteres.' },
        { status: 400 }
      );
    }

    // 1. Verifica se já existe usuário vinculado ao clientId ou ao e-mail informado
    let targetUserId: string | null = null;
    if (clientId) {
      const { data: cliRow } = await adminClient
        .from('clients')
        .select('id, user_id')
        .eq('id', clientId)
        .maybeSingle();
      if (cliRow?.user_id) {
        targetUserId = String(cliRow.user_id);
      }
    }

    const existingByEmail = await findAuthUserByEmail(adminClient, email);

    // Segurança: jamais sobrescrever ou rebaixar um usuário advogado da equipe
    if (existingByEmail) {
      const { data: dbRow } = await adminClient
        .from('users')
        .select('role')
        .eq('id', existingByEmail.id)
        .maybeSingle();
      const existingRole = String(dbRow?.role || existingByEmail.user_metadata?.role || '');
      if (existingRole === 'lawyer') {
        return NextResponse.json(
          {
            error:
              'Este e-mail pertence a um advogado/membro da equipe e não pode ser usado como login de cliente.',
          },
          { status: 400 }
        );
      }
      targetUserId = existingByEmail.id;
    }

    if (action === 'toggle_active') {
      if (!targetUserId) {
        return NextResponse.json(
          { error: 'Este cliente ainda não possui credencial de acesso criada.' },
          { status: 404 }
        );
      }
      const active = Boolean(body.active);
      const { error: banErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: active ? 'none' : '876000h',
      });
      if (banErr) throw banErr;

      return NextResponse.json({
        success: true,
        active,
        message: active ? 'Acesso do cliente reativado!' : 'Acesso do cliente bloqueado.',
      });
    }

    // 2. Cria ou atualiza credenciais do cliente no Supabase Auth
    let finalUserId = targetUserId;
    if (finalUserId) {
      const { data: existingRes } = await adminClient.auth.admin.getUserById(finalUserId);
      const currentMeta = existingRes?.user?.user_metadata || {};

      const { error: updErr } = await adminClient.auth.admin.updateUserById(finalUserId, {
        email,
        password,
        email_confirm: true,
        ban_duration: 'none',
        user_metadata: {
          ...currentMeta,
          full_name: name || currentMeta.full_name || email,
          role: 'client',
          phone: phone || currentMeta.phone || '',
          cpf_cnpj: cpfCnpj || currentMeta.cpf_cnpj || '',
          client_type: clientType,
          lgpd_consent: true,
        },
      });
      if (updErr) throw updErr;
    } else {
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: name || email,
          role: 'client',
          phone,
          cpf_cnpj: cpfCnpj,
          client_type: clientType,
          lgpd_consent: true,
        },
      });
      if (createErr || !created?.user) {
        throw new Error(createErr?.message || 'Não foi possível criar o login do cliente.');
      }
      finalUserId = created.user.id;
    }

    // 3. Sincroniza public.users e public.clients
    if (finalUserId) {
      await adminClient.from('users').upsert(
        {
          id: finalUserId,
          email,
          full_name: name || email,
          phone: phone || '',
          role: 'client',
        },
        { onConflict: 'id' }
      );

      if (clientId) {
        await adminClient
          .from('clients')
          .update({
            user_id: finalUserId,
            ...(cpfCnpj ? { cpf_cnpj: cpfCnpj } : {}),
            client_type: clientType,
          })
          .eq('id', clientId);
      } else {
        const { data: hasCli } = await adminClient
          .from('clients')
          .select('id')
          .eq('user_id', finalUserId)
          .maybeSingle();
        if (!hasCli) {
          const { error: cliInsErr } = await adminClient.from('clients').insert({
            user_id: finalUserId,
            cpf_cnpj: cpfCnpj || '',
            client_type: clientType,
          });
          if (cliInsErr) {
            console.error('Erro ao inserir registro em public.clients:', cliInsErr);
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      hasAccess: true,
      active: true,
      userId: finalUserId,
      email,
      message: 'Acesso à Área do Cliente liberado com sucesso!',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
