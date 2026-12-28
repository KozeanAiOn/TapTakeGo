import express from 'express';
import store from '../db/store.js';
import {
  getActiveCart,
  getUserActiveCart,
  getAllActiveCarts,
  handleCustomerAtGate,
  cancelOrDeleteCart,
  removeCartItem,
  processPaymentWebhook,
  emitRealtime
} from '../services/cartService.js';
import { requireAuth, requireAdmin, sanitizePublicCart } from '../utils/security.js';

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
  const cartId = req.body.cart_id || null;
  if (req.auth.role !== 'admin' && userId !== req.auth.sub) {
    return res.status(403).json({ success: false, message: 'Không có quyền hủy giỏ hàng của người khác' });
  }
  const result = cancelOrDeleteCart({
    cartId,
    userId,
    releaseCustomer: req.auth.role === 'admin' && Boolean(req.body.release_customer)
  });
  if (!result.success) {
    return res.json({ success: true, message: 'Không có giỏ hàng nào đang mở' });
  }
  res.json(result);
});

// Admin: Delete / cancel an erroneous active bill without forcing payment
router.delete('/:cartId', requireAdmin, (req, res) => {
  const releaseCustomer =
    req.query.release_customer === 'true' || Boolean(req.body?.release_customer);
  const result = cancelOrDeleteCart({
    cartId: req.params.cartId,
    releaseCustomer
  });
  if (!result.success) {
    return res.status(404).json({ success: false, message: result.reason });
  }
  res.json(result);
});

// Admin: Remove one mistaken item from an active bill
router.delete('/:cartId/items/:productId', requireAdmin, async (req, res) => {
  const result = await removeCartItem({
    cartId: req.params.cartId,
    productId: req.params.productId
  });
  if (!result.success) {
    return res.status(404).json({ success: false, message: result.reason });
  }
  res.json(result);
});

// Admin: Manually confirm payment received & open exit gate (when bank/SePay webhook is delayed)
router.post('/:cartId/confirm-paid', requireAdmin, async (req, res) => {
  const cart = store.data.virtualCarts.find(
    (c) => c._id === req.params.cartId && (c.status === 'Shopping' || c.status === 'Checkout_Pending')
  );
  if (!cart) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy hóa đơn đang mở để xác nhận' });
  }
  const result = await processPaymentWebhook({
    cart_id: cart._id,
    user_id: cart.user_id,
    order_code: cart.order_code,
    content: cart.order_code,
    transferAmount: cart.total_amount,
    payment_method: 'Xác nhận thủ công (Admin)'
  });
  if (!result.success) {
    return res.status(400).json({ success: false, message: result.reason || 'Không thể xác nhận thanh toán' });
  }
  res.json({
    success: true,
    order: result.order,
    message: `Đã xác nhận thanh toán đơn #${result.order.order_code} và kích hoạt mở cổng ra!`
  });
});

export default router;
