-- O aviso de cupão novo mostra também o desconto máximo (ex.: «10% (até 5 000 Kz)»), para não prometer mais do que o cupão dá.
do $m$
declare
  d  text;
  d2 text;
begin
  d := pg_get_functiondef('public.admin_coupon_audience(uuid,text,uuid[],boolean)'::regprocedure);
  d2 := replace(d,
$a$trim_scale(c.value)::text || '%' else$a$,
$b$trim_scale(c.value)::text || '%' || case when c.max_discount is not null then ' (até ' || private.kz(c.max_discount) || ')' else '' end else$b$);
  if d2 = d then raise exception 'admin_coupon_audience: ponto de inserção não encontrado'; end if;
  execute d2;
end $m$;
