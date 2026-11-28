# 🍰 Encantos Gourmet — Cardápio Digital & Painel Lojista

Sistema web completo de **Cardápio Digital Omnichannel** (Entrega, Retirada e Consumo na Mesa), **Personalizador de Bolos ("Montar Bolo")** e **Painel Administrativo Exclusivo do Lojista** desenvolvido para a confeitaria **Encantos Gourmet** (São Luís de Montes Belos - GO).

---

## ✨ Funcionalidades

- **Vitrine & Cardápio Interativo:** Filtro rápido por categorias (*Bolos & Tortas*, *Salgados & Assados*, *Doces Finos*, *Kits Festa & Buffet*) e busca em tempo real.
- **Personalizador de Bolos ("Montar Bolo"):** Escolha passo a passo de tamanho/peso, massa, 1 recheio e tema da decoração com cálculo automático.
- **Sacola & Checkout via WhatsApp:** Suporte para *Entrega em Domicílio* (com cálculo de taxa por bairro), *Retirada na Loja* e *Consumo no Local (Mesa via QR Code `?mesa=01`)*.
- **Painel Lojista Protegido por Login:**
  - Gestão de pedidos recebidos e atualização de status (*Pedido Recebido*, *Em Produção*, *Saiu para Entrega*, *Concluído*).
  - Cadastro, edição, ativação/pausa e exclusão de produtos com **Upload de Foto** otimizado.
  - Gerenciamento dinâmico das **Massas** e **Recheios** disponíveis no personalizador de bolos.
- **Arquitetura Híbrida (Zero Dependências Externas Obrigatórias):**
  - Servidor Node.js ([`backend/src/server.js`](backend/src/server.js)) com suporte nativo a banco local JSON ([`backend/data/local-db.json`](backend/data/local-db.json)), **PostgreSQL** ([`backend/schema.sql`](backend/schema.sql)) e upload de fotos na nuvem via **Cloudinary** ([`backend/src/config/cloudinary.js`](backend/src/config/cloudinary.js)).

---

## 📁 Estrutura de Pastas

```text
encantos-gourmet-system/
├── backend/
│   ├── data/
│   │   └── local-db.json            # Banco de dados JSON local (fallback automático)
│   ├── src/
│   │   ├── config/
│   │   │   ├── cloudinary.js        # Cliente HTTPS assinado (SHA-1) para upload no Cloudinary
│   │   │   ├── database.js          # Camada de persistência híbrida (PostgreSQL + Cache/JSON)
│   │   │   └── initialData.js       # Catálogo inicial (5 categorias, 10 produtos e opções de bolo)
│   │   ├── controllers/
│   │   │   ├── orderController.js   # Regras de checkout omnichannel, SSE em tempo real e WhatsApp
│   │   │   └── productController.js # CRUD de produtos e upload de imagens
│   │   ├── middlewares/
│   │   │   └── adminAuth.js         # Autenticação Lojista, tokens stateless HMAC-SHA256 e Rate-Limit
│   │   ├── routes/
│   │   │   └── api.js               # Roteador central da API REST (/api/*)
│   │   └── server.js                # Servidor HTTP, CORS, Gzip em memória e arquivos estáticos
│   ├── .env.example                 # Modelo de variáveis de ambiente
│   ├── package.json                 # Manifesto do backend
│   └── schema.sql                   # Schema e índices do PostgreSQL
├── frontend/
│   └── index.html                   # Aplicação SPA (Vitrine, Montar Bolo, Sacola e Painel Lojista)
├── tests/
│   └── qa.test.js                   # Suíte com 38 testes automatizados (Unitários, API, E2E e A11y)
├── enviar_github.bat                # Script utilitário para envio ao GitHub
├── iniciar.bat                      # Inicializador rápido para Windows
└── package.json                     # Scripts globais (npm start / npm test)
```

---

## 🚀 Como Executar Localmente

1. Certifique-se de ter o [Node.js](https://nodejs.org/) instalado.
2. Dê dois cliques em [`iniciar.bat`](iniciar.bat) na raiz do projeto, ou execute no terminal:
   ```bash
   node backend/src/server.js
   ```
3. Acesse no navegador:
   - **Aplicação Online (Render):** `https://encantos-gourmet-api.onrender.com`
4. Configure suas credenciais de lojista copiando `backend/.env.example` para `backend/.env`.
