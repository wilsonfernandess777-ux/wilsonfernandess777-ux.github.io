# MOVA

Marketplace e delivery do Huambo, Angola. **Tudo perto. Tudo chega.**

Este repositório guarda o código-fonte da MOVA: a app do cliente, o painel administrativo e as migrações da base de dados.

## Como as peças se encaixam

| Peça | Função |
| --- | --- |
| **Claude** | Desenvolvimento e alterações do código |
| **GitHub** (este repositório) | Código e histórico de versões |
| **GitHub Pages** | Hospedagem. Cada push para `main` constrói (GitHub Actions) e publica o site. O Netlify deixou de ser necessário (o `netlify.toml` fica só como referência) |
| **Supabase** (projeto "Mova Startup") | Base de dados, autenticação e armazenamento. Os dados vivem aqui e **não** são afetados por atualizações do código |

## Estrutura

```
site/                    O que é publicado
  Main.dc.html …         Ecrãs do cliente (Início, Restaurante, Produto, Carrinho, Categorias, Pedidos, Perfil)
  Logo / Icon / Photo / Nav / ProductCard .dc.html   Componentes dos ecrãs
  mova.css               Sistema de design partilhado (cores, botões, cartões, grelhas, responsivo; ver "Design")
  brand/                 Logótipo oficial (mova-logo.webp, mova-mark.webp), cópias leves para os ecrãs (mova-logo-360.webp, mova-mark-200.webp) e ícone do separador. favicon.ico e apple-touch-icon.png ficam na raiz
  mova-data.js           Dados reais dos ecrãs do cliente (catálogo, banners, carrinho, pedidos) lidos do Supabase
  support.js             Runtime dos ecrãs (React + motor de desenho)
  entrar.html / entrar.js   Entrar e Criar conta dos clientes com número de telemóvel (primeiro ecrã da app)
  customer-guard.js      Leva ao /entrar quem não tem conta iniciada; terminar sessão; pedidos à base (api, rpc)
  finalizar.html / finalizar.js   Finalizar compra: dados do cliente, localização pontual, método de pagamento e comprovativo
  admin/                 Painel administrativo (entrada protegida em /admin): admin.js (entrada, dashboard, ponte para a base),
                         modules.js (Página inicial, Categorias, Lojas, Produtos e menus, Encomendas, Pagamentos, Entregadores, Configurações)
design/                  Quadros de design (Identidade, Estados), canvas.json e brand/ (logótipo original em PNG, para gerar novas versões). Não são publicados
supabase/migrations/     Migrações SQL versionadas (a única forma de mudar a base de dados)
supabase/functions/      Edge Functions (admin-setup: criação única do administrador; customer-signup: criar conta e entrar com número de telemóvel). Não são publicadas com o site (ficam no Supabase)
scripts/build.mjs        Build: gera dist/, verifica o site e aplica as otimizações de velocidade (ver "Velocidade")
scripts/preview.mjs      Servidor local para ver dist/ (aplica os mesmos cabeçalhos do netlify.toml)
netlify.toml             Referência da hospedagem anterior (redirecionamentos, cache e cabeçalhos). O GitHub Pages não a lê
.github/workflows/pages.yml   Publicação automática no GitHub Pages
```

## Correr localmente

Precisas de Node 18 ou superior. Não há dependências para instalar.

```bash
npm run build
npm run preview        # http://localhost:8080   (admin em /admin/)
```

O URL e a chave pública do Supabase vêm do ficheiro `supabase.public.json`. Se quiseres usar outro projeto
(por exemplo, para testes), define as variáveis `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`, que têm prioridade.

O build **recusa** chaves secretas (`sb_secret_…` ou JWT `service_role`) e falha se faltarem ficheiros
ou ligações entre ecrãs. Se falhar, nada é publicado e fica no ar a última versão boa.

## Publicação (GitHub Pages)

- Branch de produção: `main`. Cada push executa `.github/workflows/pages.yml`: `node scripts/build.mjs` (com todas as verificações) e publica a pasta `dist`. Se o build falhar, **nada** é publicado e continua no ar a última versão boa. Também se pode publicar à mão: separador **Actions → Publicar no GitHub Pages → Run workflow**.
- **Ativar uma única vez** (só o dono do repositório pode): **Settings → Pages → Build and deployment → Source: GitHub Actions**. Em repositórios privados, o GitHub só deixa usar o Pages com um plano pago (Pro); no plano gratuito o repositório tem de ser público.
- Não são precisos segredos: `supabase.public.json` só tem valores públicos (URL do projeto e chave publicável). **Nunca** uma chave secreta ou `service_role`.
- **Endereço atual**: `https://wilsonfernandess777-ux.github.io/`. O repositório chama-se `wilsonfernandess777-ux.github.io` (antes MOVA-STARTUP; o GitHub redireciona o nome antigo) e é público: nunca pôr segredos no código.
- **Porquê a raiz**: a app usa endereços a partir da raiz (`/entrar`, `/media/…`), por isso tem de ficar na raiz de um domínio: `https://www.lojasmova.com` (Settings → Pages → Custom domain, mais um registo `CNAME` de `www` para `wilsonfernandess777-ux.github.io` no DNS do domínio, e ativar «Enforce HTTPS») ou um repositório chamado `<utilizador>.github.io`. Num endereço de projeto (`<utilizador>.github.io/MOVA-STARTUP/`) **não funciona**.
- O GitHub Pages não lê o `netlify.toml`, por isso o build trata disto: gera `index.html` (cópia do ecrã Início), há uma `404.html` da MOVA e o `/admin` leva a política de conteúdo dentro da página (e esconde-se se for aberto dentro de outro site, porque não há cabeçalho `X-Frame-Options`). Também deixa de haver cabeçalhos de cache longa: o GitHub Pages guarda cada ficheiro 10 minutos no navegador e depois só pergunta se mudou.
- Depois de mudar o endereço do site (por exemplo, para www.lojasmova.com): definir o segredo `SITE_URL` da função `notify-push` (por defeito usa o endereço do GitHub Pages) (usado nas ligações dos avisos). Os telemóveis têm de voltar a ativar as notificações no novo endereço, porque o push é por site.

## Base de dados (Supabase)

Projeto **"Mova Startup"**. Regras:

- Mudanças ao esquema só por ficheiros novos em `supabase/migrations/`, que **só adicionam**. Nunca se apagam dados nem tabelas sem autorização expressa.
- Todas as tabelas têm RLS ligado. Visitantes só leem o catálogo ativo. Cada cliente só vê os seus dados. Administradores gerem tudo.
- **Chaves secretas nunca entram no código nem no Netlify.** O site usa só a chave pública.

Tabelas: `admins`, `admin_setup`, `customers`, `categories`, `stores`, `menu_sections`, `products`, `product_option_groups`,
`product_options`, `promotions`, `home_sections`, `couriers`, `orders`, `order_items`, `payments`, `payment_methods`,
`app_settings`, `notifications`.
Armazenamento: `catalog` (imagens públicas, só a administração escreve) e `payment-proofs` (privado, cada cliente só na sua pasta;
a administração lê por endereço assinado).

Os clientes não escrevem diretamente em `orders` nem em `payments`: criam encomendas por `place_order` e enviam comprovativos
por `attach_payment_proofs`, para nunca escolherem preços nem estado. Não há pagamentos automáticos: a administração confirma
ou recusa por `review_payment`. As funções e a extensão `pg_net` (webhook) vêm nas migrações `20261122…_checkout_*.sql`.

### Clientes (número de telemóvel + palavra-passe)

