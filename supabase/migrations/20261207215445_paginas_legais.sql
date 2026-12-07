-- MOVA · Páginas «Quem somos», «Termos e responsabilidade» e «Política de privacidade»
-- Texto editável pelo administrador (Configurações › Páginas legais). Leitura pública. O texto-base abaixo é um ponto de partida
-- e deve ser revisto por um(a) advogado(a) angolano(a) antes de o negócio crescer.
-- Formato do texto: «## Título» abre uma secção; «- item» faz uma lista; uma linha em branco separa parágrafos.

create table public.legal_pages (
  slug       text primary key check (slug in ('quem-somos', 'termos', 'privacidade')),
  title      text not null check (char_length(title) between 2 and 80),
  body       text not null check (char_length(body) between 1 and 30000),
  updated_at timestamptz not null default now()
);
comment on table public.legal_pages is 'Páginas legais públicas da MOVA (texto editável no painel).';

create trigger legal_pages_set_updated_at before update on public.legal_pages
  for each row execute function public.set_updated_at();

alter table public.legal_pages enable row level security;
revoke insert, delete, truncate on table public.legal_pages from anon, authenticated;
revoke update on table public.legal_pages from anon;
create policy legal_pages_select on public.legal_pages
  for select to anon, authenticated using (true);
create policy legal_pages_admin_update on public.legal_pages
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

insert into public.legal_pages (slug, title, body) values
('quem-somos', 'Quem somos', $t$## A MOVA
A MOVA é a primeira plataforma de delivery a atuar no mercado do Huambo. Juntamos num só lugar restaurantes, lojas, farmácias, lojas de eletrónica e produtos escolhidos pela própria MOVA, e levamos tudo até à tua porta.

O nosso lema é «Tudo perto. Tudo chega.»

## O que fazemos
- Ligamos os clientes a lojas e restaurantes do Huambo.
- Vendemos e entregamos produtos da própria MOVA.
- Entregamos a encomenda no endereço que indicares.
- Aceitamos pagamento por Multicaixa Express e por Referência Multicaixa, com os preços sempre em Kwanzas (Kz).

## O que prometemos
- Mostrar o total, a taxa de entrega e a loja antes de pagares.
- Tratar de cada encomenda com cuidado e avisar-te a cada passo.
- Ouvir as tuas dúvidas e reclamações no ecrã «Ajuda».
- Proteger os teus dados pessoais, como explicamos na Política de privacidade.

## Fala connosco
Abre o ecrã «Ajuda» da app para falares com a equipa da MOVA.$t$),

('termos', 'Termos e responsabilidade', $t$## 1. Quem somos e para que servem estes termos
A MOVA é uma plataforma de compras e entregas no Huambo, Angola. Através da app podes encomendar a lojas e restaurantes parceiros e a produtos vendidos pela própria MOVA. Ao criar conta ou ao fazer uma encomenda, aceitas estes termos. Se não concordares, não uses a app.

## 2. A tua conta
- Para comprar precisas de uma conta com o teu número de telemóvel e uma palavra-passe.
- Deves dar informação verdadeira e manter a palavra-passe em segredo. Tudo o que for feito com a tua conta é da tua responsabilidade.
- Deves ter 18 anos ou usar a app com autorização de um responsável.
- Uma pessoa, um número de telemóvel, uma conta.

## 3. Encomendas e preços
- Os preços são em Kwanzas (Kz). O total, com a taxa de entrega e os descontos, aparece antes de pagares.
- Cada loja tem horário, pedido mínimo e taxa de entrega próprios. Uma encomenda com produtos de várias lojas é dividida em um pedido por loja.
- Os produtos dependem da disponibilidade. Se um produto deixar de estar disponível, avisamos-te e devolvemos o valor correspondente.
- Podemos recusar ou cancelar uma encomenda por indisponibilidade, erro de preço evidente, morada fora da zona de entrega ou suspeita de fraude. Nesses casos, o valor pago é devolvido.

## 4. Pagamento
- Aceitamos Multicaixa Express e Referência Multicaixa. O pagamento é processado por um parceiro de pagamentos autorizado.
- A encomenda só segue para a loja depois de o pagamento estar confirmado.
- A referência de pagamento tem prazo de validade. Passado o prazo, podes gerar uma nova.
- A MOVA não guarda o teu PIN nem os dados do teu cartão.

## 5. Entrega
- Os prazos mostrados são estimativas e podem mudar com o trânsito, o tempo e a procura.
- Indica uma morada e um ponto de referência corretos e mantém o telemóvel contactável durante a entrega.
- Se não for possível entregar por motivo que dependa de ti (morada errada, telemóvel desligado, ninguém para receber), a entrega pode ser dada como concluída e o valor não ser devolvido.

## 6. Reclamações, trocas e devolução do valor
- Se a encomenda chegar errada, incompleta, danificada ou fora de qualidade, diz-nos logo que possível pelo ecrã «Ajuda», de preferência nas primeiras 24 horas, com o número da encomenda e, se puderes, uma foto.
- Analisamos cada caso e, se tiveres razão, resolvemos com troca, crédito ou devolução do valor.
- Os produtos alimentares, por serem perecíveis, não se devolvem depois de entregues, salvo se estiverem errados, danificados ou impróprios.

## 7. Responsabilidade
- A MOVA responde pelo serviço de compra e entrega e pelos produtos que vende diretamente.
- As lojas parceiras são responsáveis pela qualidade, composição, preparação, validade e informação dos seus produtos, incluindo ingredientes e alergénios. Se tens alergias, confirma com a loja antes de encomendar.
- A MOVA não é responsável por falhas fora do seu controlo, como falhas de internet, de bancos ou de operadoras, trânsito, condições meteorológicas ou outros casos de força maior.
- Nada nestes termos tira os direitos que a lei te reconhece enquanto consumidor, nomeadamente os da Lei n.º 15/03, de 22 de Julho (Lei de Defesa do Consumidor), nem limita a responsabilidade que a lei não permita limitar.

## 8. Uso correto da app
- É proibido usar dados de outras pessoas, criar contas falsas, abusar de cupões ou promoções, tentar enganar o sistema de pagamento ou perturbar o funcionamento da app.
- Podemos suspender ou encerrar contas em caso de fraude ou abuso.

## 9. Cupões e promoções
Os cupões e promoções têm as condições indicadas em cada um (valor, loja, mínimo de compra, validade e número de usos). Podemos alterá-los ou terminá-los. Não são trocáveis por dinheiro.

## 10. Avaliações
As avaliações devem ser verdadeiras e respeitosas. Podemos retirar conteúdo ofensivo ou falso.

## 11. Marca e conteúdos
O nome MOVA, o logótipo e o design da app pertencem à MOVA. Não podes copiá-los ou usá-los sem autorização.

## 12. Dados pessoais
O tratamento dos teus dados está explicado na Política de privacidade.

## 13. Alterações a estes termos
Podemos atualizar estes termos. A versão em vigor é sempre a desta página, com a data da última atualização. Se continuares a usar a app depois da alteração, aceitas a nova versão.

## 14. Lei aplicável e resolução de conflitos
Estes termos regem-se pela lei da República de Angola. Tentaremos sempre resolver qualquer conflito de forma amigável, pelo ecrã «Ajuda». Se não for possível, são competentes os tribunais angolanos, sem prejuízo do teu direito de recorrer às entidades de defesa do consumidor.$t$),

