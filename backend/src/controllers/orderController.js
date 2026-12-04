const db = require('../config/database');

const STORE_ADDRESS = 'Rua Jabaquara 530, Centro - São Luís de Montes Belos - GO';
const ALLOWED_ORDER_STATUSES = ['Pedido Recebido', 'Em Produção', 'Saiu para Entrega', 'Concluído'];
const sseClients = new Set();

function broadcastOrderEvent(eventType, order) {
  const payload = JSON.stringify({
    type: eventType,
    order_id: order ? order.id : null,
    status: order ? order.status : null,
    timestamp: Date.now()
  });
  const frame = `event: orders_updated\ndata: ${payload}\n\n`;
  for (const clientRes of sseClients) {
    try {
      clientRes.write(frame);
    } catch (e) {
      sseClients.delete(clientRes);
    }
  }
}

exports.streamOrders = (req, res) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  res.write(`event: connected\ndata: ${JSON.stringify({ connected: true, timestamp: Date.now() })}\n\n`);
  sseClients.add(res);

  const heartbeatTimer = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch (e) {
      clearInterval(heartbeatTimer);
      sseClients.delete(res);
    }
  }, 25000);
  heartbeatTimer.unref();

  req.on('close', () => {
    clearInterval(heartbeatTimer);
    sseClients.delete(res);
  });
};