A app do cliente abre em `/entrar`. **Criar conta** pede número de telemóvel e palavra-passe (nome é opcional) e
**Entrar** usa o número + palavra-passe. O navegador guarda a sessão (`localStorage`, chave `mova.customer.session`) e
sugere as credenciais (`autocomplete`); o último número usado fica lembrado. Sem confirmação por SMS/e-mail e sem
recuperação de palavra-passe. Tudo passa pela Edge Function `customer-signup` (v2; chaves injetadas pelo Supabase):
`create {phone, password, name?}` e `login {phone, password}`. O número é normalizado (`+244…`) e procurado em
`customers.phone`; "número inexistente" e "palavra-passe errada" dão a mesma resposta (401).

Por baixo, o Supabase Auth exige um identificador interno: as contas novas usam `<número>@clientes.mova.invalid`
(invisível, nunca recebe mensagens). As contas antigas, criadas com Gmail, continuam a entrar com o número (a função
usa o identificador que cada conta já tem). Limites conhecidos: não se verifica que o cliente é dono do número; não há
captcha; o limite de tentativas de entrada do Supabase é partilhado (as tentativas saem da função, não do telemóvel do
cliente) e não há recuperação de palavra-passe. A base impede números repetidos (índice único).

### Administrador (conta única, criada uma só vez)

Em `/admin`, enquanto ainda não existe administrador, aparece **"Criar conta de administrador"**: Gmail, número de
telemóvel e palavra-passe. A entrada passa a ser por Gmail + palavra-passe. Regras:

- **Uma única conta, criada uma única vez.** Depois de criada, a página mostra só o login e a criação fica fechada
  para sempre (também se a conta for apagada mais tarde: o trinco `admin_setup` mantém-na fechada).
- **Sem confirmação** por e-mail ou SMS e **sem recuperação de palavra-passe**. O número de telemóvel fica guardado
  apenas como dado (`admins.phone`); não é usado para entrar.
- Só aceita endereços `@gmail.com`. A palavra-passe tem pelo menos 8 caracteres e nunca fica no código nem no GitHub.
- A criação é feita pela Edge Function `supabase/functions/admin-setup`, que usa a chave de serviço injetada pelo próprio
  Supabase. A regra "só uma vez" é aplicada na base de dados (`setup_is_open()` e `claim_first_admin()`, só chamáveis
  pela chave de serviço, com bloqueio contra pedidos simultâneos).
- Ninguém se torna administrador por outro caminho: a tabela `admins` só se escreve no servidor.

**Se a palavra-passe se perder** não há recuperação na aplicação. A palavra-passe só se redefine no painel do Supabase
(Authentication → Users → a conta → *Send password recovery* / alterar palavra-passe). Para voltar a abrir a criação do
zero seria preciso, por decisão expressa, apagar a conta em Authentication e as linhas de `public.admins` e
`public.admin_setup`.

**Atenção ao primeiro acesso:** quem abrir `/admin` primeiro, antes de a conta existir, pode criá-la. Cria a conta logo
depois de o site ficar no ar.

### Módulos do painel (já ligados à base de dados)

Em `/admin`: **Página inicial**, **Categorias**, **Lojas**, **Produtos e menus** (com secções), **Encomendas**,
**Pagamentos**, **Entregadores** e **Configurações**, mais os números reais do dashboard (`admin_overview()`).

- **Nada se apaga.** As listas só ativam/desativam (ou marcam esgotado). Não existe nenhum botão nem pedido de apagar.
- Cada pedido leva a sessão do administrador e a chave pública; quem decide é o RLS, não o ecrã.
- Imagens (logótipo, capa, produto, categoria, banner): reduzidas no navegador e enviadas para o bucket público `catalog`
  (máx. 5 MB, JPG/PNG/WebP; o painel converte para WebP). Imagens antigas ficam guardadas.
- **Página inicial:** banners publicitários (título, texto, anunciante, imagem, destino = loja, produto, categoria ou site
  https, período, ordem, ativar/desativar) e as secções do ecrã principal (título, visível, ordem). Tudo vive em
  `promotions` e `home_sections`; a app lê estas tabelas.
- **Encomendas:** pendente → em preparação → a caminho (exige entregador) → entregue; cancelar pede confirmação.
  O detalhe mostra o contacto, a morada, a referência e a ligação para o ponto no mapa; o pagamento mostra o
  comprovativo (ficheiro privado, endereço assinado de 5 minutos) com **Confirmar** e **Recusar (com motivo)**.
  Uma compra com várias lojas gera várias encomendas e a decisão vale para todas.
- **Pagamentos:** lista por rever / sem comprovativo / confirmados / recusados.
- **Configurações:** métodos de pagamento (transferência, pagamento móvel, dinheiro na entrega; só se ativam com os
  dados para pagar preenchidos) e o **webhook** de notificações (endereço https, ativar/desligar, mensagem de teste).
- **Sino:** notificações do administrador (encomenda nova, comprovativo recebido), atualizadas de minuto a minuto.
- Atalhos do dashboard: `#lojas/novo`, `#produtos-e-menus/novo`, `#entregadores/novo`, `#encomendas`.

### Finalização de compra, pagamentos, notificações e localização

- A app cria encomendas pela função `place_order` (o servidor confirma os produtos e recalcula todos os preços;
  uma encomenda por loja; chave de pedido para não duplicar; limite de 20 compras por hora).
- **Pagamento manual:** não há cobrança automática. O cliente vê os dados para pagar, envia o comprovativo (foto ou PDF,
  até 5 MB, bucket privado `payment-proofs`) e o administrador confirma ou recusa. Os métodos nascem **inativos** até o
  administrador preencher os dados. O cliente é avisado na app a cada mudança.
- **Localização (GPS):** pedida uma única vez, só quando o cliente toca em «Usar a minha localização», e guardada como um
  ponto na encomenda para o entregador saber onde entregar. Não há seguimento contínuo do cliente nem do entregador.
- **Webhook:** configurado em Configurações. A cada encomenda nova e a cada comprovativo recebido, a base envia um POST JSON
  `{event, text, content, sent_at, data}` (`text` serve Slack/Make/Zapier/n8n, `content` serve Discord) com `pg_net`.
  A mensagem inclui nome, telemóvel e morada do cliente: usar só serviços de confiança. Endereços internos são recusados.
- Funções: `place_order`, `attach_payment_proofs`, `review_payment`, `send_test_webhook`, `webhook_result`
  (`SECURITY DEFINER`, `search_path` vazio; auxiliares no esquema `private`, não exposto).

### Etapa 5: compra curta, pagamentos Express/Referência, estados, favoritos e administração

- **Compra curta** (`site/finalizar.js`): só localização exata (GPS, opcional), ponto de referência, nome e telemóvel. Ficam guardados no perfil (`customers.delivery_*`) para a próxima compra. «Pagar» abre uma folha para escolher o método; só depois a encomenda é criada (`place_order`).
- **Métodos de pagamento** (tabela `payment_methods`, editável no painel em Configurações): Multicaixa Express e Pagamento por Referência (entidade + referência), cada um com logótipo (`logo_url`: `/art/pay-express.webp`, `/art/pay-multicaixa.webp`) e dados com botão «Copiar».
- **Estados com ilustração** (`site/art/*.webp`, transparentes): encomenda recebida, a processar, pagamento aprovado, a preparar, a caminho, entregue, carrinho/favoritos vazios. As páginas Pedidos e Pagamento atualizam sozinhas (20 s / 10 s) e tocam um som quando o estado muda.
- **Sons** (`site/mova-sound.js`): gerados no navegador (Web Audio, sem ficheiros). O cliente pode silenciar; o administrador tem o botão do altifalante.
- **Receção** (`confirm_receipt`): depois de «Entregue», o cliente responde «Sim, recebi» ou «Não recebi»; o administrador vê a resposta na encomenda.
- **Perfil**: foto (bucket `avatars`, pasta do próprio cliente) e **Favoritos** (`favorites`, corações nas páginas da loja e do produto, lista em `favoritos.html`).
- **Painel**: notificações clicáveis que abrem a encomenda; aviso em baixo com som para «Nova encomenda» e «Comprovativo recebido» (Aprovar/Recusar sem sair do ecrã); **Remover** em categorias, lojas (arquiva se houver encomendas), produtos, entregadores e banners; módulo **Clientes** (melhores clientes, editar, bloquear, remover); biblioteca de imagens (`site/media/library.json`, vazia até haver fotos).
- **Remover/bloquear clientes** usa a Edge Function `admin-users` (a única que usa a chave de serviço, injetada pelo Supabase; nunca está no código). Recusa remover clientes com encomendas.
- **Ainda não feito**: e-mails (precisam de um domínio verificado no Resend ou de outro serviço de envio, e de recolher o e-mail do cliente), importação de pastas do Google Drive, fotos do Unsplash (conta do conector por confirmar).

