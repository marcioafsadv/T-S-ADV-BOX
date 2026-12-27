-- ============================================================================
-- ASSINADOR ELETRÔNICO JURÍDICO NATIVO — TORRES & SILVA (WHITE-LABEL SAAS)
-- Validade jurídica: MP nº 2.200-2/2001 (art. 10, § 2º) e Lei nº 14.063/2020
-- Execute este script no SQL Editor do Supabase para persistência em nuvem.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.signature_envelopes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'contrato',
  document_text TEXT,
  pdf_data_url TEXT,
  pdf_filename TEXT,
  document_hash TEXT NOT NULL,
  final_hash TEXT,
  status TEXT NOT NULL DEFAULT 'aguardando',
  office_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  signers JSONB NOT NULL DEFAULT '[]'::jsonb,
  audit_trail JSONB NOT NULL DEFAULT '[]'::jsonb,
  client_name TEXT,
  client_folder_id TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_signature_envelopes_code
  ON public.signature_envelopes (verification_code);

CREATE INDEX IF NOT EXISTS idx_signature_envelopes_status
  ON public.signature_envelopes (status, created_at DESC);

ALTER TABLE public.signature_envelopes ENABLE ROW LEVEL SECURITY;

-- Somente usuários autenticados do escritório acessam diretamente via client;
-- As páginas públicas (/assinar/[token] e /verificar/[code]) acessam de forma
-- controlada exclusivamente pelas rotas de API do servidor (service_role).
DROP POLICY IF EXISTS "signature_envelopes_authenticated_all" ON public.signature_envelopes;
CREATE POLICY "signature_envelopes_authenticated_all"
  ON public.signature_envelopes
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);
