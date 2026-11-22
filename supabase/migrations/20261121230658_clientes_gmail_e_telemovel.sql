-- Contas de clientes: Gmail + número de telemóvel (únicos). A conta é criada pela Edge Function
-- customer-signup (chave de serviço). O cliente só pode editar o próprio nome e morada: o Gmail e o número
-- ficam fixos para não haver duplicados nem trocas por conta própria.

alter table public.customers add column if not exists email text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'customers_phone_format' and conrelid = 'public.customers'::regclass) then
    alter table public.customers add constraint customers_phone_format check (phone is null or phone ~ '^\+?[0-9]{9,15}$');
  end if;
end $$;

create unique index if not exists customers_phone_key on public.customers (phone) where phone is not null;
create unique index if not exists customers_email_key on public.customers (lower(email)) where email is not null;

revoke insert, update on table public.customers from authenticated;
grant update (full_name, address) on table public.customers to authenticated;
