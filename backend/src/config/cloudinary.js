const https = require('https');
const crypto = require('crypto');

/**
 * Obtém as credenciais do Cloudinary a partir das variáveis de ambiente.
 * Suporta tanto variáveis separadas (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET)
 * quanto a string única CLOUDINARY_URL (cloudinary://api_key:api_secret@cloud_name)
 * ou preset unsigned (CLOUDINARY_CLOUD_NAME + CLOUDINARY_UPLOAD_PRESET).
 */
function getCloudinaryConfig() {
  let cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  let apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  let apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  const uploadPreset = (process.env.CLOUDINARY_UPLOAD_PRESET || '').trim();
  const folder = (process.env.CLOUDINARY_FOLDER || 'encantos-gourmet').trim();

  const cloudinaryUrl = (process.env.CLOUDINARY_URL || '').trim();
  if (cloudinaryUrl && cloudinaryUrl.startsWith('cloudinary://')) {
    try {
      const parsed = new URL(cloudinaryUrl);
      if (!apiKey) apiKey = decodeURIComponent(parsed.username || '');
      if (!apiSecret) apiSecret = decodeURIComponent(parsed.password || '');
      if (!cloudName) cloudName = decodeURIComponent(parsed.hostname || '');
    } catch (e) {}
  }

  const isSignedConfigured = Boolean(cloudName && apiKey && apiSecret);
  const isUnsignedConfigured = Boolean(cloudName && uploadPreset);

  return {
    cloudName,
    apiKey,
    apiSecret,
    uploadPreset,
    folder,
    isConfigured: isSignedConfigured || isUnsignedConfigured,
    mode: isSignedConfigured ? 'signed' : isUnsignedConfigured ? 'unsigned' : 'unconfigured'
  };
}

/**
 * Gera a assinatura SHA-1 exigida pela API REST do Cloudinary para uploads autenticados.
 */
function generateSignature(paramsToSign, apiSecret) {
  const sortedKeys = Object.keys(paramsToSign).sort();
  const serialized = sortedKeys
    .filter((k) => paramsToSign[k] !== undefined && paramsToSign[k] !== null && paramsToSign[k] !== '')
    .map((k) => `${k}=${paramsToSign[k]}`)
    .join('&');

  return crypto
    .createHash('sha1')
    .update(serialized + apiSecret, 'utf8')
    .digest('hex');
}

/**
 * Faz o upload de uma imagem (Data URL base64 ou URL remota) para o Cloudinary via HTTPS nativo.
 */
function uploadToCloudinary(base64OrUrl, customOptions = {}) {
  return new Promise((resolve, reject) => {
    const config = getCloudinaryConfig();
    if (!config.isConfigured) {
      return reject(new Error('CLOUDINARY_NOT_CONFIGURED'));
    }

    if (!base64OrUrl || typeof base64OrUrl !== 'string') {
      return reject(new Error('INVALID_IMAGE_DATA'));
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const folder = customOptions.folder || config.folder;

    let payloadObj = {
      file: base64OrUrl,
      folder
    };

    if (config.mode === 'signed') {
      const paramsToSign = { folder, timestamp };
      const signature = generateSignature(paramsToSign, config.apiSecret);
      payloadObj = {
        ...payloadObj,
        api_key: config.apiKey,
        timestamp,
        signature
      };
    } else {
      payloadObj = {
        ...payloadObj,
        upload_preset: config.uploadPreset
      };
    }

    const bodyStr = JSON.stringify(payloadObj);
    const req = https.request(
      {
        hostname: 'api.cloudinary.com',
        port: 443,
        path: `/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr)
        },
        timeout: 15000
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch (e) {}

          if (res.statusCode >= 200 && res.statusCode < 300 && json && json.secure_url) {
            return resolve({
              url: json.secure_url,
              public_id: json.public_id,
              width: json.width,
              height: json.height,
              format: json.format,
              provider: 'cloudinary'
            });
          }

          const errMsg = (json && json.error && json.error.message) || `Erro HTTP ${res.statusCode} no Cloudinary`;
          reject(new Error(errMsg));
        });
      }
    );

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Tempo limite excedido ao conectar ao Cloudinary.'));
    });

    req.write(bodyStr);
    req.end();
  });
}

module.exports = {
  getCloudinaryConfig,
  generateSignature,
  uploadToCloudinary
};
