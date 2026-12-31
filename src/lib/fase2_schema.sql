-- ====================================================================
-- FASE 2 - TORRES & SILVA ADV BOX
-- Controle de Honorários + Pasta do Cliente + Ata de Consulta + Calculadora
-- Execute este script no SQL Editor do Supabase (100% idempotente).
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. CONTROLE DE HONORÁRIOS E DESPESAS (FINANCEIRO)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name TEXT NOT NULL,
  client_whatsapp TEXT DEFAULT '',
  process_number TEXT DEFAULT '',
  description TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('entrada', 'parcela', 'exito', 'alvara', 'despesa', 'adiantamento', 'desconto_cartao')),
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  due_date DATE NOT NULL,
  paid_at DATE,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'pago')),
  installment_label TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_financial_entries_due_date ON public.financial_entries(due_date);
CREATE INDEX IF NOT EXISTS idx_financial_entries_status ON public.financial_entries(status);

ALTER TABLE public.financial_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam financial_entries" ON public.financial_entries;
CREATE POLICY "Autenticados gerenciam financial_entries"
  ON public.financial_entries FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- --------------------------------------------------------------------
-- 2. ORGANIZADOR DA PASTA DO CLIENTE (CHECKLIST + ARQUIVOS PADRONIZADOS)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name TEXT NOT NULL,
  client_whatsapp TEXT DEFAULT '',
  case_type TEXT NOT NULL DEFAULT 'Trabalhista',
  checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
  files JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_folders_updated_at ON public.client_folders(updated_at DESC);

ALTER TABLE public.client_folders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam client_folders" ON public.client_folders;
CREATE POLICY "Autenticados gerenciam client_folders"
  ON public.client_folders FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- --------------------------------------------------------------------
-- 3. ATA DA PRIMEIRA CONSULTA (DITADO POR VOZ + ROTEIRO POR ÁREA)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consultation_minutes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name TEXT NOT NULL,
  client_cpf TEXT DEFAULT '',
  client_whatsapp TEXT DEFAULT '',
  client_email TEXT DEFAULT '',
  opposing_party TEXT DEFAULT '',
  area TEXT NOT NULL DEFAULT 'Trabalhista',
  consent_granted BOOLEAN NOT NULL DEFAULT false,
  client_report TEXT DEFAULT '',
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_docs TEXT DEFAULT '',
  next_steps TEXT DEFAULT '',
  consultation_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consultation_minutes_date ON public.consultation_minutes(consultation_date DESC);

ALTER TABLE public.consultation_minutes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam consultation_minutes" ON public.consultation_minutes;
CREATE POLICY "Autenticados gerenciam consultation_minutes"
  ON public.consultation_minutes FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- --------------------------------------------------------------------
-- 4. HISTÓRICO DA CALCULADORA DE ATUALIZAÇÃO DE VALORES
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.value_calculations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT NOT NULL,
  principal_amount NUMERIC(14, 2) NOT NULL,
  total_due NUMERIC(14, 2) NOT NULL,
  client_net NUMERIC(14, 2) NOT NULL,
  params JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_value_calculations_created_at ON public.value_calculations(created_at DESC);

ALTER TABLE public.value_calculations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Autenticados gerenciam value_calculations" ON public.value_calculations;
CREATE POLICY "Autenticados gerenciam value_calculations"
  ON public.value_calculations FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);
