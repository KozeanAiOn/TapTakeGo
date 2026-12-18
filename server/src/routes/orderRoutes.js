import express from 'express';
import store from '../db/store.js';
import { emitRealtime } from '../services/cartService.js';

const router = express.Router();

// Get list of orders
router.get('/', (req, res) => {
  res.json({ success: true, data: store.data.orders });
});

// Single order
router.get('/:id', (req, res) => {
  const order = store.data.orders.find((o) => o._id === req.params.id || o.order_code === req.params.id);
  if (!order) return res.status(404).json({ success: false, message: 'Không tìm thấy hóa đơn' });
  res.json({ success: true, data: order });
});

// Clear all orders or orders for a specific customer
router.delete('/', (req, res) => {
  const userId = req.query.user_id || req.body?.user_id || null;
  const beforeCount = (store.data.orders || []).length;
  if (userId) {
    store.data.orders = (store.data.orders || []).filter((o) => o.user_id !== userId);
  } else {
    store.data.orders = [];
  }
  const removedCount = beforeCount - store.data.orders.length;
  store.saveData();
  emitRealtime('orders_cleared', { user_id: userId });
  emitRealtime('users_status_updated');
  res.json({
    success: true,
    removed: removedCount,
    message: userId
      ? `Đã xóa ${removedCount} hóa đơn của khách hàng`
      : `Đã xóa toàn bộ ${removedCount} đơn hàng / lịch sử thanh toán`
  });
});

// Admin Refund / Cancel order
router.post('/:id/refund', (req, res) => {
  const order = store.data.orders.find((o) => o._id === req.params.id || o.order_code === req.params.id);
  if (!order) return res.status(404).json({ success: false, message: 'Không tìm thấy hóa đơn' });

  order.payment_status = 'Refunded';
  order.refund_reason = req.body.reason || 'Yêu cầu khiếu nại của khách hàng';
  order.refunded_at = new Date().toISOString();

  // Return items to product stock
  order.items.forEach((item) => {
    const product = store.data.products.find((p) => p._id === item.product_id);
    if (product) {
      product.stock = (product.stock || 0) + item.quantity;
    }
  });

  store.saveData();

  res.json({ success: true, message: 'Đã hoàn tiền đơn hàng thành công', data: order });
});

export default router;
