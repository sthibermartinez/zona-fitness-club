begin;

create or replace function public.directorio_visitas_pagadas(p_texto text default '',p_desde integer default 0)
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
 where strpos(lower(persona),lower(trim(coalesce(p_texto,''))))>0
 order by jornadas desc,reciente desc,persona,tipo,id limit 51 offset greatest(0,p_desde);
end;
$$;
create or replace function public.corregir_visitante(p_id uuid,p_anterior text,p_nombre text,p_unir uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare nuevo text:=trim(regexp_replace(p_nombre,'[[:space:]]+',' ','g'));
begin
 if not coalesce(public.es_admin(),false) then raise exception 'Solo Administración.'; end if;
 perform id from public.visitantes where id in (p_id,p_unir) order by id for update;
 if not exists(select from public.visitantes where id=p_id and nombre=p_anterior) then raise exception 'La ficha cambió. Actualiza la lista.'; end if;
 if p_unir is not null then
   if p_unir=p_id then raise exception 'Selecciona otra ficha.'; end if;
   select nombre into nuevo from public.visitantes where id=p_unir and nombre=p_nombre;
   if not found then raise exception 'La ficha de destino cambió. Actualiza la lista.'; end if;
 elsif nuevo is null or length(nuevo)>100 or nuevo !~ '[[:alpha:]].* [[:alpha:]]' then
   raise exception 'Escribe el nombre y apellido (máximo 100 caracteres).';
 end if;
 update public.asistencias a set cliente_nombre=nuevo from public.ventas_asistencias va
 where va.asistencia_id=a.id and va.visitante_id=p_id;
 update public.ventas set nombre_comprador=nuevo,visitante_id=coalesce(p_unir,p_id) where visitante_id=p_id;
 if p_unir is null then update public.visitantes set nombre=nuevo where id=p_id;
 else
   update public.ventas_asistencias set visitante_id=p_unir where visitante_id=p_id;
   delete from public.visitantes where id=p_id;
 end if;
end;
$$;
revoke all on function public.directorio_visitas_pagadas(text,integer),public.corregir_visitante(uuid,text,text,uuid) from public,anon;
grant execute on function public.directorio_visitas_pagadas(text,integer),public.corregir_visitante(uuid,text,text,uuid) to authenticated;


create or replace function public.corregir_visitante(p_id uuid,p_anterior text,p_nombre text,p_unir uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare nuevo text:=trim(regexp_replace(p_nombre,'[[:space:]]+',' ','g'));
begin
 if auth.uid() is distinct from '957283e7-1a4b-46b9-a1dd-81b941b10a92'::uuid or not exists
    (select from public.perfiles where id=auth.uid() and activo and rol='admin') then
    raise exception 'Solo la cuenta titular puede modificar este registro.';
  end if;
 perform id from public.visitantes where id in (p_id,p_unir) order by id for update;
 if not exists(select from public.visitantes where id=p_id and nombre=p_anterior) then raise exception 'La ficha cambió. Actualiza la lista.'; end if;
 if p_unir is not null then
   if p_unir=p_id then raise exception 'Selecciona otra ficha.'; end if;
   select nombre into nuevo from public.visitantes where id=p_unir and nombre=p_nombre;
   if not found then raise exception 'La ficha de destino cambió. Actualiza la lista.'; end if;
 elsif nuevo is null or length(nuevo)>100 or nuevo !~ '[[:alpha:]].* [[:alpha:]]' then
   raise exception 'Escribe el nombre y apellido (máximo 100 caracteres).';
 end if;
 update public.asistencias a set cliente_nombre=nuevo from public.ventas_asistencias va
 where va.asistencia_id=a.id and va.visitante_id=p_id;
 update public.ventas set nombre_comprador=nuevo,visitante_id=coalesce(p_unir,p_id) where visitante_id=p_id;
 if p_unir is null then update public.visitantes set nombre=nuevo where id=p_id;
 else
   update public.ventas_asistencias set visitante_id=p_unir where visitante_id=p_id;
   delete from public.visitantes where id=p_id;
 end if;
end;
$$;
create or replace function public.completar_entrada(p_entrada bigint,p_existente text,p_datos jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  entrada public.entradas_sin_ficha;
  fichas jsonb;
  ficha jsonb;
  telefono text := trim(p_datos->>'telefono');
  nombre text := trim(p_datos->>'nombre');
  directorio uuid;
begin
  if not exists(select from public.perfiles where id=auth.uid() and activo and rol='admin') then raise exception 'Solo Administración puede completar la ficha.'; end if;
  select z.user_id,z.clientes into directorio,fichas from public.zona_fitness_datos z
    join public.perfiles p on p.id=z.user_id where p.rol='admin'
    order by p.creado_en,p.id limit 1 for update of z;
  if directorio is null then raise exception 'No se encontró el directorio de recepción.'; end if;
  select * into strict entrada from public.entradas_sin_ficha where asistencia_id=p_entrada for update;
  if entrada.revisada is not null then raise exception 'Esta asistencia ya se revisó. Actualiza Inicio.'; end if;
  if p_existente is not null then
    select c into ficha from jsonb_array_elements(fichas) c where c->>'id'=p_existente and c->>'archivado' is distinct from 'true' and c->>'eliminado' is distinct from 'true';
    if ficha is null then raise exception 'No se encontró la ficha.'; end if;
  else
    if coalesce(nombre,'') !~ '[[:alpha:]].* [[:alpha:]]' or coalesce(telefono,'') !~ '^[0-9]{8}$'
       or coalesce(p_datos->>'tipo','') not in ('Mensual','Quincenal')
       or nullif(p_datos->>'fechaInicio','') is null or nullif(p_datos->>'vencimiento','') is null
       or (p_datos->>'vencimiento')::date < (p_datos->>'fechaInicio')::date then
       raise exception 'Verifica el nombre, teléfono y fechas de la membresía.'; end if;
    if exists(select from jsonb_array_elements(fichas) c where c->>'telefono'=telefono and c->>'archivado' is distinct from 'true') then
       raise exception 'El teléfono ya tiene ficha. Revisa el directorio o el grupo familiar.'; end if;
    ficha := jsonb_build_object('id',gen_random_uuid(),'nombre',nombre,'telefono',telefono,'tipo',p_datos->>'tipo',
      'fechaInicio',(p_datos->>'fechaInicio')::date,'vencimiento',(p_datos->>'vencimiento')::date,
      'activo',true,'historialMembresias','[]'::jsonb,'recordatoriosEnviados','[]'::jsonb,
      'precio',case when p_datos->>'tipo'='Mensual' then 200 else 125 end);
    update public.zona_fitness_datos set clientes=coalesce(fichas,'[]'::jsonb)||jsonb_build_array(ficha), updated_at=now() where user_id=directorio;
  end if;
  update public.asistencias set cliente_id=ficha->>'id',cliente_nombre=ficha->>'nombre' where id=p_entrada;
  update public.entradas_sin_ficha set revisada=now() where asistencia_id=p_entrada;
  return ficha || jsonb_build_object('_directorio_propio',directorio=auth.uid());
exception when unique_violation then raise exception 'Esta ficha ya tiene una asistencia en el turno. Revisa el registro antes de continuar.';
end;
$$;
revoke all on function public.completar_entrada(bigint,text,jsonb) from public,anon;
grant execute on function public.completar_entrada(bigint,text,jsonb) to authenticated;
create or replace function public.opciones_ficha_recepcion()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select from public.perfiles where id=auth.uid() and activo and rol='admin') then raise exception 'Solo Administración puede completar la ficha.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',c->>'id','nombre',c->>'nombre','telefono',c->>'telefono') order by c->>'nombre'),'[]'::jsonb)
    from (select z.clientes from public.zona_fitness_datos z join public.perfiles p on p.id=z.user_id
      where p.rol='admin' order by p.creado_en,p.id limit 1) d
    cross join lateral jsonb_array_elements(d.clientes) c
    where c->>'archivado' is distinct from 'true' and c->>'eliminado' is distinct from 'true');
end;
$$;
revoke all on function public.opciones_ficha_recepcion() from public,anon;
grant execute on function public.opciones_ficha_recepcion() to authenticated;
revoke update(revisada) on public.entradas_sin_ficha from authenticated;

commit;
