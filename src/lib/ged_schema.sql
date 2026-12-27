-- ====================================================================
-- GED JURÍDICO & BANCO DE PEÇAS - TORRES & SILVA ADV BOX
-- Governança de Modelos, Contratos, Sentenças, Acórdãos e Teses
-- Execute este script no SQL Editor do Supabase (100% idempotente).
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.ged_documentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'peca'
    CHECK (categoria IN ('peca', 'contrato_procuracao', 'sentenca_acordao', 'tese_bloco', 'governanca')),
  subtipo TEXT DEFAULT '',
  area TEXT NOT NULL DEFAULT 'Cível',
  status_governanca TEXT NOT NULL DEFAULT 'aprovado'
    CHECK (status_governanca IN ('aprovado', 'revisao', 'arquivado')),
  versao TEXT NOT NULL DEFAULT 'v1.0',
  resumo TEXT DEFAULT '',
  conteudo_texto TEXT DEFAULT '',
  tags TEXT[] NOT NULL DEFAULT '{}',
  favorito BOOLEAN NOT NULL DEFAULT false,
  vezes_usado INTEGER NOT NULL DEFAULT 0,

  -- Metadados de Precedentes (Sentenças e Acórdãos Favoráveis)
  tribunal TEXT DEFAULT '',
  relator_juiz TEXT DEFAULT '',
  numero_processo_ref TEXT DEFAULT '',
  data_julgamento DATE,
  resultado TEXT DEFAULT '',

  -- Arquivo anexado (PDF / DOCX / ODT / XLSX no Supabase Storage)
  arquivo_nome TEXT,
  arquivo_path TEXT,
  arquivo_url TEXT,
  arquivo_mime TEXT,
  arquivo_tamanho_kb INTEGER,

  -- Auditoria
  autor_nome TEXT DEFAULT 'Torres & Silva Advogados',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ged_documentos_categoria ON public.ged_documentos(categoria);
CREATE INDEX IF NOT EXISTS idx_ged_documentos_area ON public.ged_documentos(area);
CREATE INDEX IF NOT EXISTS idx_ged_documentos_status ON public.ged_documentos(status_governanca);
CREATE INDEX IF NOT EXISTS idx_ged_documentos_updated_at ON public.ged_documentos(updated_at DESC);

ALTER TABLE public.ged_documentos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam ged_documentos" ON public.ged_documentos;
CREATE POLICY "Autenticados gerenciam ged_documentos"
  ON public.ged_documentos FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- --------------------------------------------------------------------
-- BUCKET DE ARQUIVOS DO GED (ged-acervo) NO SUPABASE STORAGE
-- --------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('ged-acervo', 'ged-acervo', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "GED acervo leitura autenticada" ON storage.objects;
CREATE POLICY "GED acervo leitura autenticada"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'ged-acervo');

DROP POLICY IF EXISTS "GED acervo upload autenticado" ON storage.objects;
CREATE POLICY "GED acervo upload autenticado"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'ged-acervo');

DROP POLICY IF EXISTS "GED acervo atualizacao autenticada" ON storage.objects;
CREATE POLICY "GED acervo atualizacao autenticada"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'ged-acervo')
  WITH CHECK (bucket_id = 'ged-acervo');

DROP POLICY IF EXISTS "GED acervo exclusao autenticada" ON storage.objects;
CREATE POLICY "GED acervo exclusao autenticada"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'ged-acervo');
