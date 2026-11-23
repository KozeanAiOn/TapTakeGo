import crypto from 'crypto';
import store from '../db/store.js';
import { handleCustomerEntry, handleCustomerAtGate, getUserActiveCart, emitRealtime } from './cartService.js';

const SCAN_COOLDOWN_MS = 2500; // 2.5s anti-bounce for physical RFID scanner

// Initial test cards from TAP GATE RFID
const INITIAL_CARDS = [
  { id: 'C001', name: 'Khách hàng 001', uid: '4F BC 4B 41', phone_number: '0901000001', note: 'Thẻ kiểm thử 01' },
  { id: 'C002', name: 'Khách hàng 002', uid: 'A8 7C 78 41', phone_number: '0901000002', note: 'Thẻ kiểm thử 02' },
  { id: 'C003', name: 'Khách hàng 003', uid: '48 75 4B 41', phone_number: '0901000003', note: 'Thẻ kiểm thử 03' },
  { id: 'C004', name: 'Khách hàng 004', uid: '4E 88 78 41', phone_number: '0901000004', note: 'Thẻ kiểm thử 04' },
  { id: 'C005', name: 'Khách hàng 005', uid: '9A 8A 77 41', phone_number: '0901000005', note: 'Thẻ kiểm thử 05' }
];

// Ensure store has gateEvents and gateVisits
if (!store.data.gateEvents) {
  store.data.gateEvents = [];
}
if (!store.data.gateVisits) {
  store.data.gateVisits = [];
}

// Seed initial cards into store.data.users if missing
for (const card of INITIAL_CARDS) {
  const normUid = normalizeUID(card.uid);
  const exists = store.data.users.find(
    (u) => normalizeUID(u.rfid_card_id) === normUid || u.phone_number === card.phone_number
  );
  if (!exists) {
    store.data.users.push({
      _id: 'usr_' + card.id.toLowerCase(),
      name: card.name,
      phone_number: card.phone_number,
      password: '123',
      rfid_card_id: card.uid,
      role: 'customer',
      is_in_store: false,
      note: card.note,
      created_at: new Date().toISOString()
    });
  }
}
store.saveData();

// Normalize UID (handles "4F BC 4B 41", "4f:bc:4b:41", "4FBC4B41", etc.)
export function normalizeUID(value) {
  if (typeof value !== 'string') return '';
  const clean = value.toUpperCase().replace(/[\s:\-_]/g, '');
  if (/^[0-9A-F]{8,20}$/.test(clean) && clean.length % 2 === 0) {
    return clean.match(/../g).join(' ');
  }
  return value.trim().toUpperCase();
}

