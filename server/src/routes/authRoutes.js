import express from 'express';
import store from '../db/store.js';
import { handleCustomerEntry, emitRealtime } from '../services/cartService.js';
import { normalizeUID, resetCooldown } from '../services/gateService.js';
import {
  hashPassword,
  verifyPassword,
  isPasswordHashed,
  signAuthToken,
  requireAuth,
  requireAdmin,
  createRateLimiter
} from '../utils/security.js';

const router = express.Router();

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyPrefix: 'auth_login',
  message: 'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng chờ vài phút rồi thử lại.'
});

const registerRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'auth_register',
  message: 'Quá nhiều yêu cầu đăng ký từ địa chỉ này. Vui lòng thử lại sau ít phút.'
});

const changePasswordRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'auth_change_password',
  message: 'Bạn đã thử đổi mật khẩu quá nhiều lần. Vui lòng chờ vài phút rồi thử lại.'
});

// Helper to sanitize user object (don't leak plain password or bulky face vectors in lists)
function sanitizeUser(user) {
  if (!user) return null;
  const { password, face_embeddings, ...safeUser } = user;
  const faceCount = Array.isArray(face_embeddings) ? face_embeddings.length : 0;
  return {
    ...safeUser,
    has_face_id: faceCount > 0,
    face_sample_count: faceCount
  };
}

/**
 * Shared user creation helper for both self-registration and admin creation.
 * Links normalized RFID UID if supplied and clears any stale gate cooldown on it.
 */
function createAccountRecord({ name, phone_number, password, rfid_card_id, role = 'customer' }) {
  if (!phone_number || !name || !password) {
    return { status: 400, body: { success: false, message: 'Vui lòng nhập đầy đủ: Họ tên, Số điện thoại và Mật khẩu' } };
  }

  const cleanPhone = String(phone_number).trim();
  const existing = store.data.users.find(
    (u) => u.phone_number === cleanPhone || u.username === cleanPhone
  );
  if (existing) {
    return { status: 400, body: { success: false, message: 'Số điện thoại / tài khoản này đã được đăng ký trước đó' } };
  }

  const normInputRfid = rfid_card_id ? normalizeUID(String(rfid_card_id)) : '';
  if (normInputRfid) {
    const uidConflict = store.data.users.find(
      (u) => normalizeUID(u.rfid_card_id) === normInputRfid
    );
    if (uidConflict) {
      return {
        status: 409,
        body: { success: false, message: `Thẻ RFID ${normInputRfid} đã được gán cho tài khoản ${uidConflict.name}` }
      };
    }
  }

  const newUser = {
    _id: 'usr_' + Date.now().toString(36),
    name: String(name).trim(),
    phone_number: cleanPhone,
    password: hashPassword(String(password).trim()),
    rfid_card_id: normInputRfid || '',
    role: role || 'customer',
    is_in_store: false,
    created_at: new Date().toISOString()
  };

  store.data.users.push(newUser);
  store.saveData();
  if (normInputRfid) {
    resetCooldown(normInputRfid);
  }
  emitRealtime('users_status_updated');

  return { status: 201, user: newUser };
}

// 1. REGISTER NEW CUSTOMER
router.post('/register', registerRateLimiter, (req, res) => {
  const result = createAccountRecord({ ...req.body, role: 'customer' });
  if (result.status !== 201) {
    return res.status(result.status).json(result.body);
  }
  const token = signAuthToken(result.user);
  res.status(201).json({
    success: true,
    message: result.user.rfid_card_id
      ? `Đăng ký tài khoản và liên kết thẻ RFID ${result.user.rfid_card_id} thành công!`
      : 'Đăng ký tài khoản khách hàng thành công!',
    token,
    user: sanitizeUser(result.user)
  });
});

