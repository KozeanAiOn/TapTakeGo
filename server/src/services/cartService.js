import store from '../db/store.js';
import { generateVietQR } from './qrService.js';
import { resolveShopperFromCamera, syncCustomerExitToCamera } from '../routes/aiRoutes.js';
import { sanitizePublicCart } from '../utils/security.js';

let ioInstance = null;
let mqttPublishFn = null;
const latestSensorReadings = new Map();
const processedEventIds = new Map();
const MAX_PROCESSED_EVENTS = 5000;
const deviceHealthMap = new Map();
const activeMismatchAlerts = new Map();
const activeFusionAlerts = new Map();

export function getActiveMismatchAlerts() {
  return Array.from(activeMismatchAlerts.values());
}

export function getActiveFusionAlerts() {
  return Array.from(activeFusionAlerts.values());
}

/**
 * Generate a 100% unique, monotonically sequenced invoice/order code
 * Format: TTG + YYYYMMDD + 4-digit sequence (e.g. TTG202612050001)
 */
export function generateUniqueOrderCode(dateObj = new Date()) {
  const existingCodes = new Set();
  for (const c of store.data.virtualCarts || []) {
    if (c?.order_code) existingCodes.add(String(c.order_code).toUpperCase());
  }
  for (const o of store.data.orders || []) {
    if (o?.order_code) existingCodes.add(String(o.order_code).toUpperCase());
  }

  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const datePart = `${yyyy}${mm}${dd}`;

  if (typeof store.data.invoiceSequence !== 'number' || !Number.isFinite(store.data.invoiceSequence)) {
    store.data.invoiceSequence = 0;
  }

  let candidate = '';
  do {
    store.data.invoiceSequence += 1;
    const seqPart = String(store.data.invoiceSequence).padStart(4, '0');
    candidate = `TTG${datePart}${seqPart}`;
  } while (existingCodes.has(candidate));

  return candidate;
}

function normalizeEventId(eventId) {
  if (eventId === null || eventId === undefined) return null;
  const s = String(eventId).trim();
  return s.length > 0 ? s : null;
}

function recordProcessedEvent(eventId, meta = {}) {
  const clean = normalizeEventId(eventId);
  if (!clean) return;
  processedEventIds.set(clean, { processed_at: new Date().toISOString(), ...meta });
  if (processedEventIds.size > MAX_PROCESSED_EVENTS) {
    const oldestKey = processedEventIds.keys().next().value;
    processedEventIds.delete(oldestKey);
  }
}

export function clearProcessedEvents() {
  processedEventIds.clear();
}

export function reportDeviceHealth({ source = 'loadcell', slotId = null, status = 'OFFLINE', reason = '' } = {}) {
  const cleanSource = String(source || 'loadcell').toLowerCase();
  const cleanSlotId = slotId ? String(slotId).trim().toUpperCase() : null;
  const cleanStatus = String(status || 'OFFLINE').toUpperCase() === 'ONLINE' ? 'ONLINE' : 'OFFLINE';
  const key = `${cleanSource}:${cleanSlotId || 'GLOBAL'}`;
  const prev = deviceHealthMap.get(key);
  const now = new Date().toISOString();

  const record = {
    key,
    source: cleanSource,
    slot_id: cleanSlotId,
    status: cleanStatus,
    reason: reason || (cleanStatus === 'OFFLINE' ? 'Mất kết nối thiết bị cảm biến' : 'Thiết bị đã kết nối lại'),
    updated_at: now,
    last_online_at: cleanStatus === 'ONLINE' ? now : (prev?.last_online_at || null)
  };
  deviceHealthMap.set(key, record);

  if (cleanSource === 'loadcell' && cleanSlotId) {
    const slot = store.data.shelfSlots.find((s) => s.slot_id === cleanSlotId);
    if (slot) {
      slot.sensor_offline = cleanStatus === 'OFFLINE';
      slot.sensor_health_reason = record.reason;
      slot.last_updated = now;
      store.saveDataDebounced(300);
    }
  }

  const recovered = prev?.status === 'OFFLINE' && cleanStatus === 'ONLINE';
  const alertPayload = {
    ...record,
    recovered,
    message:
      cleanStatus === 'OFFLINE'
        ? cleanSource === 'camera'
          ? `Cảnh báo: Camera AI mất kết nối (${record.reason}). Giỏ hàng hiện tại được bảo toàn.`
          : `Cảnh báo: Cảm biến cân ${cleanSlotId || ''} mất kết nối (${record.reason}). Đã khóa phát sinh giao dịch ảo.`
        : cleanSource === 'camera'
          ? 'Camera AI đã kết nối lại bình thường.'
          : `Cảm biến cân ${cleanSlotId || ''} đã khôi phục kết nối bình thường.`
  };

  emitRealtime('sensor_health_alert', alertPayload);
  return alertPayload;
}

export function getSystemHealth() {
  const devices = Array.from(deviceHealthMap.values());
  const offlineDevices = devices.filter((d) => d.status === 'OFFLINE');
  const mismatchAlerts = getActiveMismatchAlerts();
  const fusionAlerts = getActiveFusionAlerts();
  return {
    healthy: offlineDevices.length === 0 && mismatchAlerts.length === 0 && fusionAlerts.length === 0,
    offlineCount: offlineDevices.length,
    offlineDevices,
    mismatchCount: mismatchAlerts.length,
    mismatchAlerts,
    fusionAlertCount: fusionAlerts.length,
    fusionAlerts,
    devices,
    updated_at: new Date().toISOString()
  };
}

export function resetDeviceHealth() {
  deviceHealthMap.clear();
  activeMismatchAlerts.clear();
  activeFusionAlerts.clear();
  for (const slot of store.data.shelfSlots || []) {
    slot.sensor_offline = false;
    delete slot.sensor_health_reason;
  }
}

export function getLatestSensorReadings() {
  const result = {};
  for (const [slotId, reading] of latestSensorReadings.entries()) {
    result[slotId] = reading;
  }
  return result;
}

export function registerSocketIO(io) {
  ioInstance = io;
}

export function registerMQTTPublisher(publisher) {
  mqttPublishFn = publisher;
}

/**
 * Emit real-time event to all connected sockets
 */
