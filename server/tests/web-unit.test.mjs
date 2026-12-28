import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// Isolate storage completely from server/data/store.json
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taptakego-web-ut-'));
const tmpStoreFile = path.join(tmpDir, 'store.web-unit.json');
process.env.STORE_FILE = tmpStoreFile;
process.env.NO_AUTO_START = '1';
process.env.PORT = '0';

const { default: store } = await import('../src/db/store.js');
const { server } = await import('../src/index.js');
const {
  clearProcessedEvents,
  resetDeviceHealth,
  generateUniqueOrderCode
} = await import('../src/services/cartService.js');
const { resetCooldown, normalizeUID } = await import('../src/services/gateService.js');
const { computeCrc16Ccitt } = await import('../src/services/qrService.js');
const { isPasswordHashed, verifyAuthToken, hashPassword } = await import('../src/utils/security.js');

// Load real socket.io-client from client/node_modules for live WebSocket sync tests
const requireFromClient = createRequire(new URL('../../client/package.json', import.meta.url));
const { io: ioClient } = requireFromClient('socket.io-client');

const createdUploadFiles = [];
let baseUrl = '';

function verifyEmvQrPayload(payload, expectedAmount, expectedOrderCode, expectedBankBin = '970415', expectedAcc = '0763644017') {
  assert.ok(payload.startsWith('000201010212'), 'EMVCo dynamic QR header required');
  assert.ok(payload.includes(expectedBankBin), `EMVCo BIN ${expectedBankBin} missing`);
  assert.ok(payload.includes(expectedAcc), `EMVCo account ${expectedAcc} missing`);
  const amtTag = `54${String(String(expectedAmount).length).padStart(2, '0')}${expectedAmount}`;
  assert.ok(payload.includes(amtTag), `EMVCo amount TLV ${amtTag} missing`);
  assert.ok(payload.includes(expectedOrderCode), `EMVCo memo ${expectedOrderCode} missing`);
  const crcIdx = payload.lastIndexOf('6304');
  assert.ok(crcIdx > 0, 'EMVCo payload must end with 6304 CRC tag');
  const body = payload.slice(0, crcIdx + 4);
  const embedded = payload.slice(crcIdx + 4);
  const computed = computeCrc16Ccitt(body);
  assert.equal(embedded, computed, `CRC-16 mismatch: expected ${computed}, got ${embedded}`);
}

async function api(method, route, { body = null, token = null, headers = {} } = {}) {
  const hdrs = { 'Content-Type': 'application/json', ...headers };
  if (token) hdrs.Authorization = `Bearer ${token}`;
  const opts = { method, headers: hdrs };
  if (body !== null) opts.body = JSON.stringify(body);
  const res = await fetch(`${baseUrl}${route}`, opts);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { status: res.status, headers: res.headers, data };
}

function seedBaseline() {
  clearProcessedEvents();
  resetDeviceHealth();
  resetCooldown();

  store.data = {
    users: [
      {
        _id: 'usr_admin',
        username: 'quanly1',
        phone_number: 'quanly1',
        password: 'quanly1', // Legacy plaintext to verify auto-upgrade to scrypt on login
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
        password: hashPassword('123456'),
        rfid_card_id: '4F BC 4B 41',
        role: 'customer',
        is_in_store: false,
        created_at: new Date().toISOString()
      },
      {
        _id: 'usr_b',
        name: 'Khách Hàng B',
        phone_number: '0901000002',
        password: hashPassword('123456'),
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
        name: 'Monster Energy 355ml',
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
        name: 'Monster Zero Ultra 355ml',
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
      sepay_token: 'sepay_live_secret_token_2026',
      device_api_key: 'ttg_device_secret_2026',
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
  store.saveData();
}

async function loginAs(username, password) {
  const res = await api('POST', '/api/auth/login', { body: { username, password } });
  assert.equal(res.status, 200, `Login failed for ${username}`);
  return res.data;
}

const summary = [];

async function runUnit(id, title, fn) {
  const t0 = Date.now();
  try {
    seedBaseline();
    const detail = await fn();
    const ms = Date.now() - t0;
    summary.push({ id, title, status: 'PASS', ms, detail });
    console.log(`✅ [${id}] PASS (${ms}ms) — ${title}\n   ↳ ${detail}`);
  } catch (err) {
    const ms = Date.now() - t0;
    summary.push({ id, title, status: 'FAIL', ms, error: err.message });
    console.error(`❌ [${id}] FAIL (${ms}ms) — ${title}\n   ↳ ${err.stack || err.message}`);
  }
}

await new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => {
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    resolve();
  });
});

