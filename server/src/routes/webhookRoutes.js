import crypto from 'crypto';
import express from 'express';
import store from '../db/store.js';
import { processPaymentWebhook, emitRealtime } from '../services/cartService.js';
import { requireAdmin } from '../utils/security.js';

const router = express.Router();
const recentWebhooks = [];

function logWebhookAttempt(entry) {
  recentWebhooks.unshift({
    time: new Date().toISOString(),
    ...entry
  });
  if (recentWebhooks.length > 30) {
    recentWebhooks.length = 30;
  }
  emitRealtime('webhook_logs_updated', { count: recentWebhooks.length });
}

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
        logWebhookAttempt({ ok: false, httpStatus: 401, reason: 'Thiếu header Authorization từ SePay' });
        return res.status(401).json({ success: false, message: 'Missing Authorization token' });
      }
      const token = authHeader.replace(/^(Apikey|Bearer)\s+/i, '').trim();
      if (!tokensMatch(token, configuredToken)) {
        console.warn('⚠️ [Webhook] Unauthorized webhook call received');
        logWebhookAttempt({ ok: false, httpStatus: 401, reason: 'Sai SePay API Token (không khớp mục Cài đặt)' });
        return res.status(401).json({ success: false, message: 'Invalid API Token' });
      }
    }

    const payload = req.body || {};
    console.log('💳 Webhook SePay payload received:', JSON.stringify(payload));

    const result = await processPaymentWebhook(payload);
    const reasonText = result.duplicate
      ? `Giao dịch trùng lặp #${result.order?.order_code} (đã ghi nhận trước đó)`
      : result.directTransfer
      ? `Đã ghi nhận chuyển khoản trực tiếp vào Đơn hàng (#${result.order?.order_code}, không có bill)`
      : result.success
      ? `Mở cổng thành công cho đơn #${result.order?.order_code}`
      : (result.reason || 'Không khớp hóa đơn nào');

    logWebhookAttempt({
      ok: Boolean(result.success),
      httpStatus: 200,
      gateway: payload.gateway || '',
      amount: Number(payload.transferAmount) || 0,
      code: result.order?.order_code || payload.code || payload.order_code || '',
      content: String(payload.content || payload.description || '').slice(0, 80),
      reason: reasonText
    });

    if (!result.success) {
      return res.status(200).json({
        success: false,
        message: result.reason || 'Payment logged but no matching order found'
      });
    }

    res.status(200).json({
      success: true,
      directTransfer: Boolean(result.directTransfer),
      duplicate: Boolean(result.duplicate),
      message: result.directTransfer
        ? `Đã ghi nhận khoản chuyển khoản #${result.order?.order_code} vào mục Đơn hàng`
        : 'Xác thực thanh toán thành công, cổng ra đã được kích hoạt mở',
      order: result.order
    });
  } catch (err) {
    console.error('Error handling payment webhook:', err);
    logWebhookAttempt({ ok: false, httpStatus: 500, reason: err.message });
    res.status(500).json({ success: false, error: err.message });
  }
});

// Admin: inspect recent incoming SePay webhook attempts
router.get('/logs', requireAdmin, (req, res) => {
  res.json({
    success: true,
    data: recentWebhooks
  });
});

// Admin: clear incoming SePay webhook log table
router.delete('/logs', requireAdmin, (req, res) => {
  recentWebhooks.length = 0;
  emitRealtime('webhook_logs_updated', { count: 0 });
  res.json({
    success: true,
    message: 'Đã xóa toàn bộ nhật ký Webhook SePay'
  });
});

// Test webhook endpoint
router.get('/test', (req, res) => {
  res.json({
    success: true,
    message: 'Webhook endpoint is active and ready to receive SePay callbacks.'
  });
});

export default router;
