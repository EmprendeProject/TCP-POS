-- ============================================================================
-- TCP POS - Migration 0002: Units, Categories, Ingredients, Products, Combos,
--                           Recipes, Inventory & Suppliers/Purchases
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Units of Measure (Unidades de medida con factor a unidad base)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.units_of_measure (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID REFERENCES public.businesses(id) ON DELETE CASCADE, -- NULL = global
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  abbreviation TEXT NOT NULL,
  dimension TEXT NOT NULL CHECK (dimension IN ('unit', 'mass', 'volume', 'package')),
  to_base_factor NUMERIC(18,6) NOT NULL DEFAULT 1,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE NULLS NOT DISTINCT (business_id, code)
);

INSERT INTO public.units_of_measure (code, name, abbreviation, dimension, to_base_factor, is_system) VALUES
  ('un', 'Unidad', 'un', 'unit', 1, TRUE),
  ('kg', 'Kilogramo', 'kg', 'mass', 1000, TRUE),
  ('g', 'Gramo', 'g', 'mass', 1, TRUE),
  ('l', 'Litro', 'L', 'volume', 1000, TRUE),
  ('ml', 'Mililitro', 'ml', 'volume', 1, TRUE),
  ('box', 'Caja', 'caja', 'package', 1, TRUE),
  ('pack', 'Paquete', 'paq', 'package', 1, TRUE)
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Categories
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#EA580C',
  icon TEXT DEFAULT 'utensils',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, slug)
);

-- ----------------------------------------------------------------------------
-- 3. Ingredients / Raw Materials (Materias primas y empaques)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ingredients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  sku TEXT,
  name TEXT NOT NULL,
  category_label TEXT NOT NULL DEFAULT 'Materia prima',
  is_packaging BOOLEAN NOT NULL DEFAULT FALSE,
  purchase_unit_id UUID NOT NULL REFERENCES public.units_of_measure(id),
  consumption_unit_id UUID NOT NULL REFERENCES public.units_of_measure(id),
  -- Ej: Compra en kg, consumo en g -> conversion_factor = 1000 (1 unidad compra = 1000 unidades consumo)
  conversion_factor NUMERIC(18,6) NOT NULL DEFAULT 1 CHECK (conversion_factor > 0),
  -- Costo por 1 UNIDAD DE CONSUMO en USD (ej. $/g o $/un)
  current_unit_cost_usd NUMERIC(18,6) NOT NULL DEFAULT 0 CHECK (current_unit_cost_usd >= 0),
  -- Costo referencial por 1 UNIDAD DE COMPRA en USD (ej. $/kg)
  purchase_unit_cost_usd NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (purchase_unit_cost_usd >= 0),
  waste_pct NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (waste_pct >= 0 AND waste_pct < 100),
  min_stock NUMERIC(14,4) NOT NULL DEFAULT 0, -- en unidad de consumo
  track_expiry BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Products (Simples, Combos, Adicionales, Variantes)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  parent_product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  sku TEXT,
  barcode TEXT,
  name TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  product_type TEXT NOT NULL DEFAULT 'simple' CHECK (product_type IN ('simple', 'combo', 'addon', 'variant')),
  sale_price_usd NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (sale_price_usd >= 0),
  calculated_cost_usd NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (calculated_cost_usd >= 0),
  manual_cost_usd NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (manual_cost_usd >= 0),
  target_margin_pct NUMERIC(6,2) NOT NULL DEFAULT 50,
  has_recipe BOOLEAN NOT NULL DEFAULT FALSE,
  track_inventory BOOLEAN NOT NULL DEFAULT FALSE, -- TRUE solo para productos terminados sin receta (ej. bebidas)
  min_stock NUMERIC(14,4) NOT NULL DEFAULT 0,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Relación de adicionales permitidos por producto
CREATE TABLE IF NOT EXISTS public.product_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  addon_product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  extra_price_usd NUMERIC(18,4), -- NULL usa addon.sale_price_usd
  UNIQUE (product_id, addon_product_id)
);

-- Composición de combos (previene doble descuento)
CREATE TABLE IF NOT EXISTS public.combo_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  combo_product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('product', 'ingredient')),
  component_product_id UUID REFERENCES public.products(id) ON DELETE RESTRICT,
  ingredient_id UUID REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  quantity NUMERIC(14,4) NOT NULL CHECK (quantity > 0),
  -- Si TRUE, omite los ingredientes marcados is_packaging de la receta del producto componente
  -- para usar el empaque propio del combo y nunca descontar doble empaque.
  exclude_component_packaging BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (item_type = 'product' AND component_product_id IS NOT NULL AND ingredient_id IS NULL) OR
    (item_type = 'ingredient' AND ingredient_id IS NOT NULL AND component_product_id IS NULL)
  )
);