function formatCurrencyBRL(value) {
  return Number(value).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

function buildWhatsAppOrderUrl(order) {
  const cleanPhone = String(process.env.WHATSAPP_NUMBER || '5564992696610').replace(/\D/g, '');

  const deliveryLabels = {
    delivery: '🛵 Delivery (Entrega em São Luís de Montes Belos)',
    pickup: `🛍️ Retirada na Loja (${STORE_ADDRESS})`,
    table: '🍽️ Consumo no Local (Mesa)'
  };

  const itemsLines = (order.items || [])
    .map((item) => {
      const subtotal = Number(item.price) * Number(item.quantity);
      const detailsPart = item.details ? ` (${item.details})` : '';
      return `• ${item.quantity}x ${item.name}${detailsPart} — ${formatCurrencyBRL(subtotal)}`;
    })
    .join('\n');

  let locationLine = '';
  if (order.delivery_type === 'delivery') {
    locationLine = `📍 *Endereço de Entrega:* ${order.address}`;
  } else if (order.delivery_type === 'pickup') {
    locationLine = `📍 *Local de Retirada:* ${STORE_ADDRESS}`;
  } else if (order.delivery_type === 'table') {
    locationLine = `🪑 *Identificação da Mesa:* ${order.address}`;
  }

  const message = [
    '✨ *NOVO PEDIDO — ENCANTOS GOURMET* ✨',
    `🧾 *Pedido:* #${String(order.id).padStart(4, '0')}`,
    '----------------------------------',
    `👤 *Cliente:* ${order.customer_name}`,
    `📞 *Contato:* ${order.customer_phone}`,
    `🏷️ *Modalidade:* ${deliveryLabels[order.delivery_type] || order.delivery_type}`,
    locationLine,
    '----------------------------------',
    '🧁 *ITENS DO PEDIDO:*',
    itemsLines,
    '----------------------------------',
    `💳 *Pagamento:* ${order.payment_method}`,
    `💰 *TOTAL DO PEDIDO:* *${formatCurrencyBRL(order.total_amount)}*`,
    '----------------------------------',
    '📍 _São Luís de Montes Belos - GO_'
  ]
    .filter(Boolean)
    .join('\n');

  return {
    whatsapp_url: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`,
    formatted_message: message
  };
}

function resolveDeliveryLocation({ delivery_type, address, table_number }) {
  if (delivery_type === 'delivery') {
    const trimmedAddr = String(address || '').trim();
    const streetPart = trimmedAddr.split(',')[0].trim();
    if (!trimmedAddr || trimmedAddr.length < 5 || streetPart.length < 3) {
      return {
        error: 'Para Delivery, informe o endereço completo (rua e número) de entrega em São Luís de Montes Belos.'
      };
    }
    return { resolvedAddress: trimmedAddr };
  }

  if (delivery_type === 'pickup') {
    return { resolvedAddress: `Retirada na Loja: ${STORE_ADDRESS}` };
  }

  if (delivery_type === 'table') {
    const tableIdentifier = table_number || address;
    if (!tableIdentifier || String(tableIdentifier).trim().length === 0) {
      return {
        error: 'Para Consumo no Local, informe obrigatoriamente o Número da Mesa (ex: Mesa 02).'
      };
    }
    const rawTable = String(tableIdentifier).trim();
    return {
      resolvedAddress: /^mesa/i.test(rawTable) ? rawTable : `Mesa ${rawTable}`
    };
  }

  return { error: 'Modalidade inválida. Use "delivery", "pickup" ou "table".' };
}

function resolveOrderItemPrice({ item, dbProd, rawDetails, configuredSizes, minCustomCakePrice }) {
  if (dbProd) {
    let unitPrice = Number(dbProd.price);
    if (rawDetails && Array.isArray(dbProd.options)) {
      for (const opt of dbProd.options) {
        if (!Array.isArray(opt.choices)) continue;
        for (const choice of opt.choices) {
          if (rawDetails.includes(choice)) {
            const priceMatch = choice.match(/R\$\s*(\d+(?:[.,]\d{1,2})?)/i);
            if (priceMatch) {
              unitPrice = Number(priceMatch[1].replace(',', '.'));
            }
          }
        }
      }
    }
    return unitPrice;
  }

  const matchedSize = configuredSizes.find((s) => s.name && rawDetails.includes(s.name));
  if (matchedSize && Number(matchedSize.price) > 0) {
    return Number(matchedSize.price);
  }
  if (/4\.0\s*kg/i.test(rawDetails) || /4\s*kg/i.test(String(item.name || ''))) {
    return 230.0;
  }
  if (/2\.5\s*kg/i.test(rawDetails) || /2\.5\s*kg/i.test(String(item.name || ''))) {
    return 150.0;
  }
  return Math.max(minCustomCakePrice, Number(item.price) || minCustomCakePrice);
}

function calculateDeliveryFee(deliveryType, resolvedAddress) {
  if (deliveryType !== 'delivery') return 0.0;
  if (/Setor Sul|Outros Bairros/i.test(resolvedAddress)) return 8.0;
  if (/Bairro Aeroporto|Vila Aurora/i.test(resolvedAddress)) return 7.0;
  return 5.0;
}

exports.createOrder = async (req, res) => {
  try {
    const {
      customer_name,
      customer_phone,
      delivery_type,
      address,
      table_number,
      payment_method,
      items,
      whatsapp_number
    } = req.body;

    if (!customer_name || !customer_phone || !delivery_type || !payment_method) {
      return res.status(400).json({
        error: 'Preencha nome, telefone, modalidade de atendimento e forma de pagamento.'
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        error: 'A sacola de compras está vazia.'
      });
    }

    if (items.length > 50) {
      return res.status(400).json({
        error: 'O pedido excede o limite máximo de 50 itens diferentes na sacola. Reduza a quantidade de linhas para finalizar.'
      });
    }

    const locationResult = resolveDeliveryLocation({ delivery_type, address, table_number });
    if (locationResult.error) {
      return res.status(400).json({ error: locationResult.error });
    }
    const { resolvedAddress } = locationResult;

    const [catalog, cakeOpts] = await Promise.all([
      db.getProducts({ includeUnavailable: true }),
      db.getCakeOptions()
    ]);
    const catalogById = new Map(catalog.map((p) => [Number(p.id), p]));

    for (const item of items) {
      const dbProd = catalogById.get(Number(item.id));
      if (dbProd && dbProd.available === false) {
        return res.status(400).json({
          error: `O produto "${dbProd.name}" está esgotado/indisponível no momento. Remova-o da sacola para finalizar o pedido.`
        });
      }
    }

    const configuredSizes = Array.isArray(cakeOpts?.sizes) ? cakeOpts.sizes : [];
    const minCustomCakePrice =
      configuredSizes.length > 0
        ? Math.max(1, Math.min(...configuredSizes.map((s) => Number(s.price) || 95)))
        : 95.0;

    const sanitizedItems = items.map((item) => {
      const dbProd = catalogById.get(Number(item.id));
      const rawDetails = item.details ? String(item.details).trim().slice(0, 300) : '';
      const unitPrice = resolveOrderItemPrice({
        item,
        dbProd,
        rawDetails,
        configuredSizes,
        minCustomCakePrice
      });
      const qty = Math.min(999, Math.max(1, Math.floor(Number(item.quantity) || 1)));

      return {
        id: dbProd ? dbProd.id : String(item.id || 'custom').slice(0, 40),
        name: String(dbProd ? dbProd.name : item.name || 'Item').trim().slice(0, 140),
        price: unitPrice,
        quantity: qty,
        details: rawDetails
      };
    });

    const deliveryFee = calculateDeliveryFee(delivery_type, resolvedAddress);
    const calculatedTotal =
      sanitizedItems.reduce((sum, item) => sum + item.price * item.quantity, 0) + deliveryFee;

    const savedOrder = await db.createOrder({
      customer_name: String(customer_name).trim(),
      customer_phone: String(customer_phone).trim(),
      delivery_type,
      address: resolvedAddress,
      payment_method: String(payment_method).trim(),
      total_amount: Number(calculatedTotal.toFixed(2)),
      items: sanitizedItems
    });

    const { whatsapp_url, formatted_message } = buildWhatsAppOrderUrl(savedOrder);
    broadcastOrderEvent('order_created', savedOrder);

    res.status(201).json({
      order: savedOrder,
      whatsapp_url,
      formatted_message
    });
  } catch (error) {
    console.error('Erro ao registrar pedido:', error);
    res.status(500).json({ error: 'Erro interno ao processar seu pedido.' });
  }
};

exports.listOrders = async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, Math.floor(Number(req.query?.limit) || 100)));
    const offset = Math.max(0, Math.floor(Number(req.query?.offset) || 0));
    const rows = await db.getOrders({ limit: limit + 1, offset });
    const hasMore = rows.length > limit;
    res.setHeader('X-Limit', String(limit));
    res.setHeader('X-Offset', String(offset));
    res.setHeader('X-Has-More', hasMore ? 'true' : 'false');
    res.json(rows.slice(0, limit));
  } catch (error) {
    console.error('Erro ao listar pedidos:', error);
    res.status(500).json({ error: 'Erro ao carregar histórico de pedidos.' });
  }
};

exports.updateOrderStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!status || !ALLOWED_ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Status inválido.' });
    }
    const updated = await db.updateOrderStatus(id, status);
    if (!updated) {
      return res.status(404).json({ error: 'Pedido não encontrado.' });
    }
    broadcastOrderEvent('status_updated', updated);
    res.json(updated);
  } catch (error) {
    console.error('Erro ao atualizar status do pedido:', error);
    res.status(500).json({ error: 'Erro ao atualizar status do pedido.' });
  }
};
