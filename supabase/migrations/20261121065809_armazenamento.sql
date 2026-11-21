-- MOVA · Migração 4 · Armazenamento de imagens e comprovativos
-- Só adiciona. Não apaga nada.
--
-- catalog          público para leitura (imagens de lojas, produtos, categorias, promoções);
--                  só administradores carregam, alteram ou apagam ficheiros.
-- payment-proofs   privado; cada cliente só escreve e lê na sua própria pasta (nome = id do
--                  utilizador); administradores leem tudo.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('catalog', 'catalog', true, 5242880,
    array['image/jpeg', 'image/png', 'image/webp']),
  ('payment-proofs', 'payment-proofs', false, 5242880,
    array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

-- Ficheiros públicos do catálogo são servidos por URL sem política de leitura.
-- Estas políticas abrangem a gestão pela administração.
create policy catalog_admin_select on storage.objects
  for select to authenticated
  using (bucket_id = 'catalog' and (select public.is_admin()));

create policy catalog_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'catalog' and (select public.is_admin()));

create policy catalog_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'catalog' and (select public.is_admin()))
  with check (bucket_id = 'catalog' and (select public.is_admin()));

create policy catalog_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'catalog' and (select public.is_admin()));

-- Comprovativos de pagamento (privados).
create policy proofs_insert_own_folder on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'payment-proofs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy proofs_select_own_or_admin on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-proofs'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin()))
  );
