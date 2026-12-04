const db = require('../config/database');
const { getClientIp } = require('../middlewares/adminAuth');

const STORE_ADDRESS = 'Rua Jabaquara 530, Centro - São Luís de Montes Belos - GO';
const ALLOWED_ORDER_STATUSES = ['Pedido Recebido', 'Em Produção', 'Saiu para Entrega', 'Concluído'];
const ORDER_RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutos
const MAX_ORDERS_PER_IP = Number(process.env.MAX_ORDERS_PER_WINDOW) || 25;
const orderRateMap = new Map(); // ip -> { count, resetAt }
const sseClients = new Set();

setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of orderRateMap.entries()) {
    if (now > entry.resetAt) orderRateMap.delete(ip);
  }
}, ORDER_RATE_WINDOW_MS).unref();

function isOrderRateLimited(ip) {
  const now = Date.now();
  const entry = orderRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    orderRateMap.set(ip, { count: 1, resetAt: now + ORDER_RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_ORDERS_PER_IP;
}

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

function resolveOrderItemPrice({ item, dbProd, rawDetails, allSizes, availableSizes, minCustomCakePrice }) {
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
    return { unitPrice };
  }

  // Bloqueia tamanhos marcados como esgotados pelo lojista
  const pausedSize = allSizes.find((s) => s.available === false && s.name && rawDetails.includes(s.name));
  if (pausedSize) {
    return { error: `O tamanho "${pausedSize.name}" está esgotado/indisponível no momento.` };
  }

  const matchedSize = availableSizes.find((s) => s.name && rawDetails.includes(s.name));
  if (matchedSize && Number(matchedSize.price) > 0) {
    return { unitPrice: Number(matchedSize.price) };
  }

  const combinedText = `${rawDetails} ${String(item.name || '')}`;
  const largeSizePrice =
    Number((availableSizes.find((s) => /4[.,]?0?\s*kg|grande/i.test(s.name)) || {}).price) || 230.0;
  const mediumSizePrice =
    Number((availableSizes.find((s) => /2[.,]5\s*kg|m[eé]dio/i.test(s.name)) || {}).price) || 150.0;

  if (/4(?:[.,]0)?\s*(?:kg|quilo)|grande|andar/i.test(combinedText)) {
    return { unitPrice: largeSizePrice };
  }
  if (/2[.,]5\s*(?:kg|quilo)|m[eé]dio/i.test(combinedText)) {
    return { unitPrice: mediumSizePrice };
  }
  if (/1[.,]5\s*(?:kg|quilo)|pequeno|\bP\s*\(/i.test(combinedText)) {
    return { unitPrice: minCustomCakePrice };
  }

  // Se o cliente enviou explicitamente "Tamanho: ..." mas não corresponde a nenhum tamanho válido
  if (/tamanho\s*:/i.test(rawDetails)) {
    return { error: 'Tamanho de bolo personalizado inválido ou indisponível no cardápio.' };
  }

  return { unitPrice: Math.max(minCustomCakePrice, Number(item.price) || minCustomCakePrice) };
}

function calculateDeliveryFee(deliveryType, resolvedAddress) {
  if (deliveryType !== 'delivery') return 0.0;
  if (/Bairro Aeroporto|Vila Aurora/i.test(resolvedAddress)) return 7.0;
  if (/\bCentro\b|St\.\s*Central|Setor Central/i.test(resolvedAddress)) return 5.0;
  // Qualquer outro bairro (Setor Sul, Outros Bairros ou bairro omitido manualmente) cobra a tarifa de Outros Bairros (R$ 8,00)
  return 8.0;
}

exports.createOrder = async (req, res) => {
  try {
    const clientIp = getClientIp(req);
    if (isOrderRateLimited(clientIp)) {
      return res.status(429).json({
        error: 'Muitos pedidos enviados em sequência. Aguarde alguns minutos antes de tentar novamente.'
      });
    }

    const {
      customer_name,
      customer_phone,
      delivery_type,
      address,
      table_number,
      payment_method,
      items
    } = req.body;

    if (!customer_name || !customer_phone || !delivery_type || !payment_method) {
      return res.status(400).json({
        error: 'Preencha nome, telefone, modalidade de atendimento e forma de pagamento.'
      });
    }

    const cleanCustomerName = String(customer_name).trim();
    const cleanCustomerPhone = String(customer_phone).trim();
    const cleanPaymentMethod = String(payment_method).trim();

    if (
      cleanCustomerName.length < 2 ||
      cleanCustomerName.length > 120 ||
      cleanCustomerPhone.length < 8 ||
      cleanCustomerPhone.length > 30 ||
      cleanPaymentMethod.length > 50 ||
      (address && String(address).length > 300)
    ) {
      return res.status(400).json({
        error: 'Dados de identificação ou endereço excedem o tamanho permitido ou são inválidos.'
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
      const isCustomCake = String(item.id) === 'custom-cake';
      const dbProd = catalogById.get(Number(item.id));
      if (!dbProd && !isCustomCake) {
        return res.status(400).json({
          error: 'Um ou mais itens enviados não pertencem ao cardápio oficial.'
        });
      }
      if (dbProd && dbProd.available === false) {
        return res.status(400).json({
          error: `O produto "${dbProd.name}" está esgotado/indisponível no momento. Remova-o da sacola para finalizar o pedido.`
        });
      }
    }

    const allSizes = Array.isArray(cakeOpts?.sizes) ? cakeOpts.sizes : [];
    const availableSizes = allSizes.filter((s) => s.available !== false);
    if (items.some((it) => String(it.id) === 'custom-cake') && availableSizes.length === 0) {
      return res.status(400).json({
        error: 'O personalizador de bolos está temporariamente indisponível no momento.'
      });
    }
    const minCustomCakePrice =
      availableSizes.length > 0
        ? Math.max(1, Math.min(...availableSizes.map((s) => Number(s.price) || 95)))
        : 95.0;

    const sanitizedItems = [];
    for (const item of items) {
      const dbProd = catalogById.get(Number(item.id));
      const rawDetails = item.details ? String(item.details).trim().slice(0, 300) : '';
      const priceRes = resolveOrderItemPrice({
        item,
        dbProd,
        rawDetails,
        allSizes,
        availableSizes,
        minCustomCakePrice
      });
      if (priceRes.error) {
        return res.status(400).json({ error: priceRes.error });
      }
      const qty = Math.min(999, Math.max(1, Math.floor(Number(item.quantity) || 1)));

      sanitizedItems.push({
        id: dbProd ? dbProd.id : 'custom-cake',
        name: dbProd ? String(dbProd.name).trim().slice(0, 140) : 'Bolo Personalizado Exclusivo',
        price: priceRes.unitPrice,
        quantity: qty,
        details: rawDetails
      });
    }

    const deliveryFee = calculateDeliveryFee(delivery_type, resolvedAddress);
    const calculatedTotal =
      sanitizedItems.reduce((sum, item) => sum + item.price * item.quantity, 0) + deliveryFee;

    const savedOrder = await db.createOrder({
      customer_name: cleanCustomerName,
      customer_phone: cleanCustomerPhone,
      delivery_type,
      address: resolvedAddress,
      payment_method: cleanPaymentMethod,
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
