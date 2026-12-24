import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate test storage completely from server/data/store.json
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taptakego-it-'));
const tmpStoreFile = path.join(tmpDir, 'store.test.json');
process.env.STORE_FILE = tmpStoreFile;
process.env.NO_AUTO_START = '1';
process.env.PORT = '0';

// Dynamic imports AFTER env vars are set so store.js loads isolated temp file
const { default: store } = await import('../src/db/store.js');
const { app, server } = await import('../src/index.js');
const {
  clearProcessedEvents,
  resetDeviceHealth,
  generateUniqueOrderCode
} = await import('../src/services/cartService.js');
const { resetCooldown } = await import('../src/services/gateService.js');
const { buildVietQrEmvPayload } = await import('../src/services/qrService.js');
const { hashPassword, isPasswordHashed, signAuthToken } = await import('../src/utils/security.js');

// CRC-16/CCITT-FALSE verifier for EMVCo VietQR payload audit
function crc16CcittFalse(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function verifyEmvQrPayload(payload, expectedAmount, expectedOrderCode) {
  assert.ok(payload.startsWith('000201010212'), 'EMVCo header/dynamic flag must be present');
  assert.ok(payload.includes(`54${String(String(expectedAmount).length).padStart(2, '0')}${expectedAmount}`), `EMVCo amount TLV must match ${expectedAmount}`);
  assert.ok(payload.includes(expectedOrderCode), `EMVCo memo must include ${expectedOrderCode}`);
  const crcIdx = payload.lastIndexOf('6304');
  assert.ok(crcIdx > 0, 'EMVCo payload must end with 6304 CRC tag');
  const body = payload.slice(0, crcIdx + 4);
  const embeddedCrc = payload.slice(crcIdx + 4);
  const computedCrc = crc16CcittFalse(body);
  assert.equal(embeddedCrc, computedCrc, `EMVCo CRC-16 mismatch: expected ${computedCrc}, got ${embeddedCrc}`);
}

let baseUrl = '';
let adminAuthToken = '';

async function api(method, route, body = null, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (options.token !== false && !headers.Authorization) {
    const tok = typeof options.token === 'string' ? options.token : adminAuthToken;
    if (tok) headers.Authorization = `Bearer ${tok}`;
  }
  const opts = {
    method,
    headers
  };
  if (body !== null) {
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${route}`, opts);
  const data = await res.json();
  return { status: res.status, data };
}

/**
 * Reset store to clean baseline matching current trained AI dataset (drinks_custom):
 *  - shelf_1 (KH1_1): Monster (384g, 15,000 VND, stock=5 -> 1920g)
 *  - shelf_2 (KH1_2): Monster_Zero (380g, 16,000 VND, stock=4 -> 1520g)
 *  - Customers: UID-A (4F BC 4B 41) & UID-B (AA BB CC DD)
 */
function seedDatasetBaseline() {
  clearProcessedEvents();
  resetDeviceHealth();
  resetCooldown();

  store.data = {
    users: [
      {
        _id: 'usr_admin',
        username: 'quanly1',
        phone_number: 'quanly1',
        password: hashPassword('quanly1'),
        rfid_card_id: 'RFID_ADMIN_01',
        name: 'Quản Lý Cửa Hàng 1',
        role: 'admin',
        is_in_store: false,
        created_at: new Date().toISOString()
      },
      {
        _id: 'usr_a',
        name: 'Khách Hàng A',
        phone_number: '0901000001',
        password: hashPassword('123'),
        rfid_card_id: '4F BC 4B 41',
        role: 'customer',
        is_in_store: false,
        created_at: new Date().toISOString()
      },
      {
        _id: 'usr_b',
        name: 'Khách Hàng B',
        phone_number: '0901000002',
        password: hashPassword('123'),
        rfid_card_id: 'AA BB CC DD',
        role: 'customer',
        is_in_store: false,
        created_at: new Date().toISOString()
      }
    ],
    products: [
      {
        _id: 'prod_monster',
        sku: 'BEV-MONSTER-355',
        barcode: '8935049501015',
        name: 'Monster',
        image: '/product-placeholder.svg',
        weight_per_unit: 384,
        price: 15000,
        stock: 20,
        category: 'Nước giải khát'
      },
      {
        _id: 'prod_monster_zero',
        sku: 'BEV-MONSTER-ZERO-355',
        barcode: '8935049501022',
        name: 'Monster_Zero',
        image: '/product-placeholder.svg',
        weight_per_unit: 380,
        price: 16000,
        stock: 20,
        category: 'Nước giải khát'
      }
    ],
    physicalShelves: [
      {
        id: 'SHELF_01',
        name: 'Kệ Hàng Số 1',
        description: 'Kệ 3 tầng x 3 ô',
        rows: 3,
        cols: 3,
        created_at: new Date().toISOString()
      }
    ],
    shelfSlots: [
      {
        _id: 'slot_1',
        shelf_id: 'SHELF_01',
        slot_number: 1,
        slot_id: 'KH1_1',
        product_id: 'prod_monster',
        current_total_weight: 1920, // 5 x 384g
        last_stable_weight: 1920,
        expected_unit_weight: 384,
        status: 'Active',
        sensor_offline: false,
        last_updated: new Date().toISOString()
      },
      {
        _id: 'slot_2',
        shelf_id: 'SHELF_01',
        slot_number: 2,
        slot_id: 'KH1_2',
        product_id: 'prod_monster_zero',
        current_total_weight: 1520, // 4 x 380g
        last_stable_weight: 1520,
        expected_unit_weight: 380,
        status: 'Active',
        sensor_offline: false,
        last_updated: new Date().toISOString()
      }
    ],
    virtualCarts: [],
    orders: [],
    complaints: [],
    gateEvents: [],
    gateVisits: [],
    invoiceSequence: 0,
    settings: {
      bank_id: 'ICB',
      bank_account: '0763644017',
      account_name: 'TAP TAKE GO STORE_THANG',
      sepay_token: 'tap_take_go_secret_demo',
      store_name: 'Tap Take Go - Cửa hàng Số 1',
      address: 'Đà Nẵng',
      demo_mode_enabled: false
    },
    activeGate: {
      entryGateOpen: false,
      exitGateOpen: false,
      activeShopperId: null,
      lastEntryTime: null
    }
  };
  adminAuthToken = signAuthToken(store.data.users[0]);
  store.saveData();
}

const results = [];

async function runCase(id, title, fn) {
  const t0 = Date.now();
  try {
    seedDatasetBaseline();
    const detail = await fn();
    const elapsedMs = Date.now() - t0;
    results.push({ id, title, status: 'PASS', elapsedMs, detail: detail || 'OK' });
    console.log(`✅ [${id}] PASS (${elapsedMs}ms) — ${title}${detail ? ` | ${detail}` : ''}`);
  } catch (err) {
    const elapsedMs = Date.now() - t0;
    results.push({ id, title, status: 'FAIL', elapsedMs, error: err.message });
    console.error(`❌ [${id}] FAIL (${elapsedMs}ms) — ${title}\n   ${err.stack || err.message}`);
  }
}

await new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
    resolve();
  });
});

console.log(`\n🚀 Running Tap Take Go Automated Integration Tests against ${baseUrl}`);
console.log(`   Dataset fixtures: Monster (384g, 15,000 VND) on KH1_1 | Monster_Zero (380g, 16,000 VND) on KH1_2\n`);

// IT-01 (Gateway): Authorized RFID entry creates exactly 1 empty SHOPPING cart
await runCase('IT-01', 'Gateway RFID Entry -> 1 active SHOPPING session & empty cart', async () => {
  const { status, data } = await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' });
  assert.equal(status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.mode, 'ENTRY');
  assert.equal(data.event.result, 'GRANTED');
  assert.equal(data.cart.status, 'Shopping');
  assert.equal(data.cart.items.length, 0);
  assert.equal(data.cart.total_amount, 0);
  assert.equal(data.cart.vietQR, null);
  assert.equal(store.data.virtualCarts.length, 1);
  assert.equal(store.data.activeGate.entryGateOpen, true);
  return `order_code=${data.cart.order_code}, sessions=1`;
});

// IT-02 (Gateway): Unauthorized UID & missing UID rejected before session creation
await runCase('IT-02', 'Reject unauthorized & missing RFID input with 0 sessions created', async () => {
  const unauth = await api('POST', '/api/gate/scan', { uid: 'DE AD BE EF', source: 'RFID' });
  assert.equal(unauth.status, 400);
  assert.equal(unauth.data.ok, false);
  assert.equal(unauth.data.unregistered, true);
  assert.equal(unauth.data.event.result, 'DENIED');

  const missing = await api('POST', '/api/gate/scan', { uid: '', source: 'RFID' });
  assert.equal(missing.status, 400);
  assert.equal(missing.data.ok, false);

  assert.equal(store.data.virtualCarts.length, 0);
  assert.equal(store.data.activeGate.entryGateOpen, false);
  return 'unauth=DENIED, empty=400, carts=0';
});

// IT-03 (Gateway): 5 rapid scans within 2.5s cooldown -> 1 accepted ENTRY, 0 duplicate carts
await runCase('IT-03', 'RFID debounce suppresses 5 rapid scans without duplicating cart', async () => {
  const responses = [];
  for (let i = 0; i < 5; i++) {
    responses.push(await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' }));
  }
  const accepted = responses.filter((r) => r.data.ok && !r.data.ignored);
  const ignored = responses.filter((r) => r.data.ok && r.data.ignored && r.data.reason === 'SCAN_COOLDOWN');
  assert.equal(accepted.length, 1, 'Exactly 1 scan must be accepted within cooldown');
  assert.equal(ignored.length, 4, 'Remaining 4 scans must be suppressed by cooldown');
  assert.equal(store.data.virtualCarts.length, 1, 'Must never duplicate active cart');
  return 'accepted=1, cooldown_ignored=4, carts=1';
});

// IT-08 (Gateway): Successive Monster PUT returns reduce qty -> remove line -> empty 0 VND
await runCase('IT-08', 'Successive PUT returns reduce qty, remove line & restore baseline', async () => {
  await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' });

  // Seed 2 Monster PICKs (1920 -> 1536 -> 1152)
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' });
  const p2 = await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_a' });
  assert.equal(p2.data.cart.items[0].quantity, 2);
  assert.equal(p2.data.cart.total_amount, 30000);

  // 1st PUT return (1152 -> 1536)
  const r1 = await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' });
  assert.equal(r1.data.cartUpdated, true);
  assert.equal(r1.data.cart.items.length, 1);
  assert.equal(r1.data.cart.items[0].quantity, 1);
  assert.equal(r1.data.cart.total_amount, 15000);
  assert.equal(r1.data.slot.estimated_quantity, 4);

  // 2nd PUT return (1536 -> 1920)
  const r2 = await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1920, stable: true, user_id: 'usr_a' });
  assert.equal(r2.data.cartUpdated, true);
  assert.equal(r2.data.cart.items.length, 0);
  assert.equal(r2.data.cart.total_amount, 0);
  assert.equal(r2.data.cart.vietQR, null);
  assert.equal(r2.data.slot.estimated_quantity, 5);
  return '30,000 -> 15,000 -> 0 VND; stock 3 -> 4 -> 5';
});

// IT-09 (FULL PASS): Exact HX711-to-gateway tolerance boundaries (±10% of 384g = ±38.4g)
await runCase('IT-09', 'Exact sensor tolerance boundaries (±10% of 384g = ±38.4g)', async () => {
  const cases = [
    { delta: -422, expectedAccepted: true },  // diff = 38.0g <= 38.4g -> ACCEPT
    { delta: -423, expectedAccepted: false }, // diff = 39.0g > 38.4g  -> REJECT
    { delta: -346, expectedAccepted: true },  // diff = 38.0g <= 38.4g -> ACCEPT
    { delta: -345, expectedAccepted: false }  // diff = 39.0g > 38.4g  -> REJECT
  ];

  for (const tc of cases) {
    seedDatasetBaseline();
    await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' });
    const targetWeight = 1920 + tc.delta;
    const res = await api('POST', '/api/shelves/sensor-reading', {
      slot_id: 'KH1_1',
      weight: targetWeight,
      stable: true,
      user_id: 'usr_a'
    });
    assert.equal(res.status, 200);
    if (tc.expectedAccepted) {
      assert.equal(res.data.cartUpdated, true, `Delta ${tc.delta}g should be accepted`);
      assert.equal(res.data.deltaUnits, 1, `Delta ${tc.delta}g must map to +1 item`);
      assert.equal(res.data.cart.total_amount, 15000);
    } else {
      assert.equal(res.data.cartUpdated, false, `Delta ${tc.delta}g should be rejected`);
      assert.equal(res.data.deltaUnits, 0, `Delta ${tc.delta}g must map to 0 items`);
      const cartRes = await api('GET', '/api/cart?user_id=usr_a');
      assert.equal(cartRes.data.data.items.length, 0, `Cart must stay empty on rejected delta ${tc.delta}g`);
    }
  }
  return '-422g/-346g ACCEPTED; -423g/-345g NOISE_IGNORED';
});

// IT-15 (FULL PASS): Retransmitted PICK/PUT event_id idempotency (3x PICK, 3x PUT, 1x new PICK)
await runCase('IT-15', 'Event idempotency: 3x PICK, 3x PUT, 1x new PICK applied exactly once', async () => {
  await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' });

  // 3x duplicate PICK event_id via delta endpoint (retransmission storm)
  const p1 = await api('POST', '/api/simulator/weight-change', {
    slot_id: 'KH1_1', weight_change: -384, user_id: 'usr_a', event_id: 'EVT_PICK_001'
  });
  const p2 = await api('POST', '/api/simulator/weight-change', {
    slot_id: 'KH1_1', weight_change: -384, user_id: 'usr_a', event_id: 'EVT_PICK_001'
  });
  const p3 = await api('POST', '/api/simulator/weight-change', {
    slot_id: 'KH1_1', weight_change: -384, user_id: 'usr_a', event_id: 'EVT_PICK_001'
  });
  assert.equal(p1.data.cartUpdated, true);
  assert.equal(p1.data.deduplicated, false);
  assert.equal(p2.data.deduplicated, true);
  assert.equal(p2.data.action, 'DUPLICATE_IGNORED');
  assert.equal(p3.data.deduplicated, true);
  assert.equal((await api('GET', '/api/cart?user_id=usr_a')).data.data.items[0].quantity, 1);

  // 3x duplicate PUT event_id
  const r1 = await api('POST', '/api/simulator/weight-change', {
    slot_id: 'KH1_1', weight_change: 384, user_id: 'usr_a', event_id: 'EVT_PUT_001'
  });
  const r2 = await api('POST', '/api/simulator/weight-change', {
    slot_id: 'KH1_1', weight_change: 384, user_id: 'usr_a', event_id: 'EVT_PUT_001'
  });
  const r3 = await api('POST', '/api/simulator/weight-change', {
    slot_id: 'KH1_1', weight_change: 384, user_id: 'usr_a', event_id: 'EVT_PUT_001'
  });
  assert.equal(r1.data.cartUpdated, true);
  assert.equal(r2.data.deduplicated, true);
  assert.equal(r3.data.deduplicated, true);
  assert.equal((await api('GET', '/api/cart?user_id=usr_a')).data.data.items.length, 0);

  // New PICK with new event_id via sensor-reading endpoint
  const pNew = await api('POST', '/api/shelves/sensor-reading', {
    slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a', event_id: 'EVT_PICK_002'
  });
  const pNewDup = await api('POST', '/api/shelves/sensor-reading', {
    slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_a', event_id: 'EVT_PICK_002'
  });
  assert.equal(pNew.data.cartUpdated, true);
  assert.equal(pNew.data.cart.items[0].quantity, 1);
  assert.equal(pNewDup.data.deduplicated, true);
  assert.equal((await api('GET', '/api/cart?user_id=usr_a')).data.data.items[0].quantity, 1);
  return '3x PICK -> +1; 3x PUT -> -1; new PICK -> +1';
});

// IT-17 (Gateway + VietQR): Case A (Monster x1 + Monster_Zero x2 = 47,000) & Case B (Monster x2 + Monster_Zero x1 = 46,000)
await runCase('IT-17', 'Cart -> Invoice -> VietQR QuickLink & EMVCo CRC-16 exact match', async () => {
  // Case A: Monster x1 (15,000) + Monster_Zero x2 (32,000) = 47,000 VND
  await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' });
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' });
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_2', weight: 760, stable: true, user_id: 'usr_a' });

  const coA = await api('POST', '/api/cart/checkout', { user_id: 'usr_a' });
  assert.equal(coA.status, 200);
  assert.equal(coA.data.cart.total_amount, 47000);
  assert.equal(coA.data.cart.status, 'Checkout_Pending');
  assert.ok(coA.data.qrData.vietQrUrl.includes('amount=47000'));
  assert.ok(coA.data.qrData.vietQrUrl.includes(`addInfo=${coA.data.cart.order_code}`));
  assert.ok(coA.data.qrData.qrString);
  verifyEmvQrPayload(coA.data.qrData.qrString, 47000, coA.data.cart.order_code);
  assert.equal(store.data.orders.length, 0, 'Generating QR must NOT mark order PAID');

  // Case B: Monster x2 (30,000) + Monster_Zero x1 (16,000) = 46,000 VND
  seedDatasetBaseline();
  await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' });
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_a' });
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_2', weight: 1140, stable: true, user_id: 'usr_a' });

  const coB = await api('POST', '/api/cart/checkout', { user_id: 'usr_a' });
  assert.equal(coB.status, 200);
  assert.equal(coB.data.cart.total_amount, 46000);
  verifyEmvQrPayload(coB.data.qrData.qrString, 46000, coB.data.cart.order_code);
  return `Case A=47,000 (${coA.data.cart.order_code}), Case B=46,000 (${coB.data.cart.order_code}) CRC-16 valid`;
});

// IT-18 (Gateway + VietQR): Return updates QR (47,000 -> 31,000) and full return clears payable QR
await runCase('IT-18', 'PUT return replaces stale QR and full return clears active payable QR', async () => {
  await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' });
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' });
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_2', weight: 760, stable: true, user_id: 'usr_a' });
  const initialCheckout = await api('POST', '/api/cart/checkout', { user_id: 'usr_a' });
  assert.equal(initialCheckout.data.cart.total_amount, 47000);

  // Return 1 Monster_Zero (760 -> 1140): 47,000 -> 31,000
  const ret1 = await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_2', weight: 1140, stable: true, user_id: 'usr_a' });
  assert.equal(ret1.data.cart.total_amount, 31000);
  assert.ok(ret1.data.cart.vietQR.vietQrUrl.includes('amount=31000'));
  verifyEmvQrPayload(ret1.data.cart.vietQR.qrString, 31000, ret1.data.cart.order_code);

  // Return remaining 1 Monster_Zero (1140 -> 1520) and 1 Monster (1536 -> 1920)
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_2', weight: 1520, stable: true, user_id: 'usr_a' });
  const retAll = await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1920, stable: true, user_id: 'usr_a' });
  assert.equal(retAll.data.cart.items.length, 0);
  assert.equal(retAll.data.cart.total_amount, 0);
  assert.equal(retAll.data.cart.vietQR, null, 'Empty cart must remove active payable QR');

  // Requesting checkout on empty cart must not generate 0 VND payable QR
  const emptyCheckout = await api('POST', '/api/cart/checkout', { user_id: 'usr_a' });
  assert.equal(emptyCheckout.status, 400);
  assert.equal(emptyCheckout.data.success, false);
  return '47,000 -> 31,000 QR replaced -> 0 VND vietQR=null';
});

// IT-19 (Gateway Health & Recovery): Loadcell + Camera disconnect alerts, cart preserved, clean recovery
await runCase('IT-19', 'Loadcell & Camera outage alert, cart preserved, no phantom bill, clean recovery', async () => {
  await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' });
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' });

  // Trial A: Loadcell disconnect
  const offScale = await api('POST', '/api/shelves/sensor-reading', {
    slot_id: 'KH1_1', offline: true, reason: 'HX711 disconnected'
  });
  assert.equal(offScale.data.offline, true);
  assert.equal(offScale.data.action, 'SENSOR_OFFLINE_HELD');
  const h1 = await api('GET', '/api/shelves/health');
  assert.equal(h1.data.healthy, false);
  assert.equal(h1.data.offlineCount, 1);

  // Stray delta while loadcell is offline must be held
  const blocked1 = await api('POST', '/api/simulator/weight-change', {
    slot_id: 'KH1_1', weight_change: -384, user_id: 'usr_a'
  });
  assert.equal(blocked1.data.action, 'SENSOR_OFFLINE_HELD');
  assert.equal((await api('GET', '/api/cart?user_id=usr_a')).data.data.total_amount, 15000);

  // Restore & resync loadcell -> 0 phantom billing, then 1 new valid PICK succeeds once
  const resync = await api('POST', '/api/shelves/sensor-reading', {
    slot_id: 'KH1_1', weight: 1536, stable: true, resync: true, user_id: 'usr_a'
  });
  assert.equal(resync.data.recovered, true);
  assert.equal(resync.data.cartUpdated, false);
  assert.equal((await api('GET', '/api/shelves/health')).data.healthy, true);

  const afterRec1 = await api('POST', '/api/shelves/sensor-reading', {
    slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_a'
  });
  assert.equal(afterRec1.data.cartUpdated, true);
  assert.equal(afterRec1.data.cart.items[0].quantity, 2);

  // Trial B: Camera disconnect
  await api('POST', '/api/shelves/sensor-status', {
    source: 'camera', status: 'OFFLINE', reason: 'Camera AI stream stopped'
  });
  assert.equal((await api('GET', '/api/shelves/health')).data.healthy, false);
  const blocked2 = await api('POST', '/api/shelves/sensor-reading', {
    slot_id: 'KH1_1', weight: 768, stable: true, user_id: 'usr_a'
  });
  assert.equal(blocked2.data.action, 'CAMERA_OFFLINE_HELD');
  assert.equal((await api('GET', '/api/cart?user_id=usr_a')).data.data.items[0].quantity, 2);

  // Restore camera -> new valid PICK succeeds
  await api('POST', '/api/shelves/sensor-status', { source: 'camera', status: 'ONLINE' });
  assert.equal((await api('GET', '/api/shelves/health')).data.healthy, true);
  const afterRec2 = await api('POST', '/api/shelves/sensor-reading', {
    slot_id: 'KH1_1', weight: 768, stable: true, user_id: 'usr_a'
  });
  assert.equal(afterRec2.data.cartUpdated, true);
  assert.equal(afterRec2.data.cart.items[0].quantity, 3);
  return 'Loadcell & Camera outage held -> clean resync -> next PICK ok';
});

// IT-20 (Gateway Isolation + 100 Unique Consecutive Invoice IDs):
await runCase('IT-20', 'Visit A->B isolation & 100 consecutive unique invoice IDs (0 collisions)', async () => {
  // Admit A, pick 1 Monster, checkout
  const entryA = await api('POST', '/api/gate/scan', { uid: '4F BC 4B 41', source: 'RFID' });
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' });
  const invA = await api('POST', '/api/cart/checkout', { user_id: 'usr_a' });
  assert.equal(invA.data.cart.total_amount, 15000);

  // Close visit A via explicit test reset/close
  await api('POST', '/api/cart/clear', { user_id: 'usr_a' });
  store.data.users.find((u) => u._id === 'usr_a').is_in_store = false;
  store.data.activeGate.activeShopperId = null;

  // Admit B -> must start with completely empty cart & zero leaked data from A
  const entryB = await api('POST', '/api/gate/scan', { uid: 'AA BB CC DD', source: 'RFID' });
  assert.equal(entryB.data.cart.user_id, 'usr_b');
  assert.equal(entryB.data.cart.items.length, 0);
  assert.equal(entryB.data.cart.total_amount, 0);
  assert.notEqual(entryB.data.cart.order_code, invA.data.cart.order_code);

  // B picks 1 Monster & generates invoice
  await api('POST', '/api/shelves/sensor-reading', { slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_b' });
  const invB = await api('POST', '/api/cart/checkout', { user_id: 'usr_b' });
  assert.equal(invB.data.cart.total_amount, 15000);
  assert.notEqual(invB.data.cart.order_code, invA.data.cart.order_code);

  // Generate 100 consecutive independent HTTP invoice/checkout requests and verify 100% uniqueness
  const codes = new Set();
  for (let i = 0; i < 100; i++) {
    const uid = `10 00 00 ${String(i).padStart(2, '0')}`;
    const uId = `usr_seq_${i}`;
    store.data.users.push({
      _id: uId,
      name: `Shopper #${i + 1}`,
      phone_number: `0999000${String(i).padStart(3, '0')}`,
      password: '123',
      rfid_card_id: uid,
      role: 'customer',
      is_in_store: false,
      created_at: new Date().toISOString()
    });
    const entry = await api('POST', '/api/gate/scan', { uid, source: 'DEMO' });
    assert.equal(entry.status, 200);
    const code = entry.data.cart.order_code;
    assert.match(code, /^TTG\d{12}$/, `Invoice code ${code} must match TTG+YYYYMMDD+4digits`);
    codes.add(code);
    await api('POST', '/api/cart/clear', { user_id: uId });
    store.data.users.find((u) => u._id === uId).is_in_store = false;
  }
  assert.equal(codes.size, 100, 'All 100 consecutive HTTP invoice requests must yield strictly unique IDs');

  // Verify SePay payment webhook regex matches new 12-digit dated order_code format (TTG20261205xxxx)
  const payRes = await api('POST', '/api/simulator/simulate-payment', {
    order_code: invB.data.cart.order_code,
    user_id: 'usr_b'
  });
  assert.equal(payRes.status, 200);
  assert.equal(payRes.data.success, true);
  assert.equal(payRes.data.order.order_code, invB.data.cart.order_code);
  assert.equal(payRes.data.order.payment_status, 'Completed');

  return `A(${invA.data.cart.order_code}) != B(${invB.data.cart.order_code}); 100/100 unique HTTP IDs; SePay webhook matched`;
});