// 2. LOGIN (ADMIN OR CUSTOMER)
router.post('/login', loginRateLimiter, (req, res) => {
  const { username, phone_number, password } = req.body;
  const loginId = (username || phone_number || '').trim();
  const cleanPassword = (password || '').trim();

  if (!loginId || !cleanPassword) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập tên đăng nhập/số điện thoại và mật khẩu' });
  }

  let user = store.data.users.find(
    (u) => u.phone_number === loginId || u.username === loginId || u._id === loginId
  );
  if (!user && loginId === 'admin') {
    user = store.data.users.find((u) => u.role === 'admin');
  }

  if (!user || !verifyPassword(cleanPassword, user.password)) {
    return res.status(401).json({
      success: false,
      message: 'Tài khoản, số điện thoại hoặc mật khẩu không chính xác'
    });
  }

  // Transparently upgrade any legacy unhashed password on successful login
  if (!isPasswordHashed(user.password)) {
    user.password = hashPassword(cleanPassword);
    store.saveData();
  }

  const token = signAuthToken(user);
  res.json({
    success: true,
    message: user.role === 'admin'
      ? 'Đăng nhập Quản Lý thành công'
      : `Chào mừng ${user.name} trở lại!`,
    token,
    user: sanitizeUser(user)
  });
});

// 2b. CUSTOMER / AUTHENTICATED USER SELF-SERVICE CHANGE PASSWORD
// Requires verifying current password first AND forbids reusing the old password
router.post('/change-password', requireAuth, changePasswordRateLimiter, (req, res) => {
  const { current_password, new_password, confirm_password } = req.body || {};
  const cleanCurrent = typeof current_password === 'string' ? current_password.trim() : '';
  const cleanNew = typeof new_password === 'string' ? new_password.trim() : '';
  const cleanConfirm = typeof confirm_password === 'string' ? confirm_password.trim() : undefined;

  if (!cleanCurrent) {
    return res.status(400).json({
      success: false,
      field: 'current_password',
      message: 'Vui lòng nhập mật khẩu hiện tại trước khi đổi mật khẩu.'
    });
  }

  if (!cleanNew || cleanNew.length < 3) {
    return res.status(400).json({
      success: false,
      field: 'new_password',
      message: 'Mật khẩu mới phải có ít nhất 3 ký tự.'
    });
  }

  if (cleanConfirm !== undefined && cleanConfirm !== cleanNew) {
    return res.status(400).json({
      success: false,
      field: 'confirm_password',
      message: 'Mật khẩu xác nhận không khớp với mật khẩu mới.'
    });
  }

  const user = store.data.users.find((u) => u._id === req.auth.sub);
  if (!user) {
    return res.status(404).json({
      success: false,
      message: 'Không tìm thấy tài khoản của bạn.'
    });
  }

  if (!verifyPassword(cleanCurrent, user.password)) {
    return res.status(401).json({
      success: false,
      field: 'current_password',
      message: 'Mật khẩu cũ không chính xác. Vui lòng kiểm tra lại.'
    });
  }

  if (cleanNew === cleanCurrent || verifyPassword(cleanNew, user.password)) {
    return res.status(400).json({
      success: false,
      field: 'new_password',
      message: 'Mật khẩu mới không được trùng với mật khẩu cũ. Vui lòng chọn mật khẩu khác.'
    });
  }

  user.password = hashPassword(cleanNew);
  user.password_updated_at = new Date().toISOString();
  store.saveData();
  emitRealtime('users_status_updated');

  return res.json({
    success: true,
    message: 'Đổi mật khẩu thành công!'
  });
});

