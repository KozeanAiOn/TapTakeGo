import express from 'express';
import QRCode from 'qrcode';
import store from '../db/store.js';
import { generateVietQR } from '../services/qrService.js';
import { requireAdmin, getSafeSettings } from '../utils/security.js';

const router = express.Router();

// Generate offline QR code image directly without third-party CDN
router.get('/qr-image', async (req, res) => {
  const text = req.query.text || 'DEMO';
  try {
    const pngBuffer = await QRCode.toBuffer(String(text), {
      width: 160,
      margin: 1,
      color: { dark: '#1e293b', light: '#ffffff' }
    });
    res.type('image/png').send(pngBuffer);
  } catch (e) {
    res.status(500).send(e.message);
  }
});

// Generate static bank VietQR (used when no active order/bill exists)
router.get('/static-qr', async (req, res) => {
  try {
    const s = store.data.settings || {};
    const qr = await generateVietQR({
      bankId: s.bank_id || 'MB',
      bankAccount: s.bank_account || '090123456789',
      accountName: s.account_name || 'TAP TAKE GO STORE',
      amount: 0,
      content: ''
    });
    res.json({ success: true, data: qr });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Get settings (mask sepay_token and device_api_key unless Admin is authenticated)
router.get('/', (req, res) => {
  const isAdmin = req.auth?.role === 'admin';
  res.json({ success: true, data: getSafeSettings(store.data.settings, isAdmin) });
});

// Update settings (Admin only)
router.put('/', requireAdmin, (req, res) => {
  const { bank_id, bank_account, account_name, sepay_token, device_api_key, store_name, address, demo_mode_enabled } = req.body;

  if (bank_id) store.data.settings.bank_id = bank_id.toUpperCase();
  if (bank_account) store.data.settings.bank_account = bank_account.trim();
  if (account_name) store.data.settings.account_name = account_name.toUpperCase().trim();
  if (sepay_token !== undefined) store.data.settings.sepay_token = String(sepay_token).trim();
  if (device_api_key !== undefined) store.data.settings.device_api_key = String(device_api_key).trim();
  if (store_name) store.data.settings.store_name = store_name.trim();
  if (address) store.data.settings.address = address.trim();
  if (demo_mode_enabled !== undefined) store.data.settings.demo_mode_enabled = Boolean(demo_mode_enabled);

  store.saveData();

  res.json({ success: true, message: 'Đã cập nhật cài đặt thành công', data: getSafeSettings(store.data.settings, true) });
});

export default router;
