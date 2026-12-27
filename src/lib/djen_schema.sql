-- ====================================================================
-- RECORTE DIGITAL (DJEN / CNJ) - TORRES & SILVA ADV BOX
-- Monitoramento de OABs do Escritório + Controle de Leitura de Intimações
-- Execute este script no SQL Editor do Supabase (100% idempotente).
-- ====================================================================

-- 1. OABs monitoradas pelo escritório
CREATE TABLE IF NOT EXISTS public.monitored_oabs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lawyer_name TEXT NOT NULL,
  oab_number TEXT NOT NULL,
  oab_uf TEXT NOT NULL DEFAULT 'SP',
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (oab_number, oab_uf)
);

ALTER TABLE public.monitored_oabs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam monitored_oabs" ON public.monitored_oabs;
CREATE POLICY "Autenticados gerenciam monitored_oabs"
  ON public.monitored_oabs FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Seed inicial opcional das OABs principais da Torres & Silva (ignora se já existirem)
INSERT INTO public.monitored_oabs (lawyer_name, oab_number, oab_uf, active)
VALUES
  ('Dr. Márcio Augusto Ferreira da Silva', '385787', 'SP', true),
  ('Dr. Antonio Washington de Souza Torres', '432030', 'SP', true)
ON CONFLICT (oab_number, oab_uf) DO NOTHING;

-- 2. Status de tratamento das publicações do DJEN
CREATE TABLE IF NOT EXISTS public.djen_publications_status (
  comunicacao_id BIGINT PRIMARY KEY,
  processo_numero TEXT NOT NULL DEFAULT '',
  tribunal TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'lida', 'prazo_lancado', 'descartada')),
  prazo_id UUID,
  lawsuit_id UUID,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.djen_publications_status ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam djen_publications_status" ON public.djen_publications_status;
CREATE POLICY "Autenticados gerenciam djen_publications_status"
  ON public.djen_publications_status FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);
