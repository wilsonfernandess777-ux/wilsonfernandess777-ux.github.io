-- Guarda no perfil do cliente o ponto de referência e o ponto exato de entrega, para a próxima compra
-- não pedir tudo outra vez. Só acrescenta colunas; o cliente só consegue ler e alterar as suas.

alter table public.customers
  add column if not exists delivery_reference  text,
  add column if not exists delivery_lat        numeric(9,6),
  add column if not exists delivery_lng        numeric(9,6),
  add column if not exists delivery_accuracy_m integer;

alter table public.customers drop constraint if exists customers_delivery_reference_len;
alter table public.customers add constraint customers_delivery_reference_len
  check (delivery_reference is null or char_length(delivery_reference) <= 200);

alter table public.customers drop constraint if exists customers_delivery_point_valid;
alter table public.customers add constraint customers_delivery_point_valid check (
  (delivery_lat is null) = (delivery_lng is null)
  and (delivery_lat is null or delivery_lat between -90 and 90)
  and (delivery_lng is null or delivery_lng between -180 and 180)
  and (delivery_accuracy_m is null or delivery_accuracy_m between 0 and 100000));

-- As políticas (RLS) de customers já limitam cada cliente à sua própria linha.
grant select (delivery_reference, delivery_lat, delivery_lng, delivery_accuracy_m) on public.customers to authenticated;
grant update (delivery_reference, delivery_lat, delivery_lng, delivery_accuracy_m) on public.customers to authenticated;
