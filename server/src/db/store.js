import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { hashPassword, isPasswordHashed } from '../utils/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '../../data');
const DATA_FILE = process.env.STORE_FILE
  ? path.resolve(process.env.STORE_FILE)
  : path.join(DATA_DIR, 'store.json');
const BACKUP_FILE = `${DATA_FILE}.bak`;

// Ensure data directory exists
const TARGET_DATA_DIR = path.dirname(DATA_FILE);
if (!fs.existsSync(TARGET_DATA_DIR)) {
  fs.mkdirSync(TARGET_DATA_DIR, { recursive: true });
}

// Initial sample data
const initialData = {
  users: [
    {
      _id: 'usr_admin',
      username: 'quanly1',
      phone_number: 'quanly1',
      password: 'quanly1',
      rfid_card_id: 'RFID_ADMIN_01',
      name: 'Quản Lý Cửa Hàng 1',
      role: 'admin',
      is_in_store: false,
      created_at: new Date('2026-11-01T00:00:00Z').toISOString()
    }
  ],
  products: [
    {
      _id: 'prod_001',
      sku: 'BEV-COCA-330',
      barcode: '8934567890123',
      name: 'Coca Cola Sleek 330ml',
      image: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?w=400&auto=format&fit=crop&q=80',
      weight_per_unit: 390, // gram
      price: 12000,
      stock: 24,
      category: 'Nước giải khát'
    },
    {
      _id: 'prod_002',
      sku: 'BEV-REDBULL-250',
      barcode: '8934567890124',
      name: 'Nước tăng lực Red Bull 250ml',
      image: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=400&auto=format&fit=crop&q=80',
      weight_per_unit: 280, // gram
      price: 15000,
      stock: 20,
      category: 'Nước giải khát'
    },
    {
      _id: 'prod_003',
      sku: 'SNK-LAYS-060',
      barcode: '8934567890125',
      name: "Snack Khoai Tây Lay's Tảo Biển 60g",
      image: 'https://images.unsplash.com/photo-1566478989037-eec170784d0b?w=400&auto=format&fit=crop&q=80',
      weight_per_unit: 65, // gram (bao gồm bao bì)
      price: 16000,
      stock: 15,
      category: 'Bánh snack'
    },
    {
      _id: 'prod_004',
      sku: 'BEV-AQUA-500',
      barcode: '8934567890126',
      name: 'Nước khoáng thiên nhiên Aquafina 500ml',
      image: '/product-water.svg',
      weight_per_unit: 520, // gram
      price: 8000,
      stock: 30,
      category: 'Nước đóng chai'
    }
  ],
  shelfSlots: [
    {
      _id: 'slot_001',
      shelf_id: 'SHELF_01',
      slot_number: 1,
      slot_id: 'NODE_01',
      product_id: 'prod_001',
      current_total_weight: 3900, // 10 lon x 390g
      expected_unit_weight: 390,
      status: 'Active',
      last_updated: new Date().toISOString()
    },
    {
      _id: 'slot_002',
      shelf_id: 'SHELF_01',
      slot_number: 2,
      slot_id: 'NODE_02',
      product_id: 'prod_002',
      current_total_weight: 2800, // 10 lon x 280g
      expected_unit_weight: 280,
      status: 'Active',
      last_updated: new Date().toISOString()
    },
    {
      _id: 'slot_003',
      shelf_id: 'SHELF_01',
      slot_number: 3,
      slot_id: 'NODE_03',
      product_id: 'prod_003',
      current_total_weight: 650, // 10 gói x 65g
      expected_unit_weight: 65,
      status: 'Active',
      last_updated: new Date().toISOString()
    },
    {
      _id: 'slot_004',
      shelf_id: 'SHELF_01',
      slot_number: 4,
      slot_id: 'NODE_04',
      product_id: 'prod_004',
      current_total_weight: 5200, // 10 chai x 520g
      expected_unit_weight: 520,
      status: 'Active',
      last_updated: new Date().toISOString()
    }
  ],
  physicalShelves: [
    {
      id: 'SHELF_01',
      name: 'Kệ Hàng Số 1',
      description: 'Kệ 3 tầng x 3 ô (9 vị trí cảm biến cân)',
      rows: 3,
      cols: 3,
      created_at: new Date('2026-11-01T00:00:00Z').toISOString()
    }
  ],
  virtualCarts: [],
  orders: [],
  complaints: [],
  invoiceSequence: 0,
  settings: {
    bank_id: 'MB', // MBBank
    bank_account: '090123456789',
    account_name: 'TAP TAKE GO STORE',
    sepay_token: 'tap_take_go_secret_demo',
    device_api_key: '',
    demo_mode_enabled: false,
    store_name: 'Tap Take Go - Cửa hàng Số 1',
    address: 'Khu Công Nghệ Cao, TP. Thủ Đức, TP. Hồ Chí Minh'
  },
  aiState: {
    customerLabels: {},
    customerUserMap: {},
    pendingCameraEntries: []
  },
  activeGate: {
    entryGateOpen: false,
    exitGateOpen: false,
    activeShopperId: null,
    lastEntryTime: null
  }
};

