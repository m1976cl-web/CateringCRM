-- Configuración compartida de la empresa para cotizaciones, IVA y condiciones.
CREATE TABLE IF NOT EXISTS public.company_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name varchar(200) NOT NULL DEFAULT '',
  phone varchar(40) NOT NULL DEFAULT '',
  email varchar(160) NOT NULL DEFAULT '',
  address varchar(300) NOT NULL DEFAULT '',
  quote_notes text NOT NULL DEFAULT 'Cotización válida por el plazo indicado. Precio sujeto a cambios de menú.',
  quote_validity_days integer NOT NULL DEFAULT 15,
  add_iva boolean NOT NULL DEFAULT true,
  iva_rate double precision NOT NULL DEFAULT 19,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "team_session_all" ON public.company_settings;
CREATE POLICY "team_session_all" ON public.company_settings
  FOR ALL TO anon, authenticated
  USING (public.crm_is_team_member())
  WITH CHECK (public.crm_is_team_member());

CREATE OR REPLACE FUNCTION public.crm_quote_public(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, internal
AS $$
DECLARE
  q public.quotes%ROWTYPE;
  ev public.events%ROWTYPE;
  c public.clients%ROWTYPE;
  cfg public.company_settings%ROWTYPE;
  has_cfg boolean;
  history jsonb;
  replaced boolean;
BEGIN
  IF btrim(coalesce(p_token, '')) = '' THEN
    RAISE EXCEPTION 'Enlace no válido';
  END IF;
  SELECT * INTO q FROM public.quotes WHERE public_token = p_token;
  IF q.id IS NULL THEN
    RAISE EXCEPTION 'Cotización no encontrada';
  END IF;
  SELECT * INTO ev FROM public.events WHERE id = q.event_id;
  SELECT * INTO c FROM public.clients WHERE id = ev.client_id;
  SELECT * INTO cfg FROM public.company_settings WHERE id = 1;
  has_cfg := FOUND;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'version', s.version,
    'quoteDate', s.quote_date,
    'total', s.total,
    'status', s.status
  ) ORDER BY s.version), '[]'::jsonb)
  INTO history
  FROM public.quotes s
  WHERE s.event_id = q.event_id;
  replaced := EXISTS (
    SELECT 1 FROM public.quotes s
    WHERE s.event_id = q.event_id AND s.version > q.version
  );
  RETURN jsonb_build_object(
    'id', q.id,
    'quoteNumber', q.quote_number,
    'quoteDate', q.quote_date,
    'items', q.items,
    'total', q.total,
    'notes', q.notes,
    'status', q.status,
    'version', q.version,
    'validUntil', q.valid_until,
    'superseded', replaced,
    'history', history,
    'eventTitle', ev.title,
    'eventDate', ev.event_date,
    'location', ev.location,
    'attendees', ev.attendees,
    'clientName', c.name,
    'clientCompany', c.company,
    'company', jsonb_build_object(
      'companyName', CASE WHEN has_cfg THEN cfg.company_name ELSE '' END,
      'phone', CASE WHEN has_cfg THEN cfg.phone ELSE '' END,
      'email', CASE WHEN has_cfg THEN cfg.email ELSE '' END,
      'address', CASE WHEN has_cfg THEN cfg.address ELSE '' END,
      'quoteNotes', CASE WHEN has_cfg THEN cfg.quote_notes ELSE 'Cotización válida por el plazo indicado. Precio sujeto a cambios de menú.' END,
      'quoteValidityDays', CASE WHEN has_cfg THEN cfg.quote_validity_days ELSE 15 END,
      'addIva', CASE WHEN has_cfg THEN cfg.add_iva ELSE true END,
      'ivaRate', CASE WHEN has_cfg THEN cfg.iva_rate ELSE 19 END
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.crm_quote_public(text) TO anon, authenticated;