## Design

Branco + roxo MOVA (`#5415D9` / `#5B2BE6` / `#7C55EE`) com um toque de «liquid glass» (vidro fosco como no iPhone): o menu flutuante
em baixo, o campo de pesquisa e os cartões sobre o cabeçalho roxo. Os botões de ação são roxos; laranja (`#FF7A1A`) só em
selos, pontos e «em curso»; verde para «adicionado» e entrega grátis; **vermelho só para erros, ações de remover e corações**.
Tudo vem de `site/mova.css` (variáveis `--ink`, `--brand`, …) e do componente `Icon`. Quem tem «reduzir transparência» ou um
navegador sem `backdrop-filter` vê cores sólidas (`@supports` e `prefers-reduced-transparency`).
Responsivo: telemóvel (base), tablet a partir de 700 px e computador a partir de 1040 px. O painel `/admin` usa os mesmos tons (`admin.css`).

## Velocidade

O que o `scripts/build.mjs` e o `mova-data.js` fazem para o site abrir depressa:

- **Catálogo guardado no navegador** (stale-while-revalidate, chave `mova.catalog.v2`): a cópia com menos de 6 horas
  abre logo o ecrã e, ~0,6 s depois, confirma em segundo plano (se passou mais de 1 min). Se o catálogo mudou e o
  cliente ainda não tocou em nada, o ecrã recarrega uma vez com os dados novos; se já tocou, só a cópia é atualizada.
  Cópia com mais de 6 h: espera pela rede (usa a cópia só se a rede falhar, até 7 dias). `/finalizar` nunca usa a cópia.
  O preço final é sempre recalculado no servidor.
- **Ficheiros com cache de 1 ano**: o motor (`support.js`), o estilo e os componentes são copiados para `/a/` e `/c/` com
  o hash no nome (`/a/support.<hash>.js`). Quando mudam, o nome muda. As páginas `.html` continuam a ser revalidadas,
  por isso cada publicação chega logo. O `netlify.toml` define estes cabeçalhos (o `preview.mjs` aplica-os); **no GitHub Pages não existem**: os ficheiros com hash são guardados 10 minutos e depois revalidados (resposta 304, sem voltar a descarregar), um pouco menos rápido que a cache de 1 ano.
- **Em paralelo**: a página pré-carrega o motor, os componentes e o logótipo e liga-se ao Supabase (`preconnect`) logo
  que chega, enquanto os dados são pedidos. Os scripts pequenos (`config`, guarda, `mova-data`, `entrar`, `finalizar`)
  vão dentro da página: menos um pedido antes de os dados começarem a ser pedidos. O motor já não volta a descarregar
  a própria página (por isso os `<dc-import>` não podem ter atributos com maiúsculas: o build avisa).
- **Imagens**: o logótipo dos ecrãs é uma cópia leve (15 KB em vez de 45 KB). As fotos do catálogo são reduzidas e
  convertidas para WebP no painel antes do envio e passam a ser enviadas com cache longa (cada envio tem nome novo).
  As fotos enviadas antes desta versão mantêm a cache antiga até serem substituídas.
- **Medição** (rede 3G simulada, 150 ms de atraso, 1,6 Mbit/s, Supabase simulado; sem DNS/TLS reais): primeira abertura
  ~1,7 s → ~1,1 s; mudar de ecrã ~1,0–1,2 s → ~0,25–0,4 s. Em redes reais os números variam.
- `MOVA_SPEED=off node scripts/build.mjs` salta estas otimizações (serve para comparar). `DIST`, `PORT`, `LATENCY_MS`,
  `TLS_KEY`/`TLS_CERT` no `preview.mjs` servem para medir.
- O projeto Supabase está na região `eu-west-1` (Irlanda). Os avisos de desempenho do Supabase só indicam índices
  ainda não usados (informativo); não há índices em falta.

### Etapa 6: notificações enviadas pelo administrador

- **Painel → Notificações**: o administrador escreve título e mensagem, escolhe o destino (início, uma loja ou um produto) e quem recebe: todos os clientes, quem ainda não comprou, quem não compra há 30 dias, os 20 melhores clientes ou um cliente (também há «Notificar» na lista de Clientes). Vê a pré-visualização e o número de clientes, confirma, e o envio fica no histórico com o estado do push.
- **Dentro da app** (sempre funciona): `admin_send_notification` cria o aviso para cada cliente do público (tabela `notifications`, com `link` e `campaign_id`) e regista o envio em `notification_campaigns` (só o administrador lê; só as funções escrevem). Aparece no sino e em «Novidades» (Pedidos) e abre a loja ou o produto ao tocar. O destino só pode ser uma página da própria app. Contas bloqueadas não recebem.
- **No ecrã do telemóvel (push)**: push padrão (Web Push), sem serviços de terceiros. Quando o cliente toca em «Ativar», a app pede a permissão, instala o `sw.js` (o programa de fundo que mostra os avisos), cria a subscrição do telemóvel e grava-a na conta do cliente (`save_push_subscription` → tabela `push_subscriptions`). A Edge Function `notify-push` (só administradores) cifra e envia o aviso a cada telemóvel das contas do público, e apaga os telemóveis que já não existem.
- **Chaves (não há nada para configurar)**: o par de chaves do servidor (VAPID) é criado sozinho na primeira vez. A chave **pública** fica em `push_config`; a **privada** fica só no **Vault** do Supabase (`VAPID_PRIVATE_KEY`), nunca no código nem no GitHub. Se mudares o endereço do site, define o segredo `SITE_URL` da função `notify-push`.
- **Teste**: ativa as notificações no teu telemóvel, vai ao painel → Notificações (o painel mostra quantos telemóveis estão registados) e envia a ti próprio («Um cliente»).
- **Android**: abre o site no Chrome e toca em «Ativar». **iPhone**: o iOS só deixa receber push se a MOVA estiver no Ecrã principal (Safari → Partilhar → **Adicionar ao Ecrã principal**), abrir a partir do ícone e tocar em «Ativar» (por isso o site tem `manifest.webmanifest` e ícones).
- Ficheiros: `site/mova-push.js`, `site/sw.js` (tem de ficar na raiz), `site/OneSignalSDKWorker.js` (só apaga o worker antigo dos telemóveis), `site/manifest.webmanifest`, `site/icons/`, `site/admin/notificacoes.js`, `supabase/functions/notify-push/` (`index.ts` e `webpush.ts`), migrações `20261127063437_notificacoes_do_admin.sql` e `20261203073927_push_proprio.sql`.
- **Não faz** (por não ter sido pedido): enviar push automático a cada mudança de estado da encomenda, agendar avisos, nem e-mails.