await runCase('IT-21', 'Two-step RFID registration check-uid & card-to-account linking', async () => {
  seedDatasetBaseline();

  // 1) Already-assigned card returns available: false
  const usedCheck = await api('POST', '/api/gate/check-uid', { uid: '4fbc4b41' });
  assert.equal(usedCheck.status, 200);
  assert.equal(usedCheck.data.uid, '4F BC 4B 41');
  assert.equal(usedCheck.data.available, false);
  assert.equal(usedCheck.data.assignedTo, 'Khách Hàng A');

  // 2) New unregistered card returns available: true
  const freeCheck = await api('POST', '/api/gate/check-uid', { uid: 'DE AD BE EF' });
  assert.equal(freeCheck.status, 200);
  assert.equal(freeCheck.data.uid, 'DE AD BE EF');
  assert.equal(freeCheck.data.available, true);

  // 3) Register new account linked to DE AD BE EF
  const regRes = await api('POST', '/api/auth/register', {
    name: 'Khách Mới RFID',
    phone_number: '0988776655',
    password: '123',
    rfid_card_id: 'deadbeef'
  });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.data.success, true);
  assert.equal(regRes.data.user.rfid_card_id, 'DE AD BE EF');

  // 4) Duplicate registration with same RFID rejects with 409
  const dupRes = await api('POST', '/api/auth/register', {
    name: 'Khách Trùng Thẻ',
    phone_number: '0988776699',
    password: '123',
    rfid_card_id: 'DE AD BE EF'
  });
  assert.equal(dupRes.status, 409);

  // 5) Newly linked card works immediately at entry gate
  const gateEntry = await api('POST', '/api/gate/scan', { uid: 'DE AD BE EF', source: 'RFID' });
  assert.equal(gateEntry.status, 200);
  assert.equal(gateEntry.data.ok, true);
  assert.equal(gateEntry.data.mode, 'ENTRY');
  assert.equal(gateEntry.data.user.name, 'Khách Mới RFID');

  return 'check-uid verified; DE AD BE EF linked & immediately accepted at gate';
});

