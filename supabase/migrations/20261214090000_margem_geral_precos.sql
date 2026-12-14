-- Margem (%) geral nos preços, com preço fixo por produto.
-- price = round(preço base × (1 + (lucro% + frete%)/100) / 50) × 50. Produtos com preço fixo não mudam com a margem geral.
alter table public.products add column if not exists price_locked boolean not null default false;

-- Quem altera o preço à mão (formulário do produto, SQL) torna-o fixo; a margem geral não o volta a mexer.
create or replace function public.products_lock_manual_price() returns trigger
language plpgsql as $$
begin
  if new.price is distinct from old.price and coalesce(current_setting('mova.margin', true), '') <> '1' then
    new.price_locked := true;
  end if;
  return new;
end $$;
drop trigger if exists products_lock_manual_price on public.products;
create trigger products_lock_manual_price before update of price on public.products
  for each row execute function public.products_lock_manual_price();

-- Todo o produto novo tem linha de preço-base (o preço de entrada, margem 0 %); o administrador ajusta depois.
create or replace function public.products_default_cost() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.product_costs (product_id, base_price, profit_pct, delivery_pct)
  values (new.id, new.price, 0, 0) on conflict (product_id) do nothing;
  return new;
end $$;
revoke all on function public.products_default_cost() from public, anon, authenticated;
drop trigger if exists products_default_cost on public.products;
create trigger products_default_cost after insert on public.products
  for each row execute function public.products_default_cost();

insert into public.product_costs (product_id, base_price, profit_pct, delivery_pct)
select p.id, p.price, 0, 0 from public.products p
 where not exists (select 1 from public.product_costs c where c.product_id = p.id);

-- Aplica a margem a todos os produtos (ou só a uma loja) que não tenham preço fixo. Devolve quantos mudaram.
create or replace function public.apply_margin(p_profit numeric, p_delivery numeric, p_store uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not (select public.is_admin()) then raise exception 'sem permissão'; end if;
  if p_profit is null or p_delivery is null or p_profit < 0 or p_delivery < 0 or p_profit + p_delivery > 500 then
    raise exception 'percentagem inválida';
  end if;
  perform set_config('mova.margin', '1', true);
  update public.product_costs c set profit_pct = p_profit, delivery_pct = p_delivery, updated_at = now()
    from public.products p
   where p.id = c.product_id and not p.price_locked and (p_store is null or p.store_id = p_store);
  update public.products p set price = round(c.base_price * (1 + (c.profit_pct + c.delivery_pct) / 100) / 50) * 50
    from public.product_costs c
   where c.product_id = p.id and not p.price_locked and (p_store is null or p.store_id = p_store);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.apply_margin(numeric, numeric, uuid) from public, anon;
grant execute on function public.apply_margin(numeric, numeric, uuid) to authenticated;
