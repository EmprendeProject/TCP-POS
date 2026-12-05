-- ============================================================================
-- TCP POS - Migration 0008: Retail-Friendly System Roles & Role Permissions Policy
-- ============================================================================

-- Add dedicated Retail Dispatch / Packing role and make existing roles retail-ready
INSERT INTO public.roles (code, name, description, is_system) VALUES
  ('dispatcher', 'Despacho y Empaque', 'Preparación, empaque y seguimiento de pedidos para retiro o delivery', TRUE)
ON CONFLICT DO NOTHING;

UPDATE public.roles
SET name = 'Despacho / Preparación',
    description = 'Acceso al tablero de preparación, empaque y despacho de pedidos'
WHERE is_system = TRUE AND code = 'kitchen';

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN ('kitchen.kds', 'orders.manage', 'inventory.view')
WHERE r.is_system = TRUE AND r.code = 'dispatcher'
ON CONFLICT DO NOTHING;

-- Allow tenant admins to manage permissions on their own custom roles
DROP POLICY IF EXISTS "role_permissions_manage" ON public.role_permissions;
CREATE POLICY "role_permissions_manage" ON public.role_permissions
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_id
        AND r.business_id IS NOT NULL
        AND public.user_has_permission(r.business_id, 'employees.manage')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_id
        AND r.business_id IS NOT NULL
        AND public.user_has_permission(r.business_id, 'employees.manage')
    )
  );
