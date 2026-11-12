-- ============================================================================
-- SCHEMA SQL — Encantos Gourmet (Cardápio Digital Omnichannel & Gestão)
-- Localização: São Luís de Montes Belos - Goiás
-- ============================================================================

-- Tabela de Categorias
CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(100) UNIQUE NOT NULL
);

-- Tabela de Produtos (Editável via Painel Admin)
CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    category_id INT REFERENCES categories(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    price DECIMAL(10, 2) NOT NULL,
    image_url TEXT,
    available BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tabela de Pedidos
CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    customer_name VARCHAR(150) NOT NULL,
    customer_phone VARCHAR(30) NOT NULL,
    delivery_type VARCHAR(20) NOT NULL, -- 'delivery', 'pickup', 'table'
    address TEXT,
    payment_method VARCHAR(50) NOT NULL,
    total_amount DECIMAL(10, 2) NOT NULL,
    status VARCHAR(50) DEFAULT 'Pedido Recebido',
    items JSONB NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Pedido Recebido';

-- ============================================================================
-- DADOS INICIAIS (SEED)
-- ============================================================================

INSERT INTO categories (name, slug) VALUES
    ('Bolos & Tortas', 'bolos'),
    ('Salgados & Assados', 'salgados'),
    ('Doces Finos', 'doces'),
    ('Kits Festa & Buffet', 'kits'),
    ('Bebidas', 'bebidas')
ON CONFLICT (slug) DO NOTHING;

-- Inserção inicial de produtos caso a tabela esteja vazia
INSERT INTO products (category_id, name, description, price, image_url, available)
SELECT * FROM (VALUES
    (1, 'Cento de Coxinhas Gourmet de Frango com Catupiry', 'Massa leve de batata com recheio cremoso de peito de frango desfiado e autêntico requeijão Catupiry.', 95.00, 'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=800&q=80', TRUE),
    (1, 'Empadinhas de Camarão Cremoso (25 unid.)', 'Massa podre artesanal que derrete na boca, recheada com camarão refogado no creme especial de ervas.', 48.00, 'https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=800&q=80', TRUE),
    (1, 'Quiche Lorraine Individual', 'Torta aberta francesa com massa amanteigada, queijo gruyère, bacon crocante e toque de noz-moscada.', 16.50, 'https://images.unsplash.com/photo-1565299585323-38d6b0865b47?auto=format&fit=crop&w=800&q=80', TRUE),
    (2, 'Bolo Red Velvet com Frutas Vermelhas (Fatia)', 'Massa aveludada de cacau vermelho intercalada com frosting de cream cheese e geleia artesanal de morango e amora.', 22.00, 'https://images.unsplash.com/photo-1586788680434-30d324b2d46f?auto=format&fit=crop&w=800&q=80', TRUE),
    (2, 'Bolo Festivo Ninho Trufado com Morangos (1.5 kg)', 'Pão de ló fofíssimo, duplo recheio de mousse de Leite Ninho, ganache meio amargo e morangos frescos selecionados.', 145.00, 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=800&q=80', TRUE),
    (3, 'Caixa Degustação Brigadeiros Belgas (12 unid.)', 'Seleção com brigadeiro gourmet ao leite Callebaut, pistache iraniano, crème brûlée e ninho com Nutella.', 42.00, 'https://images.unsplash.com/photo-1548907040-4baa42d10919?auto=format&fit=crop&w=800&q=80', TRUE),
    (3, 'Camafeu de Nozes Caramelizado (Unidade)', 'Doce fino clássico com massa de nozes chilenas, cobertura fondant acetinada e noz inteira decorativa.', 5.50, 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?auto=format&fit=crop&w=800&q=80', TRUE),
    (4, 'Kit Festa Encantos (15 Pessoas)', 'Inclui 1 Bolo de 1,5kg à escolha, 150 salgados finos variados e 50 doces gourmet tradicionais.', 289.90, 'https://images.unsplash.com/photo-1464349153735-7db50ed83c84?auto=format&fit=crop&w=800&q=80', TRUE),
    (4, 'Coffee Break Executivo (Por Pessoa - Mín. 10)', 'Mini sanduíches artesanais, salgados assados, bolo caseiro do dia, suco natural e café especial.', 38.00, 'https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=800&q=80', TRUE)
) AS seed(category_id, name, description, price, image_url, available)
WHERE NOT EXISTS (SELECT 1 FROM products LIMIT 1);
