const db = require('../config/database');
const cloudinary = require('../config/cloudinary');
const { isAuthorizedAdmin } = require('../middlewares/adminAuth');

function isAllowedImageUrl(raw) {
  if (!raw) return true;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(raw)) {
    return true;
  }
  if (/^https?:\/\/[^\s"'<>]{3,2000}$/i.test(raw)) {
    return true;
  }
  return false;
}

async function resolveProductImageUrl(rawImageUrl) {
  const trimmed = rawImageUrl ? String(rawImageUrl).trim() : '';
  if (!trimmed) return '';
  if (!isAllowedImageUrl(trimmed)) {
    const err = new Error('INVALID_IMAGE_URL');
    err.statusCode = 400;
    throw err;
  }
  if (trimmed.startsWith('data:image/') && cloudinary.getCloudinaryConfig().isConfigured) {
    const uploaded = await cloudinary.uploadToCloudinary(trimmed);
    return uploaded.url;
  }
  return trimmed;
}

exports.uploadProductImage = async (req, res) => {
  try {
    const { image } = req.body;
    if (!image || typeof image !== 'string' || !/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(image.trim())) {
      return res.status(400).json({
        error: 'Envie uma imagem válida em formato Base64 (JPG, PNG ou WEBP).'
      });
    }

    const cfg = cloudinary.getCloudinaryConfig();
    if (!cfg.isConfigured) {
      return res.status(200).json({
        url: image.trim(),
        provider: 'local-fallback',
        message: 'Cloudinary ainda não configurado nas variáveis de ambiente; usando imagem otimizada.'
      });
    }

    const uploaded = await cloudinary.uploadToCloudinary(image.trim());
    return res.status(200).json({
      url: uploaded.url,
      public_id: uploaded.public_id,
      provider: 'cloudinary'
    });
  } catch (error) {
    console.error('Erro no upload para Cloudinary:', error);
    return res.status(502).json({
      error: `Falha ao enviar imagem para o Cloudinary: ${error.message || 'erro desconhecido'}`
    });
  }
};

exports.listCategories = async (req, res) => {
  try {
    const categories = await db.getCategories();
    res.json(categories);
  } catch (error) {
    console.error('Erro ao listar categorias:', error);
    res.status(500).json({ error: 'Erro ao carregar categorias.' });
  }
};

exports.listProducts = async (req, res) => {
  try {
    // Apenas o lojista autenticado pode listar produtos pausados/esgotados (?all=true)
    const includeUnavailable = req.query.all === 'true' && isAuthorizedAdmin(req);
    const categorySlug = req.query.category || null;
    const hasPagination = req.query.limit !== undefined || req.query.offset !== undefined;

    if (hasPagination) {
      const limit = Math.min(200, Math.max(1, Math.floor(Number(req.query.limit) || 50)));
      const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
      const rows = await db.getProducts({ includeUnavailable, categorySlug, limit: limit + 1, offset });
      const hasMore = rows.length > limit;
      res.setHeader('X-Limit', String(limit));
      res.setHeader('X-Offset', String(offset));
      res.setHeader('X-Has-More', hasMore ? 'true' : 'false');
      return res.json(rows.slice(0, limit));
    }

    const products = await db.getProducts({ includeUnavailable, categorySlug });
    res.json(products);
  } catch (error) {
    console.error('Erro ao listar produtos:', error);
    res.status(500).json({ error: 'Erro ao carregar produtos do cardápio.' });
  }
};

exports.createProduct = async (req, res) => {
  try {
    const { category_id, name, description, price, image_url, available } = req.body;
    const numericPrice = Number(price);

    if (
      !category_id ||
      !name ||
      !String(name).trim() ||
      price === undefined ||
      price === null ||
      price === '' ||
      !Number.isFinite(numericPrice) ||
      numericPrice <= 0
    ) {
      return res.status(400).json({
        error: 'Campos obrigatórios: category_id, name e price numérico maior que zero.'
      });
    }

    const finalImageUrl = await resolveProductImageUrl(image_url);

    const created = await db.createProduct({
      category_id: Number(category_id),
      name: String(name).trim(),
      description: description ? String(description).trim() : '',
      price: numericPrice,
      image_url: finalImageUrl,
      available: available !== undefined ? Boolean(available) : true
    });

    res.status(201).json(created);
  } catch (error) {
    if (error && error.message === 'INVALID_IMAGE_URL') {
      return res.status(400).json({
        error: 'URL de imagem inválida. Use apenas links HTTPS/HTTP ou envie foto JPG, PNG ou WEBP.'
      });
    }
    console.error('Erro ao criar produto:', error);
    res.status(500).json({ error: 'Erro ao cadastrar produto.' });
  }
};

exports.updateProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const { category_id, name, description, price, image_url, available } = req.body;

    if (price !== undefined) {
      const numericPrice = Number(price);
      if (price === null || price === '' || !Number.isFinite(numericPrice) || numericPrice <= 0) {
        return res.status(400).json({ error: 'O preço informado deve ser um número maior que zero.' });
      }
    }

    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ error: 'O nome do produto não pode ser vazio.' });
    }

    const finalImageUrl = image_url !== undefined ? await resolveProductImageUrl(image_url) : undefined;

    const updated = await db.updateProduct(id, {
      category_id,
      name: name !== undefined ? String(name).trim() : undefined,
      description: description !== undefined ? String(description).trim() : undefined,
      price: price !== undefined ? Number(price) : undefined,
      image_url: finalImageUrl,
      available
    });

    if (!updated) {
      return res.status(404).json({ error: 'Produto não encontrado.' });
    }

    res.json(updated);
  } catch (error) {
    if (error && error.message === 'INVALID_IMAGE_URL') {
      return res.status(400).json({
        error: 'URL de imagem inválida. Use apenas links HTTPS/HTTP ou envie foto JPG, PNG ou WEBP.'
      });
    }
    console.error('Erro ao atualizar produto:', error);
    res.status(500).json({ error: 'Erro ao atualizar produto.' });
  }
};

exports.toggleAvailability = async (req, res) => {
  try {
    const { id } = req.params;
    const { available } = req.body;

    if (typeof available !== 'boolean') {
      return res.status(400).json({ error: 'O campo "available" deve ser booleano (true/false).' });
    }

    const updated = await db.updateProduct(id, { available });
    if (!updated) {
      return res.status(404).json({ error: 'Produto não encontrado.' });
    }

    res.json(updated);
  } catch (error) {
    console.error('Erro ao alternar disponibilidade:', error);
    res.status(500).json({ error: 'Erro ao atualizar status do produto.' });
  }
};

exports.deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const removed = await db.deleteProduct(id);

    if (!removed) {
      return res.status(404).json({ error: 'Produto não encontrado.' });
    }

    res.json({ success: true, message: 'Produto removido com sucesso.' });
  } catch (error) {
    console.error('Erro ao excluir produto:', error);
    res.status(500).json({ error: 'Erro ao remover produto.' });
  }
};