console.log(`\n=================================================================`);
console.log(`  TAP TAKE GO — WEB UNIT TEST SUITE (WEB-01 → WEB-07)`);
console.log(`  Server: ${baseUrl} (Isolated Temp Store)`);
console.log(`=================================================================\n`);

// -----------------------------------------------------------------------------
// WEB-01: Auth, scrypt/HS256 Token, Rate-Limit, RFID Register & RBAC
// -----------------------------------------------------------------------------
await runUnit('WEB-01', 'Xác thực, Bảo mật Token (scrypt/HS256), Rate-Limit, RFID Register & RBAC', async () => {
  // 1. Wrong password -> 401
  const badLogin = await api('POST', '/api/auth/login', { body: { username: 'quanly1', password: 'wrong' } });
  assert.equal(badLogin.status, 401);

  // 2. Rate-limiter (15 attempts -> 16th returns HTTP 429 with Retry-After)
  for (let i = 1; i <= 15; i++) {
    const r = await api('POST', '/api/auth/login', {
      body: { username: 'quanly1', password: 'wrong' },
      headers: { 'x-test-rate-limit': '1', 'x-forwarded-for': '203.0.113.99' }
    });
    assert.equal(r.status, 401, `Attempt ${i} expected 401`);
  }
  const blocked = await api('POST', '/api/auth/login', {
    body: { username: 'quanly1', password: 'wrong' },
    headers: { 'x-test-rate-limit': '1', 'x-forwarded-for': '203.0.113.99' }
  });
  assert.equal(blocked.status, 429, '16th attempt must be rate-limited with HTTP 429');
  assert.ok(blocked.headers.get('retry-after'), 'Retry-After header required on 429');

  // 3. Admin login upgrades legacy plaintext password to scrypt & issues valid HS256 token
  const adminLogin = await loginAs('quanly1', 'quanly1');
  const adminUser = store.data.users.find((u) => u._id === 'usr_admin');
  assert.equal(isPasswordHashed(adminUser.password), true, 'Admin password must auto-upgrade to scrypt');
  const decodedAdmin = verifyAuthToken(adminLogin.token);
  assert.equal(decodedAdmin.role, 'admin');

  // 4. Register new customer with RFID -> 201; duplicate phone -> 400; duplicate UID -> 409
  const regOk = await api('POST', '/api/auth/register', {
    body: { name: 'Khách Mới', phone_number: '0909888777', password: 'secret', rfid_card_id: '11:22:33:44' }
  });
  assert.equal(regOk.status, 201);
  assert.equal(regOk.data.user.rfid_card_id, '11 22 33 44');
  assert.ok(verifyAuthToken(regOk.data.token));

  const regDupPhone = await api('POST', '/api/auth/register', {
    body: { name: 'Trùng SĐT', phone_number: '0909888777', password: 'secret', rfid_card_id: '55 66 77 88' }
  });
  assert.equal(regDupPhone.status, 400);

  const regDupUid = await api('POST', '/api/auth/register', {
    body: { name: 'Trùng RFID', phone_number: '0909111222', password: 'secret', rfid_card_id: '11 22 33 44' }
  });
  assert.equal(regDupUid.status, 409);

  // 5. Unauthenticated protected endpoints -> 401; Customer calling Admin endpoints -> 403
  assert.equal((await api('GET', '/api/orders')).status, 401);
  assert.equal((await api('GET', '/api/cart')).status, 401);
  assert.equal((await api('GET', '/api/auth/customers-monitoring')).status, 401);

  const custLogin = await loginAs('0901000001', '123456');
  assert.equal((await api('GET', '/api/orders', { token: custLogin.token })).status, 403);
  assert.equal((await api('GET', '/api/auth/customers-monitoring', { token: custLogin.token })).status, 403);
  assert.equal((await api('POST', '/api/products', { token: custLogin.token, body: { name: 'X', price: 1000, weight_per_unit: 100 } })).status, 403);

  return 'Wrong pass=401; 16th try=429; scrypt upgrade + HS256 ok; dup phone=400 / dup UID=409; no-auth=401; cust->admin=403';
});