function makeId(prefix) {
  return prefix + '-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

// Track cooldown per UID
const lastScanTimestamps = new Map();

export function getCooldown(uid, now = Date.now()) {
  const canonical = normalizeUID(uid);
  const last = lastScanTimestamps.get(canonical) || 0;
  const remainingMs = Math.max(0, SCAN_COOLDOWN_MS - (now - last));
  return {
    uid: canonical,
    durationMs: SCAN_COOLDOWN_MS,
    remainingMs,
    nextScanAt: remainingMs ? new Date(last + SCAN_COOLDOWN_MS).toISOString() : null,
    ready: remainingMs === 0
  };
}

export function resetCooldown(uid = null) {
  if (uid) {
    lastScanTimestamps.delete(normalizeUID(uid));
  } else {
    lastScanTimestamps.clear();
  }
}

export function logGateEvent(fields) {
  const entry = {
    id: makeId('EV'),
    time: new Date().toISOString(),
    ...fields
  };
  store.data.gateEvents.push(entry);
  if (store.data.gateEvents.length > 5000) {
    store.data.gateEvents.splice(0, store.data.gateEvents.length - 5000);
  }
  store.saveDataDebounced(300);
  return entry;
}

/**
 * Core RFID Card Scan Processing
 * - Automatic ENTRY / EXIT detection
 * - If outside -> ENTRY (unlock entrance gate, initialize cart)
 * - If inside -> EXIT (if cart has items -> initiate checkout; if empty -> unlock exit gate)
 */
export async function processScan({ uid, source = 'RFID' } = {}) {
  const canonical = normalizeUID(uid);
  if (!canonical) {
    return { ok: false, error: 'UID không hợp lệ. Cần mã HEX hoặc mã thẻ RFID.' };
  }

  const now = Date.now();
  const isManualOrDemo = source === 'DEMO' || source === 'ADMIN_MANUAL';
  const cd = getCooldown(canonical, now);
  if (!cd.ready && !isManualOrDemo) {
    const seconds = Math.ceil(cd.remainingMs / 1000);
    const msg = `Thẻ ${canonical} cần chờ ${seconds}s chống dội phím (cooldown).`;
    return {
      ok: true,
      ignored: true,
      reason: 'SCAN_COOLDOWN',
      remainingSeconds: seconds,
      message: msg,
      cooldown: cd
    };
  }

  // Find customer in user database by normalized RFID
  let user = store.data.users.find(
    (u) => normalizeUID(u.rfid_card_id) === canonical || u._id === canonical || u.phone_number === canonical
  );

  const src = source === 'DEMO' ? 'DEMO' : 'RFID';

  if (!user) {
    // Auto-register new visitor with this RFID card
    user = {
      _id: 'usr_' + Date.now().toString(36),
      name: `Khách Thẻ #${canonical.replace(/\s+/g, '').slice(-4)}`,
      phone_number: '09' + Math.floor(10000000 + Math.random() * 90000000),
      password: '123',
      rfid_card_id: canonical,
      role: 'customer',
      is_in_store: false,
      created_at: new Date().toISOString()
    };
    store.data.users.push(user);
    store.saveData();
  }

  // Record scan timestamp for cooldown
  lastScanTimestamps.set(canonical, now);

  const isCurrentlyInStore = Boolean(user.is_in_store);
  const activeCart = getUserActiveCart(user._id);

  if (!isCurrentlyInStore) {
    // ====== MODE: ENTRY ======
    const entryResult = await handleCustomerEntry(user.rfid_card_id || canonical);

    const visit = {
      id: makeId('VS'),
      customerId: user._id,
      customerName: user.name,
      uid: canonical,
      entryAt: new Date().toISOString(),
      exitAt: null,
      entrySource: src,
      exitSource: null
    };
    store.data.gateVisits.push(visit);

    const event = logGateEvent({
      uid: canonical,
      mode: 'ENTRY',
      source: src,
      customerId: user._id,
      customerName: user.name,
      result: 'GRANTED',
      reason: 'ENTRY_RECORDED',
      visitId: visit.id
    });

    emitRealtime('gate_scan_event', {
      type: 'ENTRY',
      user,
      event,
      visit,
      message: `Quét thẻ thành công: ${user.name} vào cửa hàng! Cổng vào đang mở.`
    });

    return {
      ok: true,
      mode: 'ENTRY',
      event,
      visit,
      user,
      cart: entryResult.cart,
      notice: `Chào mừng ${user.name} VÀO cửa hàng! Cổng đang mở.`,
      cooldown: getCooldown(canonical)
    };
  } else {
    // ====== MODE: EXIT ======
    // Find open visit record
    let openVisit = store.data.gateVisits.find((v) => v.customerId === user._id && !v.exitAt);
    if (!openVisit) {
      openVisit = {
        id: makeId('VS'),
        customerId: user._id,
        customerName: user.name,
        uid: canonical,
        entryAt: new Date(Date.now() - 60000).toISOString(),
        exitAt: null,
        entrySource: src,
        exitSource: null
      };
      store.data.gateVisits.push(openVisit);
    }

    // Check if customer has items in cart that need payment
    const cartHasPayableItems = activeCart && activeCart.items && activeCart.items.length > 0 && activeCart.total_amount > 0;

    if (cartHasPayableItems && activeCart.status !== 'Completed') {
      // Direct customer to exit checkout kiosk
      const checkoutResult = await handleCustomerAtGate(user._id);

      const event = logGateEvent({
        uid: canonical,
        mode: 'EXIT',
        source: src,
        customerId: user._id,
        customerName: user.name,
        result: 'GRANTED',
        reason: 'CHECKOUT_TRIGGERED',
        visitId: openVisit.id
      });

      emitRealtime('gate_scan_event', {
        type: 'EXIT_CHECKOUT',
        user,
        cart: activeCart,
        event,
        message: `${user.name} đang ở Cổng Ra. Vui lòng thanh toán đơn hàng #${activeCart.order_code} tại Kiosk.`
      });

      return {
        ok: true,
        mode: 'EXIT_CHECKOUT',
        event,
        visit: openVisit,
        user,
        cart: activeCart,
        qrData: checkoutResult.qrData,
        notice: `Khách hàng ${user.name} đang thanh toán đơn hàng #${activeCart.order_code} tại Kiosk.`,
        cooldown: getCooldown(canonical)
      };
    } else {
      // Empty cart or already paid: Direct exit allowed!
      user.is_in_store = false;
      if (activeCart) {
        activeCart.status = 'Completed';
        activeCart.updated_at = new Date().toISOString();
      }

      openVisit.exitAt = new Date().toISOString();
      openVisit.exitSource = src;

      // Unlock exit gate
      store.data.activeGate.exitGateOpen = true;
      if (store.data.activeGate.activeShopperId === user._id) {
        const otherInStore = store.data.users.find((u) => u.is_in_store && u._id !== user._id && u.role !== 'admin');
        store.data.activeGate.activeShopperId = otherInStore ? otherInStore._id : null;
      }
      store.saveData();

      const event = logGateEvent({
        uid: canonical,
        mode: 'EXIT',
        source: src,
        customerId: user._id,
        customerName: user.name,
        result: 'GRANTED',
        reason: 'EXIT_RECORDED',
        visitId: openVisit.id
      });

      emitRealtime('gate_scan_event', {
        type: 'EXIT',
        user,
        event,
        visit: openVisit,
        message: `Quét thẻ thành công: Cảm ơn quý khách ${user.name}! Cổng ra đang mở.`
      });
      emitRealtime('gate_exit_event', { status: 'OPEN', user_id: user._id });
      emitRealtime('users_status_updated');

      setTimeout(() => {
        store.data.activeGate.exitGateOpen = false;
        store.saveData();
        emitRealtime('gate_exit_event', { status: 'CLOSED' });
      }, 5000);

      return {
        ok: true,
        mode: 'EXIT',
        event,
        visit: openVisit,
        user,
        notice: `Cảm ơn quý khách ${user.name} đã mua sắm! Cổng ra đang mở.`,
        cooldown: getCooldown(canonical)
      };
    }
  }
}

/**
 * Get overall gate state for monitoring dashboard
 */
export function getGateState() {
  const customers = store.data.users
    .filter((u) => u.role !== 'admin')
    .map((u) => ({
      id: u._id,
      name: u.name,
      uid: normalizeUID(u.rfid_card_id),
      phone_number: u.phone_number,
      is_in_store: Boolean(u.is_in_store),
      note: u.note || '',
      created_at: u.created_at
    }));

  const visits = (store.data.gateVisits || []).slice(-200).reverse();
  const events = (store.data.gateEvents || []).slice(-200).reverse();

  const activeCooldowns = {};
  const now = Date.now();
  for (const [uid, timestamp] of lastScanTimestamps.entries()) {
    const remain = Math.max(0, SCAN_COOLDOWN_MS - (now - timestamp));
    if (remain > 0) {
      activeCooldowns[uid] = {
        uid,
        durationMs: SCAN_COOLDOWN_MS,
        remainingMs: remain,
        nextScanAt: new Date(timestamp + SCAN_COOLDOWN_MS).toISOString(),
        ready: false
      };
    }
  }

  const inStoreCount = customers.filter((c) => c.is_in_store).length;

  return {
    ok: true,
    customers,
    visits,
    events,
    cooldowns: activeCooldowns,
    counts: {
      totalCustomers: customers.length,
      inside: inStoreCount,
      todayScans: events.filter((e) => {
        const d = new Date(e.time);
        const today = new Date();
        return d.toDateString() === today.toDateString();
      }).length
    },
    serverTime: new Date().toISOString()
  };
}
