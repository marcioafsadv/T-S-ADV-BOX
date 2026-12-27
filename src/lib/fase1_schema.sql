-- ====================================================================
-- FASE 1 - TORRES & SILVA ADV BOX
-- Evolução de Prazos + CRM de Leads + Gerador de Contrato e Procuração
-- Execute este script no SQL Editor do Supabase (é 100% idempotente).
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. EVOLUÇÃO DA TABELA DE PRAZOS FATAIS (Suporte a Audiências e Horário)
-- --------------------------------------------------------------------
ALTER TABLE public.prazos_fatais
  ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'PRAZO'
    CHECK (tipo IN ('PRAZO', 'AUDIENCIA')),
  ADD COLUMN IF NOT EXISTS horario TEXT,
  ADD COLUMN IF NOT EXISTS cliente_nome TEXT,
  ADD COLUMN IF NOT EXISTS observacoes TEXT;

DROP POLICY IF EXISTS "Permitir exclusão de prazos para autenticados" ON public.prazos_fatais;
CREATE POLICY "Permitir exclusão de prazos para autenticados"
  ON public.prazos_fatais FOR DELETE
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Permitir exclusão de documentos para autenticados" ON public.documentos_recebidos;
CREATE POLICY "Permitir exclusão de documentos para autenticados"
  ON public.documentos_recebidos FOR DELETE
  TO authenticated
  USING (true);

-- --------------------------------------------------------------------
-- 2. CRM DE LEADS (FUNIL KANBAN)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  whatsapp TEXT,
  email TEXT,
  cpf_cnpj TEXT,
  area TEXT NOT NULL DEFAULT 'Cível',
  origem TEXT NOT NULL DEFAULT 'Instagram',
  stage TEXT NOT NULL DEFAULT 'novo_lead'
    CHECK (stage IN ('novo_lead', 'em_conversa', 'documentos', 'contrato_enviado', 'fechado', 'perdido')),
  valor_estimado NUMERIC(12, 2) NOT NULL DEFAULT 0,
  proxima_acao TEXT,
  proxima_acao_data DATE,
  parte_contraria TEXT,
  observacoes TEXT,
  stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  converted_client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_leads_stage ON public.crm_leads(stage);
CREATE INDEX IF NOT EXISTS idx_crm_leads_proxima_acao_data ON public.crm_leads(proxima_acao_data);

ALTER TABLE public.crm_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam crm_leads" ON public.crm_leads;
CREATE POLICY "Autenticados gerenciam crm_leads"
  ON public.crm_leads FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- --------------------------------------------------------------------
-- 3. CONFIGURAÇÕES DO ESCRITÓRIO (DADOS FIXOS PARA CONTRATOS/PROCURAÇÕES)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.office_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  office_name TEXT NOT NULL DEFAULT 'Torres & Silva Advogados Associados',
  cnpj TEXT DEFAULT '',
  email TEXT DEFAULT 'contato@torressilvaadvocacia.com.br',
  phone TEXT DEFAULT '',
  lawyer_name TEXT DEFAULT 'Dr. Márcio Augusto Ferreira da Silva',
  oab_number TEXT DEFAULT 'OAB/SP',
  address TEXT DEFAULT '',
  city_uf TEXT DEFAULT 'São Paulo/SP',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.office_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam office_settings" ON public.office_settings;
CREATE POLICY "Autenticados gerenciam office_settings"
  ON public.office_settings FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- --------------------------------------------------------------------
-- 4. HISTÓRICO DE CONTRATOS E PROCURAÇÕES GERADOS
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.generated_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type TEXT NOT NULL CHECK (doc_type IN ('contrato', 'procuracao')),
  client_name TEXT NOT NULL,
  client_cpf_cnpj TEXT,
  area TEXT,
  parte_contraria TEXT,
  payload JSONB NOT NULL,
  rendered_text TEXT NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_generated_documents_created_at ON public.generated_documents(created_at DESC);

ALTER TABLE public.generated_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam generated_documents" ON public.generated_documents;
CREATE POLICY "Autenticados gerenciam generated_documents"
  ON public.generated_documents FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- --------------------------------------------------------------------
-- 5. HABILITAR SUPABASE REALTIME PARA CRM
-- --------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'crm_leads'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_leads;
  END IF;
END $$;