### Etapa 7: acabamentos (tema, visitantes, categorias em fotos, ajuda)

- **Tema**: botões e cabeçalhos roxos, liquid glass leve, sem vermelho nos botões (ver «Design»).
- **Entrar / Criar conta**: o logótipo da MOVA aparece grande; quando o visitante vem do carrinho, dos favoritos, dos pedidos ou do perfil, vê porquê («Para finalizar a compra, entra ou cria a tua conta…») e, depois de entrar, **volta ao sítio onde estava** (`?next=`). «Explorar sem conta» leva ao Início.
- **Visitantes**: Início, Categorias, Lojas, Produto, Carrinho e Ajuda abrem sem conta. O carrinho do visitante fica em `mova.cart.v1.anon` e **passa para a conta** ao entrar. Só pedem conta: `/finalizar`, Pedidos, Perfil, Favoritos (e o coração). A regra está em `site/customer-guard.js` (`MovaCustomer.requireLogin`).
- **Início com categorias em fotos**: 8 categorias no telemóvel (12 em ecrãs maiores), em fotos redondas; tocar abre as lojas dessa categoria (`Categorias.dc.html?cat=<id>`); categorias sem lojas mostram «Em breve». Por baixo: **Restaurantes populares** e **Mais pedidos**, editáveis no painel (lojas: «Mostrar nos populares do Início»; produtos: «Mostrar nos mais pedidos do Início»; ordem e títulos em Página inicial).
- **Fotos**: `site/media/*.webp` (+ `-thumb.webp`) e `site/media/library.json` (biblioteca de imagens do painel, 5 grupos). A migração `20261127193429_categorias_com_imagens.sql` cria 10 categorias iniciais com foto (`on conflict do nothing`; podem ser editadas, desativadas ou removidas no painel).
- **Ajuda e contacto**: ecrã `ajuda.html` (Perfil → Ajuda) com WhatsApp, telefone, e-mail, horário e texto de boas-vindas. O que o administrador preenche em **Configurações → Ajuda e contacto** (tabela `help_info`, migração `20261128075757_ajuda_e_contacto.sql`) é o que aparece; se estiver vazio mostra «Contactos em breve». Nada é inventado.
- **Verificação desta etapa**: testes de ponta a ponta no navegador (Playwright) com o Supabase simulado, porque a rede real não está acessível a partir do ambiente de desenvolvimento; o build (`scripts/build.mjs`) confirma os ficheiros obrigatórios e procura chaves secretas.

### Etapa 8a: notificações à parte, localização e «Quem somos»

- **Notificações** têm ecrã próprio (`site/notificacoes.html`, sino do Início e linha do Perfil). Os **Pedidos** mostram só pedidos. No topo há o botão para ativar os avisos no ecrã do telemóvel.
- **Cartões de autorização** (`site/mova-ask.js`): no Início, com conta, aparece primeiro o das notificações e depois o da localização, nunca os dois juntos. «Agora não» não volta a perguntar durante 14 dias; se o telemóvel bloqueou, deixa de perguntar. O pedido do telemóvel só aparece depois de o cliente tocar em «Ativar» / «Permitir».
- **Onde entregamos** (Perfil → `site/entrega.html`): o cliente edita o ponto de referência, o bairro/morada e a localização (um único ponto, sem seguimento) e pode removê-la. O administrador vê-a em **Clientes → ficha → Onde entregamos (GPS)** com «Abrir no mapa» (migração `20261129005117_localizacao_cliente_e_quem_somos.sql`).
- **Quem somos**: no fim do ecrã Ajuda; o administrador preenche em **Configurações → Ajuda e contacto** (título + texto). Sem texto, não aparece.
- **Início**: saíram os cartões «Tudo perto / Tudo chega / Pagamento seguro».
- **Um telemóvel = uma conta**: já garantido no servidor (índice único em `customers.phone` + verificação na função `customer-signup`, com o número normalizado para `+244…`).

## Festas e modo preto (Etapa 8b)

- **Modo preto**: todo o site do cliente usa variáveis de cor (`mova.css`, bloco `html[data-appearance="dark"]`). O administrador escolhe o padrão (claro, escuro ou automático) em **Festas e aparência**; cada cliente pode escolher o seu com o botão lua/sol no Início ou em Perfil → Aparência (fica guardado no telemóvel).
- **Festas**: `site/mova-festas.js` é o catálogo (Natal, Ano Novo, Aniversário/Lançamento, Páscoa, Namorados, Mulher, Mãe, Criança, Independência, Carnaval, Black Friday) e `site/mova-theme.js` aplica a festa logo no `<head>` (sem «pisca»): troca o roxo pelas cores da festa, mostra uma fita de boas-festas e efeitos leves no Início (desligam com «reduzir movimento»). Datas de início e fim opcionais: fora delas o site volta ao normal sozinho.
- Dados na tabela `public.site_theme` (uma linha; leitura pública, só o administrador altera). Sem a tabela, ou sem festa, o site fica exatamente como antes.
- Teste: `e2e8b` (festa, datas, claro/escuro/automático, painel).

## Avaliações, números e fotos (Etapa 9a)

- **Avaliar pedido** (`site/avaliar.html` + `avaliar.js`): depois de um pedido ser **entregue**, Pedidos → Anteriores mostra «Avaliar este pedido». O cliente dá 1 a 5 estrelas à loja (e ao entregador, se houve) e um comentário opcional (até 300 letras). Só se avalia um pedido entregue, **uma vez**, e só o próprio cliente (função `submit_review`; tabela `public.reviews`, migração `20261130084759_avaliacoes_e_numeros.sql`).
- **O que os clientes veem**: cartões das lojas (Início, Categorias) e página da loja mostram logo (imagem), nota média, nº de avaliações e nº de pedidos; a página da loja mostra os últimos comentários só com o **primeiro nome**. Em Pedidos, o cartão do entregador mostra mini foto de perfil, nome, veículo, nota e nº de entregas (`my_couriers`: só o entregador dos pedidos do próprio cliente). Perfil mostra quantos pedidos e avaliações o cliente já tem. Sem dados, nada é inventado: a linha não aparece.
- **Números editáveis**: nas fichas de Lojas e Entregadores há «Números mostrados aos clientes» (pedidos/entregas, estrelas de 1 a 5, nº de avaliações). Vazio = usa os números reais. Só devem ser preenchidos com números verdadeiros (por exemplo, quem já vendia antes da MOVA). O entregador também tem **Foto de perfil**.
- **Painel → Avaliações**: lista as avaliações verdadeiras (filtros «Com comentário» e «1 e 2 estrelas») e permite apagar comentários impróprios (o administrador não escreve nem edita avaliações).
- Teste: `e2e8c`.

## Frete, pedido mínimo, aberto/fechado, «Poupe» e cancelar (Etapa 8b)

