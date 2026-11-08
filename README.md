# 🍰 Encantos Gourmet — Cardápio Digital & Painel Lojista

Sistema web completo de **Cardápio Digital Omnichannel** (Entrega, Retirada e Consumo na Mesa), **Personalizador de Bolos ("Montar Bolo")** e **Painel Administrativo Exclusivo do Lojista** desenvolvido para a confeitaria **Encantos Gourmet** (São Luís de Montes Belos - GO).

---

## ✨ Funcionalidades

- **Vitrine & Cardápio Interativo:** Filtro rápido por categorias (*Bolos & Tortas*, *Salgados & Assados*, *Doces Finos*, *Kits Festa & Buffet*) e busca em tempo real.
- **Personalizador de Bolos ("Montar Bolo"):** Escolha passo a passo de tamanho/peso, massa, até 2 recheios e tema da decoração com cálculo automático.
- **Sacola & Checkout via WhatsApp:** Suporte para *Entrega em Domicílio* (com cálculo de taxa por bairro), *Retirada na Loja* e *Consumo no Local (Mesa via QR Code `?mesa=01`)*.
- **Painel Lojista Protegido por Login:**
  - Gestão de pedidos recebidos e atualização de status (*Pedido Recebido*, *Em Produção*, *Saiu para Entrega*, *Concluído*).
  - Cadastro, edição, ativação/pausa e exclusão de produtos com **Upload de Foto** otimizado.
  - Gerenciamento dinâmico das **Massas** e **Recheios** disponíveis no personalizador de bolos.
- **Arquitetura Híbrida (Zero Dependências Externas Obrigatórias):**
  - Servidor Node.js ([`backend/src/server.js`](backend/src/server.js)) com suporte nativo a banco local JSON ([`backend/data/local-db.json`](backend/data/local-db.json)) e suporte opcional a **PostgreSQL** ([`backend/schema.sql`](backend/schema.sql)).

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
