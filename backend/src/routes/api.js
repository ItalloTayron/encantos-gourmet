const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const orderController = require('../controllers/orderController');
const db = require('../config/database');

// Status do sistema e configurações públicas da loja
router.get('/config', (req, res) => {
  res.json({
    store_name: process.env.STORE_NAME || 'Encantos Gourmet',
    city: 'São Luís de Montes Belos - Goiás',
    pickup_address: process.env.STORE_ADDRESS || 'Rua Jabaquara 530, Centro - São Luís de Montes Belos - GO',
    whatsapp_number: process.env.WHATSAPP_NUMBER || '5564992696610',
    storage_mode: db.getStorageMode()
  });
});

// Autenticação simples do Painel Admin CMS
router.post('/admin/auth', (req, res) => {
  const { pin } = req.body;
  const expectedPin = process.env.ADMIN_PIN || '1234';
  if (String(pin) === String(expectedPin)) {
    return res.json({ authenticated: true });
  }
  return res.status(401).json({ authenticated: false, error: 'PIN de acesso incorreto.' });
});

// Categorias
router.get('/categories', productController.listCategories);

// Produtos (Cardápio Digital & CRUD Admin)
router.get('/products', productController.listProducts);
router.post('/products', productController.createProduct);
router.put('/products/:id', productController.updateProduct);
router.patch('/products/:id/toggle', productController.toggleAvailability);
router.delete('/products/:id', productController.deleteProduct);

// Pedidos (Checkout Omnichannel & Histórico Admin)
router.get('/orders', orderController.listOrders);
router.post('/orders', orderController.createOrder);

module.exports = router;