- **Entrega e frete** (painel → «Entrega e frete», tabela `public.shop_settings`, migração `20261130201627_frete_minimo_aberto_cancelar.sql`): escolhe entre *cada loja com o seu frete* (campo «Taxa de entrega» da loja) ou *o mesmo frete para todas as lojas*; define a partir de que valor de produtos a entrega é **grátis** (regra geral, e cada loja pode ter a sua em Lojas); liga/desliga o cartão **Poupe** e as **sugestões**.
- **Carrinho**: mostra o frete certo por loja, o cartão «Poupe» («Junta mais Kz X e a entrega fica grátis, poupas Kz Y») com barra de progresso, e sugestões da mesma loja: primeiro o produto **mais barato que já dá a entrega grátis**, depois os mais pedidos. Produtos com opções obrigatórias abrem a página do produto (botão «Escolher»).
- **Lojas** (painel): pedido mínimo, «Entrega grátis a partir de», interruptor **aberta/fechada** e horário (hora de Luanda; também aceita horário que passa da meia-noite). Loja fechada: cartão «Fechada agora», aviso na página da loja e bloqueio no carrinho/checkout; pedido mínimo por cumprir: aviso e bloqueio.
- **No servidor** (`place_order`): loja fechada, pedido mínimo e frete são aplicados na base de dados, não só no ecrã (o cliente nunca consegue contornar). Testado com anulação no fim.
- **Cancelar pedido** (Pedidos → Em curso): o cliente cancela enquanto o pedido está «pendente» e o pagamento ainda não foi confirmado (função `cancel_order`); depois disso tem de falar com a equipa MOVA. O pagamento pendente fica «recusado» e o painel recebe um aviso.
- Teste: `e2e8d`.

## IA no painel e Relatórios (Etapa 8c)

- **Escrever com IA** (painel): botão junto da descrição de **produtos** e **lojas**, do título/texto/botão dos **banners** e do título/texto das **notificações**. Dá 3 sugestões; tu escolhes uma, editas se quiseres e só depois guardas/envias. A IA nunca grava nem envia nada sozinha. Usa o **Claude Haiku 5.5** (`claude-haiku-5-5`, o modelo mais barato) e só escreve com os factos que lhe deres (não inventa preços, descontos nem prazos).
- **Como ligar (uma vez, só tu podes fazer)**: 1) cria uma chave em <https://console.anthropic.com> (API Keys) e adiciona um pouco de crédito; 2) no Supabase → projeto «Mova Startup» → **Edge Functions → Secrets** → novo segredo `ANTHROPIC_API_KEY` com essa chave. Não coloques a chave no site nem no GitHub. Sem a chave, o botão mostra «A IA ainda não está ligada» e o resto do painel funciona normalmente.
- Função `admin-ai` (Edge Function, `supabase/functions/admin-ai`): só administradores; limite de **60 pedidos por hora** por administrador (tabela `public.ai_usage`, migração `20261201104540_ia_uso.sql`) para controlar custos; o texto devolvido é validado e cortado ao tamanho de cada campo; os erros aparecem em português (sem saldo, chave inválida, ocupada…).
- **Relatórios** (painel → «Relatórios», função `admin_report`, migração `20261201233259_relatorios.sql`): período à escolha (hoje, 7 dias, 30 dias, este mês ou datas, até 1 ano); pedidos, entregues, cancelados, clientes novos, receita confirmada, valor médio, fretes cobrados, gráfico por dia (ou por semana em períodos longos), lojas e produtos mais pedidos, pagamentos por método, entregadores; **descarregar CSV** (abre no Excel). «Receita» = pagamentos confirmados de pedidos feitos no período (o mesmo critério da Visão geral). Dias à hora de Luanda. Verificado contra contas diretas na base de dados.
- Testes: `e2e8e` (IA, com a IA simulada), `e2e8f` (Relatórios) e a função `admin-ai` testada fora do Deno com Supabase e Anthropic simulados.

## Cupões de desconto (Etapa 10a e 10b)

- **Painel → Promoções**: o administrador cria cupões com **percentagem** (com teto opcional em Kz) ou **valor fixo**, pedido mínimo, **uma loja** ou todas, datas de início e fim (o fim é o último dia em que vale), limite total de usos e usos por cliente. O «nome interno» (3 a 20 letras, números, `-` ou `_`) é só do administrador. Cada cupão mostra o estado (Ativo, Agendado, Terminado, Esgotado, Inativo), o público, quantas vezes foi usado e quanto já descontou. Um cupão já usado não se remove (fica o histórico): desativa-se.
- **Público (10b)**: «Todos os clientes» ou «Só clientes escolhidos» (lista com pesquisa). Um cupão só para escolhidos nem aparece aos outros e, se alguém adivinhar o nome, o servidor responde como a um código inexistente (`coupon_audience`, `private.coupon_apply`). Ao criar (ou editar), a caixa «Avisar agora os clientes por notificação» cria o aviso «Cupão disponível para si» na app de cada cliente do público e envia-o para o telemóvel (`admin_coupon_audience`).
- **Cliente (10b)**: **não escreve nenhum código**. Ao finalizar a compra vê cartões grandes («Cupão disponível», valor, condições, quanto poupa) com um só botão **«Usar cupão»** (`my_coupons` devolve só os cupões que ele pode usar; se ainda não servir, o cartão diz o que falta, por exemplo «junta mais Kz 4.000 da loja X»). Ao tocar, o ecrã pergunta ao servidor (`check_coupon`) e mostra o desconto e o novo total; «Remover cupão» desfaz. O cupão fica guardado só nesta sessão do navegador e é reconferido ao reabrir. Ao pagar, o servidor (`place_order` com `p_coupon`) **volta a validar tudo**; se recusar, nenhuma encomenda é criada, o cupão sai e o cliente confirma o novo total.
- **Regras (no servidor)**: o desconto incide só nos produtos (a taxa de entrega não muda), é repartido pelas lojas da compra e nunca passa do valor dos produtos. Quem paga o desconto é a loja ou a MOVA. Tentativas com nomes errados são limitadas por cliente.
- O desconto aparece na página de pagamento, em «Pedidos» e no detalhe da encomenda do painel.
- Ficheiros: migrações `20261201234419_cupoes.sql`, `20261203202313_avisos_automaticos_e_cupoes.sql`, `20261204051004_cupao_aviso_com_limite.sql`; `site/finalizar.js` e `.html`, `site/Pedidos.dc.html`, `site/admin/modules.js` (módulo Promoções).

## Avisos automáticos de encomenda e pagamento (Etapa 10b)

Cada aviso novo dentro da app (tabela `notifications`) que **não** pertence a uma campanha do painel segue sozinho para o ecrã do telemóvel:

1. O gatilho `notifications_push` (instrução `AFTER INSERT`, com tabela de transição) junta os avisos novos de contas com telemóvel registado e chama a função `notify-push` (`action: notify`) por `pg_net`, em lotes de 100. O segredo interno `PUSH_TRIGGER_SECRET` vive no Vault (só a base de dados e a função o leem); a função compara-o sem pistas de tempo. Se o push falhar, o aviso dentro da app fica na mesma.
2. Quem recebe o quê (todos com texto em português e destino «Pedidos»): **Compra registada** (uma por compra, mesmo com várias lojas; pede o comprovativo se o método o exige), **Comprovativo enviado**, **Pagamento confirmado / recusado** (com o motivo), **A sua encomenda está a ser preparada**, **A caminho** («já saiu»), **Entregue** («chegou») e **Encomenda cancelada** (só quando foi a equipa a cancelar; quem cancela sozinho já sabe). Os avisos para o administrador (nova encomenda, comprovativo recebido) também chegam ao telemóvel se ele tiver as notificações ativas e abrem o painel.
3. Cada aviso tem a sua `tag` (vários avisos empilham em vez de se substituírem) e abre o destino certo ao tocar.
- Ficheiros: migração `20261203202313_avisos_automaticos_e_cupoes.sql`, `supabase/functions/notify-push/index.ts`, `site/notificacoes.js` (ícone «compra registada»).

## Avisos automáticos para o admin e para os clientes, e avisos programados (Etapa 10c)

Tudo corre dentro do Supabase, sem servidor extra. Um relógio (`pg_cron`, tarefa `mova-automatico`, de minuto a minuto) chama `private.run_automatic()`, que corre três tarefas independentes (um erro numa não pára as outras; o estado e o último erro ficam em `auto_settings`):