// -----------------------------------------------------------------------------
// WEB-02: Product CRUD, Image Upload (<=5MB / 400 / 413), 3x3 Shelf Config & Restock
// -----------------------------------------------------------------------------
await runUnit('WEB-02', 'Quản lý Sản phẩm, Upload ảnh (<=5MB) & Cấu hình kệ 3×3 chống trùng slot_id', async () => {
  const { token: adminToken } = await loginAs('quanly1', 'quanly1');

  // 1. Valid 1x1 PNG upload -> 201 and served via /api/uploads/
  const tinyPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const upOk = await api('POST', '/api/products/upload-image', {
    token: adminToken,
    body: { dataUrl: `data:image/png;base64,${tinyPngB64}` }
  });
  assert.equal(upOk.status, 201);
  assert.match(upOk.data.url, /^\/api\/uploads\/prod_.*\.png$/);
  const uploadedFilename = path.basename(upOk.data.url);
  createdUploadFiles.push(path.join(process.cwd(), 'data', 'uploads', uploadedFilename));
  const fetchImg = await fetch(`${baseUrl}${upOk.data.url}`);
  assert.equal(fetchImg.status, 200);

  // 2. Invalid format -> 400; >5MB image -> 413
  const upBadFmt = await api('POST', '/api/products/upload-image', {
    token: adminToken,
    body: { dataUrl: 'data:text/plain;base64,SGVsbG8=' }
  });
  assert.equal(upBadFmt.status, 400);

  const over5Mb = Buffer.alloc(5 * 1024 * 1024 + 1024, 0x41).toString('base64');
  const upTooBig = await api('POST', '/api/products/upload-image', {
    token: adminToken,
    body: { dataUrl: `data:image/png;base64,${over5Mb}` }
  });
  assert.equal(upTooBig.status, 413);

  // 3. Product CRUD
  const created = await api('POST', '/api/products', {
    token: adminToken,
    body: { name: 'Pepsi Black 330ml', price: 11000, weight_per_unit: 350, stock: 12, image: upOk.data.url }
  });
  assert.equal(created.status, 201);
  const pid = created.data.data._id;

  // 4. Configure Slot 3 on SHELF_01 as KH1_3 + verify duplicate slot_id KH1_1 conflict -> 400
  const cfgOk = await api('POST', '/api/shelves/configure-slot', {
    token: adminToken,
    body: { shelf_id: 'SHELF_01', slot_number: 3, slot_id: 'KH1_3', product_id: pid, product_image: upOk.data.url, expected_unit_weight: 350, current_total_weight: 1750 }
  });
  assert.equal(cfgOk.status, 200);
  assert.equal(cfgOk.data.data.slot_id, 'KH1_3');

  const cfgDup = await api('POST', '/api/shelves/configure-slot', {
    token: adminToken,
    body: { shelf_id: 'SHELF_01', slot_number: 4, slot_id: 'KH1_1', product_id: pid, expected_unit_weight: 350, current_total_weight: 1750 }
  });
  assert.equal(cfgDup.status, 400);

  // 5. Image update syncs to active cart + Low stock triggers Needs Restock + Restock recovers Active
  await api('POST', '/api/gate/scan', { token: adminToken, body: { uid: '4F BC 4B 41', source: 'RFID' } });
  await api('POST', '/api/shelves/sensor-reading', { token: adminToken, body: { slot_id: 'KH1_3', weight: 350, stable: true, user_id: 'usr_a' } });
  const lowSlot = store.data.shelfSlots.find((s) => s.slot_id === 'KH1_3');
  assert.equal(lowSlot.status, 'Needs Restock', 'Weight < 2*unitWeight must trigger Needs Restock');

  // Update product image via configure-slot -> active cart item image updates synchronously
  await api('POST', '/api/shelves/configure-slot', {
    token: adminToken,
    body: { shelf_id: 'SHELF_01', slot_number: 3, slot_id: 'KH1_3', product_id: pid, product_image: '/product-water.svg', expected_unit_weight: 350, current_total_weight: 350 }
  });
  const cartAfterImg = store.data.virtualCarts.find((c) => c.user_id === 'usr_a');
  assert.equal(cartAfterImg.items[0].image, '/product-water.svg');

  const restocked = await api('POST', '/api/shelves/KH1_3/restock', { token: adminToken, body: { units: 6, mode: 'add' } });
  assert.equal(restocked.status, 200);
  assert.equal(store.data.shelfSlots.find((s) => s.slot_id === 'KH1_3').status, 'Active');

  // Cleanup CRUD delete
  assert.equal((await api('DELETE', `/api/shelves/slot/SHELF_01/3`, { token: adminToken })).status, 200);
  assert.equal((await api('DELETE', `/api/products/${pid}`, { token: adminToken })).status, 200);

  return 'PNG upload=201 & served; bad fmt=400; >5MB=413; dup slot_id=400; cart image synced; Needs Restock -> Active';
});

