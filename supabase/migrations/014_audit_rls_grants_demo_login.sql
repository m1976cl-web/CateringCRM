-- Correcciones de auditoría: RPC demo, GRANT de tablas nuevas y permisos de company_settings.

-- Hallazgo 1: el RPC de login demo queda deshabilitado para el rol anónimo.
-- Nota: el cliente del navegador usa la clave anónima, así que revocar anon
-- desactiva el RPC demo para ese cliente (intencional).
REVOKE EXECUTE ON FUNCTION public.crm_auth_demo() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.crm_auth_demo() FROM anon;
-- Se reafirma el acceso para sesiones autenticadas.
GRANT EXECUTE ON FUNCTION public.crm_auth_demo() TO authenticated;

-- Hallazgo 2: privilegios de tabla para tablas creadas tras el revoke de default privileges (006).
-- Nota: src/supabase.ts opera siempre como rol Postgres anon y envía la sesión de
-- equipo por x-team-token, sin Supabase Auth. Las 5 tablas tienen RLS habilitado con
-- políticas que exigen una sesión de equipo válida (como en 001 y 006), por lo que el
-- GRANT debe incluir anon; otorgarlo solo a authenticated dejaría al cliente sin acceso.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.ingredient_prices,
  public.purchase_orders,
  public.purchase_order_items,
  public.stock_movements,
  public.company_settings
TO anon, authenticated;

-- Hallazgo 3: company_settings restricto a admin para escritura.

-- Helper: rol admin del usuario de sesión (mismo criterio que internal.require_admin).
CREATE OR REPLACE FUNCTION public.crm_is_team_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, internal
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.team_users u
    WHERE u.id = internal.current_team_user_id()
      AND coalesce(u.role, 'admin') = 'admin'
  );
$$;

-- Solo para evaluar políticas RLS; no abre datos.
REVOKE EXECUTE ON FUNCTION public.crm_is_team_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crm_is_team_admin() TO anon, authenticated;

-- Reemplaza la política team_session_all: lectura para el equipo, escritura solo admin.
DROP POLICY IF EXISTS "team_session_all" ON public.company_settings;
DROP POLICY IF EXISTS "team_session_select" ON public.company_settings;
DROP POLICY IF EXISTS "team_session_insert" ON public.company_settings;
DROP POLICY IF EXISTS "team_session_update" ON public.company_settings;
DROP POLICY IF EXISTS "team_session_delete" ON public.company_settings;

CREATE POLICY "team_session_select" ON public.company_settings
  FOR SELECT TO anon, authenticated
  USING (public.crm_is_team_member());

CREATE POLICY "team_session_insert" ON public.company_settings
  FOR INSERT TO anon, authenticated
  WITH CHECK (public.crm_is_team_admin());

CREATE POLICY "team_session_update" ON public.company_settings
  FOR UPDATE TO anon, authenticated
  USING (public.crm_is_team_admin())
  WITH CHECK (public.crm_is_team_admin());

CREATE POLICY "team_session_delete" ON public.company_settings
  FOR DELETE TO anon, authenticated
  USING (public.crm_is_team_admin());

-- Protección por rol: misma función que 010 + regla para company_settings.
CREATE OR REPLACE FUNCTION public.crm_enforce_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, internal
AS $$
DECLARE
  uid integer;
  actor text;
BEGIN
  uid := internal.current_team_user_id();
  IF uid IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  SELECT coalesce(role, 'admin') INTO actor FROM public.team_users WHERE id = uid;

  IF TG_TABLE_NAME IN (
    'clients', 'suppliers', 'ingredients', 'recipes', 'recipe_ingredients', 'ingredient_prices'
  ) THEN
    IF TG_OP = 'DELETE' AND actor <> 'admin' THEN
      RAISE EXCEPTION 'No tienes permiso para esta acción';
    END IF;
    IF TG_OP = 'INSERT' AND actor = 'cocina' THEN
      RAISE EXCEPTION 'No tienes permiso para esta acción';
    END IF;
    IF TG_OP = 'UPDATE' AND actor = 'cocina' AND TG_TABLE_NAME <> 'ingredients' THEN
      RAISE EXCEPTION 'No tienes permiso para esta acción';
    END IF;
    IF TG_OP = 'UPDATE' AND actor = 'cocina' AND TG_TABLE_NAME = 'ingredients' THEN
      IF NEW.name IS DISTINCT FROM OLD.name
         OR NEW.unit IS DISTINCT FROM OLD.unit
         OR NEW.supplier_id IS DISTINCT FROM OLD.supplier_id
         OR NEW.unit_price IS DISTINCT FROM OLD.unit_price
         OR NEW.min_stock IS DISTINCT FROM OLD.min_stock
      THEN
        RAISE EXCEPTION 'No tienes permiso para esta acción';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME IN ('quotes', 'quote_payments', 'purchase_orders', 'purchase_order_items') THEN
    IF actor = 'cocina' THEN
      RAISE EXCEPTION 'No tienes permiso para esta acción';
    END IF;
  ELSIF TG_TABLE_NAME IN ('shopping_lists', 'shopping_list_items') THEN
    IF TG_OP IN ('UPDATE', 'DELETE') AND actor = 'cocina' THEN
      RAISE EXCEPTION 'No tienes permiso para esta acción';
    END IF;
  ELSIF TG_TABLE_NAME = 'company_settings' THEN
    IF actor <> 'admin' THEN
      RAISE EXCEPTION 'No tienes permiso para esta acción';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS crm_enforce_role ON public.company_settings;
CREATE TRIGGER crm_enforce_role BEFORE INSERT OR UPDATE OR DELETE ON public.company_settings
  FOR EACH ROW EXECUTE FUNCTION public.crm_enforce_role();