await runCase('IT-22', 'Static QR when no order & clear payment/gate history tables', async () => {
  seedDatasetBaseline();

  // 1) Static QR omits bill amount and carries EMVCo static flag 000201010211
  const qrRes = await api('GET', '/api/settings/static-qr');
  assert.equal(qrRes.status, 200);
  assert.equal(qrRes.data.success, true);
  assert.equal(qrRes.data.data.amount, 0);
  assert.ok(qrRes.data.data.qrString.startsWith('000201010211'), 'Static QR must use 01=11 static indicator');
  assert.ok(!qrRes.data.data.vietQrUrl.includes('amount='), 'Static VietQR URL must not embed bill amount');
  assert.ok(qrRes.data.data.base64QR.startsWith('data:image/png;base64,'));

  // 2) Clear customer-specific orders vs all orders, and clear gate events
  store.data.orders.push(
    { _id: 'ord_1', user_id: 'usr_a', order_code: 'TTG202612189991', total_amount: 15000, items: [], payment_status: 'Completed', created_at: new Date().toISOString() },
    { _id: 'ord_2', user_id: 'usr_b', order_code: 'TTG202612189992', total_amount: 16000, items: [], payment_status: 'Completed', created_at: new Date().toISOString() }
  );
  store.data.gateEvents.push({ id: 'EV_TEST', uid: '4F BC 4B 41', mode: 'ENTRY', result: 'GRANTED', time: new Date().toISOString() });
  store.saveData();

  const delUserA = await api('DELETE', '/api/orders?user_id=usr_a');
  assert.equal(delUserA.status, 200);
  assert.equal(store.data.orders.length, 1);
  assert.equal(store.data.orders[0].user_id, 'usr_b');

  const delAllOrders = await api('DELETE', '/api/orders');
  assert.equal(delAllOrders.status, 200);
  assert.equal(store.data.orders.length, 0);

  const delEvents = await api('DELETE', '/api/gate/events');
  assert.equal(delEvents.status, 200);
  assert.equal(store.data.gateEvents.length, 0);

  return 'Static QR 01=11 verified; user-scoped & full order/event clears verified';
});