// 3. ADMIN: CUSTOMERS REAL-TIME MONITORING & DIRECTORY
// Strips sensitive password hashes; exposes has_password flag instead
router.get('/customers-monitoring', requireAdmin, (req, res) => {
  const allAccounts = store.data.users.map((u) => ({
    _id: u._id,
    name: u.name,
    username: u.username || u.phone_number,
    phone_number: u.phone_number,
    has_password: Boolean(u.password),
    role: u.role || 'customer',
    rfid_card_id: u.rfid_card_id,
    is_in_store: u.is_in_store || false,
    has_face_id: Array.isArray(u.face_embeddings) && u.face_embeddings.length > 0,
    face_sample_count: Array.isArray(u.face_embeddings) ? u.face_embeddings.length : 0,
    created_at: u.created_at
  }));

  const customers = store.data.users
    .filter((u) => u.role !== 'admin')
    .map((customer) => {
      // Find active cart if in store
      const activeCart = store.data.virtualCarts.find(
        (c) => c.user_id === customer._id && (c.status === 'Shopping' || c.status === 'Checkout_Pending')
      );

      // Determine real-time presence
      const isInStore = !!activeCart || customer.is_in_store === true || store.data.activeGate.activeShopperId === customer._id;

      // Find user order history (strictly for this user ID, newest first)
      const userOrders = (store.data.orders || [])
        .filter((o) => o.user_id === customer._id)
        .slice()
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      // Entry / exit history
      const gateVisits = (store.data.gateVisits || [])
        .filter((v) => v.customerId === customer._id)
        .slice()
        .sort((a, b) => new Date(b.entryAt) - new Date(a.entryAt));

      // Complaints
      const userComplaints = (store.data.complaints || [])
        .filter((cm) => cm.user_id === customer._id)
        .slice()
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      const totalSpent = userOrders
        .filter((o) => o.payment_status === 'Completed')
        .reduce((sum, o) => sum + (o.total_amount || 0), 0);

      const faceCount = Array.isArray(customer.face_embeddings) ? customer.face_embeddings.length : 0;

      return {
        _id: customer._id,
        name: customer.name,
        phone_number: customer.phone_number,
        has_password: Boolean(customer.password),
        rfid_card_id: customer.rfid_card_id,
        role: customer.role || 'customer',
        has_face_id: faceCount > 0,
        face_sample_count: faceCount,
        face_enrolled_at: customer.face_enrolled_at || null,
        created_at: customer.created_at,
        is_in_store: isInStore,
        current_cart: activeCart ? {
          _id: activeCart._id,
          order_code: activeCart.order_code,
          items: activeCart.items,
          total_amount: activeCart.total_amount,
          status: activeCart.status,
          updated_at: activeCart.updated_at
        } : null,
        total_orders_count: userOrders.length,
        total_spent: totalSpent,
        orders: userOrders,
        gate_visits: gateVisits,
        complaints: userComplaints
      };
    });

  res.json({
    success: true,
    data: customers,
    all_accounts: allAccounts
  });
});

// Admin updates password for any user
router.put('/users/:id/update-password', requireAdmin, (req, res) => {
  const { password } = req.body;
  const user = store.data.users.find((u) => u._id === req.params.id);
  if (!user) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
  }
  if (!password || !password.trim()) {
    return res.status(400).json({ success: false, message: 'Mật khẩu mới không được để trống' });
  }

  user.password = hashPassword(password.trim());
  store.saveData();
  emitRealtime('users_status_updated');

  res.json({ success: true, message: `Đã cập nhật mật khẩu cho ${user.name} thành công!` });
});

// Admin deletes an account
router.delete('/users/:id', requireAdmin, (req, res) => {
  const index = store.data.users.findIndex((u) => u._id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
  }
  if (store.data.users[index].role === 'admin' || store.data.users[index].username === 'quanly1') {
    return res.status(400).json({ success: false, message: 'Không thể xóa tài khoản Quản lý gốc quanly1' });
  }

  const deleted = store.data.users.splice(index, 1);
  // Cancel any active virtual carts left behind by the deleted user
  for (const c of store.data.virtualCarts || []) {
    if (c.user_id === deleted[0]._id && (c.status === 'Shopping' || c.status === 'Checkout_Pending')) {
      c.status = 'Cancelled';
      c.vietQR = null;
      emitRealtime('cart_updated', c);
    }
  }
  store.saveData();
  emitRealtime('users_status_updated');

  res.json({ success: true, message: `Đã xóa tài khoản ${deleted[0].name} thành công`, data: sanitizeUser(deleted[0]) });
});

// Admin creates a new account directly
router.post('/admin/create-account', requireAdmin, (req, res) => {
  const result = createAccountRecord(req.body || {});
  if (result.status !== 201) {
    return res.status(result.status).json(result.body);
  }
  res.status(201).json({
    success: true,
    message: result.user.rfid_card_id
      ? `Đã tạo tài khoản và liên kết thẻ ${result.user.rfid_card_id} thành công!`
      : 'Đã tạo tài khoản mới thành công',
    user: sanitizeUser(result.user)
  });
});

