import crypto from 'crypto';
import express from 'express';
import store from '../db/store.js';
import { processPaymentWebhook } from '../services/cartService.js';

const router = express.Router();

function tokensMatch(a, b) {
  const ha = crypto.createHash('sha256').update(String(a || '')).digest();
  const hb = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * SePay Banking Webhook Handler
 * Strictly validates Authorization header whenever a non-demo sepay_token is configured.
 */
router.post('/payment', async (req, res) => {
  try {
    const authHeader = String(req.headers['authorization'] || '').trim();
    const configuredToken = String(store.data.settings?.sepay_token || '').trim();
    const requiresStrictToken =
      Boolean(configuredToken) && configuredToken !== 'tap_take_go_secret_demo';

    if (requiresStrictToken || process.env.STRICT_WEBHOOK_AUTH === 'true') {
      if (!authHeader) {
        console.warn('⚠️ [Webhook] Missing Authorization header');
        return res.status(401).json({ success: false, message: 'Missing Authorization token' });
      }
      const token = authHeader.replace(/^(Apikey|Bearer)\s+/i, '').trim();
      if (!tokensMatch(token, configuredToken)) {
        console.warn('⚠️ [Webhook] Unauthorized webhook call received');
        return res.status(401).json({ success: false, message: 'Invalid API Token' });
      }
    }

    const payload = req.body;
    console.log(' Webhook SePay payload received:', JSON.stringify(payload));

    const result = await processPaymentWebhook(payload);
    if (!result.success) {
      return res.status(200).json({
        success: false,
        message: result.reason || 'Payment logged but no matching order found'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Xác thực thanh toán thành công, cổng ra đã được kích hoạt mở',
      order: result.order
    });
  } catch (err) {
    console.error('Error handling payment webhook:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Test webhook endpoint
router.get('/test', (req, res) => {
  res.json({
    success: true,
    message: 'Webhook endpoint is active and ready to receive SePay callbacks.'
  });
});

export default router;