function readJsonCandidate(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw);
}

class Store {
  constructor() {
    this._writeChain = Promise.resolve();
    this.data = this.loadData();
    this.isMongoConnected = false;
  }

  loadData() {
    let parsed = null;
    try {
      parsed = readJsonCandidate(DATA_FILE);
    } catch (err) {
      console.warn('⚠️ [Store] store.json corrupted, attempting recovery from .bak:', err.message);
      try {
        parsed = readJsonCandidate(BACKUP_FILE);
        if (parsed) console.log('✅ [Store] Recovered store data from store.json.bak!');
      } catch (bakErr) {
        console.warn('⚠️ [Store] Backup recovery failed, using initial defaults:', bakErr.message);
      }
    }

    if (parsed && typeof parsed === 'object') {
      if (!parsed.users) parsed.users = [];
      if (!parsed.complaints) parsed.complaints = [];
      if (!parsed.orders) parsed.orders = [];
      if (!parsed.virtualCarts) parsed.virtualCarts = [];
      if (typeof parsed.invoiceSequence !== 'number' || !Number.isFinite(parsed.invoiceSequence)) {
        parsed.invoiceSequence = 0;
      }
      if (!parsed.settings || typeof parsed.settings !== 'object') {
        parsed.settings = { ...initialData.settings };
      }
      if (parsed.settings.demo_mode_enabled === undefined) {
        parsed.settings.demo_mode_enabled = false;
      }
      if (parsed.settings.device_api_key === undefined) {
        parsed.settings.device_api_key = '';
      }
      if (!parsed.aiState || typeof parsed.aiState !== 'object') {
        parsed.aiState = { customerLabels: {}, customerUserMap: {}, pendingCameraEntries: [] };
      }

      const hasAdmin = parsed.users.some((u) => u.username === 'quanly1' || u.phone_number === 'quanly1');
      if (!hasAdmin) {
        parsed.users.unshift({
          _id: 'usr_admin',
          username: 'quanly1',
          phone_number: 'quanly1',
          password: hashPassword('quanly1'),
          rfid_card_id: 'RFID_ADMIN_01',
          name: 'Quản Lý Cửa Hàng 1',
          role: 'admin',
          is_in_store: false,
          created_at: new Date('2026-11-01T00:00:00Z').toISOString()
        });
      }

      // Migrate any legacy plain-text passwords to scrypt hashes on boot
      parsed.users.forEach((u) => {
        if (!u.role) u.role = (u.username === 'quanly1' || u.phone_number === 'quanly1') ? 'admin' : 'customer';
        if (!u.password) u.password = hashPassword(u.role === 'admin' ? 'quanly1' : '123');
        else if (!isPasswordHashed(u.password)) u.password = hashPassword(u.password);
        if (u.is_in_store === undefined) u.is_in_store = false;
      });

        // Ensure physicalShelves exists
        if (!parsed.physicalShelves || !Array.isArray(parsed.physicalShelves) || parsed.physicalShelves.length === 0) {
          parsed.physicalShelves = [
            {
              id: 'SHELF_01',
              name: 'Kệ Hàng Số 1',
              description: 'Kệ 3 tầng x 3 ô (9 vị trí cảm biến cân)',
              rows: 3,
              cols: 3,
              created_at: new Date('2026-11-01T00:00:00Z').toISOString()
            }
          ];
        } else {
          parsed.physicalShelves.forEach((ps) => {
            if (typeof ps.name === 'string' && ps.name.includes('(Gian Trưng Bày Chính)')) {
              ps.name = ps.name.replace(/\s*\(Gian Trưng Bày Chính\)\s*/i, '').trim() || 'Kệ Hàng Số 1';
            }
          });
        }

        // Ensure shelfSlots have shelf_id and slot_number (1 to 9)
        if (!parsed.shelfSlots) parsed.shelfSlots = [];
        const usedSlotNumbers = new Set();
        parsed.shelfSlots.forEach((slot, idx) => {
          if (!slot.shelf_id) slot.shelf_id = 'SHELF_01';
          if (!slot.slot_number) {
            let num = idx + 1;
            while (num <= 9 && usedSlotNumbers.has(num)) num++;
            slot.slot_number = num <= 9 ? num : idx + 1;
          }
          usedSlotNumbers.add(slot.slot_number);
        });

        // Auto-repair legacy broken image URLs and mojibake product names on load
        if (Array.isArray(parsed.products)) {
          parsed.products.forEach((p) => {
            if (p.image && p.image.includes('photo-1548839140-29a749e1bc4e')) {
              p.image = '/product-water.svg';
            }
            if (typeof p.name === 'string' && /V\?t m\?u/i.test(p.name)) {
              p.name = 'Vật mẫu cân 48g';
            }
          });
        }

      this.saveData(parsed);
      return parsed;
    }

    const seeded = JSON.parse(JSON.stringify(initialData));
    seeded.users.forEach((u) => {
      if (u.password && !isPasswordHashed(u.password)) {
        u.password = hashPassword(u.password);
      }
    });
    this.saveData(seeded);
    return seeded;
  }

