const INITIAL_DATA = {
  categories: [
    { id: 1, name: 'Bolos & Tortas', slug: 'bolos' },
    { id: 2, name: 'Salgados & Assados', slug: 'salgados' },
    { id: 3, name: 'Doces Finos', slug: 'doces' },
    { id: 4, name: 'Kits Festa & Buffet', slug: 'kits' },
    { id: 5, name: 'Bebidas', slug: 'bebidas' }
  ],
  products: [
    {
      id: 1,
      category_id: 1,
      name: 'Bolo Trufado de Chocolate Belga',
      description: 'Massa de chocolate úmida, recheado com trufa de chocolate belga 50% e cobertura de ganache brilhante.',
      price: 110.00,
      image_url: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Tamanho', choices: ['Aprox. 1.5kg (R$ 110)', 'Aprox. 2.5kg (R$ 170)'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 2,
      category_id: 1,
      name: 'Bolo Ninho com Morangos Frescos',
      description: 'Deliciosa massa branca leve, recheado generosamente com creme Ninho trufado e morangos selecionados.',
      price: 120.00,
      image_url: 'https://images.unsplash.com/photo-1535141192574-5d4897c13136?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Tamanho', choices: ['Aprox. 1.5kg (R$ 120)', 'Aprox. 2.5kg (R$ 185)'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 3,
      category_id: 2,
      name: 'Coxinha Gourmet de Frango com Cream Cheese (10 unid)',
      description: 'Massa crocante artesanal, recheada com peito de frango desfiado temperado e cream cheese cremoso.',
      price: 45.00,
      image_url: 'https://images.unsplash.com/photo-1541529086526-db283c563270?auto=format&fit=crop&w=600&q=80',
      options: [],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 4,
      category_id: 2,
      name: 'Kit Salgados Variados para Festa (50 unid)',
      description: 'Mix crocante contendo coxinhas, quibes, bolinhas de queijo e risoles artesanais fresquinhos.',
      price: 85.00,
      image_url: 'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Preparo', choices: ['Fritos e Prontos para Consumo', 'Congelados para Fritar'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 5,
      category_id: 3,
      name: 'Caixa Doces Finos de Casamento / Festa (12 unid)',
      description: 'Seleção sofisticada de brigadeiros gourmet, camafeus de nozes e cajuzinhos requintados.',
      price: 55.00,
      image_url: 'https://images.unsplash.com/photo-1587314168485-3236d6710814?auto=format&fit=crop&w=600&q=80',
      options: [],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 6,
      category_id: 3,
      name: 'Brigadeiros Belgas Tradicionais (Caixa com 8)',
      description: 'Feitos com chocolate belga Callebaut e confeitos nobres selecionados à mão.',
      price: 32.00,
      image_url: 'https://images.unsplash.com/photo-1548875476-c1882087e38f?auto=format&fit=crop&w=600&q=80',
      options: [],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 7,
      category_id: 4,
      name: 'Kit Festa Essencial Encantos (Bolo 1.5kg + 50 Salgados + 20 Doces)',
      description: 'O combo perfeito para pequenas comemorações e aniversários em família.',
      price: 210.00,
      image_url: 'https://images.unsplash.com/photo-1565958011703-44f9829ba187?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Sabor do Bolo', choices: ['Chocolate Belga', 'Ninho com Morango', 'Doce de Leite com Nozes'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 8,
      category_id: 4,
      name: 'Mini Buffet Barraquinhas em Casa (Porção para 10 pessoas)',
      description: 'Inclui mini churros, minihambúrgueres artesanais e pipoca gourmet para encantar seus convidados.',
      price: 350.00,
      image_url: 'https://images.unsplash.com/photo-1555244162-803834f70033?auto=format&fit=crop&w=600&q=80',
      options: [],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 9,
      category_id: 5,
      name: 'Suco Natural da Fruta 500ml',
      description: 'Suco natural fresquinho feito na hora (Laranja, Maracujá, Acerola ou Morango com Leite).',
      price: 12.00,
      image_url: 'https://images.unsplash.com/photo-1613478223719-2ab802602423?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Sabor', choices: ['Laranja Natural', 'Maracujá', 'Acerola', 'Morango'] }],
      available: true,
      created_at: new Date().toISOString()
    },
    {
      id: 10,
      category_id: 5,
      name: 'Refrigerante Lata 350ml',
      description: 'Bebida gelada em lata 350ml (Coca-Cola, Coca-Cola Zero, Guaraná Antarctica ou Fanta).',
      price: 6.50,
      image_url: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?auto=format&fit=crop&w=600&q=80',
      options: [{ name: 'Opção', choices: ['Coca-Cola Original', 'Coca-Cola Sem Açúcar', 'Guaraná Antarctica', 'Fanta Laranja'] }],
      available: true,
      created_at: new Date().toISOString()
    }
  ],
  orders: [
    {
      id: 1041,
      customer_name: 'Ana Beatriz Souza',
      customer_phone: '(64) 98412-3456',
      delivery_type: 'delivery',
      address: 'Rua Coronel Brasil, 89 - Centro',
      payment_method: 'Pix',
      total_amount: 125.00,
      status: 'Em Produção',
      items: [{ name: 'Bolo Ninho com Morangos Frescos', quantity: 1, price: 120 }],
      created_at: new Date().toISOString()
    }
  ],
  cake_options: {
    updated_at: 0,
    sizes: [
      { id: 1, name: 'Pequeno (1.5kg)', slices: 'Aprox. 12 fatias', price: 95.00, available: true },
      { id: 2, name: 'Médio (2.5kg)', slices: 'Aprox. 25 fatias', price: 150.00, available: true },
      { id: 3, name: 'Grande (4.0kg)', slices: 'Aprox. 40 fatias', price: 230.00, available: true }
    ],
    massas: [
      { id: 1, name: 'Massa Pão de Ló Branco Amanteigado', available: true },
      { id: 2, name: 'Massa de Chocolate Belga 50%', available: true },
      { id: 3, name: 'Massa Red Velvet', available: true },
      { id: 4, name: 'Massa Chiffon de Baunilha', available: true }
    ],
    recheios: [
      { id: 1, name: 'Ninho Trufado com Morangos', available: true },
      { id: 2, name: 'Brigadeiro Gourmet Belga', available: true },
      { id: 3, name: 'Doce de Leite com Nozes Artesanais', available: true },
      { id: 4, name: 'Dois Amores (Preto e Branco)', available: true }
    ]
  }
};

module.exports = INITIAL_DATA;
