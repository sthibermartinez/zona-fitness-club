begin;
create or replace function public.normalizar_apellidos(nombre text)
returns text language plpgsql immutable set search_path='' as $$
declare salida text:=nombre; clave text; canonico text;
begin
 if nombre is null then return null; end if;
 for clave,canonico in select * from (values
  ('alvarez','Álvarez'),('benitez','Benítez'),('caceres','Cáceres'),('cardenas','Cárdenas'),
  ('davila','Dávila'),('diaz','Díaz'),('dominguez','Domínguez'),('fernandez','Fernández'),
  ('garcia','García'),('gomez','Gómez'),('gonzalez','González'),('hernandez','Hernández'),
  ('jimenez','Jiménez'),('lopez','López'),('marin','Marín'),('martinez','Martínez'),
  ('mendez','Méndez'),('munoz','Muñoz'),('nunez','Núñez'),('perez','Pérez'),
  ('ramirez','Ramírez'),('rodriguez','Rodríguez'),('sanchez','Sánchez'),
  ('vasquez','Vásquez'),('velasquez','Velásquez')
 ) as d(clave,canonico) loop
   salida:=regexp_replace(salida,'\m'||clave||'\M',canonico,'gi');
 end loop;
 return salida;
end $$;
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
      AND (public.normalizar_apellidos(c->>'nombre') ILIKE public.normalizar_apellidos(patron) OR c->>'telefono' ILIKE patron OR f.telefono ILIKE patron)
    ORDER BY c->>'nombre', c->>'id'
    LIMIT 20;
END;
$$;

CREATE OR REPLACE FUNCTION public.buscar_visitantes(p_texto text)
RETURNS TABLE (id uuid, nombre text, creado_en timestamptz, visitas_cobradas bigint, ultima_visita timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT (public.es_admin() OR public.es_empleado_activo()) THEN RAISE EXCEPTION 'Sin autorización.'; END IF;
  RETURN QUERY
    SELECT v.id, v.nombre, v.creado_en, count(a.id), max(a.hora)
    FROM public.visitantes v LEFT JOIN public.ventas_asistencias va ON va.visitante_id=v.id
    LEFT JOIN public.asistencias a ON a.id=va.asistencia_id
    WHERE length(btrim(p_texto))>=2 AND strpos(public.normalizar_apellidos(v.nombre),public.normalizar_apellidos(btrim(p_texto)))>0
    GROUP BY v.id ORDER BY v.nombre,max(a.hora) DESC NULLS LAST,v.creado_en DESC,v.id LIMIT 30;
END;
$$;

create or replace function public.normalizar_nombre_visitante_trigger()
returns trigger language plpgsql set search_path='' as $$
begin new.nombre:=public.normalizar_apellidos(new.nombre); return new; end $$;
drop trigger if exists normalizar_visitante_nombre on public.visitantes;
create trigger normalizar_visitante_nombre before insert or update of nombre on public.visitantes
for each row execute function public.normalizar_nombre_visitante_trigger();
create or replace function public.normalizar_nombre_medicion_trigger()
returns trigger language plpgsql set search_path='' as $$
begin new.nombre_persona:=public.normalizar_apellidos(new.nombre_persona); return new; end $$;
drop trigger if exists normalizar_medicion_nombre on public.mediciones_corporales;
create trigger normalizar_medicion_nombre before insert or update of nombre_persona on public.mediciones_corporales
for each row execute function public.normalizar_nombre_medicion_trigger();
create or replace function public.normalizar_nombres_directorio_trigger()
returns trigger language plpgsql set search_path='' as $$
begin
 new.clientes:=coalesce((select jsonb_agg(jsonb_set(c,'{nombre}',to_jsonb(public.normalizar_apellidos(c->>'nombre'))))
   from jsonb_array_elements(coalesce(new.clientes,'[]'::jsonb)) c),'[]'::jsonb);
 return new;
end $$;
drop trigger if exists normalizar_nombres_directorio on public.zona_fitness_datos;
create trigger normalizar_nombres_directorio before insert or update of clientes on public.zona_fitness_datos
for each row execute function public.normalizar_nombres_directorio_trigger();
update public.zona_fitness_datos z set clientes=coalesce((select jsonb_agg(jsonb_set(c,'{nombre}',to_jsonb(public.normalizar_apellidos(c->>'nombre')))) from jsonb_array_elements(coalesce(z.clientes,'[]'::jsonb)) c),'[]'::jsonb);
update public.visitantes set nombre=public.normalizar_apellidos(nombre);
update public.mediciones_corporales set nombre_persona=public.normalizar_apellidos(nombre_persona) where nombre_persona is not null;
revoke all on function public.normalizar_apellidos(text),public.normalizar_nombre_visitante_trigger(),public.normalizar_nombre_medicion_trigger(),public.normalizar_nombres_directorio_trigger() from public,anon,authenticated;
grant execute on function public.normalizar_apellidos(text) to authenticated;
commit;
