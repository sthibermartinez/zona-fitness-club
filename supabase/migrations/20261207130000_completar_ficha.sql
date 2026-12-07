begin;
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
  if not coalesce(public.es_admin(),false) then raise exception 'Solo Administración puede completar la ficha.'; end if;
  select z.user_id,z.clientes into directorio,fichas from public.zona_fitness_datos z
    join public.perfiles p on p.id=z.user_id where p.rol='admin'
    order by p.creado_en,p.id limit 1 for update of z;
  if directorio is distinct from auth.uid() then raise exception 'Utiliza la cuenta administradora del directorio de recepción.'; end if;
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
  return ficha;
exception when unique_violation then raise exception 'Esta ficha ya tiene una asistencia en el turno. Revisa el registro antes de continuar.';
end;
$$;
revoke all on function public.completar_entrada(bigint,text,jsonb) from public,anon;
grant execute on function public.completar_entrada(bigint,text,jsonb) to authenticated;
commit;
