begin;
create or replace function public.editar_nombre_asistencia_pendiente(p_id bigint,p_anterior text,p_nombre text)
returns void language plpgsql security definer set search_path='' as $$
declare
  nombre_nuevo text := trim(regexp_replace(p_nombre,'[[:space:]]+',' ','g'));
  pendiente public.entradas_sin_ficha;
begin
  if auth.uid() is distinct from '957283e7-1a4b-46b9-a1dd-81b941b10a92'::uuid
     or not exists(select from public.perfiles where id=auth.uid() and activo and rol='admin') then
    raise exception 'Solo la cuenta titular puede editar esta asistencia.';
  end if;
  if nombre_nuevo is null or length(nombre_nuevo)>120 or nombre_nuevo !~ '[[:alpha:]].* [[:alpha:]]' then
    raise exception 'Escribe el nombre y apellido.';
  end if;
  select * into pendiente from public.entradas_sin_ficha where asistencia_id=p_id for update;
  if not found or pendiente.revisada is not null or pendiente.nombre is distinct from p_anterior then
    raise exception 'La asistencia cambió o ya tiene ficha. Actualiza Inicio.';
  end if;
  update public.asistencias set cliente_nombre=nombre_nuevo,
    cliente_id='sin-ficha:'||turno_id||':'||md5(lower(nombre_nuevo)),
    clave_operacion='sin-ficha:'||turno_id||':'||md5(lower(nombre_nuevo))
    where id=p_id;
  update public.entradas_sin_ficha set nombre=nombre_nuevo where asistencia_id=p_id;
exception when unique_violation then raise exception 'Ya existe una entrada con ese nombre en el turno.';
end;
$$;
revoke all on function public.editar_nombre_asistencia_pendiente(bigint,text,text) from public,anon;
grant execute on function public.editar_nombre_asistencia_pendiente(bigint,text,text) to authenticated;
commit;
