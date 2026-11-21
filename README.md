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
  mova-data.js           Conteúdo de exemplo dos ecrãs do cliente (ainda não vem da base de dados)
  support.js             Runtime dos ecrãs (React + motor de desenho)
  admin/                 Painel administrativo (entrada protegida em /admin)
design/                  Quadros de design (Identidade, Estados) e canvas.json. Não são publicados
supabase/migrations/     Migrações SQL versionadas (a única forma de mudar a base de dados)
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

Se o URL ou a chave pública do Supabase faltar tanto nas variáveis como no ficheiro, o build emite
um aviso e publica os ecrãs estáticos com a configuração de conexão vazia. O painel administrativo
continua bloqueado e mostra que a ligação não está configurada. Valores usados de qualquer uma das
fontes com URL inválida ou chave secreta continuam a impedir a publicação.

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

Tabelas: `admins`, `customers`, `categories`, `stores`, `menu_sections`, `products`, `product_option_groups`,
`product_options`, `promotions`, `couriers`, `orders`, `order_items`, `payments`, `notifications`.
Armazenamento: `catalog` (imagens públicas, só a administração escreve) e `payment-proofs` (privado, cada cliente só na sua pasta).

Ainda **não existe** criação de encomendas nem envio de comprovativos pelos clientes: virão por funções seguras
no servidor quando o checkout for desenvolvido, para o cliente nunca escolher preços nem estado. Não há pagamentos
automáticos: a administração confirma ou rejeita manualmente.

### Criar o primeiro administrador

Ninguém se torna administrador pela aplicação. A tabela `admins` só se escreve no servidor.

1. No Supabase → Authentication → Users → **Add user**: e-mail e palavra-passe (marca "Auto Confirm User").
2. No SQL Editor, regista essa conta como administradora:

```sql
insert into public.admins (user_id)
select id from auth.users where email = 'o-teu-email@exemplo.com';
```

A palavra-passe fica só no Supabase. Nunca a escrevas em ficheiros do repositório.

## Estado atual

Feito: identidade visual e ecrãs do cliente; painel administrativo (layout, dashboard e entrada protegida);
esquema, segurança e armazenamento no Supabase; build e publicação automática.

Por desenvolver (próximas etapas, uma de cada vez): ligar os ecrãs do cliente à base de dados, módulos do painel
(lojas, categorias, produtos, encomendas, pagamentos, clientes, entregadores, promoções), registo e entrada de clientes, checkout.
Os valores do dashboard aparecem a zero e os dados de demonstração vêm sempre identificados.
