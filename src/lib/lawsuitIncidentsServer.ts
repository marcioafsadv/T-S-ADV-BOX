import type { SupabaseClient } from '@supabase/supabase-js';
import type { LawsuitRelationMeta, LawsuitRelationsMap } from './lawsuitIncidents';

const STORAGE_BUCKET = 'office-connectors-vault';
const STORAGE_OBJECT_PATH = 'lawsuit-incidents.json';

interface StoredIncidentsFile {
  version: 1;
  updatedAt: string;
  relations: LawsuitRelationsMap;
}

async function ensureIncidentsBucket(adminClient: SupabaseClient): Promise<void> {
  const { data: buckets } = await adminClient.storage.listBuckets();
  const exists =
    Array.isArray(buckets) &&
    buckets.some((b) => b.id === STORAGE_BUCKET || b.name === STORAGE_BUCKET);
  if (!exists) {
    await adminClient.storage.createBucket(STORAGE_BUCKET, {
      public: false,
      fileSizeLimit: 2 * 1024 * 1024,
    });
  }
}

export async function readLawsuitRelationsMap(
  adminClient: SupabaseClient
): Promise<LawsuitRelationsMap> {
  try {
    const { data, error } = await adminClient.storage
      .from(STORAGE_BUCKET)
      .download(STORAGE_OBJECT_PATH);
    if (error || !data) {
      return {};
    }
    const text = await data.text();
    const parsed = JSON.parse(text) as Partial<StoredIncidentsFile>;
    if (parsed && typeof parsed.relations === 'object' && parsed.relations !== null) {
      return parsed.relations;
    }
    return {};
  } catch {
    return {};
  }
}

export async function writeLawsuitRelationsMap(
  adminClient: SupabaseClient,
  relations: LawsuitRelationsMap
): Promise<void> {
  await ensureIncidentsBucket(adminClient);
  const payload: StoredIncidentsFile = {
    version: 1,
    updatedAt: new Date().toISOString(),
    relations,
  };
  const body = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
  const { error } = await adminClient.storage
    .from(STORAGE_BUCKET)
    .upload(STORAGE_OBJECT_PATH, body, {
      contentType: 'application/json',
      upsert: true,
    });
  if (error) {
    throw new Error(`Falha ao salvar vínculos de incidentes: ${error.message}`);
  }
}

function isEmptyMeta(meta: LawsuitRelationMeta): boolean {
  return (
    !meta.parent_lawsuit_id &&
    !meta.incident_type &&
    !meta.is_secret &&
    !meta.display_status &&
    !meta.incident_notes
  );
}

/**
 * Evita ciclos (ex.: A -> B -> A) ou auto-vínculo (A -> A).
 */
function wouldCreateCycle(
  relations: LawsuitRelationsMap,
  lawsuitId: string,
  candidateParentId: string
): boolean {
  if (lawsuitId === candidateParentId) return true;
  let current: string | null | undefined = candidateParentId;
  const visited = new Set<string>([lawsuitId]);
  while (current) {
    if (visited.has(current)) return true;
    visited.add(current);
    current = relations[current]?.parent_lawsuit_id || null;
  }
  return false;
}

export async function upsertLawsuitRelation(
  adminClient: SupabaseClient,
  lawsuitId: string,
  patch: Partial<LawsuitRelationMeta>
): Promise<LawsuitRelationsMap> {
  const relations = await readLawsuitRelationsMap(adminClient);
  const prev = relations[lawsuitId] || {};

  const nextParent =
    patch.parent_lawsuit_id !== undefined
      ? patch.parent_lawsuit_id || null
      : prev.parent_lawsuit_id || null;

  if (nextParent && wouldCreateCycle(relations, lawsuitId, nextParent)) {
    throw new Error(
      'Vínculo inválido: um processo não pode ser incidente de si mesmo ou formar ciclo.'
    );
  }

  const merged: LawsuitRelationMeta = {
    parent_lawsuit_id: nextParent,
    incident_type:
      patch.incident_type !== undefined
        ? nextParent
          ? patch.incident_type || 'Cumprimento de Sentença'
          : null
        : nextParent
          ? prev.incident_type || 'Cumprimento de Sentença'
          : null,
    is_secret:
      patch.is_secret !== undefined ? Boolean(patch.is_secret) : Boolean(prev.is_secret),
    display_status:
      patch.display_status !== undefined
        ? patch.display_status || null
        : prev.display_status || null,
    incident_notes:
      patch.incident_notes !== undefined
        ? String(patch.incident_notes || '').trim() || null
        : prev.incident_notes || null,
    updated_at: new Date().toISOString(),
  };

  if (isEmptyMeta(merged)) {
    delete relations[lawsuitId];
  } else {
    relations[lawsuitId] = merged;
  }

  await writeLawsuitRelationsMap(adminClient, relations);
  return relations;
}

export async function removeLawsuitRelation(
  adminClient: SupabaseClient,
  lawsuitId: string
): Promise<LawsuitRelationsMap> {
  const relations = await readLawsuitRelationsMap(adminClient);
  delete relations[lawsuitId];
  // Desvincula eventuais filhos que apontavam para um processo excluído
  for (const [id, meta] of Object.entries(relations)) {
    if (meta.parent_lawsuit_id === lawsuitId) {
      const updated: LawsuitRelationMeta = {
        ...meta,
        parent_lawsuit_id: null,
        incident_type: null,
        updated_at: new Date().toISOString(),
      };
      if (isEmptyMeta(updated)) {
        delete relations[id];
      } else {
        relations[id] = updated;
      }
    }
  }
  await writeLawsuitRelationsMap(adminClient, relations);
  return relations;
}