export function emitRealtime(event, data) {
  if (ioInstance) {
    if (event === 'cart_updated' && data && typeof data === 'object') {
      ioInstance.emit(event, sanitizePublicCart(data));
      return;
    }
    if (event === 'customer_at_gate' && data?.cart) {
      ioInstance.emit(event, { ...data, cart: sanitizePublicCart(data.cart) });
      return;
    }
    ioInstance.emit(event, data);
  }
}

/**
 * Find active cart for a specific user
 */
export function getUserActiveCart(userId) {
  if (!userId) return null;
  return store.data.virtualCarts.find(
    (c) => (c.user_id === userId || c.rfid_card_id === userId) && 
           (c.status === 'Shopping' || c.status === 'Checkout_Pending')
  ) || null;
}

/**
 * Find active cart (user-specific or most recent active)
 */
export function getActiveCart(userId = null) {
  if (userId) {
    return getUserActiveCart(userId);
  }

  // If active shopper exists, try their cart first
  if (store.data.activeGate.activeShopperId) {
    const shopperCart = getUserActiveCart(store.data.activeGate.activeShopperId);
    if (shopperCart) return shopperCart;
  }

  // Otherwise return the most recently updated active cart
  const activeCarts = store.data.virtualCarts.filter(
    (c) => c.status === 'Shopping' || c.status === 'Checkout_Pending'
  );
  if (activeCarts.length === 0) return null;
  return activeCarts[activeCarts.length - 1];
}

/**
 * Get all currently active carts in the store (excluding orphan carts from deleted users)
 */
export function getAllActiveCarts() {
  const validUserIds = new Set((store.data.users || []).map((u) => u._id));
  return store.data.virtualCarts.filter(
    (c) =>
      (c.status === 'Shopping' || c.status === 'Checkout_Pending') &&
      validUserIds.has(c.user_id)
  );
}

/**
 * Cancel / Delete an erroneous active bill without forcing payment.
 * Optionally releases the customer from inside the store.
 */
export function cancelOrDeleteCart({ cartId = null, userId = null, releaseCustomer = false } = {}) {
  const cart = store.data.virtualCarts.find(
    (c) =>
      (c.status === 'Shopping' || c.status === 'Checkout_Pending') &&
      ((cartId && c._id === cartId) || (!cartId && userId && c.user_id === userId))
  );

  if (!cart) {
    return { success: false, reason: 'Không tìm thấy hóa đơn đang mở để xóa' };
  }

  const now = new Date().toISOString();
  cart.status = 'Cancelled';
  cart.items = [];
  cart.total_amount = 0;
  cart.vietQR = null;
  cart.updated_at = now;

  if (releaseCustomer) {
    const customer = store.data.users.find((u) => u._id === cart.user_id);
    if (customer) {
      customer.is_in_store = false;
      syncCustomerExitToCamera(customer).catch(() => {});
    }
    const openVisit = (store.data.gateVisits || []).find(
      (v) => v.customerId === cart.user_id && !v.exitAt
    );
    if (openVisit) {
      openVisit.exitAt = now;
      openVisit.exitSource = 'ADMIN_CANCEL';
    }
    if (store.data.activeGate.activeShopperId === cart.user_id) {
      const otherInStore = store.data.users.find(
        (u) => u.is_in_store && u._id !== cart.user_id && u.role !== 'admin'
      );
      store.data.activeGate.activeShopperId = otherInStore ? otherInStore._id : null;
    }
  }

  store.saveData();
  emitRealtime('cart_updated', cart);
  emitRealtime('users_status_updated');

  return {
    success: true,
    cart,
    message: releaseCustomer
      ? `Đã xóa hóa đơn #${cart.order_code} của ${cart.customer_name} và cho khách ra khỏi cửa hàng.`
      : `Đã xóa hóa đơn lỗi #${cart.order_code} của ${cart.customer_name}.`
  };
}

/**
 * Remove a single mistaken product line from an active bill and refresh its VietQR.
 */
export async function removeCartItem({ cartId, productId }) {
  const cart = store.data.virtualCarts.find(
    (c) => c._id === cartId && (c.status === 'Shopping' || c.status === 'Checkout_Pending')
  );
  if (!cart) {
    return { success: false, reason: 'Không tìm thấy hóa đơn đang mở' };
  }
  const idx = (cart.items || []).findIndex(
    (i) => i.product_id === productId || i.sku === productId || i.name === productId
  );
  if (idx === -1) {
    return { success: false, reason: 'Không tìm thấy sản phẩm trong hóa đơn' };
  }
  const [removed] = cart.items.splice(idx, 1);
  cart.total_amount = cart.items.reduce((sum, i) => sum + (Number(i.subtotal) || 0), 0);
  cart.updated_at = new Date().toISOString();

  const settings = store.data.settings;
  if (settings && cart.total_amount > 0) {
    try {
      cart.vietQR = await generateVietQR({
        bankId: settings.bank_id,
        bankAccount: settings.bank_account,
        accountName: settings.account_name,
        amount: cart.total_amount,
        content: `${cart.order_code}`
      });
    } catch (e) {
      console.warn('QR update notice:', e.message);
    }
  } else {
    cart.vietQR = null;
    if (cart.status === 'Checkout_Pending') {
      cart.status = 'Shopping';
    }
  }

  store.saveData();
  emitRealtime('cart_updated', cart);
  emitRealtime('users_status_updated');
  return {
    success: true,
    cart,
    message: `Đã bỏ "${removed.name}" khỏi hóa đơn #${cart.order_code}.`
  };
}

/**
 * Handle customer tapping RFID at Entrance Gate
 */
