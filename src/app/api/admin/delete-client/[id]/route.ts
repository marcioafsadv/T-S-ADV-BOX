import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: 'ID do cliente não informado.' }, { status: 400 });
    }

    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jeupiqasngjfdurrdbjs.supabase.co';
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseServiceKey || !supabaseAnonKey) {
      return NextResponse.json(
        { error: 'Variáveis do Supabase não configuradas no servidor.' },
        { status: 500 }
      );
    }

    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return NextResponse.json({ error: 'Sessão não autenticada.' }, { status: 401 });
    }

    const supabaseUserClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: userData, error: userError } = await supabaseUserClient.auth.getUser(token);
    if (userError || !userData?.user) {
      return NextResponse.json({ error: 'Token de sessão inválido.' }, { status: 401 });
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const url = new URL(request.url);
    const folderId = url.searchParams.get('folderId') || '';

    // Verifica se existem processos vinculados antes de remover o registro de cliente
    const { data: linkedLawsuits } = await supabaseAdmin
      .from('lawsuits')
      .select('id')
      .eq('client_id', id)
      .limit(1);

    if (linkedLawsuits && linkedLawsuits.length > 0) {
      return NextResponse.json(
        {
          error:
            'Este cliente possui processos ativos vinculados. Desvincule ou exclua os processos na aba "Processos Ativos" antes de excluir o cadastro do cliente.',
        },
        { status: 409 }
      );
    }

    // Busca user_id associado para limpeza segura (somente se for role = 'client')
    const { data: clientRow } = await supabaseAdmin
      .from('clients')
      .select('id, user_id')
      .eq('id', id)
      .maybeSingle();

    if (folderId) {
      await supabaseAdmin.from('client_folders').delete().eq('id', folderId);
    }

    const { error: deleteClientErr } = await supabaseAdmin
      .from('clients')
      .delete()
      .eq('id', id);

    if (deleteClientErr) throw deleteClientErr;

    if (clientRow?.user_id) {
      const { data: userRow } = await supabaseAdmin
        .from('users')
        .select('id, role')
        .eq('id', clientRow.user_id)
        .maybeSingle();

      if (userRow && userRow.role === 'client') {
        await supabaseAdmin.from('users').delete().eq('id', clientRow.user_id);
        await supabaseAdmin.auth.admin.deleteUser(clientRow.user_id).catch(() => {});
      }
    }

    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