// 4. CUSTOMER PROFILE & HISTORY (FOR CUSTOMER PORTAL)
router.get('/profile/:id', requireAuth, (req, res) => {
  const user = store.data.users.find(
    (u) => u._id === req.params.id || u.phone_number === req.params.id
  );

  if (!user) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
  }
  if (req.auth.role !== 'admin' && req.auth.sub !== user._id) {
    return res.status(403).json({ success: false, message: 'Không có quyền xem hồ sơ tài khoản khác' });
  }

  // Active virtual cart
  const activeCart = store.data.virtualCarts.find(
    (c) => c.user_id === user._id && (c.status === 'Shopping' || c.status === 'Checkout_Pending')
  );

  const isInStore = !!activeCart || user.is_in_store === true || store.data.activeGate.activeShopperId === user._id;

  // Order history (strictly for this user ID, newest first)
  const userOrders = (store.data.orders || [])
    .filter((o) => o.user_id === user._id)
    .slice()
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  const userComplaints = (store.data.complaints || [])
    .filter((cm) => cm.user_id === user._id)
    .slice()
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  res.json({
    success: true,
    data: {
      user: sanitizeUser(user),
      is_in_store: isInStore,
      current_cart: activeCart || null,
      orders: userOrders,
      complaints: userComplaints
    }
  });
});

// 4b. CUSTOMER SUBMIT COMPLAINT / FEEDBACK
router.post('/complaints', requireAuth, (req, res) => {
  const { user_id, order_code, title, content } = req.body || {};
  const targetId = user_id || req.auth.sub;
  const user = store.data.users.find((u) => u._id === targetId || u.phone_number === targetId);
  if (!user) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy khách hàng' });
  }
  if (req.auth.role !== 'admin' && req.auth.sub !== user._id) {
    return res.status(403).json({ success: false, message: 'Không có quyền gửi khiếu nại thay tài khoản khác' });
  }
  if (!content || !String(content).trim()) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập nội dung khiếu nại' });
  }
  if (!store.data.complaints) store.data.complaints = [];
  const entry = {
    _id: 'cmp_' + Date.now().toString(36),
    user_id: user._id,
    customer_name: user.name,
    phone_number: user.phone_number,
    order_code: order_code ? String(order_code).trim() : '',
    title: title ? String(title).trim() : 'Khiếu nại đơn hàng / sản phẩm',
    content: String(content).trim(),
    status: 'Pending',
    admin_note: '',
    created_at: new Date().toISOString()
  };
  store.data.complaints.push(entry);
  store.saveData();
  emitRealtime('users_status_updated');
  res.status(201).json({ success: true, message: 'Đã gửi khiếu nại tới Quản lý!', data: entry });
});

// 4c. ADMIN RESOLVE COMPLAINT
router.put('/complaints/:id/resolve', requireAdmin, (req, res) => {
  const { admin_note, status } = req.body || {};
  const item = (store.data.complaints || []).find((c) => c._id === req.params.id);
  if (!item) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy khiếu nại' });
  }
  item.status = status || 'Resolved';
  if (admin_note !== undefined) item.admin_note = String(admin_note).trim();
  item.resolved_at = new Date().toISOString();
  store.saveData();
  emitRealtime('users_status_updated');
  res.json({ success: true, message: 'Đã cập nhật trạng thái khiếu nại', data: item });
});

// 5. LIST ALL USERS (ADMIN)
router.get('/users', requireAdmin, (req, res) => {
  res.json({
    success: true,
    data: store.data.users.map(sanitizeUser)
  });
});

// 6. CURRENT SHOPPER (ADMIN)
router.get('/current-shopper', requireAdmin, (req, res) => {
  const shopperId = store.data.activeGate.activeShopperId;
  const shopper = store.data.users.find((u) => u._id === shopperId) || null;
  res.json({
    success: true,
    data: {
      shopper: sanitizeUser(shopper),
      gateStatus: store.data.activeGate
    }
  });
});

export default router;