export async function handleCustomerEntry(rfidCardId) {
  let user = store.data.users.find((u) => u.rfid_card_id === rfidCardId || u._id === rfidCardId);
  if (!user) {
    // Auto-create user for frictionless test/demo
    user = {
      _id: 'usr_' + Date.now().toString(36),
      phone_number: '09' + Math.floor(10000000 + Math.random() * 90000000),
      rfid_card_id: rfidCardId,
      name: `Khách Thẻ #${rfidCardId.slice(-4)}`,
      role: 'customer',
      is_in_store: true,
      created_at: new Date().toISOString()
    };
    store.data.users.push(user);
  }

  // Mark this specific customer as inside the store (do NOT kick out other customers!)
  user.is_in_store = true;

  // Check if there is already an existing active cart specifically for THIS user
  let cart = getUserActiveCart(user._id);
  if (!cart) {
    cart = {
      _id: 'cart_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      order_code: generateUniqueOrderCode(),
      user_id: user._id,
      customer_name: user.name,
      phone_number: user.phone_number,
      rfid_card_id: user.rfid_card_id,
      items: [],
      total_amount: 0,
      status: 'Shopping',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    store.data.virtualCarts.push(cart);
  } else {
    // Keep items, just update name / status
    cart.customer_name = user.name;
    cart.phone_number = user.phone_number;
    cart.rfid_card_id = user.rfid_card_id;
    cart.status = 'Shopping';
    cart.updated_at = new Date().toISOString();
  }

  // Pre-compute VietQR only when cart has a payable amount (> 0)
  const settings = store.data.settings;
  if (settings && cart.total_amount > 0) {
    try {
      cart.vietQR = await generateVietQR({
        bankId: settings.bank_id,
        bankAccount: settings.bank_account,
        accountName: settings.account_name,
        amount: cart.total_amount,
        content: `${cart.order_code}`
      });
    } catch (e) {
      console.warn('QR pre-generation notice:', e.message);
    }
  } else {
    cart.vietQR = null;
  }

  store.data.activeGate.entryGateOpen = true;
  store.data.activeGate.activeShopperId = user._id;
  store.data.activeGate.lastEntryTime = new Date().toISOString();
  store.saveData();

  // Send turnstile open command via MQTT
  if (mqttPublishFn) {
    mqttPublishFn('store/gate/entry', { command: 'OPEN', user_id: user._id, card_id: user.rfid_card_id });
  }

  // Notify frontend
  emitRealtime('gate_entry_event', {
    status: 'OPEN',
    user,
    cart,
    message: `Chào mừng ${user.name} vào cửa hàng!`
  });
  emitRealtime('cart_updated', cart);
  emitRealtime('users_status_updated', { activeShopperId: user._id });

  // Automatically reset entry gate door state after 4 seconds
  setTimeout(() => {
    store.data.activeGate.entryGateOpen = false;
    store.saveData();
    emitRealtime('gate_entry_event', { status: 'CLOSED' });
  }, 4000);

  return { success: true, user, cart };
}

/**
 * Convert weight variation (grams) into integer item delta (+1 taken, -1 returned)
 */
function computeDeltaUnits(weightChange, unitWeight) {
  const absChange = Math.abs(weightChange);
  let k = Math.round(absChange / unitWeight);

  // Nếu biến thiên tải trọng >= 20g nhưng tỷ lệ chia < 0.5 thì làm tròn 1
  if (k === 0 && absChange >= 20) {
    k = 1;
  }
  if (k === 0) return 0;

  // Kiểm tra sai số 10%: Độ lệch không được vượt quá sai số của 1 món mẫu (10% unitWeight)
  const expected = k * unitWeight;
  const maxAllowedDiff = Math.max(10.0, unitWeight * 0.10); // Cho phép tối thiểu 10g hoặc 10%
  const diff = Math.abs(absChange - expected);

  if (diff > maxAllowedDiff) {
    console.warn(`⚠️ [Tolerance Warning] Biến thiên ${weightChange}g (k=${k}, kỳ vọng ${expected}g) lệch ${diff.toFixed(1)}g > ${maxAllowedDiff.toFixed(1)}g (10%) -> Từ chối cập nhật giỏ hàng!`);
    return 0;
  }

  return weightChange < 0 ? k : -k;
}

/**
 * Resolve shopper user and apply deltaUnits to their active virtual cart
 */
async function applyCartItemDelta({
  product,
  unitWeight,
  deltaUnits,
  targetUserId = null,
  requireActiveShopper = false,
  slotId = null
}) {
  const alertKey = slotId || product?._id || 'GLOBAL';
  let targetUser = null;
  if (targetUserId) {
    targetUser = store.data.users.find(
      (u) => u._id === targetUserId || u.rfid_card_id === targetUserId || u.phone_number === targetUserId
    );
  }

  // Consult Camera AI first whenever no explicit targetUserId was given
  if (!targetUser) {
    const camRes = await resolveShopperFromCamera(product, deltaUnits, slotId);
    if (camRes.matched && camRes.user) {
      targetUser = camRes.user;
    } else if (camRes.cameraOnline && camRes.strictReject && deltaUnits > 0) {
      // Camera AI is online but rejected correlation (SKU mismatch, cross-shelf, out-of-window, or unassociated shopper)
      const alertObj = {
        key: alertKey,
        slot_id: slotId || null,
        product_name: product?.name || '',
        detected_product: camRes.detectedProduct || null,
        detected_slot_id: camRes.detectedSlotId || null,
        deltaUnits,
        reason: camRes.reason || 'CAMERA_NO_MATCH',
        message: camRes.message || 'Camera AI chưa xác định được khách hàng nào lấy sản phẩm',
        updated_at: new Date().toISOString()
      };
      activeFusionAlerts.set(alertKey, alertObj);
      emitRealtime('scale_camera_unmatched', alertObj);
      return {
        updated: false,
        rejectCode: alertObj.reason,
        alert: alertObj,
        reason: alertObj.message
      };
    }
  }

  // When returning an item (deltaUnits < 0) without a camera match, return it from the customer who actually holds that product
  if (!targetUser && deltaUnits < 0) {
    const holderCart = store.data.virtualCarts.find(
      (c) =>
        (c.status === 'Shopping' || c.status === 'Checkout_Pending') &&
        Array.isArray(c.items) &&
        c.items.some((i) => i.product_id === product._id && i.quantity > 0)
    );
    if (holderCart) {
      targetUser = store.data.users.find((u) => u._id === holderCart.user_id) || null;
    }
  }

  if (!targetUser && store.data.activeGate.activeShopperId) {
    const candidate = store.data.users.find((u) => u._id === store.data.activeGate.activeShopperId);
    if (candidate && (!requireActiveShopper || candidate.is_in_store)) {
      targetUser = candidate;
    }
  }

  if (!targetUser) {
    const inStoreCustomers = store.data.users.filter((u) => u.is_in_store && u.role !== 'admin');
    if (inStoreCustomers.length > 0) {
      targetUser = inStoreCustomers[inStoreCustomers.length - 1];
    } else if (!requireActiveShopper) {
      targetUser = store.data.users.find((u) => u.role !== 'admin') || store.data.users[0];
    }
  }

  if (!targetUser) {
    return {
      updated: false,
      reason: requireActiveShopper ? 'Chưa có khách đang mua sắm trong cửa hàng' : 'Không tìm thấy khách hàng nào trong hệ thống'
    };
  }

  targetUser.is_in_store = true;
  store.data.activeGate.activeShopperId = targetUser._id;

  let cart = getUserActiveCart(targetUser._id);
  if (!cart && deltaUnits > 0) {
    cart = {
      _id: 'cart_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      order_code: generateUniqueOrderCode(),
      user_id: targetUser._id,
      customer_name: targetUser.name,
      phone_number: targetUser.phone_number,
      rfid_card_id: targetUser.rfid_card_id,
      items: [],
      total_amount: 0,
      status: 'Shopping',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    store.data.virtualCarts.push(cart);
  }

  if (!cart) {
    return { updated: false, user: targetUser, cart: null };
  }

  let cartModified = false;
  const existingItemIndex = cart.items.findIndex((i) => i.product_id === product._id);
  if (existingItemIndex >= 0) {
    const item = cart.items[existingItemIndex];
    item.quantity += deltaUnits;
    cartModified = true;
    if (item.quantity <= 0) {
      cart.items.splice(existingItemIndex, 1);
    } else {
      item.subtotal = item.quantity * item.price;
    }
  } else if (deltaUnits > 0) {
    cart.items.push({
      product_id: product._id,
      sku: product.sku,
      name: product.name,
      image: product.image,
      price: product.price,
      weight_per_unit: unitWeight,
      quantity: deltaUnits,
      subtotal: deltaUnits * product.price
    });
    cartModified = true;
  }

  if (!cartModified) {
    return { updated: false, user: targetUser, cart };
  }

  cart.total_amount = cart.items.reduce((sum, i) => sum + i.subtotal, 0);
  cart.updated_at = new Date().toISOString();

  const settings = store.data.settings;
  if (settings && cart.total_amount > 0) {
    try {
      cart.vietQR = await generateVietQR({
        bankId: settings.bank_id,
        bankAccount: settings.bank_account,
        accountName: settings.account_name,
        amount: cart.total_amount,
        content: `${cart.order_code}`
      });
    } catch (e) {
      console.warn('QR update notice:', e.message);
    }
  } else {
    // Empty cart: remove any active payable QR request
    cart.vietQR = null;
    if (cart.status === 'Checkout_Pending') {
      cart.status = 'Shopping';
    }
  }

  if (deltaUnits > 0 && activeFusionAlerts.has(alertKey)) {
    activeFusionAlerts.delete(alertKey);
    emitRealtime('scale_camera_unmatched', {
      cleared: true,
      key: alertKey,
      slot_id: slotId || null
    });
  }

  return { updated: true, user: targetUser, cart };
}

/**
 * Handle sensor weight variation from Shelf (HX711)
 * weightChange: negative (took item), positive (returned item)
 * targetUserId: optional ID of the customer taking/returning the item
 */
export async function handleWeightChange(slotId, weightChange, targetUserId = null, options = {}) {
  const rawEventId = typeof options === 'string' ? options : (options?.eventId ?? options?.event_id ?? null);
  const cleanEventId = normalizeEventId(rawEventId);
  if (cleanEventId && processedEventIds.has(cleanEventId)) {
    return {
      success: true,
      deduplicated: true,
      cartUpdated: false,
      deltaUnits: 0,
      action: 'DUPLICATE_IGNORED',
      event_id: cleanEventId,
      note: 'Duplicate event_id ignored idempotently'
    };
  }

  const slot = store.data.shelfSlots.find((s) => s.slot_id === slotId);
  if (!slot) {
    console.warn(`[Weight] Slot ${slotId} not recognized.`);
    return { success: false, reason: 'Slot not found' };
  }

  if (slot.sensor_offline) {
    return {
      success: true,
      offline: true,
      cartUpdated: false,
      deltaUnits: 0,
      action: 'SENSOR_OFFLINE_HELD',
      note: `Slot ${slotId} is currently offline; transaction blocked until restored`
    };
  }

  if (deviceHealthMap.get('camera:GLOBAL')?.status === 'OFFLINE') {
    return {
      success: true,
      offline: true,
      cartUpdated: false,
      deltaUnits: 0,
      action: 'CAMERA_OFFLINE_HELD',
      note: 'Camera AI is currently offline; cart preserved and new transactions held until restored'
    };
  }

  const product = store.data.products.find((p) => p._id === slot.product_id);
  if (!product) {
    console.warn(`[Weight] Product for slot ${slotId} not found.`);
    return { success: false, reason: 'Product not assigned to slot' };
  }

  const unitWeight = product.weight_per_unit || slot.expected_unit_weight || 100;
  const deltaUnits = computeDeltaUnits(weightChange, unitWeight);

  if (deltaUnits === 0) {
    console.log(`[Weight] Biến thiên ${weightChange}g quá nhỏ (dưới ngưỡng 20g hoặc nhiễu) so với đơn vị ${unitWeight}g -> Bỏ qua.`);
    return { success: true, cartUpdated: false, deltaUnits: 0, action: 'NOISE_IGNORED', note: 'Weight change within noise margin or outside tolerance' };
  }

  slot.current_total_weight = Math.max(0, (slot.current_total_weight || 0) + weightChange);
  slot.last_stable_weight = slot.current_total_weight;
  slot.last_updated = new Date().toISOString();
  slot.status = slot.current_total_weight < unitWeight * 2 ? 'Needs Restock' : 'Active';

  const cartResult = await applyCartItemDelta({
    product,
    unitWeight,
    deltaUnits,
    targetUserId,
    requireActiveShopper: false,
    slotId: slot.slot_id
  });

  if (!cartResult.user) {
    return { success: false, reason: cartResult.reason };
  }

  if (cleanEventId) {
    recordProcessedEvent(cleanEventId, { slot_id: slot.slot_id, deltaUnits });
  }

  store.saveData();

  // Real-time broadcast
  emitRealtime('cart_updated', cartResult.cart);
  emitRealtime('shelf_updated', { slot, product });
  emitRealtime('users_status_updated');

  return {
    success: true,
    deduplicated: false,
    event_id: cleanEventId,
    action: deltaUnits > 0 ? 'ITEM_TAKEN' : 'ITEM_RETURNED',
    deltaUnits,
    cartUpdated: Boolean(cartResult.updated),
    product,
    cart: cartResult.cart,
    user: cartResult.user
  };
}

/**
 * Handle absolute real-time weight reading from physical Loadcell + HX711 + ESP32
 * Payload example: { slotId: "KH1_1", weight: 48.2, pcs: 1, stable: true, eventId?: "evt_1", offline?: false }
 */
export async function handleAbsoluteWeightReading({
  slotId,
  weight,
  pcs = null,
  factor = null,
  unitWeight: sensorUnitWeight = null,
  sensorError = null,
  diffPct = null,
  stable = true,
  userId = null,
  autoCart = true,
  eventId = null,
  event_id = null,
  offline = false,
  resync = false,
  reason = ''
}) {
  const cleanSlotId = String(slotId || '').trim().toUpperCase();
  if (!cleanSlotId) {
    return { success: false, message: 'Thiếu mã cân slot_id (VD: KH1_1)' };
  }

  const cleanEventId = normalizeEventId(eventId ?? event_id);
  if (cleanEventId && processedEventIds.has(cleanEventId)) {
    return {
      success: true,
      deduplicated: true,
      cartUpdated: false,
      deltaUnits: 0,
      action: 'DUPLICATE_IGNORED',
      event_id: cleanEventId,
      slot_id: cleanSlotId,
      message: `Sự kiện trùng lặp ${cleanEventId} đã được bỏ qua`
    };
  }

  // Handle explicit sensor outage / disconnect without inventing phantom weight drop
  if (offline === true) {
    const alert = reportDeviceHealth({
      source: 'loadcell',
      slotId: cleanSlotId,
      status: 'OFFLINE',
      reason: reason || 'Mất tín hiệu từ cân Loadcell/HX711'
    });
    const slot = store.data.shelfSlots.find((s) => s.slot_id === cleanSlotId) || null;
    if (slot) {
      const product = store.data.products.find((p) => p._id === slot.product_id) || null;
      emitRealtime('shelf_updated', { type: 'sensor_offline', slot, product });
    }
    return {
      success: true,
      offline: true,
      configured: Boolean(slot),
      slot_id: cleanSlotId,
      cartUpdated: false,
      deltaUnits: 0,
      action: 'SENSOR_OFFLINE_HELD',
      alert
    };
  }

  const numericWeight = Number(weight);
  if (Number.isNaN(numericWeight)) {
    return { success: false, message: 'Giá trị trọng lượng weight không hợp lệ' };
  }

  const rawRounded = Math.round(numericWeight * 10) / 10;
  const measuredWeight = Object.is(rawRounded, -0) ? 0 : rawRounded;
  const effectiveCartWeight = Math.max(0, measuredWeight);
  const isStable = stable === undefined ? true : Boolean(stable);
  const parsedPcs = pcs !== null && pcs !== undefined && !Number.isNaN(Number(pcs)) ? Number(pcs) : null;
  const now = new Date().toISOString();

  // If this slot was previously offline, mark it recovered now
  const healthKey = `loadcell:${cleanSlotId}`;
  const wasOffline = deviceHealthMap.get(healthKey)?.status === 'OFFLINE';
  if (wasOffline) {
    reportDeviceHealth({
      source: 'loadcell',
      slotId: cleanSlotId,
      status: 'ONLINE',
      reason: 'Đã nhận lại tín hiệu ổn định từ cân'
    });
  } else if (!deviceHealthMap.has(healthKey)) {
    deviceHealthMap.set(healthKey, {
      key: healthKey,
      source: 'loadcell',
      slot_id: cleanSlotId,
      status: 'ONLINE',
      reason: 'Hoạt động bình thường',
      updated_at: now,
      last_online_at: now
    });
  }

  const prevReading = latestSensorReadings.get(cleanSlotId);
  const parsedFactor = factor !== null && factor !== undefined && !Number.isNaN(Number(factor))
    ? Math.round(Number(factor) * 100) / 100
    : (prevReading?.factor ?? null);
  const parsedUnitWeight = sensorUnitWeight !== null && sensorUnitWeight !== undefined && !Number.isNaN(Number(sensorUnitWeight))
    ? Math.round(Number(sensorUnitWeight) * 10) / 10
    : (prevReading?.unit_weight ?? null);

  const slot = store.data.shelfSlots.find((s) => s.slot_id === cleanSlotId) || null;
  const product = slot ? (store.data.products.find((p) => p._id === slot.product_id) || null) : null;
  const effectiveUnitWeight = slot
    ? ((product && product.weight_per_unit) || slot.expected_unit_weight || 48)
    : (parsedUnitWeight || 0);

  // Evaluate wrong-item mismatch using the exact same single-unit 10% rule as ESP32 OLED
  let isMismatch = Boolean(prevReading?.weight_mismatch);
  let mismatchDiffPct = prevReading?.mismatch_diff_pct ?? 0;

  if (measuredWeight < 5) {
    isMismatch = false;
    mismatchDiffPct = 0;
  } else if (isStable) {
    if (slot && effectiveUnitWeight >= 5) {
      const k = Math.round(measuredWeight / effectiveUnitWeight);
      if (k <= 0) {
        isMismatch = true;
        mismatchDiffPct = Math.round(((effectiveUnitWeight - measuredWeight) / effectiveUnitWeight) * 1000) / 10;
      } else {
        const diff = Math.abs(measuredWeight - k * effectiveUnitWeight);
        mismatchDiffPct = Math.round((diff / effectiveUnitWeight) * 1000) / 10;
        isMismatch = diff > effectiveUnitWeight * 0.10;
      }
    } else if (sensorError === 'weight_mismatch') {
      isMismatch = true;
      mismatchDiffPct = diffPct !== null && diffPct !== undefined && !Number.isNaN(Number(diffPct))
        ? Math.round(Number(diffPct) * 10) / 10
        : 0;
    } else {
      isMismatch = false;
      mismatchDiffPct = 0;
    }
  }

  const mismatchMessage = isMismatch
    ? `Sai loại vật tại ${cleanSlotId}${product?.name ? ` (${product.name})` : ''}: cân đo ${Math.round(measuredWeight)}g ≠ mẫu ${Math.round(effectiveUnitWeight)}g (lệch ${mismatchDiffPct}%).`
    : '';

  const prevAlert = activeMismatchAlerts.get(cleanSlotId);
  if (isMismatch) {
    const alertObj = {
      active: true,
      slot_id: cleanSlotId,
      shelf_id: slot?.shelf_id || 'SHELF_01',
      slot_number: slot?.slot_number || null,
      product_name: product?.name || 'Ô chưa gán sản phẩm',
      measured_weight: measuredWeight,
      expected_unit_weight: effectiveUnitWeight,
      diff_pct: mismatchDiffPct,
      message: mismatchMessage,
      updated_at: now
    };
    activeMismatchAlerts.set(cleanSlotId, alertObj);
    const weightDelta = prevAlert ? Math.abs(prevAlert.measured_weight - measuredWeight) : Infinity;
    if (!prevAlert || weightDelta >= 3.0) {
      emitRealtime('weight_mismatch_alert', alertObj);
    }
  } else if (prevAlert) {
    activeMismatchAlerts.delete(cleanSlotId);
    emitRealtime('weight_mismatch_alert', {
      active: false,
      slot_id: cleanSlotId,
      message: `Cân ${cleanSlotId} đã trở lại bình thường.`,
      updated_at: now
    });
  }

  const telemetry = {
    slot_id: cleanSlotId,
    weight: measuredWeight,
    pcs: parsedPcs,
    factor: parsedFactor,
    unit_weight: parsedUnitWeight,
    stable: isStable,
    offline: false,
    weight_mismatch: isMismatch,
    mismatch_diff_pct: isMismatch ? mismatchDiffPct : 0,
    mismatch_expected_unit: effectiveUnitWeight || null,
    mismatch_message: mismatchMessage,
    updated_at: now
  };
  latestSensorReadings.set(cleanSlotId, telemetry);

  const shouldBroadcastTelemetry =
    !prevReading ||
    Math.abs(measuredWeight - prevReading.weight) >= 0.2 ||
    prevReading.stable !== isStable ||
    prevReading.factor !== parsedFactor ||
    Boolean(prevReading.weight_mismatch) !== isMismatch ||
    Date.now() - new Date(prevReading.updated_at).getTime() >= 3000;

  if (shouldBroadcastTelemetry) {
    emitRealtime('sensor_reading', telemetry);
  }

  if (!slot) {
    return {
      success: true,
      configured: false,
      slot_id: cleanSlotId,
      telemetry,
      weight_mismatch: isMismatch,
      message: isMismatch
        ? mismatchMessage
        : `Đã nhận ${measuredWeight}g từ cân ${cleanSlotId} (ô chưa gán sản phẩm)`
    };
  }

  const unitWeight = effectiveUnitWeight || 48;
  const prevWeight = Number(slot.current_total_weight) || 0;
  const prevStable = slot.scale_stable;
  const prevMismatch = Boolean(slot.weight_mismatch);
  if (slot.last_stable_weight === undefined) {
    slot.last_stable_weight = prevWeight;
  }

  const weightChanged = Math.abs(measuredWeight - prevWeight) >= 0.2;
  const stableChanged = prevStable !== isStable;
  const mismatchChanged = prevMismatch !== isMismatch;

  slot.current_total_weight = measuredWeight;
  slot.scale_stable = isStable;
  slot.scale_pcs = parsedPcs;
  slot.sensor_offline = false;
  slot.weight_mismatch = isMismatch;
  slot.mismatch_diff_pct = isMismatch ? mismatchDiffPct : 0;
  slot.mismatch_message = mismatchMessage;
  slot.last_sensor_at = now;
  slot.status = measuredWeight < unitWeight * 2 ? 'Needs Restock' : 'Active';

  if (weightChanged || stableChanged || mismatchChanged) {
    slot.last_updated = now;
  }

  let cartResult = { updated: false };
  let deltaUnits = 0;

  // On explicit baseline resync (or first reading right after outage recovery if resync requested), re-baseline without phantom billing
  if (deviceHealthMap.get('camera:GLOBAL')?.status === 'OFFLINE') {
    return {
      success: true,
      offline: true,
      configured: true,
      slot_id: cleanSlotId,
      telemetry,
      cartUpdated: false,
      deltaUnits: 0,
      action: 'CAMERA_OFFLINE_HELD',
      reason: 'Camera AI đang mất kết nối; giỏ hàng hiện tại được bảo toàn cho đến khi khôi phục'
    };
  }

  if (resync && isStable) {
    slot.last_stable_weight = effectiveCartWeight;
    if (activeFusionAlerts.has(cleanSlotId)) {
      activeFusionAlerts.delete(cleanSlotId);
      emitRealtime('scale_camera_unmatched', {
        cleared: true,
        key: cleanSlotId,
        slot_id: cleanSlotId
      });
    }
  } else if (isStable) {
    const prevBaseline = Math.max(0, Number(slot.last_stable_weight) || 0);
    const settledDiff = Math.round((effectiveCartWeight - prevBaseline) * 10) / 10;
    // Block false cart billing/refunds while a foreign wrong-weight item is on the shelf
    // and preserve last_stable_weight so taking/returning real items settles cleanly once cleared.
    if (isMismatch) {
      deltaUnits = 0;
    } else {
      deltaUnits = computeDeltaUnits(settledDiff, unitWeight);
    }

    if (deltaUnits !== 0) {
      slot.last_stable_weight = effectiveCartWeight;
      if (autoCart && product) {
        cartResult = await applyCartItemDelta({
          product,
          unitWeight,
          deltaUnits,
          targetUserId: userId,
          requireActiveShopper: true,
          slotId: cleanSlotId
        });
      }
      if (cleanEventId) {
        recordProcessedEvent(cleanEventId, { slot_id: cleanSlotId, deltaUnits });
      }
    }
  }

  const shouldSave =
    Math.abs(measuredWeight - prevWeight) >= 0.5 ||
    cartResult.updated ||
    wasOffline ||
    resync ||
    (stableChanged && isStable);

  if (shouldSave) {
    if (cartResult.updated) {
      store.saveData();
    } else {
      store.saveDataDebounced(400);
    }
  }

  const estimatedQuantity = unitWeight > 0 ? Math.max(0, Math.round(measuredWeight / unitWeight)) : 0;
  const enrichedSlot = { ...slot, product, estimated_quantity: estimatedQuantity };

  if (weightChanged || stableChanged || mismatchChanged || cartResult.updated || wasOffline) {
    emitRealtime('shelf_updated', { type: 'sensor_weight', slot: enrichedSlot, product });
  }

  if (cartResult.updated) {
    emitRealtime('cart_updated', cartResult.cart);
    emitRealtime('users_status_updated');
  }

  return {
    success: true,
    deduplicated: false,
    event_id: cleanEventId,
    recovered: wasOffline,
    configured: true,
    slot: enrichedSlot,
    telemetry,
    weight_mismatch: isMismatch,
    mismatch_diff_pct: isMismatch ? mismatchDiffPct : 0,
    mismatch_message: mismatchMessage,
    deltaUnits: cartResult.updated ? deltaUnits : 0,
    cartUpdated: Boolean(cartResult.updated),
    cart: cartResult.cart || null,
    rejectCode: cartResult.rejectCode || null,
    reason: cartResult.reason || null
  };
}

/**
 * Handle Customer arriving at Exit Checkout Gate
 * userId: optional specific user checkout request
 */
export async function handleCustomerAtGate(userId = null) {
  let cart = null;
  if (userId) {
    cart = getUserActiveCart(userId);
  }

  if (!cart) {
    cart = getActiveCart();
  }

  if (!cart) {
    return { success: false, reason: 'Không có giỏ hàng nào đang mua sắm' };
  }

  if (!Array.isArray(cart.items) || cart.items.length === 0 || cart.total_amount <= 0) {
    cart.vietQR = null;
    cart.status = 'Shopping';
    cart.updated_at = new Date().toISOString();
    store.saveData();
    emitRealtime('cart_updated', cart);
    return { success: false, reason: 'Giỏ hàng đang trống, không có khoản cần thanh toán', cart };
  }

  cart.status = 'Checkout_Pending';
  if (!cart.order_code) {
    cart.order_code = generateUniqueOrderCode();
  }

  const settings = store.data.settings;
  const qrData = await generateVietQR({
    bankId: settings.bank_id,
    bankAccount: settings.bank_account,
    accountName: settings.account_name,
    amount: cart.total_amount,
    content: `${cart.order_code}`
  });

  cart.vietQR = qrData;
  cart.updated_at = new Date().toISOString();
  store.saveData();

  emitRealtime('customer_at_gate', { cart, qrData, user_id: cart.user_id });

  return { success: true, cart, qrData };
}

/**
 * Handle SePay Bank Payment Webhook (and Admin Manual Confirmation)
 */
export async function processPaymentWebhook(paymentPayload) {
  const {
    content,
    description,
    code,
    gateway,
    accountNumber,
    referenceCode,
    transferType,
    transferAmount,
    id,
    transactionDate,
    order_code,
    user_id,
    cart_id,
    payment_method
  } = paymentPayload || {};

  // Ignore outgoing transfers from the merchant bank account
  if (String(transferType || '').toLowerCase() === 'out') {
    return { success: false, ignored: true, reason: 'Bỏ qua giao dịch tiền ra (transferType=out)' };
  }

  // Deduplicate SePay webhook retries using SePay's unique transaction id
  if (id !== undefined && id !== null && String(id).trim() !== '') {
    const cleanTxId = String(id).trim();
    const existingDup = (store.data.orders || []).find(
      (o) => String(o.transaction_id || '').trim() === cleanTxId
    );
    if (existingDup) {
      return {
        success: true,
        duplicate: true,
        directTransfer: Boolean(existingDup.is_direct_transfer),
        order: existingDup,
        reason: `Giao dịch #${existingDup.order_code} đã được ghi nhận trước đó`
      };
    }
  }

  const transferMemo = String(content || description || '').trim();
  const combinedText = [order_code, code, content, description].filter(Boolean).join(' ');
  console.log(`[Payment Webhook] Received payment: ${transferAmount} VND | text: "${combinedText}"`);

  // Extract order code (supports legacy TTG1234 and unique dated TTG202612050001)
  let detectedCode = order_code ? String(order_code).trim().toUpperCase() : null;
  if (!detectedCode && code) {
    const mCode = String(code).match(/TTG\d{4,16}/i);
    if (mCode) detectedCode = mCode[0].toUpperCase();
  }
  if (!detectedCode && combinedText) {
    const match = combinedText.match(/TTG\d{4,16}/i);
    if (match) detectedCode = match[0].toUpperCase();
  }

  const activeBillCarts = getAllActiveCarts().filter(
    (c) => Array.isArray(c.items) && c.items.length > 0 && Number(c.total_amount) > 0
  );

  let cart = null;
  if (cart_id) {
    cart = activeBillCarts.find((c) => c._id === cart_id) ||
      store.data.virtualCarts.find((c) => c._id === cart_id && c.status !== 'Completed' && c.status !== 'Cancelled');
  }

  if (!cart && detectedCode) {
    cart = store.data.virtualCarts.find(
      (c) =>
        String(c.order_code || '').toUpperCase() === detectedCode &&
        c.status !== 'Completed' &&
        c.status !== 'Cancelled'
    );
  }

  if (!cart && user_id) {
    const uc = getUserActiveCart(user_id);
    if (uc && Array.isArray(uc.items) && uc.items.length > 0) {
      cart = uc;
    }
  }

  const paidNum = Number(transferAmount) || 0;
  if (!cart && paidNum > 0 && activeBillCarts.length > 0) {
    // Prefer exact amount match among active bills (Checkout_Pending first)
    const exactMatches = activeBillCarts
      .filter((c) => Math.round(Number(c.total_amount)) === Math.round(paidNum))
      .sort((a, b) => (b.status === 'Checkout_Pending' ? 1 : 0) - (a.status === 'Checkout_Pending' ? 1 : 0));
    if (exactMatches.length > 0) {
      cart = exactMatches[0];
    }
  }

  if (!cart && activeBillCarts.length > 0) {
    const candidate =
      activeBillCarts.find((c) => c.status === 'Checkout_Pending') ||
      activeBillCarts[activeBillCarts.length - 1];
    // Only auto-settle an open bill without an order code if paid amount covers it (or manual trigger with paidNum=0)
    if (candidate && (paidNum === 0 || paidNum >= Number(candidate.total_amount))) {
      cart = candidate;
    }
  }

  // Record ALL incoming bank transfers in Orders history even when no active bill exists!
  if (!cart) {
    if (paidNum <= 0) {
      return { success: false, reason: 'Không tìm thấy hóa đơn và số tiền chuyển khoản không hợp lệ' };
    }
    const nowIso = new Date().toISOString();
    const cleanRef = String(referenceCode || '')
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(-10)
      .toUpperCase();
    const directCode =
      detectedCode ||
      (cleanRef ? `CK${cleanRef}` : generateUniqueOrderCode().replace(/^TTG/, 'CK'));

    const directOrder = {
      _id: 'ord_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      order_code: directCode,
      user_id: null,
      customer_name: 'Chuyển khoản trực tiếp',
      phone_number: gateway ? `${gateway}${accountNumber ? ' · ' + accountNumber : ''}` : 'SePay',
      rfid_card_id: '',
      items: [],
      total_amount: paidNum,
      paid_amount: paidNum,
      payment_status: 'Completed',
      payment_method: payment_method || (gateway ? `Chuyển khoản (${gateway})` : 'Chuyển khoản trực tiếp (SePay)'),
      transfer_content: transferMemo,
      is_direct_transfer: true,
      transaction_id: id !== undefined && id !== null ? String(id) : ('TXN_' + Date.now()),
      transaction_date: transactionDate || nowIso,
      created_at: nowIso
    };

    store.data.orders.unshift(directOrder);
    store.saveData();

    emitRealtime('orders_updated', {
      order: directOrder,
      directTransfer: true,
      message: `Nhận chuyển khoản trực tiếp ${paidNum.toLocaleString('vi-VN')}đ (#${directCode})`
    });

    return {
      success: true,
      directTransfer: true,
      order: directOrder,
      reason: `Đã ghi nhận chuyển khoản không có bill (#${directCode})`
    };
  }

  // Create Completed Order record
  const nowIso = new Date().toISOString();
  const newOrder = {
    _id: 'ord_' + Date.now().toString(36),
    order_code: cart.order_code || generateUniqueOrderCode(),
    user_id: cart.user_id,
    customer_name: cart.customer_name,
    phone_number: cart.phone_number,
    rfid_card_id: cart.rfid_card_id,
    items: [...cart.items],
    total_amount: cart.total_amount,
    paid_amount: paidNum || cart.total_amount,
    payment_status: 'Completed',
    payment_method: payment_method || (gateway ? `VietQR / SePay (${gateway})` : 'VietQR / SePay'),
    transfer_content: transferMemo,
    is_direct_transfer: false,
    transaction_id: id !== undefined && id !== null ? String(id) : ('TXN_' + Date.now()),
    transaction_date: transactionDate || nowIso,
    created_at: nowIso
  };

  store.data.orders.unshift(newOrder);

  // Update product inventory stock
  cart.items.forEach((item) => {
    const product = store.data.products.find((p) => p._id === item.product_id);
    if (product) {
      product.stock = Math.max(0, (product.stock || 0) - item.quantity);
    }
  });

  // Mark cart as Completed and release heavy base64 QR payload
  cart.status = 'Completed';
  cart.vietQR = null;
  cart.updated_at = nowIso;

  // Close open gate visit and mark ONLY this specific customer as left the store
  const openVisit = (store.data.gateVisits || []).find(
    (v) => v.customerId === cart.user_id && !v.exitAt
  );
  if (openVisit) {
    openVisit.exitAt = nowIso;
    openVisit.exitSource = 'PAYMENT_EXIT';
  }

  const customer = store.data.users.find((u) => u._id === cart.user_id);
  if (customer) {
    customer.is_in_store = false;
    syncCustomerExitToCamera(customer).catch(() => {});
  }

  // If this customer was the activeShopperId in activeGate, clear or reassign to another in-store customer
  if (store.data.activeGate.activeShopperId === cart.user_id) {
    const otherInStore = store.data.users.find((u) => u.is_in_store && u._id !== cart.user_id && u.role !== 'admin');
    store.data.activeGate.activeShopperId = otherInStore ? otherInStore._id : null;
  }

  store.data.activeGate.exitGateOpen = true;
  store.saveData();

  // Send turnstile open command via MQTT
  if (mqttPublishFn) {
    mqttPublishFn('store/gate/exit', { command: 'OPEN', order_code: newOrder.order_code, duration_ms: 5000 });
  }

  // Emit real-time events to Checkout Kiosk and Dashboards
  emitRealtime('payment_success', {
    order: newOrder,
    cart_id: cart._id,
    user_id: cart.user_id,
    message: `Thanh toán thành công cho đơn #${newOrder.order_code} của ${newOrder.customer_name}! Cổng ra đang mở.`
  });
  emitRealtime('cart_updated', cart);
  emitRealtime('gate_exit_event', { status: 'OPEN', order_code: newOrder.order_code, user_id: cart.user_id });
  emitRealtime('users_status_updated');

  // Auto-close gate after 5 seconds
  setTimeout(() => {
    store.data.activeGate.exitGateOpen = false;
    store.saveData();
    emitRealtime('gate_exit_event', { status: 'CLOSED' });
  }, 5000);

  return { success: true, order: newOrder };
}
