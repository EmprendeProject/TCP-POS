-- ============================================================================
-- TCP POS - Migration 0006: Atomic Operational RPCs & Cost Engine
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Bootstrap New Business (Onboarding real multi-tenant)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bootstrap_business(
  p_business_name TEXT,
  p_branch_name TEXT DEFAULT 'Sucursal Principal',
  p_tax_id TEXT DEFAULT NULL,
  p_initial_bcv_rate NUMERIC DEFAULT 50.00,
  p_primary_color TEXT DEFAULT '#EA580C',
  p_owner_full_name TEXT DEFAULT 'Administrador'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_business_id UUID;
  v_branch_id UUID;
  v_warehouse_id UUID;
  v_superadmin_role_id UUID;
  v_cash_usd_acc UUID;
  v_cash_ves_acc UUID;
  v_pago_movil_acc UUID;
  v_banesco_acc UUID;
  v_mercantil_acc UUID;
  v_bdv_acc UUID;
  v_zelle_acc UUID;
  v_binance_acc UUID;
  v_register_id UUID;
  v_slug TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Usuario no autenticado';
  END IF;

  v_slug := lower(regexp_replace(p_business_name, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::text, 1, 6);

  INSERT INTO public.businesses (owner_user_id, name, slug, tax_id, branding_json)
  VALUES (
    v_user_id,
    trim(p_business_name),
    v_slug,
    p_tax_id,
    jsonb_build_object('primaryColor', COALESCE(p_primary_color, '#EA580C'))
  )
  RETURNING id INTO v_business_id;

  INSERT INTO public.branches (business_id, name, code, is_main)
  VALUES (v_business_id, trim(COALESCE(p_branch_name, 'Sucursal Principal')), 'SUC-01', TRUE)
  RETURNING id INTO v_branch_id;

  INSERT INTO public.warehouses (business_id, branch_id, name, is_default)
  VALUES (v_business_id, v_branch_id, 'Almacén Principal', TRUE)
  RETURNING id INTO v_warehouse_id;

  -- Profile upsert
  INSERT INTO public.users_profile (id, full_name, default_business_id, default_branch_id)
  VALUES (v_user_id, COALESCE(NULLIF(trim(p_owner_full_name), ''), 'Administrador'), v_business_id, v_branch_id)
  ON CONFLICT (id) DO UPDATE
    SET default_business_id = EXCLUDED.default_business_id,
        default_branch_id = EXCLUDED.default_branch_id,
        full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.users_profile.full_name),
        updated_at = NOW();

  -- Link owner as superadmin employee
  SELECT id INTO v_superadmin_role_id FROM public.roles WHERE code = 'superadmin' AND is_system = TRUE LIMIT 1;
  INSERT INTO public.employees (business_id, branch_id, user_id, role_id, full_name, position)
  VALUES (v_business_id, v_branch_id, v_user_id, v_superadmin_role_id, COALESCE(NULLIF(trim(p_owner_full_name), ''), 'Administrador'), 'Propietario');

  -- Initial BCV Exchange Rate
  INSERT INTO public.exchange_rates (business_id, source, rate, is_active, notes, created_by)
  VALUES (v_business_id, 'bcv_official', GREATEST(COALESCE(p_initial_bcv_rate, 50.00), 0.01), TRUE, 'Tasa inicial al crear el negocio', v_user_id);

  -- Default Venezuelan & International Financial Accounts
  INSERT INTO public.financial_accounts (business_id, branch_id, name, account_type, currency)
  VALUES (v_business_id, v_branch_id, 'Efectivo USD', 'cash_usd', 'USD') RETURNING id INTO v_cash_usd_acc;
  INSERT INTO public.financial_accounts (business_id, branch_id, name, account_type, currency)
  VALUES (v_business_id, v_branch_id, 'Efectivo Bolívares', 'cash_ves', 'VES') RETURNING id INTO v_cash_ves_acc;
  INSERT INTO public.financial_accounts (business_id, branch_id, name, account_type, currency, bank_name)
  VALUES (v_business_id, v_branch_id, 'Pago Móvil', 'pago_movil', 'VES', 'Pago Móvil VE') RETURNING id INTO v_pago_movil_acc;
  INSERT INTO public.financial_accounts (business_id, branch_id, name, account_type, currency, bank_name)
  VALUES (v_business_id, v_branch_id, 'Banesco', 'bank_ves', 'VES', 'Banesco') RETURNING id INTO v_banesco_acc;
  INSERT INTO public.financial_accounts (business_id, branch_id, name, account_type, currency, bank_name)
  VALUES (v_business_id, v_branch_id, 'Mercantil', 'bank_ves', 'VES', 'Mercantil') RETURNING id INTO v_mercantil_acc;
  INSERT INTO public.financial_accounts (business_id, branch_id, name, account_type, currency, bank_name)
  VALUES (v_business_id, v_branch_id, 'Banco de Venezuela', 'bank_ves', 'VES', 'BDV') RETURNING id INTO v_bdv_acc;
  INSERT INTO public.financial_accounts (business_id, branch_id, name, account_type, currency, bank_name)
  VALUES (v_business_id, v_branch_id, 'Zelle', 'zelle', 'USD', 'Zelle') RETURNING id INTO v_zelle_acc;
  INSERT INTO public.financial_accounts (business_id, branch_id, name, account_type, currency, bank_name)
  VALUES (v_business_id, v_branch_id, 'Binance Pay', 'binance', 'USD', 'Binance') RETURNING id INTO v_binance_acc;

  -- Default Payment Methods
  INSERT INTO public.payment_methods (business_id, code, name, currency, default_account_id, is_cash, requires_reference, sort_order) VALUES
    (v_business_id, 'cash_usd', 'Efectivo $', 'USD', v_cash_usd_acc, TRUE, FALSE, 1),
    (v_business_id, 'cash_ves', 'Efectivo Bs', 'VES', v_cash_ves_acc, TRUE, FALSE, 2),
    (v_business_id, 'pago_movil', 'Pago Móvil', 'VES', v_pago_movil_acc, FALSE, TRUE, 3),
    (v_business_id, 'pos_card_ves', 'Punto de Venta Bs', 'VES', v_banesco_acc, FALSE, TRUE, 4),
    (v_business_id, 'zelle', 'Zelle', 'USD', v_zelle_acc, FALSE, TRUE, 5),
    (v_business_id, 'binance', 'Binance USDT', 'USD', v_binance_acc, FALSE, TRUE, 6),
    (v_business_id, 'transfer_ves', 'Transferencia Bs', 'VES', v_bdv_acc, FALSE, TRUE, 7);

  -- Default Cash Register
  INSERT INTO public.cash_registers (business_id, branch_id, name, default_usd_account_id, default_ves_account_id)
  VALUES (v_business_id, v_branch_id, 'Caja Principal', v_cash_usd_acc, v_cash_ves_acc)
  RETURNING id INTO v_register_id;

  -- Default Sales Channels
  INSERT INTO public.sales_channels (business_id, code, name, commission_pct, is_delivery) VALUES
    (v_business_id, 'dine_in', 'Consumo en local', 0, FALSE),
    (v_business_id, 'takeaway', 'Para llevar', 0, FALSE),
    (v_business_id, 'own_delivery', 'Delivery propio', 0, TRUE),
    (v_business_id, 'whatsapp', 'WhatsApp', 0, TRUE),
    (v_business_id, 'yummy', 'Yummy', 20, TRUE),
    (v_business_id, 'other', 'Otros canales', 0, FALSE);

  -- Default Financial Categories (strict P&L vs Non-P&L separation)
  INSERT INTO public.financial_categories (business_id, code, name, movement_kind, affects_pnl, is_system) VALUES
    (v_business_id, 'pos_sales', 'Ventas POS', 'operating_income', TRUE, TRUE),
    (v_business_id, 'other_income', 'Otros ingresos operativos', 'operating_income', TRUE, TRUE),
    (v_business_id, 'inventory_purchases', 'Compras de insumos y mercancía', 'cogs', TRUE, TRUE),
    (v_business_id, 'rent_utilities', 'Alquiler y servicios (Fijo)', 'fixed_expense', TRUE, TRUE),
    (v_business_id, 'payroll', 'Nómina y personal', 'fixed_expense', TRUE, TRUE),
    (v_business_id, 'delivery_marketing', 'Delivery y marketing (Variable)', 'variable_expense', TRUE, TRUE),
    (v_business_id, 'operating_misc', 'Gastos operativos generales', 'operating_expense', TRUE, TRUE),
    (v_business_id, 'internal_transfer', 'Transferencia entre cuentas', 'internal_transfer', FALSE, TRUE),
    (v_business_id, 'capital_in', 'Aporte de capital', 'capital_contribution', FALSE, TRUE),
    (v_business_id, 'owner_draw', 'Retiro de socios', 'owner_draw', FALSE, TRUE),
    (v_business_id, 'fx_diff', 'Diferencia cambiaria', 'fx_difference', TRUE, TRUE);

  -- Default Configurations (including Venezuela non-fiscal disclaimer)
  INSERT INTO public.configurations (business_id, branch_id, key, value_json, updated_by) VALUES
    (v_business_id, NULL, 'receipt', jsonb_build_object(
      'headerText', trim(p_business_name),
      'footerText', '¡Gracias por tu compra!',
      'fiscalDisclaimer', 'COMPROBANTE DE CONTROL INTERNO — NO VÁLIDO COMO FACTURA FISCAL'
    ), v_user_id),
    (v_business_id, NULL, 'automation_defaults', jsonb_build_object(
      'lowStockAlert', true,
      'cashDiffToleranceUsd', 1.00
    ), v_user_id);

  INSERT INTO public.audit_logs (business_id, branch_id, actor_user_id, action, entity_table, entity_id, new_data_json)
  VALUES (v_business_id, v_branch_id, v_user_id, 'bootstrap_business', 'businesses', v_business_id, jsonb_build_object('name', p_business_name));

  RETURN jsonb_build_object(
    'business_id', v_business_id,
    'branch_id', v_branch_id,
    'warehouse_id', v_warehouse_id,
    'cash_register_id', v_register_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Recalculate Recipe & Product Costs (preserva ventas históricas)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recalculate_recipe_and_product_costs(p_business_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.user_belongs_to_business(p_business_id) THEN
    RAISE EXCEPTION 'Acceso denegado';
  END IF;

  -- 1. Sincronizar costo actual de cada ingrediente en recipe_items
  UPDATE public.recipe_items ri
  SET snapshot_unit_cost_usd = i.current_unit_cost_usd,
      is_packaging = CASE WHEN i.is_packaging THEN TRUE ELSE ri.is_packaging END
  FROM public.ingredients i
  WHERE ri.ingredient_id = i.id
    AND ri.business_id = p_business_id;

  -- 2. Recalcular total_cost_usd y unit_cost_usd de cada receta
  UPDATE public.recipes r
  SET
    total_cost_usd = ROUND(
      COALESCE((
        SELECT SUM(ri.quantity * (1 + (COALESCE(ri.waste_pct, 0) / 100.0)) * i.current_unit_cost_usd)
        FROM public.recipe_items ri
        JOIN public.ingredients i ON i.id = ri.ingredient_id
        WHERE ri.recipe_id = r.id
      ), 0) * (1 + (COALESCE(r.waste_pct, 0) / 100.0))
      + COALESCE(r.packaging_cost_usd, 0)
      + COALESCE(r.other_direct_costs_usd, 0),
      4
    ),
    unit_cost_usd = ROUND(
      (
        COALESCE((
          SELECT SUM(ri.quantity * (1 + (COALESCE(ri.waste_pct, 0) / 100.0)) * i.current_unit_cost_usd)
          FROM public.recipe_items ri
          JOIN public.ingredients i ON i.id = ri.ingredient_id
          WHERE ri.recipe_id = r.id
        ), 0) * (1 + (COALESCE(r.waste_pct, 0) / 100.0))
        + COALESCE(r.packaging_cost_usd, 0)
        + COALESCE(r.other_direct_costs_usd, 0)
      ) / GREATEST(r.yield_qty, 0.0001),
      4
    ),
    updated_at = NOW()
  WHERE r.business_id = p_business_id;

  -- 3. Actualizar products.calculated_cost_usd para productos simples/adicionales con receta
  UPDATE public.products p
  SET calculated_cost_usd = r.unit_cost_usd,
      updated_at = NOW()
  FROM public.recipes r
  WHERE r.product_id = p.id
    AND p.business_id = p_business_id
    AND p.product_type <> 'combo';

  -- Productos sin receta y que no son combo usan manual_cost_usd
  UPDATE public.products p
  SET calculated_cost_usd = p.manual_cost_usd,
      updated_at = NOW()
  WHERE p.business_id = p_business_id
    AND p.product_type <> 'combo'
    AND p.has_recipe = FALSE;

  -- 4. Recalcular costo de COMBOS sin doble conteo de empaque
  UPDATE public.products c
  SET calculated_cost_usd = ROUND(
    COALESCE((
      SELECT SUM(
        CASE
          WHEN ci.item_type = 'ingredient' THEN
            ci.quantity * COALESCE((SELECT i.current_unit_cost_usd FROM public.ingredients i WHERE i.id = ci.ingredient_id), 0)
          WHEN ci.item_type = 'product' THEN
            ci.quantity * (
              CASE
                WHEN ci.exclude_component_packaging = TRUE AND EXISTS (
                  SELECT 1 FROM public.recipes cr WHERE cr.product_id = ci.component_product_id
                ) THEN
                  COALESCE((
                    SELECT (
                      COALESCE((
                        SELECT SUM(ri.quantity * (1 + (COALESCE(ri.waste_pct, 0) / 100.0)) * i.current_unit_cost_usd)
                        FROM public.recipe_items ri
                        JOIN public.ingredients i ON i.id = ri.ingredient_id
                        WHERE ri.recipe_id = cr.id AND ri.is_packaging = FALSE
                      ), 0) * (1 + (COALESCE(cr.waste_pct, 0) / 100.0))
                      + COALESCE(cr.other_direct_costs_usd, 0)
                    ) / GREATEST(cr.yield_qty, 0.0001)
                    FROM public.recipes cr WHERE cr.product_id = ci.component_product_id
                  ), 0)
                ELSE
                  COALESCE((SELECT cp.calculated_cost_usd FROM public.products cp WHERE cp.id = ci.component_product_id), 0)
              END
            )
          ELSE 0
        END
      )
      FROM public.combo_items ci
      WHERE ci.combo_product_id = c.id
    ), 0)
    + COALESCE((SELECT r.unit_cost_usd FROM public.recipes r WHERE r.product_id = c.id), 0),
    4
  ),
  updated_at = NOW()
  WHERE c.business_id = p_business_id
    AND c.product_type = 'combo';
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Atomic POS Sale Processing (with Anti-Double-Deduction Stock Explosion)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_pos_sale(
  p_business_id UUID,
  p_branch_id UUID,
  p_warehouse_id UUID,
  p_cash_session_id UUID,
  p_channel_id UUID,
  p_customer_id UUID,
  p_order_type TEXT,
  p_idempotency_key UUID,
  p_discount_usd NUMERIC DEFAULT 0,
  p_delivery_fee_usd NUMERIC DEFAULT 0,
  p_notes TEXT DEFAULT NULL,
  p_status TEXT DEFAULT 'completed',
  p_items JSONB DEFAULT '[]'::jsonb,
  p_payments JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_existing_sale RECORD;
  v_rate NUMERIC(18,6);
  v_rate_source TEXT;
  v_channel RECORD;
  v_customer_name TEXT := NULL;
  v_customer_address TEXT := NULL;
  v_employee RECORD;
  v_sale_id UUID;
  v_order_id UUID;
  v_sale_seq INTEGER;
  v_sale_number TEXT;
  v_order_number TEXT;
  v_subtotal_usd NUMERIC(18,4) := 0;
  v_total_cost_usd NUMERIC(18,4) := 0;
  v_channel_commission_usd NUMERIC(18,4) := 0;
  v_total_usd NUMERIC(18,4) := 0;
  v_total_ves NUMERIC(18,4) := 0;
  v_gross_profit_usd NUMERIC(18,4) := 0;
  v_payments_sum_usd NUMERIC(18,4) := 0;
  v_sales_category_id UUID;
  v_item JSONB;
  v_addon JSONB;
  v_pay JSONB;
  v_prod RECORD;
  v_addon_prod RECORD;
  v_pm RECORD;
  v_item_unit_price NUMERIC(18,4);
  v_item_unit_cost NUMERIC(18,4);
  v_item_addons_price NUMERIC(18,4);
  v_item_addons_cost NUMERIC(18,4);
  v_item_qty NUMERIC(14,4);
  v_line_total NUMERIC(18,4);
  v_items_summary JSONB := '[]'::jsonb;
  v_pay_usd NUMERIC(18,4);
  v_pay_ves NUMERIC(18,4);
  v_ded RECORD;
  v_new_balance NUMERIC(14,4);
  v_min_stock NUMERIC(14,4);
  v_item_name TEXT;
  v_is_demo BOOLEAN := FALSE;
BEGIN
  IF v_user_id IS NULL OR NOT public.user_belongs_to_business(p_business_id) THEN
    RAISE EXCEPTION 'Acceso denegado al negocio';
  END IF;

  -- Idempotency guard
  SELECT id, sale_number, total_usd, total_ves, exchange_rate_used
  INTO v_existing_sale
  FROM public.sales
  WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'sale_id', v_existing_sale.id,
      'sale_number', v_existing_sale.sale_number,
      'total_usd', v_existing_sale.total_usd,
      'total_ves', v_existing_sale.total_ves,
      'exchange_rate_used', v_existing_sale.exchange_rate_used,
      'idempotent_replay', TRUE
    );
  END IF;

  IF jsonb_array_length(COALESCE(p_items, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'El carrito no puede estar vacío';
  END IF;

  SELECT is_demo INTO v_is_demo FROM public.businesses WHERE id = p_business_id;

  -- Active exchange rate
  SELECT rate, source INTO v_rate, v_rate_source
  FROM public.exchange_rates
  WHERE business_id = p_business_id AND is_active = TRUE
  ORDER BY effective_at DESC
  LIMIT 1;

  IF v_rate IS NULL THEN
    RAISE EXCEPTION 'No hay una tasa de cambio activa configurada';
  END IF;

  -- Validate open cash session for completed sales
  IF p_status = 'completed' AND p_cash_session_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.cash_sessions
      WHERE id = p_cash_session_id AND business_id = p_business_id AND status = 'open'
    ) THEN
      RAISE EXCEPTION 'La sesión de caja seleccionada no está abierta';
    END IF;
  END IF;

  -- Resolve channel, customer, employee
  SELECT * INTO v_channel FROM public.sales_channels WHERE id = p_channel_id AND business_id = p_business_id;
  IF p_customer_id IS NOT NULL THEN
    SELECT full_name, address INTO v_customer_name, v_customer_address
    FROM public.customers WHERE id = p_customer_id AND business_id = p_business_id;
  END IF;
  SELECT * INTO v_employee FROM public.employees WHERE business_id = p_business_id AND user_id = v_user_id LIMIT 1;
  SELECT id INTO v_sales_category_id FROM public.financial_categories WHERE business_id = p_business_id AND code = 'pos_sales' LIMIT 1;

  -- Temp table for consolidated stock deductions (prevents double deduction!)
  CREATE TEMP TABLE IF NOT EXISTS _tmp_stock_deductions (
    item_type TEXT NOT NULL,
    ingredient_id UUID,
    product_id UUID,
    qty NUMERIC(14,4) NOT NULL,
    unit_cost_usd NUMERIC(18,6) NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE _tmp_stock_deductions;

  -- Generate sequential sale & order numbers
  SELECT COUNT(*) + 1 INTO v_sale_seq FROM public.sales WHERE business_id = p_business_id;
  v_sale_number := 'V-' || to_char(NOW(), 'YYMMDD') || '-' || lpad(v_sale_seq::text, 4, '0');
  v_order_number := '#' || lpad(v_sale_seq::text, 3, '0');

  -- First pass: compute subtotal, frozen cost snapshot, and KDS summary
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO v_prod FROM public.products
    WHERE id = (v_item->>'product_id')::uuid AND business_id = p_business_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Producto no encontrado: %', v_item->>'product_id';
    END IF;

    v_item_qty := GREATEST(COALESCE((v_item->>'quantity')::numeric, 1), 0.0001);
    -- Check channel-specific price override
    SELECT pcp.price_usd INTO v_item_unit_price
    FROM public.product_channel_prices pcp
    WHERE pcp.product_id = v_prod.id AND pcp.channel_id = p_channel_id AND pcp.is_active = TRUE;
    v_item_unit_price := COALESCE((v_item->>'unit_price_usd')::numeric, v_item_unit_price, v_prod.sale_price_usd);
    v_item_unit_cost := COALESCE(v_prod.calculated_cost_usd, v_prod.manual_cost_usd, 0);

    v_item_addons_price := 0;
    v_item_addons_cost := 0;
    FOR v_addon IN SELECT * FROM jsonb_array_elements(COALESCE(v_item->'addons', '[]'::jsonb)) LOOP
      SELECT * INTO v_addon_prod FROM public.products
      WHERE id = (v_addon->>'addon_id')::uuid AND business_id = p_business_id;
      IF FOUND THEN
        v_item_addons_price := v_item_addons_price + COALESCE((v_addon->>'price_usd')::numeric, v_addon_prod.sale_price_usd) * COALESCE((v_addon->>'quantity')::numeric, 1);
        v_item_addons_cost := v_item_addons_cost + COALESCE(v_addon_prod.calculated_cost_usd, v_addon_prod.manual_cost_usd, 0) * COALESCE((v_addon->>'quantity')::numeric, 1);
      END IF;
    END LOOP;

    v_line_total := ROUND((v_item_unit_price + v_item_addons_price) * v_item_qty, 4);
    v_subtotal_usd := v_subtotal_usd + v_line_total;
    v_total_cost_usd := v_total_cost_usd + ROUND((v_item_unit_cost + v_item_addons_cost) * v_item_qty, 4);

    v_items_summary := v_items_summary || jsonb_build_object(
      'name', v_prod.name,
      'quantity', v_item_qty,
      'notes', COALESCE(v_item->>'notes', ''),
      'addons', COALESCE(v_item->'addons', '[]'::jsonb)
    );
  END LOOP;

  -- Channel commission & totals
  IF v_channel.id IS NOT NULL THEN
    v_channel_commission_usd := ROUND(
      GREATEST(v_subtotal_usd - COALESCE(p_discount_usd, 0), 0) * (COALESCE(v_channel.commission_pct, 0) / 100.0)
      + COALESCE(v_channel.fixed_fee_usd, 0),
      4
    );
  END IF;

  v_total_usd := ROUND(GREATEST(v_subtotal_usd - COALESCE(p_discount_usd, 0), 0) + COALESCE(p_delivery_fee_usd, 0), 4);
  v_total_ves := ROUND(v_total_usd * v_rate, 4);
  v_gross_profit_usd := ROUND(GREATEST(v_subtotal_usd - COALESCE(p_discount_usd, 0), 0) - v_total_cost_usd - v_channel_commission_usd, 4);

  -- Insert sale header
  INSERT INTO public.sales (
    business_id, branch_id, sale_number, idempotency_key, cash_session_id,
    customer_id, seller_user_id, seller_employee_id, channel_id, order_type,
    status, document_type, exchange_rate_used, exchange_rate_source,
    subtotal_usd, discount_usd, channel_commission_usd, delivery_fee_usd,
    total_usd, total_ves, total_cost_usd, gross_profit_usd, notes, is_demo
  ) VALUES (
    p_business_id, p_branch_id, v_sale_number, p_idempotency_key, p_cash_session_id,
    p_customer_id, v_user_id, v_employee.id, p_channel_id, COALESCE(p_order_type, 'dine_in'),
    p_status, 'internal_receipt', v_rate, v_rate_source,
    v_subtotal_usd, COALESCE(p_discount_usd, 0), v_channel_commission_usd, COALESCE(p_delivery_fee_usd, 0),
    v_total_usd, v_total_ves, v_total_cost_usd, v_gross_profit_usd, p_notes, v_is_demo
  ) RETURNING id INTO v_sale_id;

  -- Second pass: insert sale_items AND explode stock requirements without double deduction
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO v_prod FROM public.products WHERE id = (v_item->>'product_id')::uuid AND business_id = p_business_id;
    v_item_qty := GREATEST(COALESCE((v_item->>'quantity')::numeric, 1), 0.0001);

    SELECT pcp.price_usd INTO v_item_unit_price
    FROM public.product_channel_prices pcp
    WHERE pcp.product_id = v_prod.id AND pcp.channel_id = p_channel_id AND pcp.is_active = TRUE;
    v_item_unit_price := COALESCE((v_item->>'unit_price_usd')::numeric, v_item_unit_price, v_prod.sale_price_usd);
    v_item_unit_cost := COALESCE(v_prod.calculated_cost_usd, v_prod.manual_cost_usd, 0);

    v_item_addons_price := 0;
    v_item_addons_cost := 0;
    FOR v_addon IN SELECT * FROM jsonb_array_elements(COALESCE(v_item->'addons', '[]'::jsonb)) LOOP
      SELECT * INTO v_addon_prod FROM public.products WHERE id = (v_addon->>'addon_id')::uuid AND business_id = p_business_id;
      IF FOUND THEN
        v_item_addons_price := v_item_addons_price + COALESCE((v_addon->>'price_usd')::numeric, v_addon_prod.sale_price_usd) * COALESCE((v_addon->>'quantity')::numeric, 1);
        v_item_addons_cost := v_item_addons_cost + COALESCE(v_addon_prod.calculated_cost_usd, v_addon_prod.manual_cost_usd, 0) * COALESCE((v_addon->>'quantity')::numeric, 1);

        -- Explode addon stock
        IF v_addon_prod.has_recipe THEN
          INSERT INTO _tmp_stock_deductions (item_type, ingredient_id, qty, unit_cost_usd)
          SELECT 'ingredient', ri.ingredient_id,
                 (ri.quantity * (1 + COALESCE(ri.waste_pct, 0)/100.0) / GREATEST(r.yield_qty, 0.0001)) * v_item_qty * COALESCE((v_addon->>'quantity')::numeric, 1),
                 i.current_unit_cost_usd
          FROM public.recipes r
          JOIN public.recipe_items ri ON ri.recipe_id = r.id
          JOIN public.ingredients i ON i.id = ri.ingredient_id
          WHERE r.product_id = v_addon_prod.id;
        ELSIF v_addon_prod.track_inventory THEN
          INSERT INTO _tmp_stock_deductions (item_type, product_id, qty, unit_cost_usd)
          VALUES ('product', v_addon_prod.id, v_item_qty * COALESCE((v_addon->>'quantity')::numeric, 1), COALESCE(v_addon_prod.calculated_cost_usd, 0));
        END IF;
      END IF;
    END LOOP;

    v_line_total := ROUND((v_item_unit_price + v_item_addons_price) * v_item_qty, 4);

    INSERT INTO public.sale_items (
      business_id, sale_id, product_id, product_name_snapshot, quantity,
      unit_price_usd, unit_cost_usd_snapshot, line_total_usd, addons_json, notes
    ) VALUES (
      p_business_id, v_sale_id, v_prod.id, v_prod.name, v_item_qty,
      v_item_unit_price + v_item_addons_price, v_item_unit_cost + v_item_addons_cost,
      v_line_total, COALESCE(v_item->'addons', '[]'::jsonb), v_item->>'notes'
    );

    -- Explode stock ONLY if sale is completed (or pending kitchen prep)
    IF v_prod.product_type = 'combo' THEN
      -- 1) Combo's own recipe/packaging items (if defined)
      INSERT INTO _tmp_stock_deductions (item_type, ingredient_id, qty, unit_cost_usd)
      SELECT 'ingredient', ri.ingredient_id,
             (ri.quantity * (1 + COALESCE(ri.waste_pct, 0)/100.0) / GREATEST(r.yield_qty, 0.0001)) * v_item_qty,
             i.current_unit_cost_usd
      FROM public.recipes r
      JOIN public.recipe_items ri ON ri.recipe_id = r.id
      JOIN public.ingredients i ON i.id = ri.ingredient_id
      WHERE r.product_id = v_prod.id;

      -- 2) Combo direct ingredients
      INSERT INTO _tmp_stock_deductions (item_type, ingredient_id, qty, unit_cost_usd)
      SELECT 'ingredient', ci.ingredient_id, ci.quantity * v_item_qty, i.current_unit_cost_usd
      FROM public.combo_items ci
      JOIN public.ingredients i ON i.id = ci.ingredient_id
      WHERE ci.combo_product_id = v_prod.id AND ci.item_type = 'ingredient';

      -- 3) Combo component products WITH recipes -> explode ingredients, NEVER deduct finished product SKU,
      --    and exclude component packaging if exclude_component_packaging = TRUE
      INSERT INTO _tmp_stock_deductions (item_type, ingredient_id, qty, unit_cost_usd)
      SELECT 'ingredient', ri.ingredient_id,
             (ri.quantity * (1 + COALESCE(ri.waste_pct, 0)/100.0) / GREATEST(r.yield_qty, 0.0001)) * ci.quantity * v_item_qty,
             i.current_unit_cost_usd
      FROM public.combo_items ci
      JOIN public.products cp ON cp.id = ci.component_product_id
      JOIN public.recipes r ON r.product_id = cp.id
      JOIN public.recipe_items ri ON ri.recipe_id = r.id
      JOIN public.ingredients i ON i.id = ri.ingredient_id
      WHERE ci.combo_product_id = v_prod.id
        AND ci.item_type = 'product'
        AND cp.has_recipe = TRUE
        AND NOT (ci.exclude_component_packaging = TRUE AND ri.is_packaging = TRUE);

      -- 4) Combo component products WITHOUT recipes that track finished stock (e.g. canned soda)
      INSERT INTO _tmp_stock_deductions (item_type, product_id, qty, unit_cost_usd)
      SELECT 'product', cp.id, ci.quantity * v_item_qty, COALESCE(cp.calculated_cost_usd, cp.manual_cost_usd, 0)
      FROM public.combo_items ci
      JOIN public.products cp ON cp.id = ci.component_product_id
      WHERE ci.combo_product_id = v_prod.id
        AND ci.item_type = 'product'
        AND cp.has_recipe = FALSE
        AND cp.track_inventory = TRUE;

    ELSIF v_prod.has_recipe = TRUE THEN
      -- Simple/variant product with recipe: deduct ONLY recipe ingredients
      INSERT INTO _tmp_stock_deductions (item_type, ingredient_id, qty, unit_cost_usd)
      SELECT 'ingredient', ri.ingredient_id,
             (ri.quantity * (1 + COALESCE(ri.waste_pct, 0)/100.0) / GREATEST(r.yield_qty, 0.0001)) * v_item_qty,
             i.current_unit_cost_usd
      FROM public.recipes r
      JOIN public.recipe_items ri ON ri.recipe_id = r.id
      JOIN public.ingredients i ON i.id = ri.ingredient_id
      WHERE r.product_id = v_prod.id;

    ELSIF v_prod.track_inventory = TRUE THEN
      -- Finished product without recipe
      INSERT INTO _tmp_stock_deductions (item_type, product_id, qty, unit_cost_usd)
      VALUES ('product', v_prod.id, v_item_qty, COALESCE(v_prod.calculated_cost_usd, v_prod.manual_cost_usd, 0));
    END IF;
  END LOOP;

  -- Consolidate deductions per ingredient/product and write to inventories + kardex
  FOR v_ded IN
    SELECT item_type, ingredient_id, product_id, SUM(qty) AS total_qty, MAX(unit_cost_usd) AS unit_cost
    FROM _tmp_stock_deductions
    GROUP BY item_type, ingredient_id, product_id
  LOOP
    IF v_ded.item_type = 'ingredient' THEN
      SELECT name, min_stock INTO v_item_name, v_min_stock FROM public.ingredients WHERE id = v_ded.ingredient_id;
      INSERT INTO public.inventories (business_id, branch_id, warehouse_id, item_type, ingredient_id, quantity_on_hand, min_stock, avg_unit_cost_usd)
      VALUES (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ded.ingredient_id, -v_ded.total_qty, COALESCE(v_min_stock, 0), v_ded.unit_cost)
      ON CONFLICT (warehouse_id, ingredient_id) WHERE ingredient_id IS NOT NULL
      DO UPDATE SET quantity_on_hand = public.inventories.quantity_on_hand - v_ded.total_qty, updated_at = NOW()
      RETURNING quantity_on_hand, min_stock INTO v_new_balance, v_min_stock;

      INSERT INTO public.inventory_movements (
        business_id, branch_id, warehouse_id, item_type, ingredient_id, movement_type,
        quantity_delta, unit_cost_usd, balance_after, reference_type, reference_id, notes, is_demo, created_by
      ) VALUES (
        p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ded.ingredient_id, 'sale_deduction',
        -v_ded.total_qty, v_ded.unit_cost, v_new_balance, 'sale', v_sale_id, 'Venta ' || v_sale_number, v_is_demo, v_user_id
      );
    ELSE
      SELECT name, min_stock INTO v_item_name, v_min_stock FROM public.products WHERE id = v_ded.product_id;
      INSERT INTO public.inventories (business_id, branch_id, warehouse_id, item_type, product_id, quantity_on_hand, min_stock, avg_unit_cost_usd)
      VALUES (p_business_id, p_branch_id, p_warehouse_id, 'product', v_ded.product_id, -v_ded.total_qty, COALESCE(v_min_stock, 0), v_ded.unit_cost)
      ON CONFLICT (warehouse_id, product_id) WHERE product_id IS NOT NULL
      DO UPDATE SET quantity_on_hand = public.inventories.quantity_on_hand - v_ded.total_qty, updated_at = NOW()
      RETURNING quantity_on_hand, min_stock INTO v_new_balance, v_min_stock;

      INSERT INTO public.inventory_movements (
        business_id, branch_id, warehouse_id, item_type, product_id, movement_type,
        quantity_delta, unit_cost_usd, balance_after, reference_type, reference_id, notes, is_demo, created_by
      ) VALUES (
        p_business_id, p_branch_id, p_warehouse_id, 'product', v_ded.product_id, 'sale_deduction',
        -v_ded.total_qty, v_ded.unit_cost, v_new_balance, 'sale', v_sale_id, 'Venta ' || v_sale_number, v_is_demo, v_user_id
      );
    END IF;

    -- Auto low-stock alert
    IF v_min_stock > 0 AND v_new_balance <= v_min_stock THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications
        WHERE business_id = p_business_id AND type = 'low_stock' AND is_read = FALSE
          AND payload_json->>'item_id' = COALESCE(v_ded.ingredient_id, v_ded.product_id)::text
      ) THEN
        INSERT INTO public.notifications (business_id, branch_id, severity, type, title, message, payload_json)
        VALUES (
          p_business_id, p_branch_id,
          CASE WHEN v_new_balance <= 0 THEN 'critical' ELSE 'warning' END,
          'low_stock',
          'Stock bajo: ' || COALESCE(v_item_name, 'Insumo'),
          format('%s quedó en %s (mínimo: %s). Considera reponer inventario.', COALESCE(v_item_name, 'Insumo'), round(v_new_balance, 2), round(v_min_stock, 2)),
          jsonb_build_object('item_id', COALESCE(v_ded.ingredient_id, v_ded.product_id), 'item_type', v_ded.item_type, 'balance', v_new_balance)
        );
      END IF;
    END IF;
  END LOOP;

  -- Process payments if completed
  IF p_status = 'completed' THEN
    IF jsonb_array_length(COALESCE(p_payments, '[]'::jsonb)) = 0 THEN
      RAISE EXCEPTION 'Debe registrar al menos un método de pago';
    END IF;

    FOR v_pay IN SELECT * FROM jsonb_array_elements(p_payments) LOOP
      SELECT * INTO v_pm FROM public.payment_methods
      WHERE id = (v_pay->>'payment_method_id')::uuid AND business_id = p_business_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Método de pago inválido';
      END IF;

      IF v_pm.currency = 'USD' THEN
        v_pay_usd := ROUND((v_pay->>'amount_original')::numeric, 4);
        v_pay_ves := ROUND(v_pay_usd * v_rate, 4);
      ELSE
        v_pay_ves := ROUND((v_pay->>'amount_original')::numeric, 4);
        v_pay_usd := ROUND(v_pay_ves / v_rate, 4);
      END IF;

      v_payments_sum_usd := v_payments_sum_usd + v_pay_usd;

      INSERT INTO public.payments (
        business_id, branch_id, sale_id, cash_session_id, payment_method_id,
        financial_account_id, currency, amount_original, exchange_rate_used,
        amount_usd_equivalent, amount_ves_equivalent, reference_code, is_demo
      ) VALUES (
        p_business_id, p_branch_id, v_sale_id, p_cash_session_id, v_pm.id,
        COALESCE((v_pay->>'financial_account_id')::uuid, v_pm.default_account_id),
        v_pm.currency, (v_pay->>'amount_original')::numeric, v_rate,
        v_pay_usd, v_pay_ves, NULLIF(trim(COALESCE(v_pay->>'reference_code', '')), ''), v_is_demo
      );

      -- Credit financial account & ledger
      IF COALESCE((v_pay->>'financial_account_id')::uuid, v_pm.default_account_id) IS NOT NULL THEN
        UPDATE public.financial_accounts
        SET current_balance = current_balance + (v_pay->>'amount_original')::numeric,
            updated_at = NOW()
        WHERE id = COALESCE((v_pay->>'financial_account_id')::uuid, v_pm.default_account_id);

        INSERT INTO public.financial_movements (
          business_id, branch_id, account_id, category_id, cash_session_id,
          movement_type, affects_pnl, currency, amount_original, exchange_rate_used,
          amount_usd, amount_ves, reference_type, reference_id, description, is_demo, created_by
        ) VALUES (
          p_business_id, p_branch_id,
          COALESCE((v_pay->>'financial_account_id')::uuid, v_pm.default_account_id),
          v_sales_category_id, p_cash_session_id,
          'income', TRUE, v_pm.currency, (v_pay->>'amount_original')::numeric, v_rate,
          v_pay_usd, v_pay_ves, 'sale', v_sale_id,
          'Venta ' || v_sale_number || ' (' || v_pm.name || ')', v_is_demo, v_user_id
        );
      END IF;
    END LOOP;

    IF v_payments_sum_usd < (v_total_usd - 0.05) THEN
      RAISE EXCEPTION 'El monto pagado ($%) es menor al total de la venta ($%)', round(v_payments_sum_usd, 2), round(v_total_usd, 2);
    END IF;
  END IF;

  -- Update customer stats
  IF p_customer_id IS NOT NULL AND p_status = 'completed' THEN
    UPDATE public.customers
    SET total_orders = total_orders + 1,
        total_spent_usd = total_spent_usd + v_total_usd,
        loyalty_points = loyalty_points + FLOOR(v_total_usd)::integer,
        last_order_at = NOW(),
        segment = CASE
          WHEN total_orders + 1 >= 10 THEN 'vip'
          WHEN total_orders + 1 >= 3 THEN 'regular'
          ELSE 'new'
        END,
        updated_at = NOW()
    WHERE id = p_customer_id;
  END IF;

  -- Create KDS Order (triggers Supabase Realtime)
  INSERT INTO public.orders (
    business_id, branch_id, sale_id, order_number, kds_status,
    channel_name, order_type, customer_name, delivery_address,
    payment_status, items_summary_json, notes, responsible_name, is_demo
  ) VALUES (
    p_business_id, p_branch_id, v_sale_id, v_order_number, 'received',
    COALESCE(v_channel.name, 'Local'), COALESCE(p_order_type, 'dine_in'),
    v_customer_name, v_customer_address,
    CASE WHEN p_status = 'completed' THEN 'paid' ELSE 'pending' END,
    v_items_summary, p_notes, COALESCE(v_employee.full_name, 'Cajero'), v_is_demo
  ) RETURNING id INTO v_order_id;

  -- Audit log
  INSERT INTO public.audit_logs (business_id, branch_id, actor_user_id, action, entity_table, entity_id, new_data_json)
  VALUES (
    p_business_id, p_branch_id, v_user_id, 'pos_sale_created', 'sales', v_sale_id,
    jsonb_build_object('sale_number', v_sale_number, 'total_usd', v_total_usd, 'total_ves', v_total_ves, 'rate', v_rate, 'status', p_status)
  );

  RETURN jsonb_build_object(
    'sale_id', v_sale_id,
    'sale_number', v_sale_number,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_usd', v_total_usd,
    'total_ves', v_total_ves,
    'total_cost_usd', v_total_cost_usd,
    'gross_profit_usd', v_gross_profit_usd,
    'exchange_rate_used', v_rate,
    'idempotent_replay', FALSE
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Atomic Sale Cancellation with Authorized Reversal
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_sale_atomic(
  p_sale_id UUID,
  p_reason TEXT,
  p_restore_inventory BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_sale RECORD;
  v_mov RECORD;
  v_pay RECORD;
  v_new_balance NUMERIC(14,4);
  v_sales_cat UUID;
BEGIN
  SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venta no encontrada';
  END IF;

  IF NOT public.user_has_permission(v_sale.business_id, 'pos.cancel_sale') THEN
    RAISE EXCEPTION 'No tienes permisos para cancelar ventas';
  END IF;

  IF v_sale.status IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Esta venta ya fue cancelada anteriormente';
  END IF;

  UPDATE public.sales
  SET status = 'cancelled',
      cancelled_by = v_user_id,
      cancelled_at = NOW(),
      cancel_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Cancelación autorizada')
  WHERE id = p_sale_id;

  UPDATE public.orders
  SET kds_status = 'cancelled', payment_status = 'refunded', updated_at = NOW()
  WHERE sale_id = p_sale_id;

  -- Restore inventory via compensatory movements
  IF p_restore_inventory THEN
    FOR v_mov IN
      SELECT * FROM public.inventory_movements
      WHERE reference_type = 'sale' AND reference_id = p_sale_id AND movement_type = 'sale_deduction'
    LOOP
      IF v_mov.item_type = 'ingredient' AND v_mov.ingredient_id IS NOT NULL THEN
        UPDATE public.inventories
        SET quantity_on_hand = quantity_on_hand + ABS(v_mov.quantity_delta), updated_at = NOW()
        WHERE warehouse_id = v_mov.warehouse_id AND ingredient_id = v_mov.ingredient_id
        RETURNING quantity_on_hand INTO v_new_balance;
      ELSIF v_mov.item_type = 'product' AND v_mov.product_id IS NOT NULL THEN
        UPDATE public.inventories
        SET quantity_on_hand = quantity_on_hand + ABS(v_mov.quantity_delta), updated_at = NOW()
        WHERE warehouse_id = v_mov.warehouse_id AND product_id = v_mov.product_id
        RETURNING quantity_on_hand INTO v_new_balance;
      END IF;

      INSERT INTO public.inventory_movements (
        business_id, branch_id, warehouse_id, item_type, ingredient_id, product_id,
        movement_type, quantity_delta, unit_cost_usd, balance_after, reference_type, reference_id, notes, is_demo, created_by
      ) VALUES (
        v_mov.business_id, v_mov.branch_id, v_mov.warehouse_id, v_mov.item_type, v_mov.ingredient_id, v_mov.product_id,
        'sale_return', ABS(v_mov.quantity_delta), v_mov.unit_cost_usd, COALESCE(v_new_balance, 0),
        'sale_cancel', p_sale_id, 'Reversión venta ' || v_sale.sale_number, v_sale.is_demo, v_user_id
      );
    END LOOP;
  END IF;

  -- Reverse payments from accounts & ledger
  SELECT id INTO v_sales_cat FROM public.financial_categories WHERE business_id = v_sale.business_id AND code = 'pos_sales' LIMIT 1;
  FOR v_pay IN SELECT * FROM public.payments WHERE sale_id = p_sale_id LOOP
    IF v_pay.financial_account_id IS NOT NULL THEN
      UPDATE public.financial_accounts
      SET current_balance = current_balance - v_pay.amount_original, updated_at = NOW()
      WHERE id = v_pay.financial_account_id;

      INSERT INTO public.financial_movements (
        business_id, branch_id, account_id, category_id, cash_session_id,
        movement_type, affects_pnl, currency, amount_original, exchange_rate_used,
        amount_usd, amount_ves, reference_type, reference_id, description, is_demo, created_by
      ) VALUES (
        v_sale.business_id, v_sale.branch_id, v_pay.financial_account_id, v_sales_cat, v_pay.cash_session_id,
        'expense', TRUE, v_pay.currency, v_pay.amount_original, v_pay.exchange_rate_used,
        v_pay.amount_usd_equivalent, v_pay.amount_ves_equivalent, 'sale_cancel', p_sale_id,
        'Anulación venta ' || v_sale.sale_number || ': ' || COALESCE(p_reason, ''), v_sale.is_demo, v_user_id
      );
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (business_id, branch_id, actor_user_id, action, entity_table, entity_id, old_data_json, new_data_json)
  VALUES (
    v_sale.business_id, v_sale.branch_id, v_user_id, 'pos_sale_cancelled', 'sales', p_sale_id,
    jsonb_build_object('status', v_sale.status, 'total_usd', v_sale.total_usd),
    jsonb_build_object('status', 'cancelled', 'reason', p_reason, 'restore_inventory', p_restore_inventory)
  );

  RETURN jsonb_build_object('success', TRUE, 'sale_number', v_sale.sale_number);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Atomic Inventory Movement (with Unit Conversion & Cost Propagation)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_inventory_atomic(
  p_business_id UUID,
  p_branch_id UUID,
  p_warehouse_id UUID,
  p_item_type TEXT,
  p_item_id UUID,
  p_movement_type TEXT,
  p_input_qty NUMERIC,
  p_use_purchase_unit BOOLEAN DEFAULT FALSE,
  p_unit_cost_usd NUMERIC DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_ing RECORD;
  v_prod RECORD;
  v_qty_consumption NUMERIC(14,4);
  v_signed_delta NUMERIC(14,4);
  v_cost_per_consumption NUMERIC(18,6);
  v_cur_qty NUMERIC(14,4) := 0;
  v_cur_avg NUMERIC(18,6) := 0;
  v_new_balance NUMERIC(14,4);
  v_new_avg NUMERIC(18,6);
  v_min_stock NUMERIC(14,4) := 0;
  v_is_demo BOOLEAN := FALSE;
BEGIN
  IF NOT public.user_has_permission(p_business_id, 'inventory.adjust') THEN
    RAISE EXCEPTION 'No tienes permisos para ajustar inventario';
  END IF;

  SELECT is_demo INTO v_is_demo FROM public.businesses WHERE id = p_business_id;

  IF p_item_type = 'ingredient' THEN
    SELECT * INTO v_ing FROM public.ingredients WHERE id = p_item_id AND business_id = p_business_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ingrediente no encontrado'; END IF;
    v_min_stock := v_ing.min_stock;
    IF p_use_purchase_unit THEN
      v_qty_consumption := ROUND(ABS(p_input_qty) * v_ing.conversion_factor, 4);
      v_cost_per_consumption := CASE WHEN p_unit_cost_usd IS NOT NULL THEN ROUND(p_unit_cost_usd / v_ing.conversion_factor, 6) ELSE v_ing.current_unit_cost_usd END;
    ELSE
      v_qty_consumption := ROUND(ABS(p_input_qty), 4);
      v_cost_per_consumption := COALESCE(p_unit_cost_usd, v_ing.current_unit_cost_usd);
    END IF;
  ELSE
    SELECT * INTO v_prod FROM public.products WHERE id = p_item_id AND business_id = p_business_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Producto no encontrado'; END IF;
    v_min_stock := v_prod.min_stock;
    v_qty_consumption := ROUND(ABS(p_input_qty), 4);
    v_cost_per_consumption := COALESCE(p_unit_cost_usd, v_prod.calculated_cost_usd, v_prod.manual_cost_usd);
  END IF;

  -- Determine signed delta
  IF p_movement_type IN ('purchase_in', 'manual_in', 'transfer_in', 'sale_return') THEN
    v_signed_delta := v_qty_consumption;
  ELSIF p_movement_type IN ('manual_out', 'waste', 'damaged', 'expired', 'transfer_out') THEN
    v_signed_delta := -v_qty_consumption;
  ELSIF p_movement_type = 'physical_count' THEN
    -- p_input_qty is the exact counted quantity in consumption unit
    SELECT COALESCE(quantity_on_hand, 0) INTO v_cur_qty
    FROM public.inventories
    WHERE warehouse_id = p_warehouse_id
      AND ((p_item_type = 'ingredient' AND ingredient_id = p_item_id) OR (p_item_type = 'product' AND product_id = p_item_id));
    v_signed_delta := p_input_qty - COALESCE(v_cur_qty, 0);
  ELSE
    v_signed_delta := p_input_qty;
  END IF;

  -- Upsert inventory and compute weighted average cost on entries
  IF p_item_type = 'ingredient' THEN
    SELECT COALESCE(quantity_on_hand, 0), COALESCE(avg_unit_cost_usd, v_cost_per_consumption)
    INTO v_cur_qty, v_cur_avg
    FROM public.inventories WHERE warehouse_id = p_warehouse_id AND ingredient_id = p_item_id;

    v_new_balance := COALESCE(v_cur_qty, 0) + v_signed_delta;
    IF v_signed_delta > 0 AND p_unit_cost_usd IS NOT NULL AND v_new_balance > 0 THEN
      v_new_avg := ROUND(((GREATEST(COALESCE(v_cur_qty, 0), 0) * COALESCE(v_cur_avg, 0)) + (v_signed_delta * v_cost_per_consumption)) / GREATEST(GREATEST(COALESCE(v_cur_qty, 0), 0) + v_signed_delta, 0.0001), 6);
    ELSE
      v_new_avg := COALESCE(v_cur_avg, v_cost_per_consumption);
    END IF;

    INSERT INTO public.inventories (business_id, branch_id, warehouse_id, item_type, ingredient_id, quantity_on_hand, min_stock, avg_unit_cost_usd)
    VALUES (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', p_item_id, v_new_balance, v_min_stock, v_new_avg)
    ON CONFLICT (warehouse_id, ingredient_id) WHERE ingredient_id IS NOT NULL
    DO UPDATE SET quantity_on_hand = v_new_balance, avg_unit_cost_usd = v_new_avg, updated_at = NOW();

    -- Propagate updated cost to ingredient & recipes (preserving historical sales!)
    IF v_signed_delta > 0 AND p_unit_cost_usd IS NOT NULL THEN
      UPDATE public.ingredients
      SET current_unit_cost_usd = v_new_avg,
          purchase_unit_cost_usd = ROUND(v_new_avg * conversion_factor, 4),
          updated_at = NOW()
      WHERE id = p_item_id;
      PERFORM public.recalculate_recipe_and_product_costs(p_business_id);
    END IF;

    INSERT INTO public.inventory_movements (
      business_id, branch_id, warehouse_id, item_type, ingredient_id, movement_type,
      quantity_delta, unit_cost_usd, balance_after, reference_type, notes, is_demo, created_by
    ) VALUES (
      p_business_id, p_branch_id, p_warehouse_id, 'ingredient', p_item_id, p_movement_type,
      v_signed_delta, v_cost_per_consumption, v_new_balance, 'manual', p_notes, v_is_demo, v_user_id
    );
  ELSE
    SELECT COALESCE(quantity_on_hand, 0), COALESCE(avg_unit_cost_usd, v_cost_per_consumption)
    INTO v_cur_qty, v_cur_avg
    FROM public.inventories WHERE warehouse_id = p_warehouse_id AND product_id = p_item_id;

    v_new_balance := COALESCE(v_cur_qty, 0) + v_signed_delta;
    v_new_avg := COALESCE(v_cost_per_consumption, v_cur_avg);

    INSERT INTO public.inventories (business_id, branch_id, warehouse_id, item_type, product_id, quantity_on_hand, min_stock, avg_unit_cost_usd)
    VALUES (p_business_id, p_branch_id, p_warehouse_id, 'product', p_item_id, v_new_balance, v_min_stock, v_new_avg)
    ON CONFLICT (warehouse_id, product_id) WHERE product_id IS NOT NULL
    DO UPDATE SET quantity_on_hand = v_new_balance, avg_unit_cost_usd = v_new_avg, updated_at = NOW();

    IF v_signed_delta > 0 AND p_unit_cost_usd IS NOT NULL THEN
      UPDATE public.products SET manual_cost_usd = p_unit_cost_usd, calculated_cost_usd = p_unit_cost_usd, updated_at = NOW()
      WHERE id = p_item_id AND has_recipe = FALSE;
    END IF;

    INSERT INTO public.inventory_movements (
      business_id, branch_id, warehouse_id, item_type, product_id, movement_type,
      quantity_delta, unit_cost_usd, balance_after, reference_type, notes, is_demo, created_by
    ) VALUES (
      p_business_id, p_branch_id, p_warehouse_id, 'product', p_item_id, p_movement_type,
      v_signed_delta, v_cost_per_consumption, v_new_balance, 'manual', p_notes, v_is_demo, v_user_id
    );
  END IF;

  RETURN jsonb_build_object('balance_after', v_new_balance, 'delta', v_signed_delta, 'unit_cost_usd', v_new_avg);
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Atomic Internal Account Transfer (NEVER affects P&L)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transfer_between_accounts_atomic(
  p_business_id UUID,
  p_branch_id UUID,
  p_from_account_id UUID,
  p_to_account_id UUID,
  p_amount_from NUMERIC,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_from RECORD;
  v_to RECORD;
  v_rate NUMERIC(18,6);
  v_amount_to NUMERIC(18,4);
  v_amount_usd NUMERIC(18,4);
  v_amount_ves NUMERIC(18,4);
  v_cat_id UUID;
  v_transfer_ref UUID := gen_random_uuid();
BEGIN
  IF NOT public.user_has_permission(p_business_id, 'cash.transfer') THEN
    RAISE EXCEPTION 'No tienes permisos para transferir entre cuentas';
  END IF;
  IF p_from_account_id = p_to_account_id THEN
    RAISE EXCEPTION 'La cuenta origen y destino deben ser diferentes';
  END IF;
  IF p_amount_from <= 0 THEN
    RAISE EXCEPTION 'El monto a transferir debe ser mayor a cero';
  END IF;

  SELECT * INTO v_from FROM public.financial_accounts WHERE id = p_from_account_id AND business_id = p_business_id;
  SELECT * INTO v_to FROM public.financial_accounts WHERE id = p_to_account_id AND business_id = p_business_id;
  IF v_from.id IS NULL OR v_to.id IS NULL THEN
    RAISE EXCEPTION 'Cuenta no encontrada';
  END IF;

  SELECT rate INTO v_rate FROM public.exchange_rates WHERE business_id = p_business_id AND is_active = TRUE ORDER BY effective_at DESC LIMIT 1;
  v_rate := COALESCE(v_rate, 1);

  IF v_from.currency = 'USD' THEN
    v_amount_usd := ROUND(p_amount_from, 4);
    v_amount_ves := ROUND(p_amount_from * v_rate, 4);
  ELSE
    v_amount_ves := ROUND(p_amount_from, 4);
    v_amount_usd := ROUND(p_amount_from / v_rate, 4);
  END IF;

  v_amount_to := CASE WHEN v_to.currency = 'USD' THEN v_amount_usd ELSE v_amount_ves END;

  SELECT id INTO v_cat_id FROM public.financial_categories WHERE business_id = p_business_id AND code = 'internal_transfer' LIMIT 1;

  UPDATE public.financial_accounts SET current_balance = current_balance - p_amount_from, updated_at = NOW() WHERE id = v_from.id;
  UPDATE public.financial_accounts SET current_balance = current_balance + v_amount_to, updated_at = NOW() WHERE id = v_to.id;

  INSERT INTO public.financial_movements (
    business_id, branch_id, account_id, category_id, movement_type, affects_pnl,
    currency, amount_original, exchange_rate_used, amount_usd, amount_ves,
    reference_type, reference_id, description, created_by
  ) VALUES
  (
    p_business_id, p_branch_id, v_from.id, v_cat_id, 'transfer_out', FALSE,
    v_from.currency, p_amount_from, v_rate, v_amount_usd, v_amount_ves,
    'transfer', v_transfer_ref, COALESCE(NULLIF(trim(p_notes), ''), 'Transferencia hacia ' || v_to.name), v_user_id
  ),
  (
    p_business_id, p_branch_id, v_to.id, v_cat_id, 'transfer_in', FALSE,
    v_to.currency, v_amount_to, v_rate, v_amount_usd, v_amount_ves,
    'transfer', v_transfer_ref, COALESCE(NULLIF(trim(p_notes), ''), 'Transferencia desde ' || v_from.name), v_user_id
  );

  INSERT INTO public.audit_logs (business_id, branch_id, actor_user_id, action, entity_table, entity_id, new_data_json)
  VALUES (p_business_id, p_branch_id, v_user_id, 'account_transfer', 'financial_movements', v_transfer_ref,
    jsonb_build_object('from', v_from.name, 'to', v_to.name, 'amount_from', p_amount_from, 'amount_to', v_amount_to, 'rate', v_rate));

  RETURN jsonb_build_object('transfer_id', v_transfer_ref, 'amount_to', v_amount_to, 'to_currency', v_to.currency);
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Atomic Cash Session Close & Arqueo
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_cash_session_atomic(
  p_session_id UUID,
  p_counted_usd NUMERIC,
  p_counted_ves NUMERIC,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_session RECORD;
  v_cash_in_usd NUMERIC(18,4) := 0;
  v_cash_in_ves NUMERIC(18,4) := 0;
  v_cash_out_usd NUMERIC(18,4) := 0;
  v_cash_out_ves NUMERIC(18,4) := 0;
  v_expected_usd NUMERIC(18,4);
  v_expected_ves NUMERIC(18,4);
  v_diff_usd NUMERIC(18,4);
  v_diff_ves NUMERIC(18,4);
  v_rate NUMERIC(18,6);
BEGIN
  SELECT * INTO v_session FROM public.cash_sessions WHERE id = p_session_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sesión de caja no encontrada'; END IF;
  IF NOT public.user_has_permission(v_session.business_id, 'cash.operate') THEN
    RAISE EXCEPTION 'No tienes permisos para cerrar caja';
  END IF;
  IF v_session.status = 'closed' THEN
    RAISE EXCEPTION 'Esta sesión de caja ya está cerrada';
  END IF;

  SELECT rate INTO v_rate FROM public.exchange_rates
  WHERE business_id = v_session.business_id AND is_active = TRUE ORDER BY effective_at DESC LIMIT 1;

  -- Sum cash payments (non-cancelled sales) in this session
  SELECT
    COALESCE(SUM(CASE WHEN p.currency = 'USD' THEN p.amount_original ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN p.currency = 'VES' THEN p.amount_original ELSE 0 END), 0)
  INTO v_cash_in_usd, v_cash_in_ves
  FROM public.payments p
  JOIN public.payment_methods pm ON pm.id = p.payment_method_id
  JOIN public.sales s ON s.id = p.sale_id
  WHERE p.cash_session_id = p_session_id
    AND pm.is_cash = TRUE
    AND s.status = 'completed';

  -- Sum cash expenses registered against this session
  SELECT
    COALESCE(SUM(CASE WHEN fm.currency = 'USD' THEN fm.amount_original ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN fm.currency = 'VES' THEN fm.amount_original ELSE 0 END), 0)
  INTO v_cash_out_usd, v_cash_out_ves
  FROM public.financial_movements fm
  JOIN public.financial_accounts fa ON fa.id = fm.account_id
  WHERE fm.cash_session_id = p_session_id
    AND fm.movement_type = 'expense'
    AND fm.reference_type <> 'sale_cancel'
    AND fa.account_type IN ('cash_usd', 'cash_ves');

  v_expected_usd := ROUND(v_session.opening_usd + v_cash_in_usd - v_cash_out_usd, 4);
  v_expected_ves := ROUND(v_session.opening_ves + v_cash_in_ves - v_cash_out_ves, 4);
  v_diff_usd := ROUND(COALESCE(p_counted_usd, 0) - v_expected_usd, 4);
  v_diff_ves := ROUND(COALESCE(p_counted_ves, 0) - v_expected_ves, 4);

  UPDATE public.cash_sessions
  SET status = 'closed',
      closed_by_user_id = v_user_id,
      expected_usd = v_expected_usd,
      expected_ves = v_expected_ves,
      counted_usd = COALESCE(p_counted_usd, 0),
      counted_ves = COALESCE(p_counted_ves, 0),
      difference_usd = v_diff_usd,
      difference_ves = v_diff_ves,
      exchange_rate_close = COALESCE(v_rate, v_session.exchange_rate_open),
      notes = COALESCE(p_notes, v_session.notes),
      closed_at = NOW()
  WHERE id = p_session_id;

  -- Trigger cash difference notification if discrepancy exists
  IF ABS(v_diff_usd) >= 0.05 OR ABS(v_diff_ves) >= 1 THEN
    INSERT INTO public.notifications (business_id, branch_id, severity, type, title, message, payload_json)
    VALUES (
      v_session.business_id, v_session.branch_id,
      CASE WHEN v_diff_usd < -1 OR v_diff_ves < -50 THEN 'critical' ELSE 'warning' END,
      'cash_difference',
      'Diferencia detectada en cierre de caja',
      format('Arqueo cerrado con diferencia de $%s USD y Bs. %s.', round(v_diff_usd, 2), round(v_diff_ves, 2)),
      jsonb_build_object('session_id', p_session_id, 'diff_usd', v_diff_usd, 'diff_ves', v_diff_ves)
    );
  END IF;

  INSERT INTO public.audit_logs (business_id, branch_id, actor_user_id, action, entity_table, entity_id, new_data_json)
  VALUES (v_session.business_id, v_session.branch_id, v_user_id, 'cash_session_closed', 'cash_sessions', p_session_id,
    jsonb_build_object('expected_usd', v_expected_usd, 'counted_usd', p_counted_usd, 'diff_usd', v_diff_usd, 'expected_ves', v_expected_ves, 'counted_ves', p_counted_ves, 'diff_ves', v_diff_ves));

  RETURN jsonb_build_object(
    'expected_usd', v_expected_usd,
    'expected_ves', v_expected_ves,
    'difference_usd', v_diff_usd,
    'difference_ves', v_diff_ves
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Explicit Demo Data Loader & Cleaner (Tu Combo Perrero — Clearly Badged)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.load_tcp_demo_data(p_business_id UUID, p_branch_id UUID, p_warehouse_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_un UUID; v_kg UUID; v_g UUID; v_l UUID; v_ml UUID; v_pack UUID;
  v_cat_perros UUID; v_cat_combos UUID; v_cat_burgers UUID; v_cat_bebidas UUID; v_cat_extras UUID;
  v_ing_pan_p UUID; v_ing_salchicha UUID; v_ing_vegetales UUID; v_ing_papitas UUID;
  v_ing_salsas UUID; v_ing_queso UUID; v_ing_tocineta UUID; v_ing_envase_ind UUID;
  v_ing_caja_combo UUID; v_ing_pan_h UUID; v_ing_carne UUID;
  v_prod_perro_c UUID; v_prod_perro_e UUID; v_prod_combo10 UUID; v_prod_combo4 UUID;
  v_prod_burger UUID; v_prod_refresco UUID; v_prod_agua UUID; v_prod_ex_queso UUID; v_prod_ex_tocineta UUID;
  v_rec_id UUID;
BEGIN
  IF NOT public.user_has_permission(p_business_id, 'settings.manage') THEN
    RAISE EXCEPTION 'Solo administradores pueden cargar datos de demostración';
  END IF;

  -- Units lookup
  SELECT id INTO v_un FROM public.units_of_measure WHERE code = 'un' AND is_system = TRUE LIMIT 1;
  SELECT id INTO v_kg FROM public.units_of_measure WHERE code = 'kg' AND is_system = TRUE LIMIT 1;
  SELECT id INTO v_g FROM public.units_of_measure WHERE code = 'g' AND is_system = TRUE LIMIT 1;
  SELECT id INTO v_l FROM public.units_of_measure WHERE code = 'l' AND is_system = TRUE LIMIT 1;
  SELECT id INTO v_ml FROM public.units_of_measure WHERE code = 'ml' AND is_system = TRUE LIMIT 1;
  SELECT id INTO v_pack FROM public.units_of_measure WHERE code = 'pack' AND is_system = TRUE LIMIT 1;

  -- Mark business as demo-enabled
  UPDATE public.businesses SET is_demo = TRUE WHERE id = p_business_id;

  -- Categories
  INSERT INTO public.categories (business_id, name, slug, color, sort_order, is_demo) VALUES
    (p_business_id, 'Perros Calientes', 'perros-calientes', '#EA580C', 1, TRUE) ON CONFLICT (business_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_cat_perros;
  INSERT INTO public.categories (business_id, name, slug, color, sort_order, is_demo) VALUES
    (p_business_id, 'Combos Perreros', 'combos-perreros', '#D97706', 2, TRUE) ON CONFLICT (business_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_cat_combos;
  INSERT INTO public.categories (business_id, name, slug, color, sort_order, is_demo) VALUES
    (p_business_id, 'Hamburguesas', 'hamburguesas', '#DC2626', 3, TRUE) ON CONFLICT (business_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_cat_burgers;
  INSERT INTO public.categories (business_id, name, slug, color, sort_order, is_demo) VALUES
    (p_business_id, 'Bebidas', 'bebidas', '#2563EB', 4, TRUE) ON CONFLICT (business_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_cat_bebidas;
  INSERT INTO public.categories (business_id, name, slug, color, sort_order, is_demo) VALUES
    (p_business_id, 'Adicionales', 'adicionales', '#059669', 5, TRUE) ON CONFLICT (business_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_cat_extras;

  -- Ingredients with real purchase -> consumption unit conversions
  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'ING-PAN-P', 'Pan de Perro Caliente', 'Panadería', FALSE, v_pack, v_un, 20, 0.18, 3.60, 100, TRUE) RETURNING id INTO v_ing_pan_p;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'ING-SALCH', 'Salchicha Polaca Premium', 'Proteínas', FALSE, v_kg, v_g, 1000, 0.0048, 4.80, 1500, TRUE) RETURNING id INTO v_ing_salchicha;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'ING-VEG', 'Repollo y Cebolla Picada', 'Vegetales', FALSE, v_kg, v_g, 1000, 0.0015, 1.50, 800, TRUE) RETURNING id INTO v_ing_vegetales;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'ING-PAPAS', 'Papitas Hilo Crujientes', 'Toppings', FALSE, v_kg, v_g, 1000, 0.0055, 5.50, 600, TRUE) RETURNING id INTO v_ing_papitas;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'ING-SALSAS', 'Mix de Salsas TCP (Ajo/Tártara/Ketchup)', 'Salsas', FALSE, v_l, v_ml, 1000, 0.0032, 3.20, 1000, TRUE) RETURNING id INTO v_ing_salsas;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'ING-QUESO', 'Queso Amarillo Rallado', 'Lácteos', FALSE, v_kg, v_g, 1000, 0.0085, 8.50, 500, TRUE) RETURNING id INTO v_ing_queso;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'ING-TOCI', 'Tocineta Ahumada', 'Proteínas', FALSE, v_kg, v_g, 1000, 0.0120, 12.00, 400, TRUE) RETURNING id INTO v_ing_tocineta;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'EMP-IND', 'Envase Individual Perro + Servilletas', 'Empaques', TRUE, v_pack, v_un, 100, 0.08, 8.00, 60, TRUE) RETURNING id INTO v_ing_envase_ind;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'EMP-COMBO10', 'Caja Térmica Combo 10 Perros', 'Empaques', TRUE, v_pack, v_un, 25, 0.45, 11.25, 15, TRUE) RETURNING id INTO v_ing_caja_combo;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'ING-PAN-H', 'Pan Brioche Hamburguesa', 'Panadería', FALSE, v_pack, v_un, 12, 0.40, 4.80, 24, TRUE) RETURNING id INTO v_ing_pan_h;

  INSERT INTO public.ingredients (business_id, sku, name, category_label, is_packaging, purchase_unit_id, consumption_unit_id, conversion_factor, current_unit_cost_usd, purchase_unit_cost_usd, min_stock, is_demo)
  VALUES (p_business_id, 'ING-CARNE', 'Carne de Res Smash 150g', 'Proteínas', FALSE, v_kg, v_g, 1000, 0.0090, 9.00, 2000, TRUE) RETURNING id INTO v_ing_carne;

  -- Seed initial stock for all demo ingredients (5 kg salchicha = 5000g, etc.)
  INSERT INTO public.inventories (business_id, branch_id, warehouse_id, item_type, ingredient_id, quantity_on_hand, min_stock, avg_unit_cost_usd) VALUES
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_pan_p, 240, 100, 0.18),
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_salchicha, 5000, 1500, 0.0048),
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_vegetales, 3500, 800, 0.0015),
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_papitas, 2400, 600, 0.0055),
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_salsas, 4000, 1000, 0.0032),
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_queso, 420, 500, 0.0085), -- bajo stock intencional para alerta demo
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_tocineta, 1200, 400, 0.0120),
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_envase_ind, 320, 60, 0.08),
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_caja_combo, 40, 15, 0.45),
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_pan_h, 60, 24, 0.40),
    (p_business_id, p_branch_id, p_warehouse_id, 'ingredient', v_ing_carne, 6000, 2000, 0.0090);

  -- Products
  INSERT INTO public.products (business_id, category_id, sku, name, description, product_type, sale_price_usd, has_recipe, track_inventory, is_demo)
  VALUES (p_business_id, v_cat_perros, 'TCP-PC01', 'Perro Caliente Clásico', 'Pan suave, salchicha polaca 50g, vegetales frescos, papitas hilo y salsas TCP', 'simple', 2.00, TRUE, FALSE, TRUE)
  RETURNING id INTO v_prod_perro_c;

  INSERT INTO public.products (business_id, category_id, sku, name, description, product_type, sale_price_usd, has_recipe, track_inventory, is_demo)
  VALUES (p_business_id, v_cat_perros, 'TCP-PC02', 'Perro Especial con Queso', 'Perro clásico coronado con extra queso amarillo rallado', 'simple', 3.00, TRUE, FALSE, TRUE)
  RETURNING id INTO v_prod_perro_e;

  INSERT INTO public.products (business_id, category_id, sku, name, description, product_type, sale_price_usd, has_recipe, track_inventory, is_demo)
  VALUES (p_business_id, v_cat_combos, 'TCP-CB10', 'Combo 10 Perros Clásicos', 'El favorito de Tu Combo Perrero: 10 perros clásicos en caja térmica grupal', 'combo', 16.50, FALSE, FALSE, TRUE)
  RETURNING id INTO v_prod_combo10;

  INSERT INTO public.products (business_id, category_id, sku, name, description, product_type, sale_price_usd, has_recipe, track_inventory, is_demo)
  VALUES (p_business_id, v_cat_combos, 'TCP-CB04', 'Combo Pareja Perrera (4 + 2 Refrescos)', '4 perros clásicos + 2 refrescos lata bien fríos', 'combo', 10.00, FALSE, FALSE, TRUE)
  RETURNING id INTO v_prod_combo4;

  INSERT INTO public.products (business_id, category_id, sku, name, description, product_type, sale_price_usd, has_recipe, track_inventory, is_demo)
  VALUES (p_business_id, v_cat_burgers, 'TCP-BG01', 'Hamburguesa TCP Smash', 'Carne smash 150g, pan brioche, queso amarillo, vegetales y salsas', 'simple', 5.50, TRUE, FALSE, TRUE)
  RETURNING id INTO v_prod_burger;

  INSERT INTO public.products (business_id, category_id, sku, name, description, product_type, sale_price_usd, manual_cost_usd, calculated_cost_usd, has_recipe, track_inventory, min_stock, is_demo)
  VALUES (p_business_id, v_cat_bebidas, 'TCP-BEB01', 'Refresco Lata 355ml', 'Coca-Cola / Chinotto / Frescolita fría', 'simple', 1.50, 0.72, 0.72, FALSE, TRUE, 12, TRUE)
  RETURNING id INTO v_prod_refresco;

  INSERT INTO public.products (business_id, category_id, sku, name, description, product_type, sale_price_usd, manual_cost_usd, calculated_cost_usd, has_recipe, track_inventory, min_stock, is_demo)
  VALUES (p_business_id, v_cat_bebidas, 'TCP-BEB02', 'Agua Mineral 500ml', 'Agua mineral fría', 'simple', 1.00, 0.35, 0.35, FALSE, TRUE, 12, TRUE)
  RETURNING id INTO v_prod_agua;

  INSERT INTO public.products (business_id, category_id, sku, name, description, product_type, sale_price_usd, has_recipe, track_inventory, is_demo)
  VALUES (p_business_id, v_cat_extras, 'TCP-EX01', 'Extra Queso Amarillo', 'Porción adicional de 30g de queso amarillo', 'addon', 0.75, TRUE, FALSE, TRUE)
  RETURNING id INTO v_prod_ex_queso;

  INSERT INTO public.products (business_id, category_id, sku, name, description, product_type, sale_price_usd, has_recipe, track_inventory, is_demo)
  VALUES (p_business_id, v_cat_extras, 'TCP-EX02', 'Extra Tocineta Ahumada', 'Porción crujiente de 30g de tocineta', 'addon', 1.25, TRUE, FALSE, TRUE)
  RETURNING id INTO v_prod_ex_tocineta;

  -- Stock for finished goods (beverages)
  INSERT INTO public.inventories (business_id, branch_id, warehouse_id, item_type, product_id, quantity_on_hand, min_stock, avg_unit_cost_usd) VALUES
    (p_business_id, p_branch_id, p_warehouse_id, 'product', v_prod_refresco, 48, 12, 0.72),
    (p_business_id, p_branch_id, p_warehouse_id, 'product', v_prod_agua, 36, 12, 0.35);

  -- Recipe: Perro Caliente Clásico (1 pan + 50g salchicha + 30g veg + 20g papitas + 25ml salsas + 1 envase individual)
  INSERT INTO public.recipes (business_id, product_id, yield_qty, yield_unit_id, notes)
  VALUES (p_business_id, v_prod_perro_c, 1, v_un, 'Receta estándar Perro Caliente TCP') RETURNING id INTO v_rec_id;
  INSERT INTO public.recipe_items (business_id, recipe_id, ingredient_id, quantity, unit_id, is_packaging) VALUES
    (p_business_id, v_rec_id, v_ing_pan_p, 1, v_un, FALSE),
    (p_business_id, v_rec_id, v_ing_salchicha, 50, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_vegetales, 30, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_papitas, 20, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_salsas, 25, v_ml, FALSE),
    (p_business_id, v_rec_id, v_ing_envase_ind, 1, v_un, TRUE);

  -- Recipe: Perro Especial con Queso
  INSERT INTO public.recipes (business_id, product_id, yield_qty, yield_unit_id, notes)
  VALUES (p_business_id, v_prod_perro_e, 1, v_un, 'Incluye 30g de queso amarillo') RETURNING id INTO v_rec_id;
  INSERT INTO public.recipe_items (business_id, recipe_id, ingredient_id, quantity, unit_id, is_packaging) VALUES
    (p_business_id, v_rec_id, v_ing_pan_p, 1, v_un, FALSE),
    (p_business_id, v_rec_id, v_ing_salchicha, 50, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_vegetales, 30, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_papitas, 20, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_salsas, 30, v_ml, FALSE),
    (p_business_id, v_rec_id, v_ing_queso, 30, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_envase_ind, 1, v_un, TRUE);

  -- Recipe: Hamburguesa TCP Smash
  INSERT INTO public.recipes (business_id, product_id, yield_qty, yield_unit_id)
  VALUES (p_business_id, v_prod_burger, 1, v_un) RETURNING id INTO v_rec_id;
  INSERT INTO public.recipe_items (business_id, recipe_id, ingredient_id, quantity, unit_id, is_packaging) VALUES
    (p_business_id, v_rec_id, v_ing_pan_h, 1, v_un, FALSE),
    (p_business_id, v_rec_id, v_ing_carne, 150, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_queso, 35, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_vegetales, 30, v_g, FALSE),
    (p_business_id, v_rec_id, v_ing_salsas, 30, v_ml, FALSE),
    (p_business_id, v_rec_id, v_ing_envase_ind, 1, v_un, TRUE);

  -- Recipes for Addons
  INSERT INTO public.recipes (business_id, product_id, yield_qty, yield_unit_id)
  VALUES (p_business_id, v_prod_ex_queso, 1, v_un) RETURNING id INTO v_rec_id;
  INSERT INTO public.recipe_items (business_id, recipe_id, ingredient_id, quantity, unit_id) VALUES
    (p_business_id, v_rec_id, v_ing_queso, 30, v_g);

  INSERT INTO public.recipes (business_id, product_id, yield_qty, yield_unit_id)
  VALUES (p_business_id, v_prod_ex_tocineta, 1, v_un) RETURNING id INTO v_rec_id;
  INSERT INTO public.recipe_items (business_id, recipe_id, ingredient_id, quantity, unit_id) VALUES
    (p_business_id, v_rec_id, v_ing_tocineta, 30, v_g);

  -- Combo 10 Perros Clásicos: 10x Perro Clásico (sin envase individual) + 1x Caja Combo 10
  INSERT INTO public.combo_items (business_id, combo_product_id, item_type, component_product_id, quantity, exclude_component_packaging) VALUES
    (p_business_id, v_prod_combo10, 'product', v_prod_perro_c, 10, TRUE);
  INSERT INTO public.combo_items (business_id, combo_product_id, item_type, ingredient_id, quantity, exclude_component_packaging) VALUES
    (p_business_id, v_prod_combo10, 'ingredient', v_ing_caja_combo, 1, FALSE);

  -- Combo Pareja Perrera: 4x Perro Clásico + 2x Refresco Lata
  INSERT INTO public.combo_items (business_id, combo_product_id, item_type, component_product_id, quantity, exclude_component_packaging) VALUES
    (p_business_id, v_prod_combo4, 'product', v_prod_perro_c, 4, FALSE),
    (p_business_id, v_prod_combo4, 'product', v_prod_refresco, 2, FALSE);

  -- Link Addons to main products
  INSERT INTO public.product_addons (business_id, product_id, addon_product_id) VALUES
    (p_business_id, v_prod_perro_c, v_prod_ex_queso),
    (p_business_id, v_prod_perro_c, v_prod_ex_tocineta),
    (p_business_id, v_prod_perro_e, v_prod_ex_tocineta),
    (p_business_id, v_prod_burger, v_prod_ex_queso),
    (p_business_id, v_prod_burger, v_prod_ex_tocineta);

  -- Demo Customers & Supplier
  INSERT INTO public.customers (business_id, full_name, phone, address, segment, is_demo) VALUES
    (p_business_id, 'Carlos Mendoza', '+58 412-555-0101', 'Av. Bolívar Norte, Valencia', 'regular', TRUE),
    (p_business_id, 'María Fernández', '+58 414-555-0202', 'Urb. El Viñedo', 'vip', TRUE);

  INSERT INTO public.suppliers (business_id, name, tax_id, phone, payment_terms_days, is_demo) VALUES
    (p_business_id, 'Distribuidora Embutidos del Centro C.A.', 'J-40123456-7', '+58 412-900-1122', 7, TRUE),
    (p_business_id, 'Panificadora Artesanal Express', 'J-40987654-1', '+58 424-800-3344', 0, TRUE);

  -- Low stock notification for demo queso amarillo
  INSERT INTO public.notifications (business_id, branch_id, severity, type, title, message, payload_json)
  VALUES (
    p_business_id, p_branch_id, 'warning', 'low_stock',
    'Stock bajo: Queso Amarillo Rallado',
    'Quedan 420 g (mínimo configurado: 500 g). [Dato de demostración]',
    jsonb_build_object('item_id', v_ing_queso, 'item_type', 'ingredient', 'balance', 420)
  );

  -- Recalculate all recipe & combo costs
  PERFORM public.recalculate_recipe_and_product_costs(p_business_id);

  RETURN jsonb_build_object('success', TRUE, 'message', 'Catálogo e inventario de demostración de Tu Combo Perrero cargados correctamente');
END;
$$;

-- Clean Demo Data completely
CREATE OR REPLACE FUNCTION public.clear_tcp_demo_data(p_business_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.user_has_permission(p_business_id, 'settings.manage') THEN
    RAISE EXCEPTION 'Acceso denegado';
  END IF;

  DELETE FROM public.orders WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.payments WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.sales WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.inventory_movements WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.financial_movements WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.expenses WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.products WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.ingredients WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.categories WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.customers WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.suppliers WHERE business_id = p_business_id AND is_demo = TRUE;
  DELETE FROM public.notifications WHERE business_id = p_business_id;
  UPDATE public.businesses SET is_demo = FALSE WHERE id = p_business_id;

  RETURN jsonb_build_object('success', TRUE);
END;
$$;