  _compactForStorage(dataObj) {
    if (!dataObj || typeof dataObj !== 'object') return dataObj;

    // 1) Strip heavy base64QR PNG strings from closed carts & cap archived carts to 100
    if (Array.isArray(dataObj.virtualCarts)) {
      const active = [];
      const closed = [];
      for (const c of dataObj.virtualCarts) {
        if (!c) continue;
        if (c.status === 'Shopping' || c.status === 'Checkout_Pending') {
          active.push(c);
        } else {
          if (c.vietQR && typeof c.vietQR === 'object' && c.vietQR.base64QR) {
            const { base64QR, ...restQr } = c.vietQR;
            c.vietQR = restQr;
          }
          closed.push(c);
        }
      }
      const trimmedClosed = closed.length > 100 ? closed.slice(-100) : closed;
      dataObj.virtualCarts = [...trimmedClosed, ...active];
    }

    // 2) Keep gateEvents and gateVisits bounded so store.json stays fast on SD cards
    if (Array.isArray(dataObj.gateEvents) && dataObj.gateEvents.length > 500) {
      dataObj.gateEvents = dataObj.gateEvents.slice(0, 500);
    }
    if (Array.isArray(dataObj.gateVisits) && dataObj.gateVisits.length > 500) {
      dataObj.gateVisits = dataObj.gateVisits.slice(0, 500);
    }

    return dataObj;
  }

  _writeAtomicSync(payloadString) {
    const tmpFile = `${DATA_FILE}.tmp.${process.pid}`;
    if (fs.existsSync(DATA_FILE)) {
      try {
        fs.copyFileSync(DATA_FILE, BACKUP_FILE);
      } catch {
        // best-effort rolling backup
      }
    }
    fs.writeFileSync(tmpFile, payloadString, 'utf-8');
    fs.renameSync(tmpFile, DATA_FILE);
  }

  saveData(dataToSave = this.data) {
    try {
      if (this._saveTimer) {
        clearTimeout(this._saveTimer);
        this._saveTimer = null;
      }
      this._compactForStorage(dataToSave);
      this._writeAtomicSync(JSON.stringify(dataToSave, null, 2));
    } catch (err) {
      console.error('Error saving store.json:', err.message);
    }
  }

  saveDataDebounced(delayMs = 500) {
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this._compactForStorage(this.data);
      const snapshot = JSON.stringify(this.data, null, 2);
      const tmpFile = `${DATA_FILE}.tmp.${process.pid}`;
      this._writeChain = this._writeChain
        .then(async () => {
          if (fs.existsSync(DATA_FILE)) {
            await fs.promises.copyFile(DATA_FILE, BACKUP_FILE).catch(() => {});
          }
          await fs.promises.writeFile(tmpFile, snapshot, 'utf-8');
          await fs.promises.rename(tmpFile, DATA_FILE);
        })
        .catch((err) => console.error('Error saving store.json:', err.message));
    }, delayMs);
  }

  async initMongo(uri) {
    if (!uri) return false;
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
      this.isMongoConnected = true;
      console.log(' Connected to MongoDB Atlas/Local successfully.');
      return true;
    } catch (err) {
      console.warn(' MongoDB connection skipped or failed, using local file store:', err.message);
      this.isMongoConnected = false;
      return false;
    }
  }
}

export const store = new Store();
export default store;