1. **Para o administrador** (gatilhos; nunca bloqueiam a operação que os origina): **Pagamento recebido** (quando um pagamento passa a confirmado, um aviso por compra com o total e os códigos), **Novo cliente** e **Nova avaliação** (estes dois com interruptor). Os avisos abrem a página certa do painel (`admin/#encomendas/<id>`, `#clientes`, `#avaliacoes`) e, no sino, ícones e destino próprios.
2. **Para os clientes, novidades** (`private.flush_news`): loja nova (só se tiver pelo menos um produto disponível) e produtos novos (um aviso por loja; muitas novidades de uma vez viram um só «Novidades na MOVA»). Esperam 10 minutos depois da última edição, nunca saem entre as 21h e as 7h (Luanda) e o que já existia ficou marcado como anunciado (`announced_at`), sem rajada. Tocar abre a loja ou o produto.
3. **Para os clientes, festa do site** (`private.flush_season`): ao ligar uma festa em «Festas e aparência», sai uma só vez a mensagem da festa (a que o admin escreveu, ou a padrão). Respeita as datas de início e fim.
4. **Avisos programados** (`scheduled_notifications`, página **Automáticos** do painel): o admin escreve título e mensagem e escolhe hora (Luanda), dias da semana, público (todos, novos, inativos, melhores, um cliente) e o destino ao tocar. Sai uma vez por dia, dentro de uma janela de 2 horas a partir da hora marcada. Se a hora de hoje já passou ao criar, editar ou ativar, o primeiro envio é amanhã. Se a loja ou o produto da ligação deixar de existir, o aviso não sai e o painel mostra o motivo.
- Interruptores (tabela `auto_settings`): novidades, festa, novo cliente/avaliação. Os avisos de compra e pagamento ficam sempre ligados.
- Os avisos novos seguem para o telemóvel pelo mesmo gatilho `notifications_push` da Etapa 10b (`kind` = `news` e `promo` para os automáticos).
- Ficheiros: migrações `20261204113217_avisos_automaticos_2.sql`, `20261204113339_relogio_automatico.sql` e a de destinos do admin; `site/admin/automaticos.js`, `site/admin/admin.js` (sino), `site/admin/admin.css`.

## Avisos no telemóvel do admin e e-mail por Gmail (Etapa 10d)

**Avisos de encomenda no telemóvel do administrador.** Antes, o painel nunca registava o telemóvel do administrador, por isso as novas encomendas só apareciam no sino. Agora:
- `site/admin/avisos.js` mostra uma faixa «Recebe cada nova encomenda no ecrã do telemóvel» até o aparelho ser ligado, e a página **Automáticos** tem o cartão «Avisos de encomendas no telemóvel» (ativar, **aviso de teste**, desligar, quantos aparelhos recebem). Usa o mesmo `mova-push.js` da app de cliente (o painel fornece a `window.MovaCustomer` que ele pede). Ao terminar sessão no painel, o aparelho deixa de receber os avisos do administrador.
- Migração `20261205114533_push_varios_donos.sql`: um telemóvel passa a poder ter **o administrador e um cliente** ao mesmo tempo (`unique (endpoint, user_id)`); outro cliente a registar o mesmo telemóvel ainda substitui o cliente anterior (nunca avisos de uma pessoa no telemóvel de outra). `admin_push_devices()` conta os aparelhos do administrador. `admin_test_push()` (Etapa 10d, migração do Gmail) cria um aviso de teste.
- No iPhone/iPad o painel tem de ser aberto pelo ícone no **Ecrã principal** (regra da Apple); o painel explica-o.

**E-mail por Gmail** (SMTP `smtp.gmail.com:465`, sem serviços de terceiros; limite do Gmail ≈ 500 e-mails/dia).
- Migração `20261205114019_email_gmail.sql`: `auto_settings.mail_user` (Gmail), interruptores `email_admin_enabled` e `email_customers_enabled`; `admin_set_mail(user, palavra-passe)` guarda a **palavra-passe de aplicação** do Google (16 letras) no **Vault** (`GMAIL_APP_PASSWORD`, nunca volta ao navegador) e `admin_clear_mail()` apaga-a; `email_log` (últimos envios, só o administrador lê); gatilho `notifications_email` envia cada aviso novo de encomenda/pagamento para a função `send-email`.
- Edge Function `supabase/functions/send-email` (`smtp.ts`, `mail.ts`, `index.ts`; `verify_jwt` desligado, autentica por si): `notify` (segredo interno `x-push-secret`), `code` (código de confirmação) e `test` (só administrador; envia para o próprio Gmail). Administrador recebe: nova encomenda, comprovativo, pagamento recebido, «não recebi». Clientes recebem (só com e-mail **confirmado**): compra registada, pagamento confirmado/recusado, a preparar, a caminho, entregue, cancelada. **Ofertas e novidades nunca vão por e-mail.** Um aviso já enviado não se repete.
- Painel, página **Automáticos**, cartão «E-mail por Gmail»: 4 passos do Google, Gmail + palavra-passe, «Guardar e enviar teste», interruptores, últimos e-mails (enviado/falhou e o motivo), trocar e remover.
- Cliente, página `email.html` (linha «E-mail» no Perfil): guarda o e-mail e confirma-o com um **código de 6 números** (`request_email_code`/`verify_email_code`: vale 10 min, 5 tentativas, 5 pedidos por dia, 60 s entre pedidos; o código só fica guardado com hash). `customers.email_verified_at` só se escreve pela função; mudar o e-mail apaga a confirmação.
- **Como o dono liga o Gmail:** (1) conta Google → Segurança → ligar «Verificação em 2 passos»; (2) abrir `myaccount.google.com/apppasswords`; (3) nome «MOVA» → Criar; (4) copiar as 16 letras e colá-las em Automáticos → E-mail por Gmail, com o Gmail → «Guardar e enviar teste».

## Confirmar o Gmail ao criar conta (Etapa 10e)

- **Quando se aplica:** só depois de o administrador guardar o Gmail, o e-mail de teste ter corrido bem **e** o interruptor «Pedir o Gmail e um código a quem cria conta» (Automáticos → E-mail por Gmail, `auto_settings.email_confirm_signup`) estar ligado. Antes disso nada muda. Se o Gmail falhar um dia, o administrador desliga o interruptor e ninguém fica impedido de comprar.
- **Contas novas** (criadas a partir de 6 Dez 2026) escrevem o Gmail ao criar conta e só entram depois de confirmar o código de 6 números (`site/entrar.js`: a sessão só é guardada depois de o código estar certo). Quem criou conta e saiu a meio, ao voltar a entrar passa pelo mesmo passo. As contas antigas não são obrigadas.
- **Aviso no painel:** na Visão geral, o cartão «Falta ligar» lembra o dono de ligar o Gmail (atalho para Automáticos) enquanto o Gmail não estiver guardado e testado, ou de ligar o interruptor se o Gmail já funciona; desaparece quando está tudo ligado. Com o Gmail ligado, o ecrã de criar conta passa a dizer «o teu número, uma palavra-passe e o teu Gmail para receberes um código».
- **Servidor:** `public.email_confirmation_required()` (anónimo, só sim/não), `public.my_email_status()` e o gatilho `orders_need_email` (recusa criar encomendas a quem ainda tem de confirmar, com a mensagem «Confirma o teu e-mail para poderes comprar…»), tudo na migração `20261206000911_email_obrigatorio_no_registo.sql`.

### Limite diário de ofertas e aviso de teste (Etapa 10e, parte 2)