-- ----------------------------------------------------------------------------
-- 5. Recipes (Fichas técnicas y cálculo de costos de producción)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL UNIQUE REFERENCES public.products(id) ON DELETE CASCADE,
  yield_qty NUMERIC(14,4) NOT NULL DEFAULT 1 CHECK (yield_qty > 0),
  yield_unit_id UUID REFERENCES public.units_of_measure(id),
  waste_pct NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (waste_pct >= 0 AND waste_pct < 100),
  packaging_cost_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  other_direct_costs_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  total_cost_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  unit_cost_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.recipe_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recipe_id UUID NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  quantity NUMERIC(14,4) NOT NULL CHECK (quantity > 0), -- en unidad de consumo del ingrediente
  unit_id UUID REFERENCES public.units_of_measure(id),
  waste_pct NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (waste_pct >= 0 AND waste_pct < 100),
  is_packaging BOOLEAN NOT NULL DEFAULT FALSE,
  snapshot_unit_cost_usd NUMERIC(18,6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (recipe_id, ingredient_id)
);

-- ----------------------------------------------------------------------------
-- 6. Inventories & Kardex Movements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('ingredient', 'product')),
  ingredient_id UUID REFERENCES public.ingredients(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
  quantity_on_hand NUMERIC(14,4) NOT NULL DEFAULT 0, -- siempre en unidad de consumo
  min_stock NUMERIC(14,4) NOT NULL DEFAULT 0,
  avg_unit_cost_usd NUMERIC(18,6) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (item_type = 'ingredient' AND ingredient_id IS NOT NULL AND product_id IS NULL) OR
    (item_type = 'product' AND product_id IS NOT NULL AND ingredient_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_warehouse_ingredient
  ON public.inventories (warehouse_id, ingredient_id) WHERE ingredient_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_warehouse_product
  ON public.inventories (warehouse_id, product_id) WHERE product_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('ingredient', 'product')),
  ingredient_id UUID REFERENCES public.ingredients(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'sale_deduction', 'sale_return', 'purchase_in', 'manual_in', 'manual_out',
    'manual_adjustment', 'transfer_out', 'transfer_in', 'waste', 'damaged', 'expired', 'physical_count'
  )),
  quantity_delta NUMERIC(14,4) NOT NULL,
  unit_cost_usd NUMERIC(18,6) NOT NULL DEFAULT 0,
  balance_after NUMERIC(14,4) NOT NULL DEFAULT 0,
  reference_type TEXT, -- 'sale', 'purchase', 'transfer', 'manual'
  reference_id UUID,
  notes TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.inventory_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  from_branch_id UUID NOT NULL REFERENCES public.branches(id),
  from_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  to_branch_id UUID NOT NULL REFERENCES public.branches(id),
  to_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_transit', 'received', 'cancelled')),
  notes TEXT,
  created_by UUID REFERENCES auth.users(id),
  received_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  received_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.inventory_transfer_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id UUID NOT NULL REFERENCES public.inventory_transfers(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('ingredient', 'product')),
  ingredient_id UUID REFERENCES public.ingredients(id),
  product_id UUID REFERENCES public.products(id),
  quantity NUMERIC(14,4) NOT NULL CHECK (quantity > 0)
);

-- ----------------------------------------------------------------------------
-- 7. Suppliers & Purchases
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  tax_id TEXT,
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  payment_terms_days INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id),
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  purchase_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('draft', 'ordered', 'received', 'cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'credit')),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'VES')),
  exchange_rate_used NUMERIC(18,6) NOT NULL DEFAULT 1,
  subtotal_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  tax_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  total_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  total_ves NUMERIC(18,4) NOT NULL DEFAULT 0,
  due_date DATE,
  notes TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  received_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  purchase_id UUID NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('ingredient', 'product')),
  ingredient_id UUID REFERENCES public.ingredients(id),
  product_id UUID REFERENCES public.products(id),
  quantity_purchase_unit NUMERIC(14,4) NOT NULL CHECK (quantity_purchase_unit > 0),
  conversion_factor NUMERIC(18,6) NOT NULL DEFAULT 1,
  quantity_consumption_unit NUMERIC(14,4) NOT NULL CHECK (quantity_consumption_unit > 0),
  unit_cost_usd NUMERIC(18,4) NOT NULL CHECK (unit_cost_usd >= 0),
  total_cost_usd NUMERIC(18,4) NOT NULL CHECK (total_cost_usd >= 0),
  expiry_date DATE
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_categories_business ON public.categories(business_id);
CREATE INDEX IF NOT EXISTS idx_ingredients_business ON public.ingredients(business_id);
CREATE INDEX IF NOT EXISTS idx_products_business ON public.products(business_id);
CREATE INDEX IF NOT EXISTS idx_products_category ON public.products(category_id);
CREATE INDEX IF NOT EXISTS idx_combo_items_combo ON public.combo_items(combo_product_id);
CREATE INDEX IF NOT EXISTS idx_recipe_items_recipe ON public.recipe_items(recipe_id);
CREATE INDEX IF NOT EXISTS idx_inventories_business_branch ON public.inventories(business_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_inv_movements_business_date ON public.inventory_movements(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchases_business ON public.purchases(business_id, created_at DESC);
