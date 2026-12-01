-- Idempotent one-way manual consumption, applied to production 2026-12-01.
-- Security invoker with EXECUTE restricted to service_role only.
CREATE OR REPLACE FUNCTION public.registrar_consumo_manual_local(
  p_operacion_id uuid,
  p_bono_id uuid,
  p_consumidas_antes integer
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  b public.bonos_cliente%ROWTYPE;
  existing_bono uuid;
  local_today date := (now() AT TIME ZONE 'Europe/Madrid')::date;
BEGIN
  IF p_operacion_id IS NULL OR p_bono_id IS NULL
     OR p_consumidas_antes IS NULL OR p_consumidas_antes < 0 OR p_consumidas_antes > 999 THEN
     RAISE EXCEPTION 'invalid_manual_consumption' USING ERRCODE = 'P0001';
  END IF;
  SELECT bono_cliente_id INTO existing_bono
  FROM public.consumos_bono WHERE id = p_operacion_id;
  IF FOUND THEN
    IF existing_bono <> p_bono_id THEN
      RAISE EXCEPTION 'id_conflict' USING ERRCODE = 'P0001';
    END IF;
    RETURN 'ya_registrada';
  END IF;
  SELECT * INTO b FROM public.bonos_cliente WHERE id = p_bono_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'bonus_not_found' USING ERRCODE = 'P0001';
  END IF;
  SELECT bono_cliente_id INTO existing_bono
  FROM public.consumos_bono WHERE id = p_operacion_id;
  IF FOUND THEN
    IF existing_bono <> p_bono_id THEN
      RAISE EXCEPTION 'id_conflict' USING ERRCODE = 'P0001';
    END IF;
    RETURN 'ya_registrada';
  END IF;
  IF b.sesiones_consumidas <> p_consumidas_antes THEN
    RAISE EXCEPTION 'saldo_desactualizado' USING ERRCODE = 'P0001';
  END IF;
  IF b.estado <> 'activo' OR b.fecha_inicio > local_today OR b.fecha_fin < local_today
     OR b.sesiones_consumidas >= b.sesiones_totales THEN
    RAISE EXCEPTION 'bono_no_consumible' USING ERRCODE = 'P0001';
  END IF;
  IF b.created_by IS NOT NULL OR b.precio_eur <> 0 THEN
    RAISE EXCEPTION 'bono_no_local' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.consumos_bono (
    id, bono_cliente_id, sesion_id, cantidad, concepto, fecha, created_by
  ) VALUES (
    p_operacion_id, p_bono_id, NULL, 1,
    'Sesión registrada desde Gestión Local', local_today, NULL
  );
  UPDATE public.bonos_cliente SET
    sesiones_consumidas = b.sesiones_consumidas + 1,
    estado = CASE WHEN b.sesiones_consumidas + 1 >= b.sesiones_totales
                 THEN 'agotado' ELSE 'activo' END
  WHERE id = p_bono_id;
  RETURN 'registrada';
END;
$function$;
REVOKE ALL ON FUNCTION public.registrar_consumo_manual_local(uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_consumo_manual_local(uuid, uuid, integer)
  TO service_role;