await runCase('IT-23', 'Security hardening: RBAC, scrypt hashing, secret masking, strict SePay webhook, demo guard, atomic .bak', async () => {
  // 1) Password hashing & zero plaintext exposure on login / monitoring
  const loginAdmin = await api('POST', '/api/auth/login', { phone_number: 'quanly1', password: 'quanly1' }, { token: false });
  assert.equal(loginAdmin.status, 200);
  assert.ok(loginAdmin.data.token, 'Admin login must return JWT/HMAC token');
  assert.equal(loginAdmin.data.user.password, undefined, 'Password must never be exposed');
  assert.ok(isPasswordHashed(store.data.users[0].password), 'Stored password must be scrypt hashed');

  const adminMonitoring = await api('GET', '/api/auth/customers-monitoring', null, { token: loginAdmin.data.token });
  assert.equal(adminMonitoring.status, 200);
  assert.equal(adminMonitoring.data.all_accounts[0].password, undefined);
  assert.equal(adminMonitoring.data.all_accounts[0].has_password, true);

  const loginCustA = await api('POST', '/api/auth/login', { phone_number: '0901000001', password: '123' }, { token: false });
  assert.equal(loginCustA.status, 200);
  assert.ok(loginCustA.data.token, 'Customer login must return token');
  const custAToken = loginCustA.data.token;

  // 2) Unauthenticated / wrong-role RBAC enforcement
  const unauthMonitoring = await api('GET', '/api/auth/customers-monitoring', null, { token: false });
  assert.equal(unauthMonitoring.status, 401);

  const custMonitoring = await api('GET', '/api/auth/customers-monitoring', null, { token: custAToken });
  assert.equal(custMonitoring.status, 403);

  const custOtherProfile = await api('GET', '/api/auth/profile/usr_b', null, { token: custAToken });
  assert.equal(custOtherProfile.status, 403);

  const custOwnProfile = await api('GET', '/api/auth/profile/usr_a', null, { token: custAToken });
  assert.equal(custOwnProfile.status, 200);

  // 3) Settings sepay_token masked publicly, visible to admin
  const publicSettings = await api('GET', '/api/settings', null, { token: false });
  assert.equal(publicSettings.status, 200);
  assert.equal(publicSettings.data.data.sepay_token, undefined, 'Public settings must not expose sepay_token');

  const adminSettings = await api('GET', '/api/settings', null, { token: loginAdmin.data.token });
  assert.equal(adminSettings.status, 200);
  assert.equal(adminSettings.data.data.sepay_token, 'tap_take_go_secret_demo');

  // 4) Strict SePay Webhook auth check when real secret token configured
  store.data.settings.sepay_token = 'live_sepay_prod_secret_999';
  store.saveData();

  const noHeaderHook = await api('POST', '/api/webhook/payment', { transferAmount: 15000, content: 'TTG_NONE' }, { token: false });
  assert.equal(noHeaderHook.status, 401);

  const badHeaderHook = await api('POST', '/api/webhook/payment', { transferAmount: 15000, content: 'TTG_NONE' }, { token: false, headers: { Authorization: 'Apikey wrong_key' } });
  assert.equal(badHeaderHook.status, 401);

  const okHeaderHook = await api('POST', '/api/webhook/payment', { transferAmount: 15000, content: 'TTG_NONE' }, { token: false, headers: { Authorization: 'Apikey live_sepay_prod_secret_999' } });
  assert.equal(okHeaderHook.status, 200);

  // 5) Demo simulator blocked for customer/unauth when demo_mode_enabled=false and NO_AUTO_START!='1'
  const prevNoAutoStart = process.env.NO_AUTO_START;
  try {
    process.env.NO_AUTO_START = '0';
    const simDenied = await api('POST', '/api/simulator/simulate-payment', { user_id: 'usr_a' }, { token: custAToken });
    assert.equal(simDenied.status, 403);

    const simAdminAllowed = await api('POST', '/api/simulator/simulate-payment', { user_id: 'usr_a' }, { token: loginAdmin.data.token });
    assert.notEqual(simAdminAllowed.status, 403);
  } finally {
    process.env.NO_AUTO_START = prevNoAutoStart;
  }

  // 6) Atomic backup file (.bak) verified on disk
  store.saveData();
  assert.ok(fs.existsSync(`${tmpStoreFile}.bak`), 'Atomic store save must maintain .bak recovery file');

  return 'RBAC 401/403, scrypt, masked secret, strict webhook 401, demo guard & .bak verified';
});

