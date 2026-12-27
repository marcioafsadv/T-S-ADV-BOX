-- ====================================================================
-- CONFIGURAÇÕES DO ESCRITÓRIO (WHITE-LABEL) — TORRES & SILVA ADV BOX
-- Expande public.office_settings com identidade visual, sócios, PIX e padrões.
-- Execute este script no SQL Editor do Supabase (100% idempotente).
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.office_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  office_name TEXT NOT NULL DEFAULT 'TORRES & SILVA ADVOGADOS ASSOCIADOS',
  cnpj TEXT DEFAULT '55.698.582/0001-13',
  email TEXT DEFAULT 'contato@torressilvaadvocacia.com.br',
  phone TEXT DEFAULT '(11) 99559-6194',
  lawyer_name TEXT DEFAULT 'ANTONIO WASHINGTON DE SOUZA TORRES e MARCIO AUGUSTO FERREIRA DA SILVA',
  oab_number TEXT DEFAULT 'OAB/SP 432.030 e OAB/SP 385.787',
  address TEXT DEFAULT 'Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131',
  city_uf TEXT DEFAULT 'Itu/SP',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.office_settings
  ADD COLUMN IF NOT EXISTS oab_society_number TEXT DEFAULT '54.315',
  ADD COLUMN IF NOT EXISTS website TEXT DEFAULT 'www.torressilvaadvocacia.com.br',
  ADD COLUMN IF NOT EXISTS instagram TEXT DEFAULT '@torres_e_silva',
  ADD COLUMN IF NOT EXISTS partners_representation TEXT DEFAULT 'ANTONIO WASHINGTON DE SOUZA TORRES (OAB/SP 432.030) e MARCIO AUGUSTO FERREIRA DA SILVA (OAB/SP 385.787)',
  ADD COLUMN IF NOT EXISTS partners JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS petition_city_uf TEXT DEFAULT 'Osasco/SP',
  ADD COLUMN IF NOT EXISTS pix_key TEXT DEFAULT '55.698.582/0001-13',
  ADD COLUMN IF NOT EXISTS bank_name TEXT DEFAULT 'NU PAGAMENTOS S/A - Instituição de Pagamento (Banco 260)',
  ADD COLUMN IF NOT EXISTS bank_agency TEXT DEFAULT '0001',
  ADD COLUMN IF NOT EXISTS bank_account TEXT DEFAULT '262729597-7',
  ADD COLUMN IF NOT EXISTS logo_url TEXT DEFAULT '/logo-torres-silva.jpg',
  ADD COLUMN IF NOT EXISTS header_image_url TEXT DEFAULT '/timbrado-header.png',
  ADD COLUMN IF NOT EXISTS watermark_image_url TEXT DEFAULT '/timbrado-watermark.png',
  ADD COLUMN IF NOT EXISTS footer_image_url TEXT DEFAULT '/timbrado-footer.png',
  ADD COLUMN IF NOT EXISTS default_fee_model TEXT DEFAULT 'misto',
  ADD COLUMN IF NOT EXISTS default_fee_percent TEXT DEFAULT '20',
  ADD COLUMN IF NOT EXISTS default_oab_table_ref TEXT DEFAULT 'Item 4.1 (Procedimento Ordinário) da Tabela de Honorários da OAB/SP vigente em 2026',
  ADD COLUMN IF NOT EXISTS default_consider_recesso BOOLEAN DEFAULT true;

ALTER TABLE public.office_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam office_settings" ON public.office_settings;
CREATE POLICY "Autenticados gerenciam office_settings"
  ON public.office_settings FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Bucket público de branding (logo e papel timbrado do escritório)
INSERT INTO storage.buckets (id, name, public)
VALUES ('office-branding', 'office-branding', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Office branding leitura pública" ON storage.objects;
CREATE POLICY "Office branding leitura pública"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'office-branding');

DROP POLICY IF EXISTS "Office branding upload autenticado" ON storage.objects;
CREATE POLICY "Office branding upload autenticado"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'office-branding');

DROP POLICY IF EXISTS "Office branding update autenticado" ON storage.objects;
CREATE POLICY "Office branding update autenticado"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'office-branding')
  WITH CHECK (bucket_id = 'office-branding');

DROP POLICY IF EXISTS "Office branding delete autenticado" ON storage.objects;
CREATE POLICY "Office branding delete autenticado"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'office-branding');
