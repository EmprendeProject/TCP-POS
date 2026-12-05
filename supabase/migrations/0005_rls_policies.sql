-- ============================================================================
-- TCP POS - Migration 0005: Row Level Security (Multi-Tenant Isolation & RBAC)
-- ============================================================================

-- Helper: checks if authenticated user owns or is an active employee of a business
CREATE OR REPLACE FUNCTION public.user_belongs_to_business(p_business_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.businesses b
    WHERE b.id = p_business_id AND b.owner_user_id = auth.uid()
  )
  OR EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.business_id = p_business_id
      AND e.user_id = auth.uid()
      AND e.status = 'active'
  );
$$;

-- Helper: checks if authenticated user has a specific RBAC permission in a business
CREATE OR REPLACE FUNCTION public.user_has_permission(p_business_id UUID, p_perm_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.businesses b
    WHERE b.id = p_business_id AND b.owner_user_id = auth.uid()
  )
  OR EXISTS (
    SELECT 1
    FROM public.employees e
    JOIN public.role_permissions rp ON rp.role_id = e.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE e.business_id = p_business_id
      AND e.user_id = auth.uid()
      AND e.status = 'active'
      AND p.code = p_perm_code
  )
  OR EXISTS (
    SELECT 1
    FROM public.employees e
    WHERE e.business_id = p_business_id
      AND e.user_id = auth.uid()
      AND e.status = 'active'
      AND e.custom_permissions_json ? p_perm_code
  );
$$;

-- Enable RLS on every table
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.units_of_measure ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.combo_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transfer_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_channel_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integrations ENABLE ROW LEVEL SECURITY;

-- Users Profile policies
DROP POLICY IF EXISTS "users_profile_self" ON public.users_profile;
CREATE POLICY "users_profile_self" ON public.users_profile
  FOR ALL USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Businesses policies
DROP POLICY IF EXISTS "businesses_member_read" ON public.businesses;
CREATE POLICY "businesses_member_read" ON public.businesses
  FOR SELECT USING (public.user_belongs_to_business(id));

DROP POLICY IF EXISTS "businesses_owner_insert" ON public.businesses;
CREATE POLICY "businesses_owner_insert" ON public.businesses
  FOR INSERT WITH CHECK (owner_user_id = auth.uid());

DROP POLICY IF EXISTS "businesses_settings_update" ON public.businesses;
CREATE POLICY "businesses_settings_update" ON public.businesses
  FOR UPDATE USING (public.user_has_permission(id, 'settings.manage'));

-- System/global lookup tables
DROP POLICY IF EXISTS "permissions_read" ON public.permissions;
CREATE POLICY "permissions_read" ON public.permissions FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "role_permissions_read" ON public.role_permissions;
CREATE POLICY "role_permissions_read" ON public.role_permissions FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "roles_read" ON public.roles;
CREATE POLICY "roles_read" ON public.roles FOR SELECT TO authenticated
  USING (business_id IS NULL OR public.user_belongs_to_business(business_id));

DROP POLICY IF EXISTS "roles_manage" ON public.roles;
CREATE POLICY "roles_manage" ON public.roles FOR ALL TO authenticated
  USING (business_id IS NOT NULL AND public.user_has_permission(business_id, 'employees.manage'))
  WITH CHECK (business_id IS NOT NULL AND public.user_has_permission(business_id, 'employees.manage'));

DROP POLICY IF EXISTS "units_read" ON public.units_of_measure;
CREATE POLICY "units_read" ON public.units_of_measure FOR SELECT TO authenticated
  USING (business_id IS NULL OR public.user_belongs_to_business(business_id));

DROP POLICY IF EXISTS "units_manage" ON public.units_of_measure;
CREATE POLICY "units_manage" ON public.units_of_measure FOR ALL TO authenticated
  USING (business_id IS NOT NULL AND public.user_belongs_to_business(business_id))
  WITH CHECK (business_id IS NOT NULL AND public.user_belongs_to_business(business_id));

-- Tenant-scoped tables policy generator (strict business_id isolation)
DO $$
DECLARE
  t TEXT;
  tenant_tables TEXT[] := ARRAY[
    'branches', 'warehouses', 'configurations', 'employees', 'employee_shifts',
    'employee_attendance', 'employee_payments', 'categories', 'ingredients',
    'products', 'product_addons', 'combo_items', 'recipes', 'recipe_items',
    'inventories', 'inventory_movements', 'inventory_transfers', 'suppliers',
    'purchases', 'purchase_items', 'exchange_rates', 'financial_accounts',
    'payment_methods', 'cash_registers', 'cash_sessions', 'financial_categories',
    'financial_movements', 'expenses', 'debts', 'budgets', 'sales_channels',
    'product_channel_prices', 'customers', 'promotions', 'sales', 'sale_items',
    'payments', 'orders', 'notifications', 'automation_rules', 'integrations'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS "%I_tenant_isolation" ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY "%I_tenant_isolation" ON public.%I FOR ALL TO authenticated USING (public.user_belongs_to_business(business_id)) WITH CHECK (public.user_belongs_to_business(business_id))',
      t, t
    );
  END LOOP;
END $$;

-- Transfer items inherits tenant isolation via transfer
DROP POLICY IF EXISTS "inventory_transfer_items_tenant" ON public.inventory_transfer_items;
CREATE POLICY "inventory_transfer_items_tenant" ON public.inventory_transfer_items
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.inventory_transfers tr WHERE tr.id = transfer_id AND public.user_belongs_to_business(tr.business_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.inventory_transfers tr WHERE tr.id = transfer_id AND public.user_belongs_to_business(tr.business_id)));

-- Audit logs: append-only (SELECT & INSERT only, NEVER UPDATE or DELETE)
DROP POLICY IF EXISTS "audit_logs_read" ON public.audit_logs;
CREATE POLICY "audit_logs_read" ON public.audit_logs
  FOR SELECT TO authenticated USING (public.user_belongs_to_business(business_id));

DROP POLICY IF EXISTS "audit_logs_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_insert" ON public.audit_logs
  FOR INSERT TO authenticated WITH CHECK (public.user_belongs_to_business(business_id));