- **Máximo de avisos de oferta por dia** (Automáticos, `auto_settings.push_daily_cap`, de 1 a 20; por defeito 3): conta, por cliente e por dia (hora de Luanda), os avisos de novidades, festas, programados e cupões (`news` e `promo`). Passado o limite, o aviso continua dentro da app, mas o telemóvel não toca. Avisos de encomenda e pagamento nunca são limitados, e os donos da loja (administradores) também não. Feito em `private.marketing_push_allowed()`, chamada pelo gatilho `private.notifications_push` (migrações `20261206064003_limite_diario_de_ofertas.sql` e `20261206064042_previa_de_avisos_e_limite_sem_admin.sql`).
- **«Enviar teste a mim»** no formulário de aviso programado: cria o aviso só para o administrador que está a escrever (título começa por «Teste ·»), com o mesmo destino ao tocar, para ver como fica no sino e no telemóvel antes de programar (`public.admin_preview_notification`). Não programa nem envia a mais ninguém.

## Pagamentos automáticos com a Kambatime (Etapa 11)

- **O que é:** dois métodos novos, «Multicaixa Express (automático)» e «Pagamento por Referência (automático)», que cobram através da Kambatime (GPO, `https://api.kambatime.com/api`). O cliente não envia comprovativo: a encomenda fica paga sozinha quando a Kambatime avisa. Os métodos antigos (com comprovativo) **não foram apagados**: em Configurações cada método (novo ou antigo) liga-se e desliga-se com um botão.
- **Chave da API:** guarda-se no painel (Configurações → «Pagamentos online (Kambatime)»), que a manda para o Vault do Supabase (`KAMBATIME_API_KEY`). **Nunca** fica no site, no repositório nem volta ao navegador. O modo (teste ou real) deduz-se do prefixo da chave (`gpo_test_` / `gpo_live_`). Se a chave for recusada pela Kambatime, os métodos automáticos desligam-se sozinhos. Se a chave alguma vez for exposta, troca-a no painel da Kambatime e cola a nova no painel da MOVA.
- **Só liga depois de testar:** o servidor recusa ativar um método automático enquanto a chave não tiver sido guardada **e** testada (`private.payment_methods_guard`). O teste (`gateway-pay`, ação `test`) não cria nenhum pagamento.
- **Fluxo do cliente** (`site/finalizar.js`, `gateway-pay` ação `start`), sem toques a mais: ao escolher o método, o ecrã aparece logo (sem esperar pela leitura das encomendas) e o pedido segue sozinho. *Express* → o pedido vai para o número da compra («A enviar o pedido ao teu telemóvel…»); o cliente pode mudar o número e pedir de novo («Não recebi»; o servidor só reenvia ao fim de 2 minutos); *Referência* → gera sozinha Entidade e Referência (válidas por alguns dias) com botão «Copiar». Enquanto espera, a página pergunta de 4 em 4 segundos (e logo ao abrir) e muda sozinha para «Pagamento aprovado» (com som). No servidor, `gateway-pay` não vai ao serviço de autenticação (a plataforma já verificou o token), lê a chave e a compra ao mesmo tempo e regista os tempos em `ms` (`before`, `kambatime`, `after`) nos registos da função. Valor mínimo 100 Kz. O valor vem sempre da base de dados, nunca do navegador. Em «Pedidos» aparece «A aguardar o pagamento (Multicaixa)» e «Pagar agora».
- **Aprovação sem depender do aviso (testado com um pagamento real):** a API da Kambatime deixa perguntar o estado (`GET /v1/payments/{id}`). A MOVA usa-o de três formas: a página do cliente pergunta de 4 em 4 segundos (`gateway-pay`, ação `check`); um relógio do servidor (`pg_cron` → `private.gateway_sync_tick` → função `gateway-sync`) pergunta de minuto a minuto pelos pagamentos por pagar dos últimos 7 dias, mesmo com a página fechada; e o aviso (webhook), se a Kambatime o enviar, aprova na hora. Só aprova se o valor pago na Kambatime for pelo menos o valor do pedido; se for diferente, fica registado em «Avisos recebidos» e confirma-se à mão.
- **Aviso de pagamento (webhook):** a função `gateway-webhook` recebe o aviso da Kambatime, só age se o identificador for de um pagamento nosso e chama `public.gateway_settle` (confirma o pagamento, avisa o cliente e o admin; idempotente). O endereço (com um código secreto) aparece no painel, com «Copiar». Como a documentação da Kambatime não descreve o formato do aviso, o receptor é tolerante e **regista cada aviso recebido** (`gateway_events`, visível no painel em «Avisos recebidos da Kambatime») para o ajustarmos se for preciso. Opcionalmente guarda-se um segredo de assinatura (`KAMBATIME_WEBHOOK_SECRET`) para verificar a assinatura HMAC-SHA256.
- **Confirmação manual continua:** no pedido, «Confirmar pagamento» serve de recurso (só depois de veres o dinheiro na conta da Kambatime).
- **Modo de teste:** só com chave `gpo_test_` há botões «Simular pagamento» (ação `simulate`). Com a chave real não há simulação: o pagamento tem de ser feito de verdade.
- **Ficheiros:** `supabase/functions/gateway-pay`, `supabase/functions/gateway-webhook`, `site/admin/gateway.js`, migrações `20261206121617_pagamentos_kambatime.sql` e `20261206191133_gateway_modo_pela_chave.sql`.
- **Para pôr em produção:** (1) pedir à Kambatime que registe o endereço do aviso mostrado no painel; (2) ativar «Multicaixa Express (automático)», fazer uma compra pequena (≥ 100 Kz) e ver a aprovação sozinha; (3) só então desligar os métodos antigos, se quiseres.

## Estado atual

Feito: identidade visual (roxo + vermelho) e ecrãs do cliente ligados ao catálogo real, responsivos, com pesquisa; entrar/criar conta dos clientes com número de telemóvel; carregamento rápido com catálogo guardado; finalização de
compra com dados, localização pontual, métodos de pagamento e comprovativo; painel administrativo (entrada protegida,
dashboard com dados reais, Página inicial, Categorias, Lojas, Produtos e menus, Encomendas com confirmação de
pagamentos, Pagamentos, Entregadores, Configurações com webhook, sino); esquema, segurança e armazenamento no Supabase;
build e publicação automática.

Limites conhecidos: o administrador entra ainda com Gmail + palavra-passe; os pagamentos manuais são confirmados à mão e o pagamento automático Kambatime só liga depois de testado com uma compra real; os avisos push só chegam ao ecrã do telemóvel depois de o cliente ativar (no iPhone, só a partir do ícone no Ecrã principal); não há
WhatsApp para clientes; a app ainda não mostra distância até à loja. Por desenvolver: ver as sugestões no relatório final.
Se a leitura do dashboard falhar, os números aparecem a zero com um aviso; os dados de demonstração só aparecem com o
interruptor ligado e vêm sempre identificados.

## Etapa 12 · Lançamento (10 Dez 2026)

