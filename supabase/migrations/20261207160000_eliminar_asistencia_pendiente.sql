begin;
create or replace function public.eliminar_asistencia_pendiente(p_id bigint,p_nombre text)
returns void language plpgsql security definer set search_path='' as $$
declare
  pendiente public.entradas_sin_ficha;
  turno bigint;
begin
  if auth.uid() is distinct from '957283e7-1a4b-46b9-a1dd-81b941b10a92'::uuid
     or not exists(select from public.perfiles where id=auth.uid() and activo and rol='admin') then
    raise exception 'Solo la cuenta titular puede eliminar esta asistencia.';
  end if;
  select * into pendiente from public.entradas_sin_ficha where asistencia_id=p_id for update;
  if not found or pendiente.revisada is not null or pendiente.nombre is distinct from p_nombre then
    raise exception 'El registro cambió o ya no está pendiente. Actualiza Inicio.';
  end if;
  select t.id into turno from public.turnos t join public.asistencias a on a.turno_id=t.id
    where a.id=p_id and a.cliente_id like 'sin-ficha:%' for update of t;
  if not found then raise exception 'Esta asistencia ya no corresponde a una entrada sin ficha.'; end if;
  delete from public.asistencias where id=p_id;
  update public.turnos set total_asistencias=(select count(*) from public.asistencias where turno_id=turno) where id=turno;
end;
$$;
revoke all on function public.eliminar_asistencia_pendiente(bigint,text) from public,anon;
grant execute on function public.eliminar_asistencia_pendiente(bigint,text) to authenticated;
commit;
