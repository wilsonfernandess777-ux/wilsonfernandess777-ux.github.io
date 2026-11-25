-- Pagamento por Referência (entidade + referência) ao lado do Multicaixa Express.
-- Só acrescenta: alarga os tipos permitidos e insere/atualiza o método. Nada é apagado.

alter table public.payment_methods drop constraint if exists payment_methods_kind_check;
alter table public.payment_methods
  add constraint payment_methods_kind_check check (kind in ('transfer', 'mobile', 'reference', 'cash'));

insert into public.payment_methods (code, name, kind, instructions, account_details, requires_proof, is_active, sort_order)
values (
  'pagamento-por-referencia',
  'Pagamento por Referência',
  'reference',
  'No Multicaixa (ATM ou Express), escolhe Pagamentos › Pagamento por referência e usa a entidade e a referência abaixo. Depois envia o comprovativo.',
  E'Entidade: 10116\nReferência: 945633854',
  true,
  true,
  4
)
on conflict (code) do update
  set name = excluded.name,
      kind = excluded.kind,
      instructions = excluded.instructions,
      account_details = excluded.account_details,
      requires_proof = excluded.requires_proof,
      is_active = true,
      sort_order = excluded.sort_order,
      updated_at = now();

-- O Multicaixa Express passa a ser o primeiro da lista.
update public.payment_methods set sort_order = 1 where code = 'multicaixa-express';
update public.payment_methods set sort_order = 2 where code = 'pagamento-por-referencia';
