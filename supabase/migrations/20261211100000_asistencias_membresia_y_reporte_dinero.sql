begin;

-- Una sola asistencia incluida por membresía al día. Las visitas pagadas y
-- las entradas sin ficha no participan en este bloqueo.
create or replace function public.impedir_asistencia_repetida()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  es_visita boolean := coalesce(new.tipo = 'visita', false)
    or coalesce(new.cliente_id like 'sin-ficha:%', false);
begin
  if es_visita or new.cliente_id is null or new.fecha is null then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.fecha::text || ':' || new.cliente_id, 0)
  );

  if exists (
    select 1
    from public.asistencias a
    where a.fecha = new.fecha
      and a.cliente_id = new.cliente_id
      and coalesce(a.tipo, '') <> 'visita'
      and a.cliente_id not like 'sin-ficha:%'
      and a.id is distinct from new.id
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'Ya tiene registrada una asistencia hoy.';
  end if;
  return new;
end;
$$;

revoke all on function public.impedir_asistencia_repetida() from public, anon, authenticated;
drop trigger if exists asistencias_impedir_repetidas on public.asistencias;
create trigger asistencias_impedir_repetidas
before insert or update of cliente_id, fecha, tipo on public.asistencias
for each row execute function public.impedir_asistencia_repetida();

-- Permite cobrar una visita de Q15 a un miembro activo solo si ya usó
-- la asistencia incluida hoy. Los visitantes siguen pagando cada visita.
create or replace function public.cobrar_visita_cliente_vencido(
  p_operacion uuid, p_turno_id bigint, p_cliente_id text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  operador uuid := auth.uid();
  hoy date := (now() at time zone 'America/Guatemala')::date;
  ficha jsonb;
  vencimiento date;
  ya_asistio_con_membresia boolean;
  clave text := 'visita-membresia/' || p_operacion::text;
  anterior public.asistencias%rowtype;
  lineas jsonb := '[{"nombre":"Visita adicional","cantidad":1,"precio_unitario":15}]';
  comprador jsonb := jsonb_build_object('cliente_id',p_cliente_id);
  detalle text := 'Visita pagada por membresía vencida o entrada adicional';
  resultado jsonb;
begin
  if not coalesce(public.es_empleado_activo(),false) then
    raise exception 'Solo un instructor activo puede registrar este cobro.';
  end if;
  if p_operacion is null or p_turno_id is null or nullif(btrim(p_cliente_id),'') is null then
    raise exception 'Selecciona un cliente y un turno abierto.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_operacion::text,0));
  select a.* into anterior from public.asistencias a where a.clave_operacion = clave;
  if found then
    if anterior.instructor_id is distinct from operador or anterior.turno_id is distinct from p_turno_id
       or anterior.cliente_id is distinct from p_cliente_id then
      raise exception 'La referencia corresponde a otro cobro.';
    end if;
    perform 1 from public.ventas v where v.id = p_operacion and v.cliente_id = p_cliente_id;
    if not found then raise exception 'El cobro asociado ya no está disponible. Consulta a Administración.'; end if;
    return public.cobrar_cuenta(p_operacion,p_turno_id,'Efectivo',lineas,comprador,detalle);
  end if;
  if exists (select 1 from public.ventas where id = p_operacion) then
    raise exception 'La referencia corresponde a otro cobro.';
  end if;

  with directorio as (
    select z.clientes from public.zona_fitness_datos z join public.perfiles p on p.id = z.user_id
    where p.rol = 'admin' order by p.creado_en,p.id limit 1 for share of z
  )
  select c.value into ficha from directorio
    cross join lateral jsonb_array_elements(directorio.clientes) c
    where c.value->>'id' = p_cliente_id;
  if not found or ficha->>'archivado' = 'true' or not coalesce((ficha->>'activo')::boolean,true) then
    raise exception 'Esta ficha requiere revisión de Administración.';
  end if;

  vencimiento := public.vencimiento_para_asistencia(ficha,hoy);
  if vencimiento is null then raise exception 'Esta membresía requiere revisión de Administración.'; end if;
  select exists (
    select 1 from public.asistencias a
    where a.cliente_id = p_cliente_id and a.fecha = hoy and coalesce(a.tipo,'') <> 'visita'
  ) into ya_asistio_con_membresia;
  if vencimiento >= hoy and not ya_asistio_con_membresia then
    raise exception 'La membresía está vigente y todavía no registra su asistencia de hoy.';
  end if;

  perform 1 from public.turnos where id = p_turno_id and estado = 'abierto' for update;
  if not found then raise exception 'Selecciona un turno abierto.'; end if;

  resultado := public.cobrar_cuenta(p_operacion,p_turno_id,'Efectivo',lineas,comprador,detalle);
  insert into public.asistencias (cliente_id,cliente_nombre,turno_id,instructor_id,fecha,tipo,clave_operacion,nota)
  values (p_cliente_id,ficha->>'nombre',p_turno_id,operador,hoy,'visita',clave,detalle);
  return resultado;
end;
$$;

revoke all on function public.cobrar_visita_cliente_vencido(uuid,bigint,text) from public, anon, authenticated;
grant execute on function public.cobrar_visita_cliente_vencido(uuid,bigint,text) to authenticated;

notify pgrst, 'reload schema';
commit;
