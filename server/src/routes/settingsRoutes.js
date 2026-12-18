import express from 'express';
import QRCode from 'qrcode';
import { exec } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import store from '../db/store.js';
import { generateVietQR } from '../services/qrService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../../../');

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

// Get settings
router.get('/', (req, res) => {
  res.json({ success: true, data: store.data.settings });
});

// Update settings
router.put('/', (req, res) => {
  const { bank_id, bank_account, account_name, sepay_token, store_name, address } = req.body;

  if (bank_id) store.data.settings.bank_id = bank_id.toUpperCase();
  if (bank_account) store.data.settings.bank_account = bank_account.trim();
  if (account_name) store.data.settings.account_name = account_name.toUpperCase().trim();
  if (sepay_token !== undefined) store.data.settings.sepay_token = sepay_token.trim();
  if (store_name) store.data.settings.store_name = store_name.trim();
  if (address) store.data.settings.address = address.trim();

  store.saveData();

  res.json({ success: true, message: 'Đã cập nhật cài đặt thành công', data: store.data.settings });
});

// Get Git Status
router.get('/git-status', (req, res) => {
  exec('git status --short', { cwd: projectRoot }, (error, stdout) => {
    if (error) {
      return res.json({ success: false, message: error.message, changedFiles: [], clean: false });
    }
    exec('git log -1 --oneline', { cwd: projectRoot }, (err2, lastCommit) => {
      res.json({
        success: true,
        changedFiles: stdout ? stdout.trim().split('\n').filter(Boolean) : [],
        lastCommit: lastCommit ? lastCommit.trim() : '',
        clean: !stdout.trim()
      });
    });
  });
});

// Execute Git Push
router.post('/git-push', (req, res) => {
  const commitMsg = (req.body && req.body.message && req.body.message.trim())
    ? req.body.message.trim().replace(/"/g, '\\"')
    : `Cap nhat he thong Tap Take Go - ${new Date().toISOString()}`;

  const cmd = `git add -A && git commit -m "${commitMsg}" && git push origin main`;
  exec(cmd, { cwd: projectRoot }, (error, stdout, stderr) => {
    if (error) {
      console.error('[Git Push Error]', error, stderr);
      return res.status(500).json({
        success: false,
        message: 'Lỗi khi đẩy lên GitHub: ' + (stderr || error.message),
        output: stderr || stdout
      });
    }
    res.json({
      success: true,
      message: 'Đã đẩy mã nguồn lên GitHub thành công!',
      output: stdout || stderr
    });
  });
});

export default router;
