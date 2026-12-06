# 🍰 Encantos Gourmet — Cardápio Digital Omnichannel & Painel Lojista

Aplicação web full-stack desenvolvida para a confeitaria **Encantos Gourmet** (*São Luís de Montes Belos - GO*), combinando **Cardápio Digital Omnichannel** (Delivery, Retirada na Loja e Consumo na Mesa via QR Code), **Personalizador de Bolos ("Montar Bolo")** e **Painel Administrativo do Lojista** com pedidos em tempo real (SSE) e upload de fotos na nuvem.

- **Vitrine Online (Vercel):** https://encantos-gourmet-frontend.vercel.app
- **API & Servidor (Render):** https://encantos-gourmet-api.onrender.com
- **Endereço Físico:** R. Jabaquara, 530 - St. Central, São Luís de Montes Belos - GO, 76050-363
- **Redes Oficiais:** Instagram [@encantosgourmetgo](https://www.instagram.com/encantosgourmetgo) · WhatsApp `(64) 9 9269-6610`

---

## ✨ Funcionalidades Principais

### Para o Cliente
- **Vitrine & Cardápio Interativo:** 5 categorias (*Bolos & Tortas*, *Salgados & Assados*, *Doces Finos*, *Kits Festa & Buffet* e *Bebidas*), busca com debounce (`250ms`) e abertura imediata com Skeleton Loading.
- **Personalizador de Bolos ("Montar Bolo"):** montagem guiada com escolha de tamanho/peso, massa, recheio (seleção única) e tema da decoração, com cálculo automático em tempo real.
- **Sacola & Checkout Omnichannel via WhatsApp:**
  - **Delivery** com cálculo de taxa por bairro (*Centro*, *Aeroporto/Vila Aurora*, *Setor Sul/Outros Bairros*).
  - **Retirada na Loja** com link direto para o Google Maps.
  - **Consumo na Mesa** com autopreenchimento via QR Code (`?mesa=01`).
  - Preservação automática da sacola em caso de erro de rede/API e envio da mensagem estruturada ao WhatsApp somente após confirmação do servidor.

### Para o Lojista (Painel Administrativo)
- **Pedidos em Tempo Real (SSE):** stream `GET /api/orders/stream` com alerta sonoro para novos pedidos, paginação de histórico e atualização de status (*Pedido Recebido*, *Em Produção*, *Saiu para Entrega*, *Concluído*).
- **Gestão Completa do Cardápio (CRUD):** cadastro, edição, ativação/pausa imediata (UI otimista com rollback em erro) e exclusão de produtos, com compressão automática para WebP e upload na nuvem via **Cloudinary**.
- **Gestão do Personalizador de Bolos:** cadastro, edição, pausa e exclusão de **Tamanhos/Pesos/Preços**, **Massas** e **Recheios** persistidos no PostgreSQL (`store_settings`).

---

## ⚡ Performance & Segurança

### Performance
- **Carregamento ultrarrápido em mobile (Slow 4G):** Tailwind CSS pré-compilado (`styles.css` ~5,4 KB Brotli) sem runtime CDN bloqueante, fontes Google otimizadas (4 pesos com `preconnect` e carga assíncrona) e logo em WebP (`logo.webp`).
- **Code Splitting:** o código do Painel Lojista (`frontend/admin.js`) é baixado sob demanda apenas quando o lojista acessa a área administrativa.
- **API & Rede:** endpoint consolidado `GET /api/menu` com cache em memória (invalidação imediata na escrita) e `stale-while-revalidate`, compressão **Brotli (`br`)** e **Gzip**, suporte a `ETag` (`304 Not Modified`), timeouts via `AbortSignal.timeout`, cabeçalho `Server-Timing` e coleta leve de Core Web Vitals (`POST /api/vitals`).
- **Banco de Dados:** pool de conexões `pg.Pool`, queries com colunas explícitas (sem `SELECT *`), consultas em paralelo (`Promise.all`) e índices dedicados em `products` e `orders`.

### Segurança
- **Autenticação Stateless `HMAC-SHA256`:** login desabilitado (`HTTP 503`) se `ADMIN_USER`/`ADMIN_PASS` não estiverem configurados no ambiente; salt CSPRNG de 256 bits quando `SESSION_SECRET` não é definido; rate-limit por IP resistente a spoofing de `X-Forwarded-For` + trava global contra força bruta.
- **Integridade de Checkout no Servidor:** preços, variantes, disponibilidade (produtos/tamanhos esgotados), limite de 50 linhas, quantidade (`1..999`) e taxa de entrega são recalculados e validados no backend, nunca confiados ao navegador.
- **Proteção de Dados & Cabeçalhos HTTP:** `Row Level Security (RLS)` ativado nas 4 tabelas em `backend/schema.sql`, escape XSS (`escapeHtml`), validação estrita de `image_url`, rate-limit contra spam de pedidos e cabeçalhos `CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e CORS com whitelist.

---

## 🧱 Arquitetura e Estrutura de Pastas

```text
encantos-gourmet-system/
├── backend/
│   ├── data/
│   │   └── local-db.json            # Persistência JSON local (fallback automático sem Postgres)
│   ├── src/
│   │   ├── config/
│   │   │   ├── cloudinary.js        # Upload assinado (SHA-1) para Cloudinary via HTTPS nativo
│   │   │   ├── database.js          # Camada de dados híbrida (PostgreSQL + cache em memória + JSON)
│   │   │   └── initialData.js       # Catálogo inicial (5 categorias, 10 produtos e opções de bolo)
│   │   ├── controllers/
│   │   │   ├── orderController.js   # Checkout omnichannel, validação de preço/frete e stream SSE
│   │   │   └── productController.js # CRUD de produtos, paginação e validação de imagens
│   │   ├── middlewares/
│   │   │   └── adminAuth.js         # Login lojista, tokens HMAC-SHA256 e rate-limit anti-spoofing
│   │   ├── routes/
│   │   │   └── api.js               # Roteador central da API REST (/api/* e /health)
│   │   └── server.js                # Servidor HTTP nativo, Brotli/Gzip, ETag, Server-Timing e CSP
│   ├── .env.example                 # Modelo de variáveis de ambiente
│   ├── package.json                 # Dependências mínimas do backend (apenas `pg`)
│   └── schema.sql                   # Tabelas, índices de performance, RLS e seed inicial
├── frontend/
│   ├── index.html                   # Vitrine, Cardápio, Montar Bolo, Sacola, Checkout e RUM
│   ├── admin.js                     # Módulo do Painel Lojista (carregado sob demanda)
│   ├── styles.css                   # Tailwind CSS pré-compilado e minificado
│   ├── logo.webp / logo.png         # Logo oficial otimizada em WebP com fallback PNG
│   ├── favicon.png                  # Ícone oficial da aba do navegador
│   └── vercel.json                  # Cabeçalhos de cache e segurança para a Edge CDN da Vercel
├── tests/
│   └── qa.test.js                   # Suíte com 42 testes automatizados (API, E2E UI, Perf e Segurança)
├── iniciar.bat                      # Inicializador rápido para Windows
├── enviar_github.bat                # Script auxiliar de envio ao GitHub
└── package.json                     # Scripts globais (`npm start` e `npm test`)
```

---

## 🔌 Principais Rotas da API

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| `GET` | `/health` | Público | Health check leve (sem banco) + resumo `p75` de Web Vitals (RUM) |
| `GET` | `/api/menu` | Público | Payload consolidado (config, categorias, produtos ativos e opções de bolo) |
| `GET` | `/api/products` | Público / Admin | Lista produtos com filtros (`?category=`, `?limit=`, `?offset=`); `?all=true` requer token admin |
| `POST` | `/api/orders` | Público | Registra pedido com recálculo de preço/frete no servidor e gera link do WhatsApp |
| `POST` | `/api/vitals` | Público | Recebe métricas de Core Web Vitals (`LCP`, `FCP`, `CLS`, `INP`, `TTFB`) |
| `POST` | `/api/admin/login` | Público | Autentica o lojista e emite token `HMAC-SHA256` (com rate-limit) |
| `GET` | `/api/orders` | Admin | Lista pedidos paginados (`?limit=&offset=`) |
| `GET` | `/api/orders/stream` | Admin | Stream SSE em tempo real para novos pedidos e mudanças de status |
| `POST/PUT/PATCH/DELETE` | `/api/products/*` | Admin | CRUD completo e pausa/reativação de itens do cardápio |
| `PUT` | `/api/cake-options` | Admin | Atualiza tamanhos, massas e recheios do personalizador de bolos |
| `POST` | `/api/upload` | Admin | Envia imagem Base64 para o Cloudinary e retorna URL otimizada |

---

## 🚀 Como Executar Localmente

1. **Pré-requisito:** [Node.js 18+](https://nodejs.org/).
2. **Configure o ambiente:** copie [`backend/.env.example`](backend/.env.example) para `backend/.env` e defina `ADMIN_USER` e `ADMIN_PASS` (use uma senha forte em produção).
3. **Inicie o servidor:**
   ```bash
   npm start
   ```
   *(No Windows, você também pode clicar duas vezes em [`iniciar.bat`](iniciar.bat).)*
4. Acesse em `http://localhost:3000`.

### Variáveis de Ambiente (Produção — Render)

| Variável | Obrigatória | Descrição |
|---|---|---|
| `ADMIN_USER` / `ADMIN_PASS` | Sim | Credenciais exclusivas do Painel Lojista (sem elas o login fica bloqueado com `503`) |
| `SESSION_SECRET` | Recomendada | Chave longa e aleatória para assinatura HMAC persistente entre reinícios |
| `DATABASE_URL` | Recomendada | String de conexão PostgreSQL/Supabase (sem ela usa fallback `backend/data/local-db.json`) |
| `WHATSAPP_NUMBER` | Opcional | Número destino dos pedidos (padrão `5564992696610`) |
| `CLOUDINARY_URL` *(ou `CLOUD_NAME`/`API_KEY`/`API_SECRET`)* | Opcional | Armazenamento de fotos na nuvem (suporta também Secret Files da Render) |
| `CORS_ORIGIN` | Opcional | Lista separada por vírgula de origens extras autorizadas no CORS |

---

## 🧪 Testes Automatizados

O projeto possui uma suíte zero-dependência (`node:test`) com **42 testes** cobrindo API REST, autenticação, regras de preço/frete, fluxos E2E de interface, Cloudinary, persistência, performance e regressão de segurança:

```bash
npm test
```
