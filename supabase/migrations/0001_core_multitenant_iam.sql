-- ============================================================================
-- TCP POS - Migration 0001: Core Multi-Tenant, Branches, Warehouses, IAM & Employees
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Businesses (Tenants)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  tax_id TEXT, -- RIF en Venezuela (ej. J-12345678-9)
  phone TEXT,
  email TEXT,
  address TEXT,
  logo_url TEXT,
  base_currency TEXT NOT NULL DEFAULT 'USD' CHECK (base_currency IN ('USD', 'VES')),
  secondary_currency TEXT NOT NULL DEFAULT 'VES' CHECK (secondary_currency IN ('USD', 'VES')),
  branding_json JSONB NOT NULL DEFAULT '{"primaryColor": "#E07A16", "accentName": "caramel"}'::jsonb,
  active_modules_json JSONB NOT NULL DEFAULT '["pos","orders","kitchen","products","inventory","recipes","purchases","suppliers","finance","customers","employees","branches","reports","ai","automations"]'::jsonb,
  subscription_plan TEXT NOT NULL DEFAULT 'founder' CHECK (subscription_plan IN ('free', 'starter', 'pro', 'enterprise', 'founder')),
  plan_limits_json JSONB NOT NULL DEFAULT '{"maxBranches": 5, "maxEmployees": 25, "maxProducts": 500}'::jsonb,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Branches (Sucursales)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  is_main BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, code)
);

-- ----------------------------------------------------------------------------
-- 3. Warehouses (Almacenes por sucursal)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Configurations (Configuraciones del negocio / sucursal)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.configurations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE NULLS NOT DISTINCT (business_id, branch_id, key)
);

-- ----------------------------------------------------------------------------
-- 5. User Profiles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users_profile (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  avatar_url TEXT,
  default_business_id UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  default_branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 6. Roles & Permissions (RBAC)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID REFERENCES public.businesses(id) ON DELETE CASCADE, -- NULL = system role
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE NULLS NOT DISTINCT (business_id, code)
);

CREATE TABLE IF NOT EXISTS public.permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- Seed system roles
INSERT INTO public.roles (code, name, description, is_system) VALUES
  ('superadmin', 'Superadministrador', 'Control total del negocio, sucursales, finanzas, roles y configuraciones', TRUE),
  ('admin', 'Administrador', 'Gestión operativa y financiera completa del negocio', TRUE),
  ('manager', 'Gerente', 'Supervisión de sucursal, anulaciones autorizadas, arqueos e inventario', TRUE),
  ('cashier', 'Cajero', 'Apertura/cierre de caja y registro de ventas POS', TRUE),
  ('seller', 'Vendedor', 'Toma de pedidos y atención al cliente', TRUE),
  ('kitchen', 'Personal de Cocina', 'Acceso al tablero KDS de preparación de pedidos', TRUE),
  ('inventory_manager', 'Encargado de Inventario', 'Control de stock, entradas, salidas, mermas y compras', TRUE),
  ('accountant', 'Contador', 'Acceso a reportes financieros, flujo de caja y auditoría', TRUE)
ON CONFLICT DO NOTHING;

