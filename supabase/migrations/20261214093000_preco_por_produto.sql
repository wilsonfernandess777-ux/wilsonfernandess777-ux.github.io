-- Define o preço de um produto: preço-base + (margem geral) ou preço fixo à mão. Só administradores.
create or replace function public.set_product_pricing(p_product uuid, p_base numeric, p_price numeric, p_locked boolean)
returns numeric language plpgsql security definer set search_path = public as $$
declare v_price numeric; c public.product_costs;
begin
  if not (select public.is_admin()) then raise exception 'sem permissão'; end if;
  if p_base is null or p_base < 0 then raise exception 'preço base inválido'; end if;
  perform set_config('mova.margin', '1', true);
  insert into public.product_costs (product_id, base_price) values (p_product, p_base)
    on conflict (product_id) do update set base_price = excluded.base_price, updated_at = now();
  select * into c from public.product_costs where product_id = p_product;
  if coalesce(p_locked, false) then
    if p_price is null or p_price < 0 then raise exception 'preço inválido'; end if;
    v_price := p_price;
  else
    v_price := round(c.base_price * (1 + (c.profit_pct + c.delivery_pct) / 100) / 50) * 50;
  end if;
  update public.products set price = v_price, price_locked = coalesce(p_locked, false) where id = p_product;
  if not found then raise exception 'produto não encontrado'; end if;
  return v_price;
end $$;
revoke all on function public.set_product_pricing(uuid, numeric, numeric, boolean) from public, anon;
grant execute on function public.set_product_pricing(uuid, numeric, numeric, boolean) to authenticated;
