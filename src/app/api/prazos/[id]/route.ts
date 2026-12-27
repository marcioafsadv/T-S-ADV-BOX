import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: 'ID do prazo não informado.' }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jeupiqasngjfdurrdbjs.supabase.co';
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseServiceKey || !supabaseAnonKey) {
      return NextResponse.json(
        { error: 'Variáveis do Supabase não configuradas no servidor.' },
        { status: 500 }
      );
    }

    // Valida o token JWT do usuário autenticado antes de excluir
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

    // Executa a exclusão no banco via Service Role
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: deleted, error: deleteError } = await supabaseAdmin
      .from('prazos_fatais')
      .delete()
      .eq('id', id)
      .select('id');

    if (deleteError) throw deleteError;

    if (!deleted || deleted.length === 0) {
      return NextResponse.json({ error: 'Registro não encontrado para exclusão.' }, { status: 404 });
    }

    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
