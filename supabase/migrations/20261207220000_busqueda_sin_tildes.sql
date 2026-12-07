begin;
create or replace function public.normalizar_busqueda(texto text)
returns text language sql immutable set search_path='' as $$
 select lower(translate(texto,'áéíóúüÁÉÍÓÚÜ','aeiouuAEIOUU'));
$$;
CREATE OR REPLACE FUNCTION public.buscar_clientes(p_texto text)
RETURNS TABLE(id text, nombre text, telefono text, vencimiento date, activo boolean, vigente boolean, renovacion_programada date)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  texto text := btrim(coalesce(p_texto, ''));
  patron text;
  fuente public.zona_fitness_datos%rowtype;
BEGIN
  IF NOT (coalesce(public.es_admin(), false) OR coalesce(public.es_empleado_activo(), false)) THEN
    RAISE EXCEPTION 'Sin autorización';
  END IF;
  IF length(texto) < 2 THEN RETURN; END IF;
  patron := '%' || replace(replace(replace(texto, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  SELECT z.* INTO fuente FROM public.zona_fitness_datos z JOIN public.perfiles p ON p.id = z.user_id
    WHERE p.rol = 'admin' ORDER BY p.creado_en, p.id LIMIT 1;
  RETURN QUERY
    SELECT c->>'id', c->>'nombre', coalesce(f.telefono, c->>'telefono'), v.fecha, v.activo,
      (v.activo AND v.fecha IS NOT NULL AND v.fecha >= hoy),
      CASE WHEN c->>'fechaInicio' ~ '^\d{4}-\d{2}-\d{2}$' AND c->>'fechaInicio' > hoy::text THEN (c->>'fechaInicio')::date END
    FROM jsonb_array_elements(coalesce(fuente.clientes, '[]'::jsonb)) c
    LEFT JOIN public.familias_clientes f ON f.directorio = fuente.user_id AND c->>'id' = ANY(f.integrantes)
    CROSS JOIN LATERAL (
      SELECT public.vencimiento_para_asistencia(c, hoy) AS fecha, coalesce((c->>'activo')::boolean, true) AS activo
    ) v
    WHERE c->>'archivado' IS DISTINCT FROM 'true'
      AND (public.normalizar_busqueda(c->>'nombre') ILIKE public.normalizar_busqueda(patron) OR c->>'telefono' ILIKE patron OR f.telefono ILIKE patron)
    ORDER BY c->>'nombre', c->>'id'
    LIMIT 20;
END;
$$;CREATE OR REPLACE FUNCTION public.buscar_visitantes(p_texto text)
RETURNS TABLE (id uuid, nombre text, creado_en timestamptz, visitas_cobradas bigint, ultima_visita timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT (public.es_admin() OR public.es_empleado_activo()) THEN RAISE EXCEPTION 'Sin autorización.'; END IF;
  RETURN QUERY
    SELECT v.id, v.nombre, v.creado_en, count(a.id), max(a.hora)
    FROM public.visitantes v LEFT JOIN public.ventas_asistencias va ON va.visitante_id=v.id
    LEFT JOIN public.asistencias a ON a.id=va.asistencia_id
    WHERE length(btrim(p_texto))>=2 AND strpos(public.normalizar_busqueda(v.nombre),public.normalizar_busqueda(btrim(p_texto)))>0
    GROUP BY v.id ORDER BY v.nombre,max(a.hora) DESC NULLS LAST,v.creado_en DESC,v.id LIMIT 30;
END;
$$;create or replace function public.directorio_visitas_pagadas(p_texto text default '',p_desde integer default 0)
returns table(clase text, clave text, nombre text, visitas bigint, dias bigint, ultima date)
language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.es_admin(),false) then raise exception 'Solo Administración.'; end if;
 return query
 with entradas as (
   select 'visitante'::text tipo,v.id::text id,v.nombre persona,a.fecha
   from public.visitantes v join public.ventas_asistencias va on va.visitante_id=v.id
   join public.asistencias a on a.id=va.asistencia_id
   union all
   select 'cliente',a.cliente_id,a.cliente_nombre,a.fecha from public.asistencias a
   join public.ventas v on a.clave_operacion='visita-membresia/'||v.id::text
   where a.tipo='visita' and v.cliente_id=a.cliente_id
 ), personas as (
   select tipo,id,(array_agg(persona order by fecha desc,persona))[1] persona,count(*) cantidad,
     count(distinct fecha) jornadas,max(fecha) reciente from entradas group by tipo,id
 )
 select tipo,id,persona,cantidad,jornadas,reciente from personas
 where strpos(public.normalizar_busqueda(persona),public.normalizar_busqueda(trim(coalesce(p_texto,''))))>0
 order by jornadas desc,reciente desc,persona,tipo,id limit 51 offset greatest(0,p_desde);
end;
$$;

revoke all on function public.normalizar_busqueda(text) from public,anon;
grant execute on function public.normalizar_busqueda(text) to authenticated;
commit;