- **Produtos da MOVA (sem loja parceira).** A MOVA tem uma loja interna (`stores.is_house = true`, uma só, não se elimina). Os produtos dela são os «produtos fora das lojas»: aparecem na secção **«Produtos da MOVA»** do Início (chave `mova` em `home_sections`, o administrador mostra/esconde, renomeia e reordena em Página inicial) e no carrinho como «MOVA». A loja interna não aparece nas listas de lojas (`M.shops` exclui-a; `M.stores` mantém-na para o carrinho e a página «Ver todos»). No painel, Produtos e menus propõe a loja «MOVA · produto da própria MOVA (sem loja)» como primeira escolha. Frete e horário da MOVA edita-se em Lojas.
- **Páginas legais.** Tabela `legal_pages` (`quem-somos`, `termos`, `privacidade`): leitura pública, edição só do administrador em Configurações › Páginas legais (`admin/legal.js`). Público em `/legal.html?p=…`, ligado em Ajuda e no ecrã de criar conta. O texto-base cita a Lei n.º 15/03 (Defesa do Consumidor) e a Lei n.º 22/11 (Protecção de Dados Pessoais) e deve ser revisto por um(a) advogado(a). Formato: `## Título`, `- item`, linha em branco entre parágrafos.
- **Pagar mais depressa.** Ao escolher o método, a folha muda logo para «A preparar o teu pagamento…» e o navegador abre a ligação ao servidor mal a página carrega. Medido no servidor: pedir o Express à Kambatime demora cerca de 0,6 s (212 ms antes, 273 ms Kambatime, 108 ms depois); o resto é a rede do telemóvel.
- **Zerar antes de lançar.** `supabase/ops/zerar-para-lancamento.sql` (não é migração) apaga pedidos, pagamentos, clientes, lojas, produtos, entregadores, cupões e avisos de teste, mantendo administradores, pagamentos, Kambatime, categorias, secções do Início, ajuda, páginas legais, avisos programados e a loja interna MOVA. A numeração das encomendas recomeça em MV-1001.
- **Gmail sem palavra-passe de aplicação (segundo método).** Quem não consegue criar a palavra-passe de aplicação do Google usa um pequeno script do Google Apps Script na própria conta Gmail (`MailApp.sendEmail`, limite ≈ 100 e-mails/dia em contas normais). Em Automáticos › E-mail por Gmail o painel gera um **segredo** no navegador, mostra o código do script já com o segredo (botão «Copiar código») e os passos (Novo projeto › colar › Implementar › Aplicação Web, «Executar como: Eu», «Quem tem acesso: Qualquer pessoa» › autorizar); o dono cola o URL `/exec` e toca em «Guardar e enviar teste». Migração `20261208104633_gmail_sem_palavra_passe.sql`: `auto_settings.mail_transport` (`smtp`|`script`), `admin_set_mail_script(user, url, segredo)` guarda `GMAIL_SCRIPT_URL` e `GMAIL_SCRIPT_SECRET` no **Vault** (nunca voltam ao navegador; o segredo só fica na sessão até o teste correr bem), `mail_transport_ready()` aceita um dos dois métodos e `admin_clear_mail()` apaga tudo. `send-email` ganhou `script.ts` (POST ao script, segue o redirecionamento do Google, erros em português) e escolhe sozinho o método guardado; um método novo apaga o anterior. O restante (avisos, código de confirmação no registo, interruptores) funciona igual nos dois métodos.
- **Gmail com dois métodos e menos spam.** A migração `20261208212834_gmail_dois_metodos.sql` deixa guardar a palavra-passe de aplicação **e** o script do Google ao mesmo tempo (`admin_mail_methods`, `admin_set_mail_transport`): o principal envia primeiro e, se falhar ou o limite do dia acabar, `send-email` reenvia só o que falhou pelo outro (`route.ts`, testado). O painel mostra «Principal» e «Reserva» e deixa trocar. Os e-mails foram refeitos (`mail.ts`): cabeçalho escuro com o logo (`site/brand/mova-email-logo.png`, servido pelo site), fio laranja, rodapé «Huambo, Angola» e «aviso de serviço»; o e-mail do código não tem ligações; SMTP agora usa quoted-printable, `Reply-To`, EHLO com o nome do site e **sem** `Message-ID` inventado (o Gmail cria um verdadeiro). As notificações dentro da app mostram o logo em círculo com um selo de estado. `SITE_URL` (secret da função) decide o endereço usado nas ligações e no logo dos e-mails: mudar para https://www.lojasmova.com quando o domínio estiver ligado.
- **Frete pela distância e «2 abas» (Etapa 13).** Migração `20261211044400_frete_por_distancia.sql`. Em Lojas, cada loja pode **cobrar a entrega pela distância**: a «Taxa de entrega» é o valor base, cobre os primeiros `fee_included_m` metros (1000) e depois soma `fee_step_price` Kz (150) a cada `fee_step_m` metros (500), isto é, 300 Kz por quilómetro a mais. A distância é em linha reta (Haversine, `private.distance_m`) × `fee_road_factor` (1,3, porque as ruas são mais longas que a linha reta) entre as coordenadas da loja (`lat`, `lng`) e o ponto do cliente. `max_distance_m` (vazio = sem limite) recusa moradas fora da zona. **Quem decide é o servidor**: `private.delivery_fee_for(loja, subtotal, lat, lng)` é chamado por `place_order` com a localização enviada (`p_location`); o carrinho mostra «desde Kz 500» e o pagamento recalcula a cada localização (`M.feeQuote` em `mova-data.js` repete as contas do servidor). Ordem das regras: entrega grátis a partir de X → modo «igual para todas» → distância → taxa fixa. Sem coordenadas da loja vale só a taxa base; com coordenadas e sem localização do cliente, não deixa pagar e explica como a dar. `stores.category2_id` põe a loja em **duas abas** de categorias (Início, Categorias). `product_costs` guarda o preço do restaurante por produto (só o administrador lê): o preço na app é esse valor + 25 % (15 % lucro + 10 % frete), arredondado para cima a 50 Kz.
- **Restaurante Like (primeira loja).** `supabase/seed/restaurante-like.sql` cria a loja, 8 abas de menu e 48 produtos com as imagens de `site/media/like/` (fotos reais da pasta «Comida» e pratos recortados dos cartazes, sem os números de preço; bebidas e alguns pratos de matabicho ficam sem foto até haver melhores). Preços lidos dos cartazes (os papéis escritos à mão têm prioridade). Corre uma só vez (não repete se a loja já existir).

### Etapa 15: banners, domínio próprio e lista de lançamento

- **Banners que deslizam**: o ecrã Início passa ao banner seguinte sozinho. O tempo escolhe-se no painel (Página inicial → «Passar ao banner seguinte a cada»: não deslizar, 3 a 30 s; guardado em `home_sections.rotate_seconds` da linha `banners`, por omissão 6 s). Pausa quando o cliente toca ou passa o rato, com o separador escondido e com «reduzir movimento» ligado; também se pode arrastar com o dedo.
- **Domínio próprio (www.lojasmova.com)**: o build calcula o endereço público do site (`SITE_URL`, ou o ficheiro `site/CNAME`, ou o GitHub Pages) e escreve nas páginas públicas o `canonical`, o cartão de partilha (`og:` / `twitter:` com `brand/og-mova.jpg`, para o WhatsApp), o `robots.txt` e o `sitemap.xml`. **Para mudar para o domínio**: (1) comprar o domínio e apontar o DNS (4 registos A do GitHub Pages para o domínio sem «www» e um CNAME `www` → `wilsonfernandess777-ux.github.io`); (2) criar o ficheiro `site/CNAME` com `www.lojasmova.com`; (3) definir o domínio em Settings → Pages e ligar «Enforce HTTPS»; (4) definir o segredo `SITE_URL` (`https://www.lojasmova.com`) das funções `notify-push` e `send-email`, para os avisos e os e-mails abrirem o domínio novo. Os clientes têm de voltar a entrar e a ativar as notificações no endereço novo (cada endereço tem a sua própria sessão e os seus próprios avisos).
- **Lista de lançamento** (painel → Visão geral → «Falta ligar»): mostra o que ainda falta (Gmail, Kambatime sem chave ou em teste, 0 telemóveis com avisos, lojas sem horário, produtos escondidos à espera de preço, domínio ainda em github.io).
- **Auditoria**: índices nas chaves estrangeiras que faltavam e `search_path` fixo na função do preço fixo (migração `20261214230000_auditoria_lancamento_indices_e_search_path.sql`); fotos dos restaurantes mais leves (-40 %).