// -----------------------------------------------------------------------------
// WEB-03: Virtual Cart Logic, ±10% Tolerance, event_id Idempotency & Empty Cart
// -----------------------------------------------------------------------------
await runUnit('WEB-03', 'Giỏ hàng ảo, Biên sai số ±10% (NOISE_IGNORED), Chống lặp event_id & Giỏ rỗng', async () => {
  const { token: adminToken } = await loginAs('quanly1', 'quanly1');

  // 1. ±10% tolerance boundaries on Monster (384g -> ±38.4g)
  for (const tc of [
    { delta: -422, accept: true },
    { delta: -423, accept: false },
    { delta: -346, accept: true },
    { delta: -345, accept: false }
  ]) {
    seedBaseline();
    const { token: t } = await loginAs('quanly1', 'quanly1');
    await api('POST', '/api/gate/scan', { token: t, body: { uid: '4F BC 4B 41', source: 'RFID' } });
    const res = await api('POST', '/api/shelves/sensor-reading', {
      token: t,
      body: { slot_id: 'KH1_1', weight: 1920 + tc.delta, stable: true, user_id: 'usr_a' }
    });
    assert.equal(res.data.cartUpdated, tc.accept, `Delta ${tc.delta}g accept=${tc.accept}`);
    assert.equal(res.data.deltaUnits, tc.accept ? 1 : 0);
  }

  // 2. event_id idempotency (3x PICK, 3x PUT, 1x new PICK)
  seedBaseline();
  const { token: t2 } = await loginAs('quanly1', 'quanly1');
  await api('POST', '/api/gate/scan', { token: t2, body: { uid: '4F BC 4B 41', source: 'RFID' } });

  const p1 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a', event_id: 'EVT_PICK_01' } });
  const p2 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_a', event_id: 'EVT_PICK_01' } });
  const p3 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 768, stable: true, user_id: 'usr_a', event_id: 'EVT_PICK_01' } });
  assert.equal(p1.data.cartUpdated, true);
  assert.equal(p2.data.deduplicated, true);
  assert.equal(p2.data.action, 'DUPLICATE_IGNORED');
  assert.equal(p3.data.deduplicated, true);
  assert.equal(store.data.virtualCarts[0].items[0].quantity, 1);

  const r1 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 1920, stable: true, user_id: 'usr_a', event_id: 'EVT_PUT_01' } });
  const r2 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 1920, stable: true, user_id: 'usr_a', event_id: 'EVT_PUT_01' } });
  const r3 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 1920, stable: true, user_id: 'usr_a', event_id: 'EVT_PUT_01' } });
  assert.equal(r1.data.cartUpdated, true);
  assert.equal(r2.data.deduplicated, true);
  assert.equal(r3.data.deduplicated, true);
  assert.equal(store.data.virtualCarts[0].items.length, 0);

  // 3. Pick 2 cans -> 30,000 VND; return 2->1->0 -> line removed, no negative qty
  const n1 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a', event_id: 'EVT_PICK_02' } });
  assert.equal(n1.data.cart.total_amount, 15000);
  const n2 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_a' } });
  assert.equal(n2.data.cart.items[0].quantity, 2);
  assert.equal(n2.data.cart.total_amount, 30000);
  const ret1 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' } });
  assert.equal(ret1.data.cart.total_amount, 15000);
  const ret2 = await api('POST', '/api/shelves/sensor-reading', { token: t2, body: { slot_id: 'KH1_1', weight: 1920, stable: true, user_id: 'usr_a' } });
  assert.equal(ret2.data.cart.items.length, 0);
  assert.equal(ret2.data.cart.total_amount, 0);

  return '-422/-346g ACCEPTED; -423/-345g NOISE_IGNORED; 3x PICK/PUT dedup ok; 30,000 -> 15,000 -> 0 VND';
});

