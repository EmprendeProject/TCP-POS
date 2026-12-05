-- ============================================================================
-- TCP POS - Migration 0004: Channels, Customers, Promotions, Sales, Payments,
--                           KDS Orders, Notifications, Automations, Audits, Integrations
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Sales Channels (Canales de venta y comisiones)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sales_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  commission_pct NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (commission_pct >= 0 AND commission_pct <= 100),
  fixed_fee_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  is_delivery BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (business_id, code)
);

CREATE TABLE IF NOT EXISTS public.product_channel_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES public.sales_channels(id) ON DELETE CASCADE,
  price_usd NUMERIC(18,4) NOT NULL CHECK (price_usd >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (product_id, channel_id)
);

-- ----------------------------------------------------------------------------
-- 2. Customers (CRM y Fidelización)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  loyalty_points INTEGER NOT NULL DEFAULT 0,
  total_orders INTEGER NOT NULL DEFAULT 0,
  total_spent_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  last_order_at TIMESTAMPTZ,
  segment TEXT NOT NULL DEFAULT 'new' CHECK (segment IN ('new', 'regular', 'vip', 'inactive')),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Link optional customer_id on debts
ALTER TABLE public.debts
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- 3. Promotions (Descuentos y cupones)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.promotions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage', 'fixed_usd')),
  discount_value NUMERIC(18,4) NOT NULL CHECK (discount_value > 0),
  min_order_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  max_uses INTEGER,
  current_uses INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Sales, Sale Items & Payments (Snapshots históricos inmutables)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  sale_number TEXT NOT NULL,
  idempotency_key UUID NOT NULL,
  cash_session_id UUID REFERENCES public.cash_sessions(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  seller_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  seller_employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  channel_id UUID REFERENCES public.sales_channels(id) ON DELETE SET NULL,
  promotion_id UUID REFERENCES public.promotions(id) ON DELETE SET NULL,
  order_type TEXT NOT NULL DEFAULT 'dine_in' CHECK (order_type IN (
    'dine_in', 'takeaway', 'own_delivery', 'whatsapp', 'yummy', 'web', 'other'
  )),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'cancelled', 'refunded')),
  document_type TEXT NOT NULL DEFAULT 'internal_receipt' CHECK (document_type IN ('internal_receipt', 'fiscal_pending', 'fiscal_issued')),
  exchange_rate_used NUMERIC(18,6) NOT NULL,
  exchange_rate_source TEXT NOT NULL DEFAULT 'bcv_official',
  subtotal_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  discount_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  channel_commission_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  delivery_fee_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  total_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  total_ves NUMERIC(18,4) NOT NULL DEFAULT 0,
  -- Costo histórico congelado al momento de la venta
  total_cost_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  gross_profit_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  notes TEXT,
  cancelled_by UUID REFERENCES auth.users(id),
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, idempotency_key),
  UNIQUE (business_id, sale_number)
);

CREATE TABLE IF NOT EXISTS public.sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name_snapshot TEXT NOT NULL,
  quantity NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
  unit_price_usd NUMERIC(18,4) NOT NULL,
  unit_cost_usd_snapshot NUMERIC(18,4) NOT NULL DEFAULT 0,
  discount_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  line_total_usd NUMERIC(18,4) NOT NULL,
  addons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  cash_session_id UUID REFERENCES public.cash_sessions(id) ON DELETE SET NULL,
  payment_method_id UUID NOT NULL REFERENCES public.payment_methods(id),
  financial_account_id UUID REFERENCES public.financial_accounts(id),
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'VES')),
  amount_original NUMERIC(18,4) NOT NULL CHECK (amount_original > 0),
  exchange_rate_used NUMERIC(18,6) NOT NULL,
  amount_usd_equivalent NUMERIC(18,4) NOT NULL,
  amount_ves_equivalent NUMERIC(18,4) NOT NULL,
  reference_code TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. Orders / KDS (Kitchen Display System en Tiempo Real)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  sale_id UUID NOT NULL UNIQUE REFERENCES public.sales(id) ON DELETE CASCADE,
  order_number TEXT NOT NULL,
  kds_status TEXT NOT NULL DEFAULT 'received' CHECK (kds_status IN (
    'received', 'preparing', 'ready', 'on_the_way', 'delivered', 'cancelled'
  )),
  channel_name TEXT NOT NULL DEFAULT 'Local',
  order_type TEXT NOT NULL DEFAULT 'dine_in',
  customer_name TEXT,
  delivery_address TEXT,
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'pending', 'refunded')),
  items_summary_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  responsible_name TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  preparing_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  on_the_way_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  prep_time_seconds INTEGER,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 6. Notifications, Automations, Audit Logs & Integrations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.automation_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN (
    'low_stock', 'margin_drop', 'cash_difference', 'delayed_order', 'expense_threshold', 'sales_goal'
  )),
  condition_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  action_type TEXT NOT NULL DEFAULT 'create_notification',
  action_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_triggered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_table TEXT NOT NULL,
  entity_id UUID,
  old_data_json JSONB,
  new_data_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('bcv', 'whatsapp', 'yummy', 'payment_verifier', 'fiscal_ve', 'ai', 'webhook')),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'disconnected' CHECK (status IN ('connected', 'disconnected', 'error')),
  config_public_json JSONB NOT NULL DEFAULT '{}'::jsonb, -- NUNCA guardar claves privadas aquí
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, provider)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_sales_business_date ON public.sales(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_branch_date ON public.sales(branch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON public.sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_payments_sale ON public.payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_orders_business_status ON public.orders(business_id, branch_id, kds_status);
CREATE INDEX IF NOT EXISTS idx_customers_business ON public.customers(business_id);
CREATE INDEX IF NOT EXISTS idx_notifications_business_unread ON public.notifications(business_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_business_date ON public.audit_logs(business_id, created_at DESC);

-- Enable Realtime on KDS orders & notifications
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;
