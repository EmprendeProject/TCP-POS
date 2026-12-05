-- ============================================================================
-- TCP POS - Migration 0003: Venezuela Multi-Currency, Cash Registers,
--                           Financial Accounts, Movements, Expenses & Budgets
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Exchange Rates (Historial inmutable USD <-> VES)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exchange_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  base_currency TEXT NOT NULL DEFAULT 'USD',
  quote_currency TEXT NOT NULL DEFAULT 'VES',
  source TEXT NOT NULL DEFAULT 'bcv_official' CHECK (source IN ('bcv_official', 'bcv_auto', 'custom_manual')),
  rate NUMERIC(18,6) NOT NULL CHECK (rate > 0),
  effective_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exchange_rates_business_active
  ON public.exchange_rates(business_id, is_active, effective_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Financial Accounts (Cajas de efectivo y bancos VE/internacionales)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN (
    'cash_usd', 'cash_ves', 'bank_ves', 'pago_movil', 'zelle', 'binance', 'pos_terminal', 'other'
  )),
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'VES')),
  current_balance NUMERIC(18,4) NOT NULL DEFAULT 0,
  bank_name TEXT,
  account_identifier TEXT, -- últimos dígitos / teléfono público (NUNCA credenciales)
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. Payment Methods (Métodos de pago ligados a cuentas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_methods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'VES')),
  default_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  is_cash BOOLEAN NOT NULL DEFAULT FALSE,
  requires_reference BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (business_id, code)
);

-- ----------------------------------------------------------------------------
-- 4. Cash Registers & Cash Sessions (Apertura, arqueo y cierre de caja)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cash_registers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  default_usd_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  default_ves_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cash_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  cash_register_id UUID NOT NULL REFERENCES public.cash_registers(id) ON DELETE CASCADE,
  opened_by_user_id UUID NOT NULL REFERENCES auth.users(id),
  closed_by_user_id UUID REFERENCES auth.users(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opening_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  opening_ves NUMERIC(18,4) NOT NULL DEFAULT 0,
  expected_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  expected_ves NUMERIC(18,4) NOT NULL DEFAULT 0,
  counted_usd NUMERIC(18,4),
  counted_ves NUMERIC(18,4),
  difference_usd NUMERIC(18,4),
  difference_ves NUMERIC(18,4),
  exchange_rate_open NUMERIC(18,6) NOT NULL DEFAULT 1,
  exchange_rate_close NUMERIC(18,6),
  notes TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);

-- ----------------------------------------------------------------------------
-- 5. Financial Categories, Movements, Expenses, Debts & Budgets
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  movement_kind TEXT NOT NULL CHECK (movement_kind IN (
    'operating_income', 'cogs', 'fixed_expense', 'variable_expense',
    'operating_expense', 'capital_contribution', 'owner_draw', 'internal_transfer', 'fx_difference'
  )),
  affects_pnl BOOLEAN NOT NULL DEFAULT TRUE,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (business_id, code)
);

CREATE TABLE IF NOT EXISTS public.financial_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  category_id UUID REFERENCES public.financial_categories(id) ON DELETE SET NULL,
  cash_session_id UUID REFERENCES public.cash_sessions(id) ON DELETE SET NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'income', 'expense', 'transfer_in', 'transfer_out', 'capital_in', 'owner_draw', 'fx_adjustment'
  )),
  affects_pnl BOOLEAN NOT NULL DEFAULT TRUE,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'VES')),
  amount_original NUMERIC(18,4) NOT NULL, -- positivo entrada, negativo salida o signo por movement_type
  exchange_rate_used NUMERIC(18,6) NOT NULL DEFAULT 1,
  amount_usd NUMERIC(18,4) NOT NULL,
  amount_ves NUMERIC(18,4) NOT NULL,
  reference_type TEXT, -- 'sale', 'sale_cancel', 'expense', 'purchase', 'transfer', 'manual'
  reference_id UUID,
  description TEXT NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.financial_categories(id) ON DELETE SET NULL,
  account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  expense_type TEXT NOT NULL DEFAULT 'operating' CHECK (expense_type IN ('fixed', 'variable', 'operating')),
  description TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'VES')),
  amount_original NUMERIC(18,4) NOT NULL CHECK (amount_original > 0),
  exchange_rate_used NUMERIC(18,6) NOT NULL DEFAULT 1,
  amount_usd NUMERIC(18,4) NOT NULL CHECK (amount_usd >= 0),
  amount_ves NUMERIC(18,4) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'pending')),
  due_date DATE,
  receipt_url TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  incurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.debts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('receivable', 'payable')),
  counterparty_name TEXT NOT NULL,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  reference_type TEXT,
  reference_id UUID,
  total_usd NUMERIC(18,4) NOT NULL CHECK (total_usd > 0),
  paid_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  balance_usd NUMERIC(18,4) GENERATED ALWAYS AS (total_usd - paid_usd) STORED,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partial', 'paid', 'overdue')),
  notes TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.financial_categories(id) ON DELETE CASCADE,
  month_year TEXT NOT NULL, -- 'YYYY-MM'
  planned_usd NUMERIC(18,4) NOT NULL CHECK (planned_usd >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE NULLS NOT DISTINCT (business_id, branch_id, category_id, month_year)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_fin_accounts_business ON public.financial_accounts(business_id);
CREATE INDEX IF NOT EXISTS idx_cash_sessions_business_status ON public.cash_sessions(business_id, branch_id, status);
CREATE INDEX IF NOT EXISTS idx_fin_movements_business_date ON public.financial_movements(business_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_business_date ON public.expenses(business_id, incurred_at DESC);
