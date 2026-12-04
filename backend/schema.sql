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

-- Tabela de Configurações Dinâmicas da Loja (Personalizador de Bolos: Tamanhos, Massas e Recheios)
CREATE TABLE IF NOT EXISTS store_settings (
    key VARCHAR(100) PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Segurança Row Level Security (RLS) para bloquear exposição na Data API pública do Supabase
-- (O backend Node conecta via role administrativa em DATABASE_URL, que continua operando normalmente)
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_settings ENABLE ROW LEVEL SECURITY;

-- Índices de Performance para Consultas Frequentes (Escalabilidade)
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_category_avail ON products (category_id, available);
CREATE INDEX IF NOT EXISTS idx_products_avail_cat_id ON products (available, category_id ASC, id ASC);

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
    (1, 'Bolo Trufado de Chocolate Belga', 'Massa de chocolate úmida, recheado com trufa de chocolate belga 50% e cobertura de ganache brilhante.', 110.00, 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=600&q=80', TRUE),
    (1, 'Bolo Ninho com Morangos Frescos', 'Deliciosa massa branca leve, recheado generosamente com creme Ninho trufado e morangos selecionados.', 120.00, 'https://images.unsplash.com/photo-1535141192574-5d4897c13136?auto=format&fit=crop&w=600&q=80', TRUE),
    (2, 'Coxinha Gourmet de Frango com Cream Cheese (10 unid)', 'Massa crocante artesanal, recheada com peito de frango desfiado temperado e cream cheese cremoso.', 45.00, 'https://images.unsplash.com/photo-1541529086526-db283c563270?auto=format&fit=crop&w=600&q=80', TRUE),
    (2, 'Kit Salgados Variados para Festa (50 unid)', 'Mix crocante contendo coxinhas, quibes, bolinhas de queijo e risoles artesanais fresquinhos.', 85.00, 'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?auto=format&fit=crop&w=600&q=80', TRUE),
    (3, 'Caixa Doces Finos de Casamento / Festa (12 unid)', 'Seleção sofisticada de brigadeiros gourmet, camafeus de nozes e cajuzinhos requintados.', 55.00, 'https://images.unsplash.com/photo-1587314168485-3236d6710814?auto=format&fit=crop&w=600&q=80', TRUE),
    (3, 'Brigadeiros Belgas Tradicionais (Caixa com 8)', 'Feitos com chocolate belga Callebaut e confeitos nobres selecionados à mão.', 32.00, 'https://images.unsplash.com/photo-1548875476-c1882087e38f?auto=format&fit=crop&w=600&q=80', TRUE),
    (4, 'Kit Festa Essencial Encantos (Bolo 1.5kg + 50 Salgados + 20 Doces)', 'O combo perfeito para pequenas comemorações e aniversários em família.', 210.00, 'https://images.unsplash.com/photo-1565958011703-44f9829ba187?auto=format&fit=crop&w=600&q=80', TRUE),
    (4, 'Mini Buffet Barraquinhas em Casa (Porção para 10 pessoas)', 'Inclui mini churros, minihambúrgueres artesanais e pipoca gourmet para encantar seus convidados.', 350.00, 'https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=600&q=80', TRUE),
    (5, 'Suco Natural da Fruta 500ml', 'Suco natural fresquinho feito na hora (Laranja, Maracujá, Acerola ou Morango com Leite).', 12.00, 'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=600&q=80', TRUE),
    (5, 'Refrigerante Lata 350ml', 'Bebida gelada em lata 350ml (Coca-Cola, Coca-Cola Zero, Guaraná Antarctica ou Fanta).', 6.50, 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?auto=format&fit=crop&w=600&q=80', TRUE)
) AS seed(category_id, name, description, price, image_url, available)
WHERE NOT EXISTS (SELECT 1 FROM products LIMIT 1);