// -----------------------------------------------------------------------------
// WEB-04: Real-Time Socket.IO Sync (<2s) & Customer Data Privacy (403 + PII strip)
// -----------------------------------------------------------------------------
await runUnit('WEB-04', 'Đồng bộ Real-time Socket.IO (< 2s) & Cô lập dữ liệu khách hàng (403 + PII strip)', async () => {
  const { token: adminToken } = await loginAs('quanly1', 'quanly1');
  const { token: custBToken } = await loginAs('0901000002', '123456');

  const sock = ioClient(baseUrl, { transports: ['websocket'] });
  await new Promise((resolve, reject) => {
    sock.once('connect', resolve);
    sock.once('connect_error', reject);
  });

  const received = { cart: [], shelf: [] };
  sock.on('cart_updated', (p) => received.cart.push({ ts: Date.now(), p }));
  sock.on('shelf_updated', (p) => received.shelf.push({ ts: Date.now(), p }));

  await api('POST', '/api/gate/scan', { token: adminToken, body: { uid: '4F BC 4B 41', source: 'RFID' } });
  const tStart = Date.now();
  await api('POST', '/api/shelves/sensor-reading', { token: adminToken, body: { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' } });
  await new Promise((r) => setTimeout(r, 120));

  const latestCartEvt = received.cart.find((e) => e.p?.total_amount === 15000);
  assert.ok(latestCartEvt, 'Socket.IO cart_updated event must arrive in real time');
  const latencyMs = latestCartEvt.ts - tStart;
  assert.ok(latencyMs < 2000, `Socket.IO latency ${latencyMs}ms must be < 2000ms`);
  assert.equal(latestCartEvt.p.phone_number, undefined, 'Public socket cart must strip phone_number PII');
  assert.equal(latestCartEvt.p.rfid_card_id, undefined, 'Public socket cart must strip rfid_card_id PII');
  assert.ok(received.shelf.length > 0, 'shelf_updated Socket.IO event must arrive');

  // Public /api/cart/active-carts must strip PII
  const pubCarts = await api('GET', '/api/cart/active-carts');
  assert.equal(pubCarts.status, 200);
  assert.equal(pubCarts.data.data[0].phone_number, undefined);
  assert.equal(pubCarts.data.data[0].rfid_card_id, undefined);

  // Customer B attempting to read Customer A cart or profile -> 403
  assert.equal((await api('GET', '/api/cart?user_id=usr_a', { token: custBToken })).status, 403);
  assert.equal((await api('GET', '/api/auth/profile/usr_a', { token: custBToken })).status, 403);
  assert.equal((await api('POST', '/api/cart/checkout', { token: custBToken, body: { user_id: 'usr_a' } })).status, 403);

  sock.disconnect();
  return `Socket.IO latency=${latencyMs}ms (<2000ms); PII stripped on public socket & active-carts; Cust B -> Cust A blocked 403`;
});

// -----------------------------------------------------------------------------
// WEB-05: Dynamic VietQR, EMVCo CRC-16, 100 Unique Invoice IDs & Empty Cart QR Cleanup
// -----------------------------------------------------------------------------
await runUnit('WEB-05', 'VietQR động (QuickLink + EMVCo CRC-16), 100 mã đơn duy nhất & Xóa QR khi giỏ rỗng', async () => {
  const { token: adminToken } = await loginAs('quanly1', 'quanly1');
  const { token: custAToken } = await loginAs('0901000001', '123456');

  await api('POST', '/api/gate/scan', { token: adminToken, body: { uid: '4F BC 4B 41', source: 'RFID' } });
  // 1 Monster (15,000) + 2 Monster_Zero (32,000) = 47,000 VND
  await api('POST', '/api/shelves/sensor-reading', { token: adminToken, body: { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' } });
  await api('POST', '/api/shelves/sensor-reading', { token: adminToken, body: { slot_id: 'KH1_2', weight: 760, stable: true, user_id: 'usr_a' } });

  const co = await api('POST', '/api/cart/checkout', { token: custAToken, body: { user_id: 'usr_a' } });
  assert.equal(co.status, 200);
  assert.equal(co.data.cart.total_amount, 47000);
  assert.ok(co.data.qrData.vietQrUrl.includes('amount=47000'));
  assert.ok(co.data.qrData.vietQrUrl.includes(`addInfo=${co.data.cart.order_code}`));
  assert.ok(co.data.qrData.base64QR.startsWith('data:image/png;base64,'));
  verifyEmvQrPayload(co.data.qrData.qrString, 47000, co.data.cart.order_code);

  // Return 1 Monster_Zero -> 31,000 VND QR automatically regenerated
  const ret1 = await api('POST', '/api/shelves/sensor-reading', { token: adminToken, body: { slot_id: 'KH1_2', weight: 1140, stable: true, user_id: 'usr_a' } });
  assert.equal(ret1.data.cart.total_amount, 31000);
  assert.ok(ret1.data.cart.vietQR.vietQrUrl.includes('amount=31000'));
  verifyEmvQrPayload(ret1.data.cart.vietQR.qrString, 31000, ret1.data.cart.order_code);

  // Return all items -> vietQR = null & checkout returns 400
  await api('POST', '/api/shelves/sensor-reading', { token: adminToken, body: { slot_id: 'KH1_2', weight: 1520, stable: true, user_id: 'usr_a' } });
  const retAll = await api('POST', '/api/shelves/sensor-reading', { token: adminToken, body: { slot_id: 'KH1_1', weight: 1920, stable: true, user_id: 'usr_a' } });
  assert.equal(retAll.data.cart.total_amount, 0);
  assert.equal(retAll.data.cart.vietQR, null);
  assert.equal((await api('POST', '/api/cart/checkout', { token: custAToken, body: { user_id: 'usr_a' } })).status, 400);

  // 100 consecutive unique invoice IDs
  const codes = new Set();
  for (let i = 0; i < 100; i++) {
    const code = generateUniqueOrderCode();
    assert.match(code, /^TTG\d{12}$/);
    codes.add(code);
  }
  assert.equal(codes.size, 100);

  // Settings secret masking for non-admin vs visible for admin
  const pubSet = await api('GET', '/api/settings', { token: custAToken });
  assert.equal(pubSet.data.data.sepay_token, undefined);
  assert.equal(pubSet.data.data.device_api_key, undefined);
  const admSet = await api('GET', '/api/settings', { token: adminToken });
  assert.equal(admSet.data.data.sepay_token, 'sepay_live_secret_token_2026');

  return '47,000 -> 31,000 EMVCo CRC-16 valid; 0 VND vietQR=null & checkout=400; 100/100 unique IDs; secrets masked';
});

// -----------------------------------------------------------------------------
// WEB-06: SePay Webhook Auth, Order Settlement, Refund & Customer Complaints
// -----------------------------------------------------------------------------
await runUnit('WEB-06', 'SePay Webhook (401/200), Chốt đơn trừ kho, Hoàn tiền & Khiếu nại', async () => {
  const { token: adminToken } = await loginAs('quanly1', 'quanly1');
  const { token: custAToken } = await loginAs('0901000001', '123456');

  // Admit both A & B so we verify settling A only exits A
  await api('POST', '/api/gate/scan', { token: adminToken, body: { uid: '4F BC 4B 41', source: 'RFID' } });
  await api('POST', '/api/gate/scan', { token: adminToken, body: { uid: 'AA BB CC DD', source: 'RFID' } });
  await api('POST', '/api/shelves/sensor-reading', { token: adminToken, body: { slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_a' } }); // 2 Monster
  const co = await api('POST', '/api/cart/checkout', { token: custAToken, body: { user_id: 'usr_a' } });
  const orderCode = co.data.cart.order_code;

  // 1. Missing / wrong SePay token -> 401
  assert.equal((await api('POST', '/api/webhook/payment', { body: { content: orderCode, transferAmount: 30000 } })).status, 401);
  assert.equal((await api('POST', '/api/webhook/payment', {
    headers: { Authorization: 'Apikey wrong_token' },
    body: { content: orderCode, transferAmount: 30000 }
  })).status, 401);

  // 2. Valid SePay webhook -> Completed order, stock 20 -> 18, only A exits (B still in store)
  const stockBefore = store.data.products.find((p) => p._id === 'prod_monster').stock;
  const whOk = await api('POST', '/api/webhook/payment', {
    headers: { Authorization: 'Apikey sepay_live_secret_token_2026' },
    body: { id: 'SEPAY_TXN_001', content: `CHUYEN KHOAN ${orderCode} TAP TAKE GO`, transferAmount: 30000 }
  });
  assert.equal(whOk.status, 200);
  assert.equal(whOk.data.success, true);
  assert.equal(whOk.data.order.order_code, orderCode);
  assert.equal(whOk.data.order.payment_status, 'Completed');
  assert.equal(store.data.products.find((p) => p._id === 'prod_monster').stock, stockBefore - 2);
  assert.equal(store.data.users.find((u) => u._id === 'usr_a').is_in_store, false);
  assert.equal(store.data.users.find((u) => u._id === 'usr_b').is_in_store, true);

  // 3. Admin refund -> Refunded & restores stock back to 20
  const refundRes = await api('POST', `/api/orders/${whOk.data.order._id}/refund`, {
    token: adminToken,
    body: { reason: 'Khách báo trừ nhầm' }
  });
  assert.equal(refundRes.status, 200);
  assert.equal(refundRes.data.data.payment_status, 'Refunded');
  assert.equal(store.data.products.find((p) => p._id === 'prod_monster').stock, stockBefore);

  // 4. Customer complaint -> Admin resolve (Pending -> Resolved)
  const cmp = await api('POST', '/api/auth/complaints', {
    token: custAToken,
    body: { order_code: orderCode, content: 'Lon nước bị móp, nhờ hỗ trợ đổi' }
  });
  assert.equal(cmp.status, 201);
  assert.equal(cmp.data.data.status, 'Pending');
  const resolved = await api('PUT', `/api/auth/complaints/${cmp.data.data._id}/resolve`, {
    token: adminToken,
    body: { status: 'Resolved', admin_note: 'Đã hoàn tiền cho khách' }
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.data.data.status, 'Resolved');
  assert.equal(resolved.data.data.admin_note, 'Đã hoàn tiền cho khách');

  return `Webhook bad=401, valid=200 (${orderCode}, stock 20->18, B stays in store); Refund->20; Complaint Pending->Resolved`;
});

// -----------------------------------------------------------------------------
// WEB-07: Hardware Device Guard (X-Device-Key), Offline Health Alerts & RFID Cooldown
// -----------------------------------------------------------------------------
await runUnit('WEB-07', 'Bảo mật Endpoint phần cứng (X-Device-Key), Cảnh báo OFFLINE & RFID Cooldown', async () => {
  const { token: adminToken } = await loginAs('quanly1', 'quanly1');

  // 1. Public Funnel request without X-Device-Key -> 401; with valid X-Device-Key -> 200
  const unauthHw = await api('POST', '/api/shelves/sensor-reading', {
    headers: { 'tailscale-funnel-request': '1' },
    body: { slot_id: 'KH1_1', weight: 1920, stable: true }
  });
  assert.equal(unauthHw.status, 401);

  const wrongKeyHw = await api('POST', '/api/shelves/sensor-status', {
    headers: { 'tailscale-funnel-request': '1', 'x-device-key': 'bad_key' },
    body: { source: 'loadcell', slot_id: 'KH1_1', status: 'OFFLINE' }
  });
  assert.equal(wrongKeyHw.status, 401);

  const validKeyHw = await api('POST', '/api/shelves/sensor-reading', {
    headers: { 'tailscale-funnel-request': '1', 'x-device-key': 'ttg_device_secret_2026' },
    body: { slot_id: 'KH1_1', weight: 1920, stable: true }
  });
  assert.equal(validKeyHw.status, 200);

  // 2. Loadcell & Camera OFFLINE health alerts preserve cart, block phantom deltas & recover cleanly
  const sock = ioClient(baseUrl, { transports: ['websocket'] });
  await new Promise((r) => sock.once('connect', r));
  const alerts = [];
  sock.on('sensor_health_alert', (a) => alerts.push(a));

  await api('POST', '/api/gate/scan', { token: adminToken, body: { uid: '4F BC 4B 41', source: 'RFID' } });
  await api('POST', '/api/shelves/sensor-reading', { token: adminToken, body: { slot_id: 'KH1_1', weight: 1536, stable: true, user_id: 'usr_a' } });

  const lcOff = await api('POST', '/api/shelves/sensor-reading', {
    headers: { 'x-device-key': 'ttg_device_secret_2026' },
    body: { slot_id: 'KH1_1', offline: true, reason: 'HX711 mất tín hiệu' }
  });
  assert.equal(lcOff.data.action, 'SENSOR_OFFLINE_HELD');
  assert.equal((await api('GET', '/api/shelves/health')).data.healthy, false);

  // Resync loadcell -> healthy=true, no replay -> next valid PICK works
  const lcRec = await api('POST', '/api/shelves/sensor-reading', {
    headers: { 'x-device-key': 'ttg_device_secret_2026' },
    body: { slot_id: 'KH1_1', weight: 1536, stable: true, resync: true, user_id: 'usr_a' }
  });
  assert.equal(lcRec.data.recovered, true);
  assert.equal(lcRec.data.cartUpdated, false);
  assert.equal((await api('GET', '/api/shelves/health')).data.healthy, true);

  // Camera OFFLINE -> blocks weight delta -> ONLINE -> next PICK succeeds
  await api('POST', '/api/shelves/sensor-status', {
    headers: { 'x-device-key': 'ttg_device_secret_2026' },
    body: { source: 'camera', status: 'OFFLINE', reason: 'Camera stream stopped' }
  });
  const camHeld = await api('POST', '/api/shelves/sensor-reading', {
    token: adminToken,
    body: { slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_a' }
  });
  assert.equal(camHeld.data.action, 'CAMERA_OFFLINE_HELD');
  assert.equal(store.data.virtualCarts[0].items[0].quantity, 1);

  await api('POST', '/api/shelves/sensor-status', {
    headers: { 'x-device-key': 'ttg_device_secret_2026' },
    body: { source: 'camera', status: 'ONLINE' }
  });
  const afterRec = await api('POST', '/api/shelves/sensor-reading', {
    token: adminToken,
    body: { slot_id: 'KH1_1', weight: 1152, stable: true, user_id: 'usr_a' }
  });
  assert.equal(afterRec.data.cartUpdated, true);
  assert.equal(afterRec.data.cart.items[0].quantity, 2);

  await new Promise((r) => setTimeout(r, 80));
  assert.ok(alerts.some((a) => a.source === 'loadcell' && a.status === 'OFFLINE'));
  assert.ok(alerts.some((a) => a.source === 'camera' && a.status === 'OFFLINE'));
  sock.disconnect();

  // 3. RFID 2.5s cooldown & UID normalization
  assert.equal(normalizeUID('aa:bb:cc:dd'), 'AA BB CC DD');
  const scans = [];
  for (let i = 0; i < 5; i++) {
    scans.push(await api('POST', '/api/gate/scan', { token: adminToken, body: { uid: 'aa:bb:cc:dd', source: 'RFID' } }));
  }
  assert.equal(scans.filter((s) => s.data.ok && !s.data.ignored).length, 1);
  assert.equal(scans.filter((s) => s.data.ignored && s.data.reason === 'SCAN_COOLDOWN').length, 4);

  return 'Funnel w/o X-Device-Key=401, valid=200; Loadcell/Cam OFFLINE held + Socket alert + clean recovery; RFID 5x->1+4 cooldown';
});

// Cleanup server, temp store & test uploads
await new Promise((resolve) => server.close(resolve));
for (const fp of createdUploadFiles) {
  try { fs.rmSync(fp, { force: true }); } catch {}
}
fs.rmSync(tmpDir, { recursive: true, force: true });

const passed = summary.filter((s) => s.status === 'PASS').length;
const failed = summary.filter((s) => s.status === 'FAIL').length;

console.log(`\n=================================================================`);
console.log(`  WEB UNIT TEST SUMMARY: ${passed}/${summary.length} PASSED (${failed} FAILED)`);
console.log(`=================================================================\n`);

process.exit(failed > 0 ? 1 : 0);
