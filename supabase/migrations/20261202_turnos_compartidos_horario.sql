BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Mantiene los números y los relevos configurados entre semana.
CREATE OR REPLACE FUNCTION public.horario_turnos_para_fecha(p_fecha date)
RETURNS TABLE(numero smallint,nombre text,hora_inicio time,hora_fin time)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH turnos AS (
    SELECT h.*,row_number() OVER (ORDER BY h.hora_inicio,h.numero) AS orden,
      lead(h.hora_inicio) OVER (ORDER BY h.hora_inicio,h.numero) AS siguiente
    FROM public.turnos_horario h
    WHERE h.hora_inicio < time '22:00' AND h.hora_fin > time '05:00'
  )
  SELECT t.numero,t.nombre::text,
    CASE WHEN t.orden=1 THEN time '05:00' ELSE greatest(t.hora_inicio,time '05:00') END,
    coalesce(t.siguiente,time '22:00')
  FROM turnos t WHERE extract(isodow FROM p_fecha) BETWEEN 1 AND 5
  UNION ALL
  SELECT t.numero,CASE WHEN t.orden=1 THEN 'Sábado · mañana' ELSE 'Sábado · tarde' END,
    CASE WHEN t.orden=1 THEN time '06:00' ELSE time '13:00' END,
    CASE WHEN t.orden=1 THEN time '13:00' ELSE time '21:00' END
  FROM turnos t WHERE extract(isodow FROM p_fecha)=6 AND t.orden<=2;
$$;
REVOKE ALL ON FUNCTION public.horario_turnos_para_fecha(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.horario_turnos_para_fecha(date) TO authenticated;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.horario_turnos_para_fecha(date '2026-12-05'))<>2 THEN
    RAISE EXCEPTION 'Se necesitan al menos dos turnos configurados para habilitar los relevos del sábado.';
  END IF;
END;
$$;

-- Evita que una tarea de cierre anterior aplique el horario de entre semana al sábado.
CREATE OR REPLACE FUNCTION public.respetar_hora_cierre_turno()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE fin time;
BEGIN
  IF OLD.estado='abierto' AND NEW.estado='cerrado' AND (NEW.cerrado_por IS NULL OR auth.uid() IS NULL) THEN
    SELECT h.hora_fin INTO fin FROM public.horario_turnos_para_fecha(OLD.fecha) h WHERE h.numero=OLD.numero;
    IF fin IS NOT NULL AND now() < ((OLD.fecha+fin) AT TIME ZONE 'America/Guatemala') THEN RETURN NULL; END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS respetar_hora_cierre_turno ON public.turnos;
CREATE TRIGGER respetar_hora_cierre_turno BEFORE UPDATE OF estado ON public.turnos
  FOR EACH ROW EXECUTE FUNCTION public.respetar_hora_cierre_turno();

CREATE OR REPLACE FUNCTION public.cerrar_turnos_por_horario()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  WITH vencidos AS (
    SELECT t.id,((t.fecha+coalesce(h.hora_fin,time '00:00')) AT TIME ZONE 'America/Guatemala') AS fin
    FROM public.turnos t
    LEFT JOIN LATERAL (
      SELECT s.hora_fin FROM public.horario_turnos_para_fecha(t.fecha) s WHERE s.numero=t.numero
    ) h ON true
    WHERE t.estado='abierto' AND t.fecha <= (now() AT TIME ZONE 'America/Guatemala')::date
      AND now() >= ((t.fecha+coalesce(h.hora_fin,time '00:00')) AT TIME ZONE 'America/Guatemala')
    FOR UPDATE OF t SKIP LOCKED
  )
  UPDATE public.turnos t SET estado='cerrado',cerrado_en=greatest(v.fin,t.abierto_en),cerrado_por=NULL,
    total_asistencias=(SELECT count(*) FROM public.asistencias a WHERE a.turno_id=t.id)
  FROM vencidos v WHERE t.id=v.id;
$$;
REVOKE ALL ON FUNCTION public.cerrar_turnos_por_horario() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.turno_actual()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  ahora_local timestamp := now() AT TIME ZONE 'America/Guatemala';
  horario record;
  turno public.turnos%rowtype;
BEGIN
  IF NOT (coalesce(public.es_admin(),false) OR coalesce(public.es_empleado_activo(),false)) THEN
    RAISE EXCEPTION 'Sin autorización.';
  END IF;
  PERFORM public.cerrar_turnos_por_horario();
  SELECT h.* INTO horario FROM public.horario_turnos_para_fecha(ahora_local::date) h
    WHERE ahora_local::time >= h.hora_inicio AND ahora_local::time < h.hora_fin;
  IF NOT FOUND THEN RETURN jsonb_build_object('fuera_de_horario',true); END IF;

  SELECT * INTO turno FROM public.turnos t WHERE t.fecha=ahora_local::date AND t.numero=horario.numero;
  IF NOT FOUND THEN
    -- Una sola apertura cuando dos cuentas llegan al mismo tiempo.
    PERFORM pg_advisory_xact_lock(hashtextextended('zfc-turno/'||ahora_local::date||'/'||horario.numero,0));
    SELECT * INTO turno FROM public.turnos t WHERE t.fecha=ahora_local::date AND t.numero=horario.numero;
    IF NOT FOUND THEN
      INSERT INTO public.turnos(fecha,numero,estado,abierto_por,abierto_en,total_asistencias)
      VALUES (ahora_local::date,horario.numero,'abierto',auth.uid(),now(),0) RETURNING * INTO turno;
      INSERT INTO public.turnos_eventos(turno_id,tipo,usuario_id,ocurrido_en)
      VALUES (turno.id,'apertura',auth.uid(),now());
    END IF;
  END IF;

  RETURN jsonb_build_object('turno_id',turno.id,'numero',turno.numero,'estado',turno.estado,
    'nombre',horario.nombre,'hora_inicio',horario.hora_inicio,'hora_fin',horario.hora_fin,
    'abierto_por',(SELECT p.nombre_completo FROM public.perfiles p WHERE p.id=turno.abierto_por),
    'abierto_en',turno.abierto_en,'cerrado_en',turno.cerrado_en,'es_mio',turno.abierto_por=auth.uid(),
    'reabierto_por',(SELECT p.nombre_completo FROM public.perfiles p WHERE p.id=turno.reabierto_por),
    'reabierto_en',turno.reabierto_en,
    'total_asistencias',(SELECT count(*) FROM public.asistencias a WHERE a.turno_id=turno.id));
