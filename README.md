# MOVA

Marketplace e delivery do Huambo, Angola. **Tudo perto. Tudo chega.**

Este repositório guarda o código-fonte da MOVA: a app do cliente, o painel administrativo e as migrações da base de dados.

## Como as peças se encaixam

| Peça | Função |
| --- | --- |
| **Claude** | Desenvolvimento e alterações do código |
| **GitHub** (este repositório) | Código e histórico de versões |
| **Netlify** | Hospedagem. Cada push para `main` constrói e publica o site |
| **Supabase** (projeto "Mova Startup") | Base de dados, autenticação e armazenamento. Os dados vivem aqui e **não** são afetados por atualizações do código |

## Estrutura

```
site/                    O que é publicado
  Main.dc.html …         Ecrãs do cliente (Início, Restaurante, Produto, Carrinho, Categorias, Pedidos, Perfil)
  Logo / Icon / Photo / Nav / ProductCard .dc.html   Componentes dos ecrãs
  brand/                 Logótipo oficial (mova-logo.webp, mova-mark.webp) e ícone do separador. favicon.ico e apple-touch-icon.png ficam na raiz
  mova-data.js           Conteúdo de exemplo dos ecrãs do cliente (ainda não vem da base de dados)
  support.js             Runtime dos ecrãs (React + motor de desenho)
  entrar.html / entrar.js   Entrar e Criar conta dos clientes (primeiro ecrã da app)
  customer-guard.js      Leva ao /entrar quem não tem conta iniciada; terminar sessão
  admin/                 Painel administrativo (entrada protegida em /admin): admin.js (entrada, dashboard, ponte para a base),
                         modules.js (Categorias, Lojas, Produtos e menus, Encomendas, Entregadores)
design/                  Quadros de design (Identidade, Estados), canvas.json e brand/ (logótipo original em PNG, para gerar novas versões). Não são publicados
supabase/migrations/     Migrações SQL versionadas (a única forma de mudar a base de dados)
supabase/functions/      Edge Functions (admin-setup: criação única do administrador; customer-signup: criar conta de cliente). Não são publicadas no Netlify
scripts/build.mjs        Build: gera dist/ e verifica o site
scripts/preview.mjs      Servidor local para ver dist/
netlify.toml             Build, pasta publicada, redirecionamentos e cabeçalhos de segurança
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
ou ligações entre ecrãs. Se falhar, o Netlify não publica e mantém a última versão boa.

## Publicação (Netlify)

- Branch de produção: `main`. Cada push dispara o build e a publicação.
- Comando de build: `node scripts/build.mjs`. Pasta publicada: `dist`.
- Configuração do Supabase: `supabase.public.json` (só valores públicos: URL do projeto e chave publicável).
  Opcionalmente, as variáveis `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` no Netlify (Site configuration →
  Environment variables) têm prioridade sobre o ficheiro. **Nunca** uma chave secreta ou `service_role`.
- A app do cliente é feita de páginas estáticas, por isso não há regra de SPA `/* → /index.html`.
  `/` mostra o ecrã Início e `/admin` redireciona para `/admin/`.

## Base de dados (Supabase)

Projeto **"Mova Startup"**. Regras:

- Mudanças ao esquema só por ficheiros novos em `supabase/migrations/`, que **só adicionam**. Nunca se apagam dados nem tabelas sem autorização expressa.
- Todas as tabelas têm RLS ligado. Visitantes só leem o catálogo ativo. Cada cliente só vê os seus dados. Administradores gerem tudo.
- **Chaves secretas nunca entram no código nem no Netlify.** O site usa só a chave pública.

Tabelas: `admins`, `admin_setup`, `customers`, `categories`, `stores`, `menu_sections`, `products`, `product_option_groups`,
`product_options`, `promotions`, `couriers`, `orders`, `order_items`, `payments`, `notifications`.
Armazenamento: `catalog` (imagens públicas, só a administração escreve) e `payment-proofs` (privado, cada cliente só na sua pasta).

Ainda **não existe** criação de encomendas nem envio de comprovativos pelos clientes: virão por funções seguras
no servidor quando o checkout for desenvolvido, para o cliente nunca escolher preços nem estado. Não há pagamentos
automáticos: a administração confirma ou rejeita manualmente.

### Clientes (Gmail + número + palavra-passe)

A app do cliente abre em `/entrar`. **Criar conta** pede Gmail (`@gmail.com`), número de telemóvel e palavra-passe;
**Entrar** usa Gmail + palavra-passe (o número fica guardado como dado, não serve para entrar). O navegador guarda
as credenciais (campos com `autocomplete` correto) e a sessão (`localStorage`, chave `mova.customer.session`).
Sem confirmação por e-mail/SMS e sem recuperação de palavra-passe. A conta é criada pela Edge Function
`customer-signup` (chave de serviço injetada pelo Supabase). Limites conhecidos: não se verifica que o cliente é dono
do Gmail e não há captcha nem limite de criações; a base já impede Gmail e número repetidos (índices únicos).

### Administrador (conta única, criada uma só vez)

Em `/admin`, enquanto ainda não existe administrador, aparece **"Criar conta de administrador"**: Gmail, número de
telemóvel e palavra-passe. A entrada passa a ser por Gmail + palavra-passe. Regras:

- **Uma única conta, criada uma única vez.** Depois de criada, a página mostra só o login e a criação fica fechada
  para sempre (também se a conta for apagada mais tarde: o trinco `admin_setup` mantém-na fechada).
- **Sem confirmação** por e-mail ou SMS e **sem recuperação de palavra-passe**. O número de telemóvel fica guardado
  apenas como dado (`admins.phone`); não é usado para entrar.
- Só aceita endereços `@gmail.com`. A palavra-passe tem pelo menos 8 caracteres e nunca fica no código, no GitHub nem no Netlify.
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

Em `/admin`: **Categorias**, **Lojas**, **Produtos e menus** (com secções), **Encomendas** e **Entregadores**,
mais os números reais do dashboard (`admin_overview()` e as últimas encomendas).

- **Nada se apaga.** As listas só ativam/desativam (ou marcam esgotado). Não existe nenhum botão nem pedido de apagar.
- Cada pedido leva a sessão do administrador e a chave pública; quem decide é o RLS, não o ecrã.
- Imagens (logótipo, capa, produto, categoria): reduzidas no navegador e enviadas para o bucket público `catalog`
  (máx. 5 MB, JPG/PNG/WebP; o painel converte para WebP). Imagens antigas ficam guardadas.
- Encomendas: pendente → em preparação → a caminho (exige entregador) → entregue; cancelar pede confirmação.
  Os pagamentos aparecem só em leitura (a gestão de pagamentos é uma etapa própria).
- Atalhos do dashboard: `#lojas/novo`, `#produtos-e-menus/novo`, `#entregadores/novo`, `#encomendas`.

## Estado atual

Feito: identidade visual e ecrãs do cliente; entrar/criar conta dos clientes; painel administrativo (entrada protegida,
dashboard com dados reais, Categorias, Lojas, Produtos e menus, Encomendas, Entregadores); esquema, segurança e
armazenamento no Supabase; build e publicação automática.

Por desenvolver (próximas etapas, uma de cada vez): ligar os ecrãs do cliente à base de dados (ainda usam dados de
exemplo), checkout e criação de encomendas pelos clientes, módulos Pagamentos, Clientes, Promoções, Relatórios e
Configurações. Se a leitura do dashboard falhar, os números aparecem a zero com um aviso; os dados de demonstração
só aparecem com o interruptor ligado e vêm sempre identificados.
