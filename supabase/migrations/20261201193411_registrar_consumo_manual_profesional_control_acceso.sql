-- Database function installed and verified on 2026-12-01; service_role only.
CREATE OR REPLACE FUNCTION public.registrar_consumo_manual_profesional(p_operacion_id uuid, p_bono_id uuid, p_consumidas_antes integer, p_profesional_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  bono public.bonos_cliente%ROWTYPE;
  profesional_role text;
  existing_bono uuid;
  existing_creator uuid;
  today_madrid date := (now() AT TIME ZONE 'Europe/Madrid')::date;
BEGIN
  IF p_operacion_id IS NULL OR p_bono_id IS NULL OR p_profesional_id IS NULL
     OR p_consumidas_antes IS NULL OR p_consumidas_antes < 0 OR p_consumidas_antes > 999 THEN
    RAISE EXCEPTION 'invalid_manual_consumption' USING ERRCODE = 'P0001';
  END IF;

  SELECT role INTO profesional_role
  FROM public.profiles
  WHERE id = p_profesional_id AND activo IS TRUE
    AND role IN ('administrador', 'profesional');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'professional_not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT bono_cliente_id, created_by INTO existing_bono, existing_creator
  FROM public.consumos_bono WHERE id = p_operacion_id;
  IF FOUND THEN
    IF existing_bono <> p_bono_id OR existing_creator IS DISTINCT FROM p_profesional_id THEN
      RAISE EXCEPTION 'id_conflict' USING ERRCODE = 'P0001';
    END IF;
    RETURN 'ya_registrada';
  END IF;

  SELECT * INTO bono FROM public.bonos_cliente WHERE id = p_bono_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'bonus_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF profesional_role = 'profesional' AND NOT EXISTS (
    SELECT 1 FROM public.profesional_clientes pc
    WHERE pc.profesional_id = p_profesional_id
      AND pc.cliente_id = bono.cliente_id
      AND pc.activo IS TRUE
  ) THEN
    RAISE EXCEPTION 'professional_not_authorized' USING ERRCODE = 'P0001';
  END IF;

  -- Retest after taking the row lock, to safely retry timed-out requests.
  SELECT bono_cliente_id, created_by INTO existing_bono, existing_creator
  FROM public.consumos_bono WHERE id = p_operacion_id;
  IF FOUND THEN
    IF existing_bono <> p_bono_id OR existing_creator IS DISTINCT FROM p_profesional_id THEN
      RAISE EXCEPTION 'id_conflict' USING ERRCODE = 'P0001';
    END IF;
    RETURN 'ya_registrada';
  END IF;

  IF bono.created_by IS NOT NULL OR bono.precio_eur <> 0 THEN
    RAISE EXCEPTION 'bono_not_local' USING ERRCODE = 'P0001';
  END IF;
  IF bono.sesiones_consumidas <> p_consumidas_antes THEN
    RAISE EXCEPTION 'saldo_desactualizado' USING ERRCODE = 'P0001';
  END IF;
  IF bono.estado <> 'activo' OR bono.fecha_inicio > today_madrid OR bono.fecha_fin < today_madrid
     OR bono.sesiones_consumidas >= bono.sesiones_totales THEN
    RAISE EXCEPTION 'bono_no_consumible' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.consumos_bono (
    id, bono_cliente_id, sesion_id, cantidad, concepto, fecha, created_by
  ) VALUES (
    p_operacion_id, p_bono_id, NULL, 1,
    'Sesión registrada manualmente desde panel profesional',
    today_madrid, p_profesional_id
  );
  UPDATE public.bonos_cliente SET
    sesiones_consumidas = bono.sesiones_consumidas + 1,
    estado = CASE WHEN bono.sesiones_consumidas + 1 >= bono.sesiones_totales
                  THEN 'agotado' ELSE 'activo' END
  WHERE id = p_bono_id;
  RETURN 'registrada';
END;
$function$

REVOKE ALL ON FUNCTION public.registrar_consumo_manual_profesional(uuid,uuid,integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_consumo_manual_profesional(uuid,uuid,integer,uuid) TO service_role;