await runCase('IT-24', 'Round-2 hardening: CSV export auth, Funnel/Device-Key guard, SSRF block, Kiosk PII mask, rate limit & QR compaction', async () => {
  // 1) Authenticated CSV export & admin-only reset-cooldown
  const csvUnauth = await fetch(`${baseUrl}/api/gate/export.csv`);
  assert.equal(csvUnauth.status, 401);

  const csvAdmin = await fetch(`${baseUrl}/api/gate/export.csv`, {
    headers: { Authorization: `Bearer ${adminAuthToken}` }
  });
  assert.equal(csvAdmin.status, 200);
  assert.ok((csvAdmin.headers.get('content-type') || '').includes('text/csv'));

  const resetCooldownUnauth = await api('POST', '/api/gate/reset-cooldown', {}, { token: false });
  assert.equal(resetCooldownUnauth.status, 401);

  const resetCooldownAdmin = await api('POST', '/api/gate/reset-cooldown', {});
  assert.equal(resetCooldownAdmin.status, 200);

  // 2) Hardware endpoints block public Tailscale Funnel without X-Device-Key, allow with valid key
  const funnelScanBlocked = await api(
    'POST',
    '/api/gate/scan',
    { uid: '4F BC 4B 41', source: 'RFID' },
    { token: false, headers: { 'Tailscale-Funnel-Request': '?1' } }
  );
  assert.equal(funnelScanBlocked.status, 401);

  const funnelScaleBlocked = await api(
    'POST',
    '/api/shelves/sensor-reading',
    { slot_id: 'KH1_1', weight: 1920, stable: true },
    { token: false, headers: { 'Tailscale-Funnel-Request': '?1' } }
  );
  assert.equal(funnelScaleBlocked.status, 401);

  store.data.settings.device_api_key = 'hw_key_test_2026';
  store.saveData();

  const funnelScanWithKey = await api(
    'POST',
    '/api/gate/scan',
    { uid: '4F BC 4B 41', source: 'RFID' },
    { token: false, headers: { 'Tailscale-Funnel-Request': '?1', 'X-Device-Key': 'hw_key_test_2026' } }
  );
  assert.equal(funnelScanWithKey.status, 200);

  // 3) AI remote-host blocks SSRF external host & requires device/admin auth; video_feed requires admin
  const aiSsrfBlocked = await api('POST', '/api/ai/remote-host', { host: '8.8.8.8', port: 5001 });
  assert.equal(aiSsrfBlocked.status, 400);

  const aiFunnelBlocked = await api(
    'POST',
    '/api/ai/remote-host',
    { host: '100.120.228.50', port: 5001 },
    { token: false, headers: { 'Tailscale-Funnel-Request': '?1' } }
  );
  assert.equal(aiFunnelBlocked.status, 401);

  const videoUnauth = await fetch(`${baseUrl}/api/ai/video_feed`);
  assert.equal(videoUnauth.status, 401);

  // 4) Public Kiosk active-carts masks customer phone_number & rfid_card_id
  const publicCarts = await api('GET', '/api/cart/active-carts', null, { token: false });
  assert.equal(publicCarts.status, 200);
  assert.equal(publicCarts.data.data.length, 1);
  assert.equal(publicCarts.data.data[0].phone_number, undefined, 'Kiosk public carts must not expose phone_number');
  assert.equal(publicCarts.data.data[0].rfid_card_id, undefined, 'Kiosk public carts must not expose rfid_card_id');
  assert.equal(publicCarts.data.data[0].customer_name, 'Khách Hàng A');

  // 5) Login rate limiter returns 429 when burst limit exceeded
  const rlHeaders = { 'x-test-rate-limit': '1', 'x-test-rate-max': '2', 'x-forwarded-for': '203.0.113.99' };
  const r1 = await api('POST', '/api/auth/login', { phone_number: 'quanly1', password: 'wrong' }, { token: false, headers: rlHeaders });
  const r2 = await api('POST', '/api/auth/login', { phone_number: 'quanly1', password: 'wrong' }, { token: false, headers: rlHeaders });
  const r3 = await api('POST', '/api/auth/login', { phone_number: 'quanly1', password: 'wrong' }, { token: false, headers: rlHeaders });
  assert.equal(r1.status, 401);
  assert.equal(r2.status, 401);
  assert.equal(r3.status, 429, '3rd attempt with max=2 must return 429 Too Many Requests');

  // 6) store.json compaction strips heavy base64QR from Completed carts & bounds closed cart history
  for (let i = 0; i < 110; i++) {
    store.data.virtualCarts.push({
      _id: `cart_closed_${i}`,
      order_code: `TTG20261225${String(1000 + i)}`,
      user_id: 'usr_a',
      status: 'Completed',
      items: [],
      total_amount: 15000,
      vietQR: { base64QR: 'data:image/png;base64,' + 'A'.repeat(2048), vietQrUrl: 'https://img.vietqr.io/test' }
    });
  }
  store.saveData();
  const closedAfter = store.data.virtualCarts.filter((c) => c.status === 'Completed' || c.status === 'Cancelled');
  assert.equal(closedAfter.length, 100, 'Closed virtualCarts must be capped to 100');
  assert.equal(closedAfter.some((c) => Boolean(c.vietQR?.base64QR)), false, 'Closed carts must not retain base64QR');

  return 'CSV auth, Funnel/Device-Key, SSRF block, video auth, Kiosk PII mask, 429 rate-limit & store compaction verified';
});

// Summary & clean shutdown
await new Promise((resolve) => server.close(resolve));
fs.rmSync(tmpDir, { recursive: true, force: true });

const passed = results.filter((r) => r.status === 'PASS').length;
const failed = results.filter((r) => r.status === 'FAIL').length;

console.log('\n=============================================================');
console.log(`INTEGRATION TEST SUMMARY: ${passed}/${results.length} PASSED (${failed} FAILED)`);
console.log('=============================================================\n');

if (failed > 0) {
  process.exit(1);
}
process.exit(0);
