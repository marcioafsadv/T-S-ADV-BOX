-- ============================================================================
-- CONTRATOS RECORRENTES DE ASSESSORIA JURÍDICA (PLANOS T&S)
-- Execute no SQL Editor do Supabase para sincronizar os contratos mensais em nuvem.
-- (As parcelas mensais já são gravadas automaticamente em public.financial_entries)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.retainer_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name TEXT NOT NULL,
  client_whatsapp TEXT DEFAULT '',
  plan_id TEXT NOT NULL DEFAULT 'classic',
  plan_name TEXT NOT NULL DEFAULT 'T&S Classic',
  monthly_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
  hours_budget NUMERIC(6, 2), -- NULL = Ilimitado (T&S Prime)
  extra_hour_rate NUMERIC(10, 2) DEFAULT 0,
  hours_used_current_month NUMERIC(6, 2) NOT NULL DEFAULT 0,
  hours_tracking_month TEXT NOT NULL DEFAULT '',
  due_day INT NOT NULL DEFAULT 26,
  start_date DATE NOT NULL,
  duration_months INT NOT NULL DEFAULT 12,
  end_date DATE NOT NULL,
  auto_renew BOOLEAN NOT NULL DEFAULT true,
  late_fee_percent NUMERIC(5, 2) NOT NULL DEFAULT 20,
  interest_monthly_percent NUMERIC(5, 2) NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'ativo', -- 'ativo' | 'renovacao_proxima' | 'encerrado' | 'suspenso'
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_retainer_contracts_status
  ON public.retainer_contracts (status, end_date);

ALTER TABLE public.retainer_contracts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "retainer_contracts_authenticated_all" ON public.retainer_contracts;
CREATE POLICY "retainer_contracts_authenticated_all"
  ON public.retainer_contracts
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);
