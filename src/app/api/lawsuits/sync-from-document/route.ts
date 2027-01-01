import { NextResponse } from 'next/server';
import { authenticateLawyerRequest } from '@/lib/connectorsServer';
import {
  toDbLawsuitStatus,
  type LawsuitDisplayStatus,
} from '@/lib/lawsuitIncidents';
import { upsertLawsuitRelation } from '@/lib/lawsuitIncidentsServer';

export const runtime = 'nodejs';

interface MovementInput {
  title?: string;
  description_leiga?: string;
  event_date?: string;
}

function normalizeMovementKey(eventDate: string, title: string): string {
  const cleanDate = eventDate.trim().replace(/\s+/g, ' ').toLowerCase();
  const cleanTitle = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return `${cleanDate}|${cleanTitle}`;
}

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { adminClient } = auth;

  try {
    const body = (await request.json()) as {
      lawsuitId?: string;
      movements?: MovementInput[];
      meta?: {
        display_status?: LawsuitDisplayStatus | null;
        is_secret?: boolean;
        value_of_cause?: string | null;
        distribution_date?: string | null;
        active_parties?: string | null;
        passive_parties?: string | null;
        court?: string | null;
        comarca?: string | null;
        lawsuit_class?: string | null;
      };
    };

    const lawsuitId = String(body.lawsuitId || '').trim();
    if (!lawsuitId) {
      return NextResponse.json({ error: 'lawsuitId é obrigatório.' }, { status: 400 });
    }

    const { data: lawsuitRow, error: lsErr } = await adminClient
      .from('lawsuits')
      .select('id, court, comarca, lawsuit_class, status, value_of_cause, distribution_date, active_parties, passive_parties')
      .eq('id', lawsuitId)
      .maybeSingle();

    if (lsErr || !lawsuitRow) {
      return NextResponse.json({ error: 'Processo não encontrado.' }, { status: 404 });
    }

    // 1. Deduplica e insere movimentações em public.timeline_events (via Service Role — sem bloqueio RLS)
    const rawMovements = Array.isArray(body.movements) ? body.movements : [];
    const { data: existingEvs } = await adminClient
      .from('timeline_events')
      .select('title, event_date')
      .eq('lawsuit_id', lawsuitId);

    const existingKeys = new Set<string>(
      (existingEvs || []).map((e) =>
        normalizeMovementKey(String(e.event_date || ''), String(e.title || ''))
      )
    );

    const seenInBatch = new Set<string>();
    const toInsert: Array<{
      lawsuit_id: string;
      title: string;
      description_leiga: string;
      event_date: string;
      status: string;
    }> = [];

    let skippedCount = 0;

    for (const m of rawMovements) {
      if (!m || typeof m !== 'object') continue;
      const title = String(m.title || '').trim().slice(0, 200);
      const eventDate = String(m.event_date || '').trim().slice(0, 80);
      const desc = String(m.description_leiga || title).trim().slice(0, 1500);
      if (!title || !eventDate) continue;

      const key = normalizeMovementKey(eventDate, title);
      if (existingKeys.has(key) || seenInBatch.has(key)) {
        skippedCount += 1;
        continue;
      }
      seenInBatch.add(key);
      toInsert.push({
        lawsuit_id: lawsuitId,
        title,
        description_leiga: desc || title,
        event_date: eventDate,
        status: 'done',
      });
    }

    if (toInsert.length > 0) {
      const { error: insErr } = await adminClient.from('timeline_events').insert(toInsert);
      if (insErr) {
        throw new Error(`Falha ao gravar movimentações: ${insErr.message}`);
      }
    }

    // 2. Opcionalmente complementa metadados da capa e status/sigilo
    let relations: Record<string, unknown> | undefined;
    const meta = body.meta;
    if (meta && typeof meta === 'object') {
      const sqlPatch: Record<string, unknown> = {};
      if (meta.display_status) {
        sqlPatch.status = toDbLawsuitStatus(meta.display_status);
      }
      if (meta.value_of_cause && !lawsuitRow.value_of_cause) {
        sqlPatch.value_of_cause = meta.value_of_cause;
      }
      if (meta.distribution_date && !lawsuitRow.distribution_date) {
        sqlPatch.distribution_date = meta.distribution_date;
      }
      if (meta.active_parties && !lawsuitRow.active_parties) {
        sqlPatch.active_parties = meta.active_parties;
      }
      if (meta.passive_parties && !lawsuitRow.passive_parties) {
        sqlPatch.passive_parties = meta.passive_parties;
      }
      if (meta.court && !lawsuitRow.court) {
        sqlPatch.court = meta.court;
      }
      if (meta.comarca && !lawsuitRow.comarca) {
        sqlPatch.comarca = meta.comarca;
      }
      if (meta.lawsuit_class && !lawsuitRow.lawsuit_class) {
        sqlPatch.lawsuit_class = meta.lawsuit_class;
      }

      if (Object.keys(sqlPatch).length > 0) {
        await adminClient.from('lawsuits').update(sqlPatch).eq('id', lawsuitId);
      }

      if (meta.display_status || typeof meta.is_secret === 'boolean') {
        relations = await upsertLawsuitRelation(adminClient, lawsuitId, {
          ...(meta.display_status ? { display_status: meta.display_status } : {}),
          ...(typeof meta.is_secret === 'boolean' ? { is_secret: meta.is_secret } : {}),
        });
      }
    }

    return NextResponse.json({
      success: true,
      addedCount: toInsert.length,
      skippedCount,
      totalReceived: rawMovements.length,
      ...(relations ? { relations } : {}),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