-- Seed system permissions
INSERT INTO public.permissions (code, module, description) VALUES
  ('dashboard.view', 'dashboard', 'Ver dashboard principal e indicadores'),
  ('pos.sell', 'pos', 'Registrar ventas en Punto de Venta'),
  ('pos.discount', 'pos', 'Aplicar descuentos en POS'),
  ('pos.cancel_sale', 'pos', 'Cancelar ventas y procesar devoluciones'),
  ('orders.manage', 'orders', 'Gestionar pedidos y entregas'),
  ('kitchen.kds', 'kitchen', 'Operar tablero KDS de cocina'),
  ('products.manage', 'products', 'Crear y editar productos, categorías y combos'),
  ('recipes.manage', 'recipes', 'Gestionar recetas y costos de producción'),
  ('inventory.view', 'inventory', 'Consultar existencias y kardex'),
  ('inventory.adjust', 'inventory', 'Registrar entradas, salidas, ajustes y mermas'),
  ('purchases.manage', 'purchases', 'Gestionar proveedores y compras'),
  ('cash.operate', 'cash', 'Abrir y cerrar sesiones de caja'),
  ('cash.transfer', 'cash', 'Transferir fondos entre cuentas'),
  ('finance.view', 'finance', 'Ver movimientos financieros y estado de resultados'),
  ('finance.manage', 'finance', 'Registrar ingresos, egresos, gastos y cuentas'),
  ('currency.update', 'currency', 'Actualizar tasa de cambio BCV o manual'),
  ('customers.manage', 'customers', 'Administrar clientes y fidelización'),
  ('employees.manage', 'employees', 'Administrar empleados, turnos y roles'),
  ('branches.manage', 'branches', 'Administrar sucursales y transferencias'),
  ('reports.view', 'reports', 'Ver y exportar reportes gerenciales'),
  ('ai.use', 'ai', 'Consultar asistente TCP AI'),
  ('settings.manage', 'settings', 'Modificar configuración general y branding')
ON CONFLICT (code) DO NOTHING;

-- Assign permissions to system roles
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE r.is_system = TRUE AND r.code IN ('superadmin', 'admin')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'dashboard.view','pos.sell','pos.discount','pos.cancel_sale','orders.manage','kitchen.kds',
  'products.manage','recipes.manage','inventory.view','inventory.adjust','purchases.manage',
  'cash.operate','cash.transfer','finance.view','finance.manage','currency.update',
  'customers.manage','reports.view','ai.use'
)
WHERE r.is_system = TRUE AND r.code = 'manager'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'dashboard.view','pos.sell','orders.manage','cash.operate','customers.manage','inventory.view'
)
WHERE r.is_system = TRUE AND r.code = 'cashier'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'pos.sell','orders.manage','customers.manage'
)
WHERE r.is_system = TRUE AND r.code = 'seller'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'kitchen.kds','orders.manage'
)
WHERE r.is_system = TRUE AND r.code = 'kitchen'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'dashboard.view','inventory.view','inventory.adjust','purchases.manage','products.manage','recipes.manage'
)
WHERE r.is_system = TRUE AND r.code = 'inventory_manager'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r JOIN public.permissions p ON p.code IN (
  'dashboard.view','finance.view','finance.manage','reports.view','inventory.view','ai.use'
)
WHERE r.is_system = TRUE AND r.code = 'accountant'
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 7. Employees, Shifts, Attendance & Payments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  role_id UUID NOT NULL REFERENCES public.roles(id),
  full_name TEXT NOT NULL,
  document_id TEXT,
  position TEXT NOT NULL DEFAULT 'Operador',
  phone TEXT,
  email TEXT,
  hire_date DATE DEFAULT CURRENT_DATE,
  base_salary_usd NUMERIC(18,4) NOT NULL DEFAULT 0,
  commission_rate_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
  custom_permissions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.employee_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.employee_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  clock_in TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  clock_out TIMESTAMPTZ,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS public.employee_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  payment_type TEXT NOT NULL CHECK (payment_type IN ('salary', 'commission', 'bonus', 'advance')),
  amount_usd NUMERIC(18,4) NOT NULL,
  amount_ves NUMERIC(18,4) NOT NULL DEFAULT 0,
  exchange_rate_used NUMERIC(18,6) NOT NULL DEFAULT 1,
  period_start DATE,
  period_end DATE,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_branches_business ON public.branches(business_id);
CREATE INDEX IF NOT EXISTS idx_warehouses_branch ON public.warehouses(business_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_employees_business ON public.employees(business_id);
CREATE INDEX IF NOT EXISTS idx_employees_user ON public.employees(user_id);
