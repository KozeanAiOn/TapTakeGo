import express from 'express';
import store from '../db/store.js';
import { processScan, getGateState, normalizeUID, resetCooldown, updateRfidMqttStatus } from '../services/gateService.js';
import { emitRealtime } from '../services/cartService.js';
import { hashPassword, requireAdmin, requireDeviceOrAdmin } from '../utils/security.js';

const router = express.Router();
const guardHardwareDevice = requireDeviceOrAdmin(() => store.data.settings?.device_api_key);

// 1. Scan RFID Card (Supports { uid, source } or { rfid_card_id })
router.post('/scan', guardHardwareDevice, async (req, res) => {
  try {
    const uid = req.body.uid || req.body.rfid_card_id || req.body.card_id;
    const source = req.body.source || 'RFID';
    if (!uid) {
      return res.status(400).json({ ok: false, error: 'Thiếu mã thẻ uid (VD: 4F BC 4B 41)' });
    }
    if (req.body.device_id || req.body.reader_id || source === 'WIFI_HTTP') {
      updateRfidMqttStatus({
        device_id: req.body.device_id || req.body.reader_id || 'RFID_GATE_01',
        online: true,
        rfid_ready: true,
        mode: req.body.mode || 'HTTPS',
        ip: req.body.ip || ''
      });
    }
    const result = await processScan({ uid, source });
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    console.error('[Gate API Error]', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 1b. Wireless ESP32 RFID reader heartbeat over Wi-Fi HTTPS (when outside LAN MQTT)
router.post('/reader-status', guardHardwareDevice, (req, res) => {
  try {
    const status = updateRfidMqttStatus(req.body || {});
    return res.json({ ok: true, status });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 2. Get full gate state (customers, visits, events, cooldowns)
router.get('/state', requireAdmin, (req, res) => {
  try {
    const state = getGateState();
    return res.json(state);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 2b. Check if an RFID UID is available for account registration
function checkRfidAvailability(req, res) {
  const rawUid = req.params.uid || req.body?.uid || req.body?.rfid_card_id || '';
  const normUid = normalizeUID(String(rawUid));
  if (!normUid) {
    return res.status(400).json({ ok: false, message: 'Mã UID thẻ RFID không hợp lệ' });
  }
  const existing = store.data.users.find(
    (u) => normalizeUID(u.rfid_card_id) === normUid
  );
  return res.json({
    ok: true,
    uid: normUid,
    available: !existing,
    assignedTo: existing ? existing.name : null,
    assignedPhone: existing ? existing.phone_number : null
  });
}

router.get('/check-uid/:uid', checkRfidAvailability);
router.post('/check-uid', checkRfidAvailability);

// 3. Register a new RFID card / customer (Admin)
router.post('/customers', requireAdmin, (req, res) => {
  try {
    const { name, uid, phone_number, note } = req.body;
    const normUid = normalizeUID(uid);
    if (!name || !normUid) {
      return res.status(400).json({ ok: false, error: 'Cần có họ tên và mã UID thẻ hợp lệ' });
    }

    const existingUid = store.data.users.find((u) => normalizeUID(u.rfid_card_id) === normUid);
    if (existingUid) {
      return res.status(409).json({ ok: false, error: `Mã UID ${normUid} đã được gán cho ${existingUid.name}` });
    }

    const newUser = {
      _id: 'usr_' + Date.now().toString(36),
      name: name.trim(),
      phone_number: (phone_number || ('09' + Math.floor(10000000 + Math.random() * 90000000))).trim(),
      password: hashPassword('123'),
      rfid_card_id: normUid,
      role: 'customer',
      is_in_store: false,
      note: (note || '').trim(),
      created_at: new Date().toISOString()
    };

    store.data.users.push(newUser);
    store.saveData();

    emitRealtime('users_status_updated');

    return res.status(201).json({ ok: true, customer: newUser });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 4. Update customer / RFID card (Admin)
router.put('/customers/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { name, uid, phone_number, note } = req.body;

    const user = store.data.users.find((u) => u._id === id || normalizeUID(u.rfid_card_id) === normalizeUID(id));
    if (!user) {
      return res.status(404).json({ ok: false, error: 'Không tìm thấy người dùng' });
    }

    if (uid) {
      const normUid = normalizeUID(uid);
      const conflict = store.data.users.find(
        (u) => u._id !== user._id && normalizeUID(u.rfid_card_id) === normUid
      );
      if (conflict) {
        return res.status(409).json({ ok: false, error: `UID ${normUid} đã được gán cho ${conflict.name}` });
      }
      user.rfid_card_id = normUid;
    }

    if (name) user.name = name.trim();
    if (phone_number) user.phone_number = phone_number.trim();
    if (note !== undefined) user.note = note.trim();

    store.saveData();
    emitRealtime('users_status_updated');

    return res.json({ ok: true, customer: user });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 5. Delete customer card (Admin)
router.delete('/customers/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const index = store.data.users.findIndex((u) => u._id === id || normalizeUID(u.rfid_card_id) === normalizeUID(id));
    if (index === -1) {
      return res.status(404).json({ ok: false, error: 'Không tìm thấy thẻ/khách hàng' });
    }

    const removed = store.data.users.splice(index, 1);
    store.saveData();
    emitRealtime('users_status_updated');

    return res.json({ ok: true, deleted: removed[0] });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 6. Reset cooldown (Admin only)
router.post('/reset-cooldown', requireAdmin, (req, res) => {
  const { uid } = req.body || {};
  resetCooldown(uid || null);
  return res.json({ ok: true, message: uid ? `Đã đặt lại bộ đếm cho ${uid}` : 'Đã xóa bộ đếm toàn bộ thẻ' });
});

// 7. Clear RFID scan event log history (Admin)
router.delete('/events', requireAdmin, (req, res) => {
  const count = (store.data.gateEvents || []).length;
  store.data.gateEvents = [];
  store.saveData();
  emitRealtime('gate_events_cleared');
  return res.json({ ok: true, removed: count, message: `Đã xóa ${count} dòng nhật ký quẹt thẻ` });
});

// 8. Export visits CSV (Admin)
router.get('/export.csv', requireAdmin, (req, res) => {
  try {
    const visits = store.data.gateVisits || [];
    const header = ['Lượt', 'Mã khách', 'Tên khách', 'UID', 'Giờ quét vào', 'Giờ quét ra', 'Trạng thái', 'Nguồn'];
    const rows = visits.map((v) => [
      v.id,
      v.customerId,
      `"${(v.customerName || '').replace(/"/g, '""')}"`,
      `"${v.uid}"`,
      v.entryAt || '',
      v.exitAt || '',
      v.exitAt ? 'Đã ra' : 'Đang ở trong',
      v.entrySource || ''
    ]);
    const csvContent = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="tap-take-go-gate-history.csv"');
    return res.send(csvContent);
  } catch (err) {
    return res.status(500).send('Lỗi xuất CSV: ' + err.message);
  }
});

export default router;
