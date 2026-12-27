import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

function cleanPartyName(raw: string): string {
  return String(raw || '')
    .split(',')[0]
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function detectClientType(name: string): 'individual' | 'corporate' {
  return /\b(ltda|s\/a|s\.a\.|eireli|mei|me|epp|associa[çc][ãa]o|instituto|banco|companhia|cia|empresa|com[ée]rcio|ind[úu]stria|servi[çc]os|condom[íi]nio|munic[íi]pio|estado|prefeitura)\b/i.test(
    name
  )
    ? 'corporate'
    : 'individual';
}

function slugifyEmailLocal(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 24);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'cliente'}.${suffix}@cadastro.torressilva.local`;
}

export async function POST(request: Request) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jeupiqasngjfdurrdbjs.supabase.co';
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseServiceKey || !supabaseAnonKey) {
      return NextResponse.json(
        { error: 'Variáveis do Supabase não configuradas no servidor.' },
        { status: 500 }
      );
    }

    // 1. Valida JWT do advogado autenticado
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return NextResponse.json({ error: 'Sessão não autenticada.' }, { status: 401 });
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: authCheck, error: authErr } = await userClient.auth.getUser(token);
    if (authErr || !authCheck?.user) {
      return NextResponse.json({ error: 'Token de sessão inválido.' }, { status: 401 });
    }

    const body = await request.json();
    const {
      process_number,
      court,
      comarca,
      lawsuit_class,
      status,
      value_of_cause,
      distribution_date,
      active_parties,
      passive_parties,
      publication_title,
      publication_text,
      publication_date,
      movements,
      clientId,
      autoCreateClient,
    } = body;

    if (!process_number) {
      return NextResponse.json({ error: 'Número do processo não informado.' }, { status: 400 });
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Verifica se o processo já existe na base
    const { data: existingLawsuit } = await supabaseAdmin
      .from('lawsuits')
      .select('id, client_id')
      .eq('process_number', process_number)
      .maybeSingle();

    if (existingLawsuit?.id) {
      return NextResponse.json({
        success: true,
        alreadyExists: true,
        lawsuitId: existingLawsuit.id,
        clientId: existingLawsuit.client_id,
        message: 'Este processo já estava cadastrado em Processos Ativos.',
      });
    }

    let resolvedClientId: string = clientId || '';
    let resolvedClientName = '';
    let clientCreated = false;
    let createdClientRecord: {
      id: string;
      client_name: string;
      client_email: string;
      client_phone: string;
      cpf_cnpj: string;
      client_type: 'individual' | 'corporate';
      lgpd_consent: boolean;
      created_at: string;
    } | null = null;

    // 2. Se não veio clientId, encontra existente ou cria cliente automaticamente!
    if (!resolvedClientId) {
      const rawName = autoCreateClient?.name || active_parties || passive_parties || 'Cliente DJEN';
      const cleanedName = cleanPartyName(rawName) || 'Cliente DJEN';
      const providedCpf = String(autoCreateClient?.cpfCnpj || '').trim();
      const providedEmail = String(autoCreateClient?.email || '').trim().toLowerCase();
      const providedPhone = String(autoCreateClient?.phone || '').trim();
      const clientType: 'individual' | 'corporate' =
        autoCreateClient?.clientType === 'corporate' || autoCreateClient?.clientType === 'individual'
          ? autoCreateClient.clientType
          : detectClientType(cleanedName);

      // 2a. Tenta localizar cliente já existente por CPF/CNPJ
      if (providedCpf) {
        const { data: byCpf } = await supabaseAdmin
          .from('clients')
          .select('id, users(full_name)')
          .eq('cpf_cnpj', providedCpf)
          .maybeSingle();
        if (byCpf?.id) {
          resolvedClientId = byCpf.id;
          const u = Array.isArray(byCpf.users) ? byCpf.users[0] : byCpf.users;
          resolvedClientName = (u as { full_name?: string } | null)?.full_name || cleanedName;
        }
      }

      // 2b. Tenta localizar cliente já existente por nome exato (case-insensitive)
      if (!resolvedClientId) {
        const { data: matchedUsers } = await supabaseAdmin
          .from('users')
          .select('id, full_name, clients(id)')
          .ilike('full_name', cleanedName)
          .eq('role', 'client')
          .limit(1);

        if (matchedUsers && matchedUsers.length > 0) {
          const rawCli = matchedUsers[0].clients as { id: string } | { id: string }[] | null;
          const cliObj = Array.isArray(rawCli) ? rawCli[0] : rawCli;
          if (cliObj?.id) {
            resolvedClientId = cliObj.id;
            resolvedClientName = matchedUsers[0].full_name;
          }
        }
      }

      // 2c. Se não existe ainda, cria o cliente automaticamente!
      if (!resolvedClientId) {
        const finalEmail = providedEmail || slugifyEmailLocal(cleanedName);
        // VARCHAR(20) UNIQUE NOT NULL em public.clients -> gera marcador curto único (13 chars) se não informado
        const finalCpf = providedCpf
          ? providedCpf.slice(0, 20)
          : `PEND-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const randomPassword = crypto.randomBytes(12).toString('hex');

        const { data: createdAuth, error: createAuthErr } = await supabaseAdmin.auth.admin.createUser({
          email: finalEmail,
          password: randomPassword,
          email_confirm: true,
          user_metadata: {
            full_name: cleanedName,
            role: 'client',
            phone: providedPhone,
            cpf_cnpj: finalCpf,
            client_type: clientType,
            lgpd_consent: false,
          },
        });

        if (createAuthErr || !createdAuth?.user) {
          throw new Error(createAuthErr?.message || 'Falha ao criar cadastro automático do cliente.');
        }

        const newUserId = createdAuth.user.id;

        // Atualiza phone em public.users (pois trigger padrão não copia phone)
        if (providedPhone) {
          await supabaseAdmin.from('users').update({ phone: providedPhone }).eq('id', newUserId);
        }

        // Busca o registro criado em public.clients pela trigger handle_new_user()
        const { data: createdClientRow } = await supabaseAdmin
          .from('clients')
          .select('id, cpf_cnpj, client_type, created_at')
          .eq('user_id', newUserId)
          .maybeSingle();

        if (createdClientRow?.id) {
          resolvedClientId = createdClientRow.id;
          if (clientType !== createdClientRow.client_type) {
            await supabaseAdmin
              .from('clients')
              .update({ client_type: clientType })
              .eq('id', createdClientRow.id);
          }
        } else {
          // Fallback caso a trigger não tenha criado a linha
          const { data: insertedClient, error: insCliErr } = await supabaseAdmin
            .from('clients')
            .insert({
              user_id: newUserId,
              cpf_cnpj: finalCpf,
              client_type: clientType,
            })
            .select('id')
            .single();
          if (insCliErr || !insertedClient?.id) {
            throw new Error(insCliErr?.message || 'Falha ao vincular cliente recém-criado.');
          }
          resolvedClientId = insertedClient.id;
        }

        resolvedClientName = cleanedName;
        clientCreated = true;
        createdClientRecord = {
          id: resolvedClientId,
          client_name: cleanedName,
          client_email: finalEmail,
          client_phone: providedPhone || 'Pendente',
          cpf_cnpj: finalCpf,
          client_type: clientType,
          lgpd_consent: false,
          created_at: new Date().toISOString(),
        };
      }
    }

    // 3. Cadastra o processo em public.lawsuits
    const { data: insertedLawsuit, error: lawsuitErr } = await supabaseAdmin
      .from('lawsuits')
      .insert({
        process_number,
        court: court || 'Órgão Julgador',
        comarca: comarca || 'DJEN',
        lawsuit_class: lawsuit_class || 'Processo Judicial',
        status: status || 'Ativo',
        client_id: resolvedClientId,
        value_of_cause: value_of_cause || null,
        distribution_date: distribution_date || null,
        active_parties: active_parties || null,
        passive_parties: passive_parties || null,
      })
      .select('id')
      .single();

    if (lawsuitErr) throw lawsuitErr;

    // 4. Salva o histórico de andamentos / publicação na linha do tempo do processo
    if (insertedLawsuit?.id) {
      if (Array.isArray(movements) && movements.length > 0) {
        const eventsToInsert = movements.map(
          (m: { title?: string; description_leiga?: string; event_date?: string }) => ({
            lawsuit_id: insertedLawsuit.id,
            title: m.title || `Publicação DJEN (${comarca || 'Tribunal'})`,
            description_leiga:
              String(m.description_leiga || '').slice(0, 600) ||
              'Movimentação importada via CNJ.',
            event_date: m.event_date || new Date().toLocaleDateString('pt-BR'),
            status: 'done',
          })
        );
        await supabaseAdmin.from('timeline_events').insert(eventsToInsert);
      } else if (publication_title || publication_text) {
        await supabaseAdmin.from('timeline_events').insert({
          lawsuit_id: insertedLawsuit.id,
          title: publication_title || `Publicação DJEN (${comarca || 'Tribunal'})`,
          description_leiga:
            String(publication_text || '').slice(0, 500) ||
            'Processo importado via Recorte Digital (DJEN CNJ).',
          event_date: publication_date || new Date().toLocaleDateString('pt-BR'),
          status: 'done',
        });
      }
    }

    return NextResponse.json({
      success: true,
      alreadyExists: false,
      lawsuitId: insertedLawsuit?.id,
      clientId: resolvedClientId,
      clientName: resolvedClientName,
      clientCreated,
      clientRecord: createdClientRecord,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
