import express from 'express';
import store from '../db/store.js';
import { getActiveCart, getUserActiveCart, getAllActiveCarts, handleCustomerAtGate, emitRealtime } from '../services/cartService.js';
import { requireAuth, sanitizePublicCart } from '../utils/security.js';

const router = express.Router();

// Get active cart (supports ?user_id=...)
router.get('/', requireAuth, (req, res) => {
  const userId = req.query.user_id || req.auth.sub;
  if (req.auth.role !== 'admin' && userId !== req.auth.sub) {
    return res.status(403).json({ success: false, message: 'Không có quyền xem giỏ hàng của người khác' });
  }
  const cart = getActiveCart(userId);
  res.json({ success: true, data: cart });
});

// Get all active carts in store (used by Kiosk display - strip PII for non-admin callers)
router.get('/active-carts', (req, res) => {
  const isAdmin = req.auth?.role === 'admin';
  const carts = getAllActiveCarts().map((c) => (isAdmin ? c : sanitizePublicCart(c)));
  res.json({ success: true, data: carts });
});

// Trigger checkout / arrive at exit gate
router.post('/checkout', requireAuth, async (req, res) => {
  const userId = req.body.user_id || req.auth.sub;
  if (req.auth.role !== 'admin' && userId !== req.auth.sub) {
    return res.status(403).json({ success: false, message: 'Không có quyền kích hoạt thanh toán thay khách khác' });
  }
  const result = await handleCustomerAtGate(userId);
  if (!result.success) {
    return res.status(400).json(result);
  }
  res.json(result);
});

// Clear / cancel active cart
router.post('/clear', requireAuth, (req, res) => {
  const userId = req.body.user_id || req.auth.sub;
  if (req.auth.role !== 'admin' && userId !== req.auth.sub) {
    return res.status(403).json({ success: false, message: 'Không có quyền hủy giỏ hàng của người khác' });
  }
  const cart = userId ? getUserActiveCart(userId) : getActiveCart();
  if (cart) {
    cart.status = 'Cancelled';
    cart.vietQR = null;
    cart.updated_at = new Date().toISOString();
    store.saveData();
    emitRealtime('cart_updated', cart);
  }
  res.json({ success: true, message: 'Đã hủy giỏ hàng' });
});

export default router;