END;
$$;

CREATE OR REPLACE FUNCTION public.abrir_turno()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$ SELECT public.turno_actual() $$;

CREATE OR REPLACE FUNCTION public.cerrar_turno(p_turno_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE turno public.turnos%rowtype;
BEGIN
  IF NOT coalesce(public.es_admin(),false) THEN RAISE EXCEPTION 'Solo Administración puede cerrar un turno antes de tiempo.'; END IF;
  SELECT * INTO turno FROM public.turnos WHERE id=p_turno_id FOR UPDATE;
  IF NOT FOUND OR turno.estado<>'abierto' THEN RAISE EXCEPTION 'El turno ya está cerrado o no existe.'; END IF;
  UPDATE public.turnos SET estado='cerrado',cerrado_por=auth.uid(),cerrado_en=now(),
    total_asistencias=(SELECT count(*) FROM public.asistencias a WHERE a.turno_id=p_turno_id)
    WHERE id=p_turno_id RETURNING * INTO turno;
  INSERT INTO public.turnos_eventos(turno_id,tipo,usuario_id,ocurrido_en)
  VALUES (p_turno_id,'cierre',auth.uid(),now());
  RETURN to_jsonb(turno);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reabrir_turno(p_turno_id bigint,p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  turno public.turnos%rowtype;
  ahora_local timestamp := now() AT TIME ZONE 'America/Guatemala';
BEGIN
  IF NOT coalesce(public.es_admin(),false) THEN RAISE EXCEPTION 'Solo Administración puede reabrir turnos.'; END IF;
  SELECT * INTO turno FROM public.turnos WHERE id=p_turno_id FOR UPDATE;
  IF NOT FOUND OR turno.estado<>'cerrado' THEN RAISE EXCEPTION 'Selecciona un turno cerrado.'; END IF;
  IF turno.fecha<>ahora_local::date OR NOT EXISTS (
    SELECT 1 FROM public.horario_turnos_para_fecha(turno.fecha) h WHERE h.numero=turno.numero
      AND ahora_local::time>=h.hora_inicio AND ahora_local::time<h.hora_fin
  ) THEN RAISE EXCEPTION 'Solo se puede reabrir el turno dentro de su horario.'; END IF;
  UPDATE public.turnos SET estado='abierto',cerrado_en=NULL,cerrado_por=NULL,
    reaperturas=coalesce(reaperturas,0)+1,reabierto_por=auth.uid(),reabierto_en=now()
    WHERE id=p_turno_id RETURNING * INTO turno;
  INSERT INTO public.turnos_eventos(turno_id,tipo,usuario_id,ocurrido_en,nota)
  VALUES (p_turno_id,'reapertura',auth.uid(),now(),nullif(btrim(p_nota),''));
  RETURN to_jsonb(turno);
END;
$$;

-- Actualiza únicamente el origen del horario en las funciones ya instaladas.
DO $$
DECLARE firma regprocedure; definicion text; cambio text;
BEGIN
  FOREACH firma IN ARRAY ARRAY[
    'public.registrar_asistencia(text)'::regprocedure,
    'public.caja_registrar_visita_turno(text,text,bigint)'::regprocedure,
    'public.cobrar_cuenta(uuid,bigint,text,jsonb,jsonb,text)'::regprocedure
  ] LOOP
    definicion := pg_get_functiondef(firma);
    IF definicion LIKE '%public.horario_turnos_para_fecha(%' THEN CONTINUE; END IF;
    cambio := regexp_replace(definicion,'FROM[[:space:]]+(public[.])?turnos_horario([[:space:]])',
      'FROM public.horario_turnos_para_fecha((now() AT TIME ZONE ''America/Guatemala'')::date)\2','gi');
    IF cambio=definicion THEN RAISE EXCEPTION 'No se pudo adaptar el horario de %; no se aplicaron cambios.',firma; END IF;
    EXECUTE cambio;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.turno_actual(),public.abrir_turno(),public.cerrar_turno(bigint),
  public.admin_reabrir_turno(bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.turno_actual(),public.abrir_turno(),public.cerrar_turno(bigint),
  public.admin_reabrir_turno(bigint,text) TO authenticated;

SELECT cron.schedule('zona_fitness_cierre_por_horario','* * * * *','SELECT public.cerrar_turnos_por_horario()');
SELECT public.cerrar_turnos_por_horario();
NOTIFY pgrst, 'reload schema';
COMMIT;
