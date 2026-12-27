-- ====================================================================
-- FASE 3 - TORRES & SILVA ADV BOX
-- Marketing Jurídico: Painel de Tráfego Pago (Meta Ads / Google Ads)
-- Execute este script no SQL Editor do Supabase (100% idempotente).
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.ad_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'Meta Ads',
  period_label TEXT DEFAULT '',
  amount_spent NUMERIC(12, 2) NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  leads INTEGER NOT NULL DEFAULT 0,
  contracts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ad_campaigns_created_at ON public.ad_campaigns(created_at DESC);

ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam ad_campaigns" ON public.ad_campaigns;
CREATE POLICY "Autenticados gerenciam ad_campaigns"
  ON public.ad_campaigns FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);