('privacidade', 'Política de privacidade', $t$## 1. Quem é o responsável
A MOVA é responsável pelo tratamento dos dados pessoais recolhidos nesta app, nos termos da Lei n.º 22/11, de 17 de Junho (Lei da Protecção de Dados Pessoais). Para falar connosco sobre os teus dados, usa o ecrã «Ajuda».

## 2. Que dados recolhemos
- Conta: número de telemóvel, nome (opcional) e palavra-passe. A palavra-passe é guardada de forma cifrada e nós não a conseguimos ler.
- Gmail: só quando o pedimos para confirmar a conta com um código.
- Encomendas: endereço, ponto de referência, notas para a entrega, produtos, valores e estado do pedido.
- Localização: só se tocares para a indicar ao fazer a compra. Guardamos uma única coordenada na encomenda para o entregador saber onde entregar. Não seguimos a tua localização.
- Pagamento: o número de telemóvel usado no Multicaixa Express, o estado do pagamento e, nos métodos com comprovativo, a imagem do comprovativo. Não guardamos PIN nem dados de cartão.
- Avaliações e reclamações que enviares.
- Avisos: se aceitares, o dispositivo fica registado para receberes notificações.

## 3. Para que usamos os dados
- Criar e proteger a tua conta.
- Processar, pagar e entregar as tuas encomendas e avisar-te do seu estado.
- Dar apoio e tratar reclamações.
- Prevenir fraude e abuso.
- Enviar ofertas e novidades, se tiveres ativado as notificações. Podes desativá-las quando quiseres.

## 4. Com quem partilhamos
- Lojas e entregadores: só o necessário para preparar e entregar a tua encomenda (nome, telefone, morada e ponto de referência).
- Parceiro de pagamentos: o necessário para processar o pagamento.
- Prestadores técnicos que alojam e fazem funcionar a app (base de dados, envio de e-mails e notificações), obrigados a proteger os dados. Parte da infraestrutura está em servidores na Europa.
- Autoridades, quando a lei o exigir.
Não vendemos os teus dados.

## 5. Os teus direitos
Tens o direito de saber que dados temos sobre ti, de os corrigir ou atualizar, de pedir a sua eliminação, de te opores a certos usos (como as ofertas) e de retirar o consentimento que deste. Para exercer estes direitos, fala connosco pelo ecrã «Ajuda». Se achares que os teus direitos não foram respeitados, podes apresentar queixa à Agência de Protecção de Dados (APD) de Angola.

## 6. Quanto tempo guardamos
Guardamos os dados enquanto a conta existir e pelo tempo que a lei exigir (por exemplo, registos de encomendas e pagamentos). Depois disso, apagamos ou tornamos os dados anónimos.

## 7. Segurança
As ligações à app são cifradas (HTTPS), o acesso ao painel de gestão é restrito a administradores e os dados são protegidos por regras de acesso na base de dados. Nenhum sistema é 100% seguro, mas trabalhamos para reduzir os riscos.

## 8. Menores
A app é para maiores de 18 anos. Se uma criança tiver criado conta, pede-nos para a eliminar.

## 9. Dados no teu telemóvel
Guardamos no teu navegador a sessão, o carrinho e as tuas preferências, para a app funcionar mais depressa. Podes limpá-los nas definições do navegador.

## 10. Alterações
Podemos atualizar esta política. A versão em vigor é a desta página, com a data da última atualização.$t$);
