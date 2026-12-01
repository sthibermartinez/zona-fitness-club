BEGIN;

CREATE OR REPLACE FUNCTION public.conservar_bajas_del_directorio()
RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  baja jsonb;
  indice integer;
BEGIN
  IF NEW.clientes IS NOT DISTINCT FROM OLD.clientes
     OR jsonb_typeof(NEW.clientes) IS DISTINCT FROM 'array' THEN
    RETURN NEW;
  END IF;

  -- Una pestaña con una copia anterior no debe restaurar fichas eliminadas.
  FOR baja IN SELECT value FROM jsonb_array_elements(OLD.clientes) WHERE value->>'eliminado' = 'true' LOOP
    SELECT (c.ordinality - 1)::int INTO indice
      FROM jsonb_array_elements(NEW.clientes) WITH ORDINALITY c(value, ordinality)
      WHERE c.value->>'id' = baja->>'id';
    IF NOT FOUND THEN
      NEW.clientes := NEW.clientes || jsonb_build_array(baja);
    ELSIF NEW.clientes->indice IS DISTINCT FROM baja THEN
      NEW.clientes := jsonb_set(NEW.clientes, ARRAY[indice::text], baja);
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS conservar_bajas_del_directorio ON public.zona_fitness_datos;
CREATE TRIGGER conservar_bajas_del_directorio BEFORE UPDATE OF clientes ON public.zona_fitness_datos
FOR EACH ROW EXECUTE FUNCTION public.conservar_bajas_del_directorio();

CREATE OR REPLACE FUNCTION public.eliminar_ficha_cliente(p_cliente text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  titular uuid := auth.uid();
  directorio jsonb;
  ficha jsonb;
  indice integer;
  historial jsonb := '[]'::jsonb;
  baja jsonb;
BEGIN
  IF titular IS NULL OR NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo Administración puede eliminar fichas de clientes.';
  END IF;

  SELECT clientes INTO directorio FROM public.zona_fitness_datos WHERE user_id = titular FOR UPDATE;
  SELECT c.value, (c.ordinality - 1)::int INTO ficha, indice
    FROM jsonb_array_elements(directorio) WITH ORDINALITY c(value, ordinality)
    WHERE c.value->>'id' = p_cliente;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró este cliente en tu directorio.';
  END IF;
  IF ficha->>'eliminado' = 'true' THEN
    RETURN ficha;
  END IF;

  IF jsonb_typeof(ficha->'historialMembresias') = 'array' THEN
    historial := ficha->'historialMembresias';
  END IF;
  IF jsonb_array_length(historial) = 0 AND nullif(ficha->>'fechaInicio', '') IS NOT NULL THEN
    historial := jsonb_build_array(jsonb_build_object(
      'id', 'inicial-' || p_cliente, 'fechaInicio', ficha->'fechaInicio',
      'fechaFin', ficha->'vencimiento', 'tipo', ficha->'tipo', 'precio', ficha->'precio',
      'metodoPago', ficha->'metodoPago', 'promocion', coalesce(ficha->>'promocion', ''),
      'fechaPago', ficha->'fechaInicio', 'modalidad', 'Inscripción inicial'
    ));
  END IF;

  baja := jsonb_build_object('id', ficha->'id', 'activo', false, 'archivado', true,
    'eliminado', true, 'historialMembresias', historial);
  IF jsonb_array_length(historial) > 0 THEN
    baja := baja || jsonb_build_object('nombre', ficha->'nombre', 'telefono', ficha->'telefono');
  END IF;

  UPDATE public.zona_fitness_datos
    SET clientes = jsonb_set(directorio, ARRAY[indice::text], baja), updated_at = now()
    WHERE user_id = titular;
  RETURN baja;
END;
$$;

REVOKE ALL ON FUNCTION public.eliminar_ficha_cliente(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eliminar_ficha_cliente(text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
