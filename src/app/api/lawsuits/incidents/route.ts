import { NextResponse } from 'next/server';
import { authenticateLawyerRequest } from '@/lib/connectorsServer';
import {
  toDbLawsuitStatus,
  type LawsuitDisplayStatus,
} from '@/lib/lawsuitIncidents';
import {
  readLawsuitRelationsMap,
  removeLawsuitRelation,
  upsertLawsuitRelation,
} from '@/lib/lawsuitIncidentsServer';

export const runtime = 'nodejs';

function parseDisplayStatus(val: unknown): LawsuitDisplayStatus | null {
  if (val === 'Ativo' || val === 'Suspenso' || val === 'Extinto' || val === 'Arquivado') {
    return val;
  }
  return null;
}

export async function GET(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const relations = await readLawsuitRelationsMap(auth.adminClient);
    return NextResponse.json({ success: true, relations });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { adminClient } = auth;

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action || 'link');

    // 1. Limpeza ao excluir processo
    if (action === 'cleanup') {
      const lawsuitId = String(body.lawsuitId || '').trim();
      if (!lawsuitId) {
        return NextResponse.json({ error: 'lawsuitId é obrigatório.' }, { status: 400 });
      }
      const relations = await removeLawsuitRelation(adminClient, lawsuitId);
      return NextResponse.json({ success: true, relations });
    }

    // 2. Desvincular um processo do seu Processo Principal (mantendo o processo intacto)
    if (action === 'unlink') {
      const lawsuitId = String(body.lawsuitId || '').trim();
      if (!lawsuitId) {
        return NextResponse.json({ error: 'lawsuitId é obrigatório.' }, { status: 400 });
      }
      const relations = await upsertLawsuitRelation(adminClient, lawsuitId, {
        parent_lawsuit_id: null,
        incident_type: null,
      });
      return NextResponse.json({ success: true, relations });
    }

    // 3. Vincular processo existente OU atualizar metadados (Segredo de Justiça / Status Extinto / Tipo)
    if (action === 'link' || action === 'update_meta') {
      const lawsuitId = String(body.lawsuitId || '').trim();
      if (!lawsuitId) {
        return NextResponse.json({ error: 'lawsuitId é obrigatório.' }, { status: 400 });
      }

      const displayStatus = parseDisplayStatus(body.displayStatus);
      const hasParentField = Object.prototype.hasOwnProperty.call(body, 'parentLawsuitId');
      const parentLawsuitId = hasParentField
        ? String(body.parentLawsuitId || '').trim() || null
        : undefined;
      const hasIncidentType = Object.prototype.hasOwnProperty.call(body, 'incidentType');
      const incidentType = hasIncidentType
        ? String(body.incidentType || '').trim() || null
        : undefined;
      const hasIsSecret = Object.prototype.hasOwnProperty.call(body, 'isSecret');
      const isSecret = hasIsSecret ? Boolean(body.isSecret) : undefined;
      const hasNotes = Object.prototype.hasOwnProperty.call(body, 'incidentNotes');
      const incidentNotes = hasNotes ? String(body.incidentNotes || '').trim() || null : undefined;

      // Mantém a coluna SQL public.lawsuits.status sincronizada com o valor seguro do CHECK
      if (displayStatus) {
        const dbStatus = toDbLawsuitStatus(displayStatus);
        const { error: statusErr } = await adminClient
          .from('lawsuits')
          .update({ status: dbStatus })
          .eq('id', lawsuitId);
        if (statusErr) {
          console.warn('Aviso ao sincronizar status SQL do incidente:', statusErr);
        }
      }

      const relations = await upsertLawsuitRelation(adminClient, lawsuitId, {
        ...(hasParentField ? { parent_lawsuit_id: parentLawsuitId } : {}),
        ...(hasIncidentType ? { incident_type: incidentType } : {}),
        ...(hasIsSecret ? { is_secret: isSecret } : {}),
        ...(displayStatus ? { display_status: displayStatus } : {}),
        ...(hasNotes ? { incident_notes: incidentNotes } : {}),
      });

      return NextResponse.json({ success: true, relations });
    }

    // 4. Criar um NOVO processo incidente já vinculado ao Processo Principal
    if (action === 'create') {
      const parentLawsuitId = String(body.parentLawsuitId || '').trim();
      const processNumber = String(body.processNumber || '').trim();
      const court = String(body.court || '').trim();
      const comarca = String(body.comarca || '').trim();
      const lawsuitClass = String(body.lawsuitClass || '').trim() || 'Cumprimento de Sentença';
      const incidentType = String(body.incidentType || '').trim() || 'Cumprimento de Sentença';
      const displayStatus = parseDisplayStatus(body.displayStatus) || 'Ativo';
      const isSecret = Boolean(body.isSecret);
      const valueOfCause = String(body.valueOfCause || '').trim() || null;
      const distributionDate = String(body.distributionDate || '').trim() || null;
      const activeParties = String(body.activeParties || '').trim() || null;
      const passiveParties = String(body.passiveParties || '').trim() || null;
      const incidentNotes = String(body.incidentNotes || '').trim() || null;

      if (!parentLawsuitId) {
        return NextResponse.json({ error: 'Processo principal é obrigatório.' }, { status: 400 });
      }
      if (!processNumber) {
        return NextResponse.json(
          { error: 'Informe o número CNJ do processo incidente.' },
          { status: 400 }
        );
      }

      // Busca o processo principal para herdar client_id e fallbacks de vara/comarca/partes
      const { data: parentRow, error: parentErr } = await adminClient
        .from('lawsuits')
        .select('id, client_id, court, comarca, active_parties, passive_parties')
        .eq('id', parentLawsuitId)
        .maybeSingle();

      if (parentErr || !parentRow) {
        return NextResponse.json(
          { error: 'Processo principal não encontrado no banco de dados.' },
          { status: 404 }
        );
      }

      // Se já existir processo com esse exato CNJ, vincula em vez de falhar por UNIQUE
      const cleanInputDigits = processNumber.replace(/\D/g, '');
      const { data: existingList } = await adminClient
        .from('lawsuits')
        .select('id, process_number, court, comarca, lawsuit_class, status, client_id, value_of_cause, distribution_date, active_parties, passive_parties');

      const existingMatch = (existingList || []).find(
        (l) =>
          String(l.process_number || '').trim() === processNumber ||
          (cleanInputDigits.length >= 15 &&
            String(l.process_number || '').replace(/\D/g, '') === cleanInputDigits)
      );

      let savedLawsuit: Record<string, unknown>;
      let alreadyExisted = false;

      if (existingMatch) {
        alreadyExisted = true;
        const dbStatus = toDbLawsuitStatus(displayStatus);
        const { data: updatedRow, error: updErr } = await adminClient
          .from('lawsuits')
          .update({
            court: court || existingMatch.court,
            comarca: comarca || existingMatch.comarca,
            lawsuit_class: lawsuitClass || existingMatch.lawsuit_class,
            status: dbStatus,
            value_of_cause: valueOfCause ?? existingMatch.value_of_cause,
            distribution_date: distributionDate ?? existingMatch.distribution_date,
            active_parties: activeParties ?? existingMatch.active_parties,
            passive_parties: passiveParties ?? existingMatch.passive_parties,
          })
          .eq('id', existingMatch.id)
          .select('id, process_number, court, comarca, lawsuit_class, status, client_id, value_of_cause, distribution_date, active_parties, passive_parties')
          .single();

        if (updErr || !updatedRow) {
          throw new Error(updErr?.message || 'Erro ao atualizar incidente existente.');
        }
        savedLawsuit = updatedRow;
      } else {
        const dbStatus = toDbLawsuitStatus(displayStatus);
        const { data: insertedRow, error: insErr } = await adminClient
          .from('lawsuits')
          .insert({
            process_number: processNumber,
            court: court || parentRow.court || 'Vara não informada',
            comarca: comarca || parentRow.comarca || 'Comarca não informada',
            lawsuit_class: lawsuitClass,
            status: dbStatus,
            client_id: parentRow.client_id,
            value_of_cause: valueOfCause,
            distribution_date: distributionDate,
            active_parties: activeParties || parentRow.active_parties || null,
            passive_parties: passiveParties || parentRow.passive_parties || null,
          })
          .select('id, process_number, court, comarca, lawsuit_class, status, client_id, value_of_cause, distribution_date, active_parties, passive_parties')
          .single();

        if (insErr || !insertedRow) {
          throw new Error(insErr?.message || 'Não foi possível criar o processo incidente.');
        }
        savedLawsuit = insertedRow;
      }

      // Insere movimentações extraídas do print (se houver)
      const movements = Array.isArray(body.movements) ? body.movements : [];
      if (movements.length > 0 && savedLawsuit.id) {
        const { data: existingEvs } = await adminClient
          .from('timeline_events')
          .select('title, event_date')
          .eq('lawsuit_id', String(savedLawsuit.id));

        const existingKeys = new Set(
          (existingEvs || []).map(
            (e) => `${String(e.event_date || '').trim()}|${String(e.title || '').trim().toLowerCase()}`
          )
        );

        const toInsert = movements
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .map((m) => ({
            lawsuit_id: String(savedLawsuit.id),
            title: String(m.title || 'Movimentação processual').slice(0, 200),
            description_leiga: String(m.description_leiga || m.title || '').slice(0, 600),
            event_date: String(m.event_date || ''),
            status: 'done',
          }))
          .filter(
            (m) =>
              m.title &&
              m.event_date &&
              !existingKeys.has(`${m.event_date.trim()}|${m.title.trim().toLowerCase()}`)
          );

        if (toInsert.length > 0) {
          await adminClient.from('timeline_events').insert(toInsert);
        }
      }

      const relations = await upsertLawsuitRelation(adminClient, String(savedLawsuit.id), {
        parent_lawsuit_id: parentLawsuitId,
        incident_type: incidentType,
        is_secret: isSecret,
        display_status: displayStatus,
        incident_notes: incidentNotes,
      });

      return NextResponse.json({
        success: true,
        alreadyExisted,
        lawsuit: {
          ...savedLawsuit,
          parent_lawsuit_id: parentLawsuitId,
          incident_type: incidentType,
          is_secret: isSecret,
          display_status: displayStatus,
          incident_notes: incidentNotes,
        },
        relations,
      });
    }

    return NextResponse.json({ error: `Ação desconhecida: ${action}` }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
