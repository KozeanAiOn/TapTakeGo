import React, { useState, useEffect, useRef } from 'react';
import {
  apiFetch,
  getAuthToken,
  resolveApiUrl,
  formatVND,
  socket,
  resolveImageUrl,
  PRODUCT_PLACEHOLDER_IMAGE
} from '../services/api';
import RfidRegisterModal from './RfidRegisterModal';
import AdminDashboardTab from './admin/AdminDashboardTab';
import AdminProductsTab from './admin/AdminProductsTab';
import AdminOrdersTab from './admin/AdminOrdersTab';
import AdminSettingsTab from './admin/AdminSettingsTab';
import AdminCustomersTab from './admin/AdminCustomersTab';
import AdminRfidGateTab from './admin/AdminRfidGateTab';
import AdminAiCameraTab from './admin/AdminAiCameraTab';
import { 
  LayoutDashboard, 
  Package, 
  Layers, 
  FileText, 
  Settings as SettingsIcon, 
  Plus, 
  Trash2, 
  Edit3, 
  AlertTriangle, 
  CheckCircle, 
  RefreshCw, 
  DollarSign, 
  Users, 
  TrendingUp, 
  Save, 
  RotateCcw,
  Sparkles,
  Key,
  Shield,
  ShieldCheck,
  UserPlus,
  Scale,
  Sliders,
  Grid,
  Cpu,
  X,
  Radio,
  Camera,
  Video,
  SlidersHorizontal,
  CheckCircle2,
  Activity,
  Wifi,
  CreditCard,
  Upload,
  Image as ImageIcon,
  Clock,
  DoorOpen
} from 'lucide-react';

export default function AdminPortal() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [products, setProducts] = useState([]);
  const [shelves, setShelves] = useState([]);
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [allAccounts, setAllAccounts] = useState([]);
  const [showAddAccountModal, setShowAddAccountModal] = useState(false);
  const [addAccountScan, setAddAccountScan] = useState(null);
  const [selectedCustomerHistory, setSelectedCustomerHistory] = useState(null);
  const [customerDetailTab, setCustomerDetailTab] = useState('all'); // 'all' | 'visits' | 'payments' | 'complaints'
  const [settings, setSettings] = useState(null);
  const [activeShopperCount, setActiveShopperCount] = useState(0);
  const [activeCarts, setActiveCarts] = useState([]);
  const [webhookLogs, setWebhookLogs] = useState([]);
  const [enrollingFaceUserId, setEnrollingFaceUserId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Physical Shelves & 3x3 Slot Management State
  const [physicalShelves, setPhysicalShelves] = useState([
    { id: 'SHELF_01', name: 'Kệ Hàng Số 1', rows: 3, cols: 3 }
  ]);
  const [selectedShelfId, setSelectedShelfId] = useState('SHELF_01');
  const [slotModalData, setSlotModalData] = useState(null); // When not null, opens 3x3 slot config modal
  const [showAddPhysicalShelfModal, setShowAddPhysicalShelfModal] = useState(false);
  const [newPhysicalShelfName, setNewPhysicalShelfName] = useState('');
  const [restockModalSlot, setRestockModalSlot] = useState(null);
  const [restockUnits, setRestockUnits] = useState(1);
  const [restockMode, setRestockMode] = useState('add');

  // Real-time Loadcell Telemetry & Browser Web Serial (USB ESP32) State
  const [sensorReadings, setSensorReadings] = useState({});
  const [scaleAcks, setScaleAcks] = useState({});
  const [calibModal, setCalibModal] = useState(null);
  const [usbCalibGrams, setUsbCalibGrams] = useState('391');
  const calibDialogRef = useRef(null);
  const [offlineAlerts, setOfflineAlerts] = useState([]);
  const [mismatchAlerts, setMismatchAlerts] = useState([]);
  const [fusionAlerts, setFusionAlerts] = useState([]);
  const mismatchSlotsRef = useRef(new Set());
  const [usbTargetSlotId, setUsbTargetSlotId] = useState('KH1_1');
  const [usbConnected, setUsbConnected] = useState(false);
  const [usbConnecting, setUsbConnecting] = useState(false);
  const [usbLastLog, setUsbLastLog] = useState(null);
  const [usbError, setUsbError] = useState('');
  const usbPortRef = useRef(null);
  const usbReaderRef = useRef(null);
  const usbKeepReadingRef = useRef(false);
  const usbTargetSlotRef = useRef('KH1_1');

  // RFID Gate & Web Serial State (Integrated from TAP GATE RFID)
  const [gateData, setGateData] = useState({
    customers: [],
    visits: [],
    events: [],
    cooldowns: {},
    counts: { totalCustomers: 0, inside: 0, todayScans: 0 }
  });
  const [rfidPortConnected, setRfidPortConnected] = useState(false);
  const [rfidPortConnecting, setRfidPortConnecting] = useState(false);
  const [rfidLastScan, setRfidLastScan] = useState(null);
  const [lastScannedUid, setLastScannedUid] = useState('');
  const [rfidError, setRfidError] = useState('');
  const [showAddCardModal, setShowAddCardModal] = useState(false);
  const [showEditCardModal, setShowEditCardModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerPhone, setEditCustomerPhone] = useState('');
  const [editCardUid, setEditCardUid] = useState('');
  const [newCardForm, setNewCardForm] = useState({ name: '', uid: '', phone_number: '', note: '' });
  const [gateSearchQuery, setGateSearchQuery] = useState('');
  const rfidPortRef = useRef(null);
  const rfidReaderRef = useRef(null);
  const rfidKeepReadingRef = useRef(false);
  const rfidCaptureTargetRef = useRef(null); // 'add_account' | 'add_card' | 'edit_card' | null

  // Camera AI State (Integrated from C:\yolo_shelf)
  const [aiState, setAiState] = useState({
    running: false,
    streamUrl: '/api/ai/video_feed',
    personStreamUrl: '/api/ai/video_feed_person',
    fps: 0,
    person_fps: 0,
    resolution: [1280, 720],
    person_resolution: [640, 480],
    device: '0',
    source: 2,
    source_profile: 'iriun',
    dual_cam: true,
    person_source: 3,
    person_profile: 'usb',
    shelf_mirror: false,
    shelf_flip_v: false,
    person_mirror: true,
    person_flip_v: false,
    cross_cam_invert: false,
    model_mode: 'both',
    customer_detected: false,
    customer_count: 0,
    store_active_count: 0,
    enrolled_face_count: 0,
    customers_present: [],
    customer_labels: {},
    recent_interactions: [],
    detections_count: 0,
    product_counts: {},
    detections: [],
    available_cameras: []
  });
  const aiFormSyncedRef = useRef(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [editingAiCustomerId, setEditingAiCustomerId] = useState(null);
  const [aiCustomerNameInput, setAiCustomerNameInput] = useState('');
  const [aiConfigForm, setAiConfigForm] = useState({
    source: 'iriun', // 'iriun' | 'usb'
    dual_cam: true,
    person_source: 'usb', // 'iriun' | 'usb'
    mode: 'both',
    conf: 0.35
  });
  const [streamKey, setStreamKey] = useState(Date.now());

  // Form states
  const [productForm, setProductForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    price: '',
    weight_per_unit: '',
    stock: '',
    image: '',
    category: 'Nước giải khát'
  });
  const [editingProductId, setEditingProductId] = useState(null);

  const [shelfForm, setShelfForm] = useState({
    slot_id: '',
    product_id: '',
    current_total_weight: '',
    expected_unit_weight: ''
  });

  const [settingsForm, setSettingsForm] = useState({
    bank_id: 'MB',
    bank_account: '',
    account_name: '',
    sepay_token: '',
    device_api_key: '',
    store_name: '',
    address: '',
    demo_mode_enabled: false
  });

  useEffect(() => {
    fetchAll();

    const onShelfUpdated = (payload) => {
      if (payload?.slot?._id) {
        setShelves((prev) => {
          const idx = prev.findIndex((s) => s._id === payload.slot._id || s.slot_id === payload.slot.slot_id);
          if (idx === -1) {
            fetchShelves();
            return prev;
          }
          const next = [...prev];
          next[idx] = { ...next[idx], ...payload.slot, product: payload.product || next[idx].product };
          return next;
        });
      } else {
        fetchShelves();
      }
    };
    const onSensorReading = (telemetry) => {
      if (telemetry?.slot_id) {
        setSensorReadings((prev) => ({ ...prev, [telemetry.slot_id]: telemetry }));
      }
    };
    const onScaleCommandAck = (ack) => {
      if (!ack?.slot_id) return;
      const slotKey = String(ack.slot_id).trim().toUpperCase();
      setScaleAcks((prev) => ({ ...prev, [slotKey]: ack }));
      if (ack.factor !== undefined && ack.factor !== null) {
        setSensorReadings((prev) => ({
          ...prev,
          [slotKey]: {
            ...(prev[slotKey] || { slot_id: slotKey, weight: ack.weight ?? 0, stable: true }),
            factor: Number(ack.factor),
            unit_weight: ack.unit_weight !== undefined ? Number(ack.unit_weight) : prev[slotKey]?.unit_weight,
            updated_at: ack.received_at || new Date().toISOString()
          }
        }));
      }
      setCalibModal((prev) => {
        if (!prev || prev.slotId !== slotKey) return prev;
        return {
          ...prev,
          factorInput: ack.factor !== undefined && ack.factor !== null ? String(ack.factor) : prev.factorInput,
          feedback: {
            ok: Boolean(ack.ok),
            acked: true,
            via: 'mqtt',
            factor: ack.factor,
            message: ack.message || (ack.ok ? 'ESP32 đã xác nhận thực thi thành công!' : 'ESP32 báo lỗi khi hiệu chỉnh.')
          }
        };
      });
    };
    const onPaymentSuccess = () => { fetchOrders(); fetchCustomers(); fetchWebhookLogs(); };
    const onOrdersUpdated = (payload) => {
      fetchOrders();
      fetchWebhookLogs();
      if (payload?.message) setStatusMsg(payload.message);
    };
    const onWebhookLogsUpdated = () => { fetchWebhookLogs(); };
    const onOrdersCleared = () => { fetchOrders(); fetchCustomers(); };
    const onGateEventsCleared = () => { fetchGateState(); };
    const onCartUpdated = () => { fetchActiveShoppers(); fetchCustomers(); };
    const onUsersUpdated = () => { fetchCustomers(); fetchActiveShoppers(); };
    const onGateScan = (payload) => {
      if (payload) {
        setRfidLastScan(payload);
      }
      fetchGateState();
      fetchCustomers();
      fetchActiveShoppers();
      if (payload?.message) {
        setStatusMsg(payload.message);
      }
    };
    const onRfidMqttStatus = (status) => {
      if (!status) return;
      setGateData((prev) => ({ ...prev, mqttReader: status }));
    };

    const onScaleCameraUnmatched = (payload) => {
      if (!payload) return;
      if (payload.cleared && payload.key) {
        setFusionAlerts((prev) => prev.filter((item) => item.key !== payload.key));
        setStatusMsg('');
        return;
      }
      if (payload.message) {
        const key = payload.key || payload.slot_id || payload.product_name || 'GLOBAL';
        setFusionAlerts((prev) => [
          { ...payload, key },
          ...prev.filter((item) => item.key !== key)
        ].slice(0, 5));
      }
    };

    const playMismatchBeep = () => {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        [0, 0.18].forEach((offset) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(880, now + offset);
          gain.gain.setValueAtTime(0.001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.14, now + offset + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.13);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + 0.14);
        });
        setTimeout(() => ctx.close().catch(() => {}), 500);
      } catch {
        // Ignore browser autoplay restrictions before first user click
      }
    };

    const onWeightMismatchAlert = (payload) => {
      if (!payload?.slot_id) return;
      const slotKey = String(payload.slot_id).trim().toUpperCase();
      if (payload.active) {
        const isNew = !mismatchSlotsRef.current.has(slotKey);
        mismatchSlotsRef.current.add(slotKey);
        setMismatchAlerts((prev) => {
          const filtered = prev.filter((item) => item.slot_id !== slotKey);
          return [{ ...payload, slot_id: slotKey }, ...filtered];
        });
        if (isNew) {
          playMismatchBeep();
          setStatusMsg(
            payload.message || `⚠️ CẢNH BÁO SAI VẬT PHẨM tại ô ${slotKey}!`
          );
        }
      } else {
        const wasActive = mismatchSlotsRef.current.delete(slotKey);
        setMismatchAlerts((prev) => prev.filter((item) => item.slot_id !== slotKey));
        if (wasActive) {
          setStatusMsg(
            payload.message || `✓ Đã hết cảnh báo sai vật phẩm tại ô ${slotKey}.`
          );
        }
      }
    };

    const onSensorHealthAlert = (payload) => {
      if (!payload?.key) return;
      setOfflineAlerts((prev) => {
        const filtered = prev.filter((item) => item.key !== payload.key);
        if (payload.status === 'OFFLINE') {
          return [...filtered, payload];
        }
        return filtered;
      });
      if (payload.message) {
        setStatusMsg(payload.message);
      }
      fetchShelves();
    };

    socket.on('shelf_updated', onShelfUpdated);
    socket.on('sensor_reading', onSensorReading);
    socket.on('scale_command_ack', onScaleCommandAck);
    socket.on('payment_success', onPaymentSuccess);
    socket.on('orders_updated', onOrdersUpdated);
    socket.on('webhook_logs_updated', onWebhookLogsUpdated);
    socket.on('orders_cleared', onOrdersCleared);
    socket.on('gate_events_cleared', onGateEventsCleared);
    socket.on('cart_updated', onCartUpdated);
    socket.on('users_status_updated', onUsersUpdated);
    socket.on('gate_scan_event', onGateScan);
    socket.on('rfid_mqtt_status', onRfidMqttStatus);
    socket.on('scale_camera_unmatched', onScaleCameraUnmatched);
    socket.on('weight_mismatch_alert', onWeightMismatchAlert);
    socket.on('sensor_health_alert', onSensorHealthAlert);

    return () => {
      socket.off('shelf_updated', onShelfUpdated);
      socket.off('sensor_reading', onSensorReading);
      socket.off('scale_command_ack', onScaleCommandAck);
      socket.off('payment_success', onPaymentSuccess);
      socket.off('orders_updated', onOrdersUpdated);
      socket.off('webhook_logs_updated', onWebhookLogsUpdated);
      socket.off('orders_cleared', onOrdersCleared);
      socket.off('gate_events_cleared', onGateEventsCleared);
      socket.off('cart_updated', onCartUpdated);
      socket.off('users_status_updated', onUsersUpdated);
      socket.off('gate_scan_event', onGateScan);
      socket.off('rfid_mqtt_status', onRfidMqttStatus);
      socket.off('scale_camera_unmatched', onScaleCameraUnmatched);
      socket.off('weight_mismatch_alert', onWeightMismatchAlert);
      socket.off('sensor_health_alert', onSensorHealthAlert);
      usbKeepReadingRef.current = false;
      if (usbReaderRef.current) {
        usbReaderRef.current.cancel().catch(() => {});
      }
      if (usbPortRef.current) {
        usbPortRef.current.close().catch(() => {});
      }
      rfidKeepReadingRef.current = false;
      if (rfidReaderRef.current) {
        rfidReaderRef.current.cancel().catch(() => {});
      }
      if (rfidPortRef.current) {
        rfidPortRef.current.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'camera_ai') {
      setStreamKey(Date.now());
      fetchAiStatus();
      const interval = setInterval(fetchAiStatus, 2000);
      return () => clearInterval(interval);
    } else if (activeTab === 'rfid_gate') {
      fetchGateState();
      const interval = setInterval(fetchGateState, 3000);
      return () => clearInterval(interval);
    }
  }, [activeTab]);

  useEffect(() => {
    usbTargetSlotRef.current = (usbTargetSlotId || 'KH1_1').trim().toUpperCase() || 'KH1_1';
  }, [usbTargetSlotId]);

  // Manage native <dialog> lifecycle + closedby="any" fallback for Remote Scale Calibration
  useEffect(() => {
    const dialog = calibDialogRef.current;
    if (!dialog) return;

    if (calibModal) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [calibModal]);

  useEffect(() => {
    const dialog = calibDialogRef.current;
    if (!dialog) return;

    const handleNativeClose = () => {
      dialog.returnValue = '';
      setCalibModal(null);
    };
    dialog.addEventListener('close', handleNativeClose);

    // Fallback for browsers without native <dialog closedby="any"> support (e.g. Safari)
    let cleanupFallback = null;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onPointerDown = (e) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleNativeClose);
      if (cleanupFallback) cleanupFallback();
    };
  }, []);

  useEffect(() => {
    if (showAddAccountModal) rfidCaptureTargetRef.current = 'add_account';
    else if (showEditCardModal) rfidCaptureTargetRef.current = 'edit_card';
    else if (showAddCardModal) rfidCaptureTargetRef.current = 'add_card';
    else rfidCaptureTargetRef.current = null;
  }, [showAddAccountModal, showEditCardModal, showAddCardModal]);

  const fetchAll = async () => {
    setLoading(true);
    await Promise.all([
      fetchProducts(),
      fetchShelves(),
      fetchOrders(),
      fetchSettings(),
      fetchActiveShoppers(),
      fetchCustomers(),
      fetchGateState(),
      fetchAiStatus(),
      fetchSystemHealth(),
      fetchWebhookLogs()
    ]);
    setLoading(false);
  };

  const fetchSystemHealth = async () => {
    try {
      const res = await apiFetch('/shelves/health');
      if (res && Array.isArray(res.offlineDevices)) {
        setOfflineAlerts(res.offlineDevices);
      }
      if (res && Array.isArray(res.mismatchAlerts)) {
        mismatchSlotsRef.current = new Set(
          res.mismatchAlerts.map((a) => String(a.slot_id || '').trim().toUpperCase()).filter(Boolean)
        );
        setMismatchAlerts(res.mismatchAlerts);
      }
      if (res && Array.isArray(res.fusionAlerts)) {
        setFusionAlerts(res.fusionAlerts);
      }
    } catch (e) {
      console.warn('Error fetching system health:', e);
    }
  };

  const fetchGateState = async () => {
    try {
      const res = await apiFetch('/gate/state');
      if (res && res.ok) {
        setGateData(res);
      }
    } catch (e) {
      console.warn('Error fetching gate state:', e);
    }
  };

  const handleSerialUid = async (rawUid) => {
    const cleanUid = String(rawUid || '').trim().toUpperCase();
    if (!cleanUid) return;
    setLastScannedUid(cleanUid);
    const target = rfidCaptureTargetRef.current;
    if (target === 'add_account') {
      setAddAccountScan({ uid: cleanUid, seq: Date.now() + Math.random() });
      setStatusMsg(`✓ Đã nhận thẻ RFID "${cleanUid}" cho đăng ký tài khoản!`);
      return;
    }
    if (target === 'edit_card') {
      setEditCardUid(cleanUid);
      setStatusMsg(`✓ Đã quét thẻ mới "${cleanUid}" vào form cập nhật!`);
      return;
    }
    if (target === 'add_card') {
      setNewCardForm((prev) => ({ ...prev, uid: cleanUid }));
      setStatusMsg(`✓ Đã tự điền mã thẻ "${cleanUid}"!`);
      return;
    }
    await handleScanCard(cleanUid, 'RFID_USB');
  };

  const handleScanCard = async (uid, source = 'RFID') => {
    try {
      setRfidError('');
      if (uid) setLastScannedUid(String(uid).trim().toUpperCase());
      const res = await apiFetch('/gate/scan', {
        method: 'POST',
        body: JSON.stringify({ uid, source })
      });
      if (res && res.ok) {
        setRfidLastScan(res);
        if (res.ignored) {
          setStatusMsg(`⏳ ${res.message}`);
        } else {
          setStatusMsg(`✓ ${res.notice || 'Quét thẻ thành công'}`);
        }
        fetchGateState();
        fetchActiveShoppers();
        fetchCustomers();
      } else {
        setRfidError(res.error || 'Lỗi quét thẻ');
      }
    } catch (e) {
      setRfidError(e.message);
    }
  };

  const connectRfidSerial = async () => {
    if (!('serial' in navigator)) {
      setRfidError('Trình duyệt không hỗ trợ Web Serial. Hãy sử dụng Chrome hoặc Edge trên máy tính Windows.');
      return;
    }
    try {
      setRfidPortConnecting(true);
      setRfidError('');
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });
      rfidPortRef.current = port;
      rfidKeepReadingRef.current = true;
      setRfidPortConnected(true);
      setRfidPortConnecting(false);
      setStatusMsg('✓ Đã kết nối Cổng RFID USB (115200 baud). Hãy đưa thẻ RFID đến gần đầu đọc!');
      readRfidSerial(port);
    } catch (err) {
      setRfidPortConnecting(false);
      if (err.name !== 'NotFoundError') {
        setRfidError('Không mở được cổng COM: ' + err.message + ' (Đảm bảo đã đóng Serial Monitor trong Arduino IDE)');
      }
    }
  };

  const readRfidSerial = async (port) => {
    rfidKeepReadingRef.current = true;
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      const reader = port.readable.getReader();
      rfidReaderRef.current = reader;

      while (rfidKeepReadingRef.current) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const parsed = JSON.parse(line);
            if (parsed.uid) {
              await handleSerialUid(parsed.uid);
            }
          } catch {
            if (/^[0-9A-Fa-f\s]{8,24}$/.test(line)) {
              await handleSerialUid(line);
            }
          }
        }
      }
    } catch (e) {
      if (rfidKeepReadingRef.current) {
        setRfidError('Mất kết nối cổng RFID: ' + e.message);
      }
    } finally {
      try {
        if (rfidReaderRef.current) {
          await rfidReaderRef.current.cancel();
          rfidReaderRef.current.releaseLock();
          rfidReaderRef.current = null;
        }
      } catch {}
      try {
        if (rfidPortRef.current) {
          await rfidPortRef.current.close();
          rfidPortRef.current = null;
        }
      } catch {}
      setRfidPortConnected(false);
    }
  };

  const disconnectRfidSerial = async () => {
    rfidKeepReadingRef.current = false;
    try {
      if (rfidReaderRef.current) {
        await rfidReaderRef.current.cancel();
        rfidReaderRef.current.releaseLock();
        rfidReaderRef.current = null;
      }
    } catch {}
    try {
      if (rfidPortRef.current) {
        await rfidPortRef.current.close();
        rfidPortRef.current = null;
      }
    } catch {}
    setRfidPortConnected(false);
    setStatusMsg('Đã ngắt kết nối cổng RFID USB');
  };

  const handleRegisterCardSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/gate/customers', {
        method: 'POST',
        body: JSON.stringify(newCardForm)
      });
      if (res.ok) {
        setStatusMsg(`✓ Đã đăng ký thẻ ${newCardForm.uid} cho ${newCardForm.name}!`);
        setShowAddCardModal(false);
        setNewCardForm({ name: '', uid: '', phone_number: '', note: '' });
        fetchGateState();
        fetchCustomers();
      }
    } catch (err) {
      alert('Lỗi đăng ký thẻ: ' + err.message);
    }
  };

  const handleDeleteCard = async (id, name) => {
    if (!window.confirm(`Bạn có chắc muốn xóa thẻ RFID của "${name}"?`)) return;
    try {
      await apiFetch(`/gate/customers/${id}`, { method: 'DELETE' });
      setStatusMsg(`Đã xóa thẻ của ${name}`);
      fetchGateState();
      fetchCustomers();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleEditCardSubmit = async (e) => {
    e.preventDefault();
    if (!editingCustomer) return;
    try {
      const res = await apiFetch(`/gate/customers/${editingCustomer.id}`, {
        method: 'PUT',
        body: JSON.stringify({ 
          name: editCustomerName.trim(),
          phone_number: editCustomerPhone.trim(),
          uid: editCardUid.trim() 
        })
      });
      if (res && res.ok) {
        setStatusMsg(`✓ Đã cập nhật khách hàng "${editCustomerName.trim()}" (SĐT: ${editCustomerPhone.trim()}, UID: ${editCardUid.trim()})`);
        setShowEditCardModal(false);
        fetchGateState();
        fetchCustomers();
      } else {
        alert(res.error || 'Lỗi cập nhật');
      }
    } catch (err) {
      alert('Lỗi cập nhật: ' + err.message);
    }
  };

  const fetchAiStatus = async () => {
    try {
      const res = await apiFetch('/ai/status');
      if (res && res.success) {
        setAiState({
          running: res.running,
          streamUrl: res.streamUrl || '/api/ai/video_feed',
          personStreamUrl: res.personStreamUrl || '/api/ai/video_feed_person',
          fps: res.stats?.fps || 0,
          person_fps: res.stats?.person_fps || 0,
          resolution: res.stats?.resolution || [1280, 720],
          person_resolution: res.stats?.person_resolution || [640, 480],
          device: res.stats?.device || '0',
          source: res.stats?.source ?? 2,
          source_profile: res.stats?.source_profile || 'iriun',
          dual_cam: res.stats?.dual_cam ?? Boolean(res.config?.dual_cam),
          person_source: res.stats?.person_source ?? res.config?.person_source ?? 3,
          person_profile: res.stats?.person_profile || 'usb',
          shelf_mirror: Boolean(res.stats?.shelf_mirror ?? res.config?.shelf_mirror ?? false),
          shelf_flip_v: Boolean(res.stats?.shelf_flip_v ?? res.config?.shelf_flip_v ?? false),
          person_mirror: Boolean(res.stats?.person_mirror ?? res.config?.person_mirror ?? true),
          person_flip_v: Boolean(res.stats?.person_flip_v ?? res.config?.person_flip_v ?? false),
          cross_cam_invert: Boolean(res.stats?.cross_cam_invert ?? res.config?.cross_cam_invert ?? false),
          model_mode: res.stats?.model_mode || 'both',
          customer_detected: Boolean(res.stats?.customer_detected),
          customer_count: res.stats?.customer_count || 0,
          store_active_count: res.stats?.store_active_count ?? 0,
          enrolled_face_count: res.stats?.enrolled_face_count ?? 0,
          customers_present: res.stats?.customers_present || [],
          customer_labels: res.stats?.customer_labels || {},
          recent_interactions: res.stats?.recent_interactions || [],
          detections_count: res.stats?.detections_count || 0,
          product_counts: res.stats?.product_counts || {},
          detections: res.stats?.detections || [],
          available_cameras: Array.isArray(res.stats?.available_cameras)
            ? res.stats.available_cameras
            : []
        });
        if (res.running && !aiFormSyncedRef.current) {
          aiFormSyncedRef.current = true;
          const normalizeProfile = (prof, fallback) =>
            prof === 'iriun' || prof === 'usb' ? prof : fallback;
          setAiConfigForm((prev) => ({
            ...prev,
            source: normalizeProfile(res.stats?.source_profile, prev.source),
            dual_cam: res.stats?.dual_cam ?? prev.dual_cam,
            person_source: normalizeProfile(res.stats?.person_profile, prev.person_source),
            mode: res.stats?.model_mode || prev.mode
          }));
        }
      }
    } catch (e) {
      // silently handle
    }
  };

  const toggleAi = async () => {
    setAiLoading(true);
    try {
      if (aiState.running) {
        await apiFetch('/ai/stop', { method: 'POST' });
        setAiState((prev) => ({
          ...prev,
          running: false,
          fps: 0,
          person_fps: 0,
          customer_detected: false,
          customer_count: 0,
          detections_count: 0,
          detections: [],
          product_counts: {}
        }));
        setStatusMsg('Đã tắt Camera AI và giải phóng camera!');
      } else {
        const res = await apiFetch('/ai/start', {
          method: 'POST',
          body: JSON.stringify(aiConfigForm)
        });
        setStreamKey(Date.now());
        setStatusMsg(res.message || 'Đã khởi động Camera AI');
      }
      setTimeout(fetchAiStatus, 800);
    } catch (e) {
      setStatusMsg('Lỗi Camera AI: ' + e.message);
    } finally {
      setAiLoading(false);
    }
  };

  const applyAiConfig = async () => {
    try {
      await apiFetch('/ai/control', {
        method: 'POST',
        body: JSON.stringify(aiConfigForm)
      });
      setStreamKey(Date.now());
      setStatusMsg('Đã cập nhật cấu hình Camera AI');
      setTimeout(fetchAiStatus, 500);
    } catch (e) {
      setStatusMsg('Lỗi cập nhật: ' + e.message);
    }
  };

  const toggleCameraFlip = async (field) => {
    const nextVal = !Boolean(aiState[field]);
    setAiState((prev) => ({ ...prev, [field]: nextVal }));
    try {
      await apiFetch('/ai/control', {
        method: 'POST',
        body: JSON.stringify({ [field]: nextVal })
      });
      const labels = {
        shelf_mirror: 'Lật ngang Cam Kệ',
        shelf_flip_v: 'Lật dọc Cam Kệ',
        person_mirror: 'Lật ngang Cam Khách',
        person_flip_v: 'Lật dọc Cam Khách'
      };
      showNotice(`${labels[field] || 'Flip camera'}: ${nextVal ? 'BẬT' : 'TẮT'}`);
      setTimeout(fetchAiStatus, 300);
    } catch (e) {
      setStatusMsg('Lỗi lật camera: ' + e.message);
    }
  };

  const saveAiCustomerLabel = async (customerId, customerName, userId = null) => {
    try {
      const res = await apiFetch('/ai/label-customer', {
        method: 'POST',
        body: JSON.stringify({ customer_id: customerId, customer_name: customerName, user_id: userId })
      });
      if (res && res.success) {
        setAiState((prev) => ({
          ...prev,
          customer_labels: res.customer_labels || prev.customer_labels
        }));
        setEditingAiCustomerId(null);
        setAiCustomerNameInput('');
        setStatusMsg(customerName ? `Đã gán tên "${customerName}" cho ${customerId}` : `Đã xóa tên tùy chỉnh của ${customerId}`);
        setTimeout(fetchAiStatus, 300);
      }
    } catch (e) {
      setStatusMsg('Lỗi gán tên khách: ' + e.message);
    }
  };

  const resetAiCustomers = async () => {
    try {
      const res = await apiFetch('/ai/reset-customers', { method: 'POST' });
      if (res && res.success) {
        setAiState((prev) => ({
          ...prev,
          customer_labels: {},
          customers_present: [],
          recent_interactions: []
        }));
        setEditingAiCustomerId(null);
        setAiCustomerNameInput('');
        setStatusMsg(res.message || 'Đã làm mới toàn bộ ID khách hàng');
        setTimeout(fetchAiStatus, 300);
      }
    } catch (e) {
      setStatusMsg('Lỗi làm mới ID: ' + e.message);
    }
  };

  const fetchCustomers = async () => {
    try {
      const res = await apiFetch('/auth/customers-monitoring');
      if (res.data) {
        setCustomers(res.data);
        setSelectedCustomerHistory((prev) =>
          prev ? (res.data.find((c) => c._id === prev._id) || prev) : null
        );
      }
      if (res.all_accounts) setAllAccounts(res.all_accounts);
    } catch (err) {
      console.warn('Error fetching customer monitoring:', err);
    }
  };

  const openCustomerDetail = (cust) => {
    if (!cust) return;
    setCustomerDetailTab('all');
    setSelectedCustomerHistory(cust);
  };

  const handleResolveComplaint = async (complaintId) => {
    const note = window.prompt('Nhập ghi chú phản hồi cho khách hàng (tùy chọn):', 'Quản lý đã kiểm tra và xử lý xong.');
    if (note === null) return;
    try {
      await apiFetch(`/auth/complaints/${complaintId}/resolve`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'Resolved', admin_note: note })
      });
      showNotice('Đã cập nhật trạng thái khiếu nại!');
      fetchCustomers();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleResetUserPassword = async (userId, userName) => {
    const newPass = window.prompt(`Nhập mật khẩu mới cho tài khoản ${userName}:`, '123456');
    if (!newPass) return;
    try {
      await apiFetch(`/auth/users/${userId}/update-password`, {
        method: 'PUT',
        body: JSON.stringify({ password: newPass })
      });
      showNotice(`Đã đổi mật khẩu cho ${userName} thành: ${newPass}`);
      fetchCustomers();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteUser = async (userId, userName) => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa tài khoản "${userName}"?`)) return;
    try {
      await apiFetch(`/auth/users/${userId}`, { method: 'DELETE' });
      showNotice(`Đã xóa tài khoản ${userName}`);
      fetchCustomers();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleClearOrders = async () => {
    if (orders.length === 0) return;
    if (!window.confirm(`Xóa toàn bộ ${orders.length} dòng trong bảng đơn hàng / lịch sử thanh toán?`)) return;
    try {
      const res = await apiFetch('/orders', { method: 'DELETE' });
      setOrders([]);
      showNotice(res.message || 'Đã xóa toàn bộ lịch sử thanh toán');
      fetchCustomers();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleClearGateEvents = async () => {
    if (!gateData.events || gateData.events.length === 0) return;
    if (!window.confirm(`Xóa toàn bộ ${gateData.events.length} dòng nhật ký quẹt thẻ?`)) return;
    try {
      const res = await apiFetch('/gate/events', { method: 'DELETE' });
      showNotice(res.message || 'Đã xóa nhật ký quẹt thẻ');
      fetchGateState();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleExportGateCsv = async () => {
    try {
      const token = getAuthToken();
      const resp = await fetch(resolveApiUrl('/gate/export.csv'), {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.message || `Lỗi xuất CSV (${resp.status})`);
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tap-take-go-gate-history.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showNotice('Đã xuất lịch sử quẹt thẻ CSV!');
    } catch (err) {
      alert(err.message || 'Không thể xuất file CSV');
    }
  };

  const fetchProducts = async () => {
    try {
      const res = await apiFetch('/products');
      if (res.data) setProducts(res.data);
    } catch (err) {
      console.warn(err);
    }
  };

  const fetchShelves = async () => {
    try {
      const res = await apiFetch('/shelves');
      if (res.data) setShelves(res.data);
      if (res.sensorReadings) setSensorReadings(res.sensorReadings);
      if (Array.isArray(res.mismatchAlerts)) {
        mismatchSlotsRef.current = new Set(
          res.mismatchAlerts.map((a) => String(a.slot_id || '').trim().toUpperCase()).filter(Boolean)
        );
        setMismatchAlerts(res.mismatchAlerts);
      }
      if (Array.isArray(res.physicalShelves) && res.physicalShelves.length > 0) {
        setPhysicalShelves(res.physicalShelves);
        setSelectedShelfId((prev) =>
          res.physicalShelves.some((ps) => ps.id === prev) ? prev : res.physicalShelves[0].id
        );
      }
    } catch (err) {
      console.warn(err);
    }
  };

  const disconnectUsbScale = async () => {
    usbKeepReadingRef.current = false;
    try {
      if (usbReaderRef.current) {
        await usbReaderRef.current.cancel();
        usbReaderRef.current.releaseLock();
        usbReaderRef.current = null;
      }
    } catch {}
    try {
      if (usbPortRef.current) {
        await usbPortRef.current.close();
        usbPortRef.current = null;
      }
    } catch {}
    setUsbConnected(false);
    setUsbConnecting(false);
  };

  const sendUsbCommand = async (cmd) => {
    const port = usbPortRef.current;
    if (!port?.writable) return false;
    try {
      const writer = port.writable.getWriter();
      await writer.write(new TextEncoder().encode(`${cmd}\n`));
      writer.releaseLock();
      showNotice(`Đã gửi lệnh "${cmd}" xuống ESP32 qua USB!`);
      return true;
    } catch (err) {
      setUsbError(`Không gửi được lệnh xuống ESP32: ${err.message}`);
      return false;
    }
  };

  const openScaleCalibModal = (slotId, slotObj = null) => {
    const cleanSlotId = String(slotId || usbTargetSlotId || 'KH1_1').trim().toUpperCase() || 'KH1_1';
    const matchedSlot = slotObj || shelves.find((s) => s.slot_id === cleanSlotId) || null;
    const live = sensorReadings[cleanSlotId] || null;
    const defaultGrams =
      matchedSlot?.product?.weight_per_unit ||
      matchedSlot?.expected_unit_weight ||
      live?.unit_weight ||
      391;
    const productName = matchedSlot?.product?.name || '';
    const slotLabel = matchedSlot
      ? `Ô ${String(matchedSlot.slot_number || 1).padStart(2, '0')}${productName ? ` · ${productName}` : ''}`
      : 'Cân vật lý độc lập';

    setCalibModal({
      slotId: cleanSlotId,
      slotLabel,
      productUnitWeight: matchedSlot?.product?.weight_per_unit || matchedSlot?.expected_unit_weight || null,
      grams: String(Number(defaultGrams) || 391),
      driftTargetGrams: String(
        matchedSlot && (matchedSlot.product?.weight_per_unit || matchedSlot.expected_unit_weight) && live?.weight > 20
          ? Math.max(0, Math.round(live.weight / (matchedSlot.product?.weight_per_unit || matchedSlot.expected_unit_weight)) * (matchedSlot.product?.weight_per_unit || matchedSlot.expected_unit_weight))
          : 0
      ),
      factorInput: live?.factor !== undefined && live?.factor !== null ? String(live.factor) : '',
      syncUnitWeight: false,
      sending: false,
      feedback: scaleAcks[cleanSlotId]
        ? {
            ok: Boolean(scaleAcks[cleanSlotId].ok),
            acked: true,
            via: 'mqtt',
            factor: scaleAcks[cleanSlotId].factor,
            message: `Phản hồi gần nhất: ${scaleAcks[cleanSlotId].message || scaleAcks[cleanSlotId].command || 'OK'}`
          }
        : null
    });
  };

  const handleRemoteScaleCommand = async (action, overrides = {}) => {
    if (!calibModal) return;
    const slotId = calibModal.slotId;
    const gramsVal = Number(overrides.grams !== undefined ? overrides.grams : calibModal.grams);
    const factorVal = Number(overrides.factor !== undefined ? overrides.factor : calibModal.factorInput);
    const syncUnit = overrides.syncUnitWeight !== undefined ? overrides.syncUnitWeight : calibModal.syncUnitWeight;

    let rawCmd = '';
    const body = { action };
    if (action === 'tare') {
      rawCmd = 't';
    } else if (action === 'hxreset') {
      rawCmd = 'hxreset';
    } else if (action === 'reboot') {
      if (!window.confirm(`Khởi động lại bo ESP32 của cân ${slotId} từ xa? (Cân sẽ tự kết nối lại sau 3–5 giây)`)) return;
      rawCmd = 'reboot';
    } else if (action === 'fix_drift') {
      const targetG = Number(overrides.grams !== undefined ? overrides.grams : calibModal.driftTargetGrams);
      if (!Number.isFinite(targetG) || targetG < 0 || targetG > 50000) {
        setCalibModal((prev) => prev ? {
          ...prev,
          feedback: { ok: false, message: 'Khối lượng thật để khử trôi phải từ 0g đến 50.000g!' }
        } : prev);
        return;
      }
      rawCmd = `w ${Number(targetG.toFixed(2))}`;
      body.grams = targetG;
    } else if (action === 'calibrate') {
      if (!Number.isFinite(gramsVal) || gramsVal <= 0 || gramsVal > 50000) {
        setCalibModal((prev) => prev ? {
          ...prev,
          feedback: { ok: false, message: 'Vui lòng nhập khối lượng vật mẫu hợp lệ (lớn hơn 0g)!' }
        } : prev);
        return;
      }
      rawCmd = `c ${Number(gramsVal.toFixed(2))}`;
      body.grams = gramsVal;
      body.sync_unit_weight = Boolean(syncUnit);
    } else if (action === 'set_factor') {
      if (!Number.isFinite(factorVal) || Math.abs(factorVal) < 50 || Math.abs(factorVal) > 100000) {
        setCalibModal((prev) => prev ? {
          ...prev,
          feedback: { ok: false, message: 'Hệ số hiệu chuẩn phải có trị tuyệt đối từ 50 đến 100.000!' }
        } : prev);
        return;
      }
      rawCmd = `cal ${Number(factorVal.toFixed(2))}`;
      body.factor = factorVal;
    } else if (action === 'reset') {
      if (!window.confirm(`Đặt lại hệ số cân ${slotId} về mặc định 420.0?`)) return;
      rawCmd = 'r';
    } else if (action === 'info') {
      rawCmd = 'i';
    }

    setCalibModal((prev) => prev ? { ...prev, sending: true, feedback: null } : prev);
    const usbMatchesSlot = usbConnected && usbTargetSlotRef.current === slotId;

    try {
      const res = await apiFetch(`/shelves/${encodeURIComponent(slotId)}/command`, {
        method: 'POST',
        body: JSON.stringify(body)
      });

      if (res?.acked) {
        showNotice(res.message || `Cân ${slotId} đã thực thi "${rawCmd}" thành công!`);
        setCalibModal((prev) => prev ? {
          ...prev,
          sending: false,
          factorInput: res.ack?.factor !== undefined && res.ack?.factor !== null ? String(res.ack.factor) : prev.factorInput,
          feedback: {
            ok: Boolean(res.success),
            acked: true,
            via: 'mqtt',
            factor: res.ack?.factor,
            message: res.message || `ESP32 đã xác nhận lệnh "${rawCmd}"!`
          }
        } : prev);
        fetchShelves();
        return;
      }

      // MQTT published but ESP32 did not ACK -> fallback to USB Serial if plugged in for this slot
      if (usbMatchesSlot && rawCmd) {
        const usbOk = await sendUsbCommand(rawCmd);
        setCalibModal((prev) => prev ? {
          ...prev,
          sending: false,
          feedback: {
            ok: usbOk,
            acked: usbOk,
            via: 'usb',
            message: usbOk
              ? `Đã gửi lệnh "${rawCmd}" trực tiếp qua cáp USB Serial tới ${slotId}! Quan sát số cân thực tế ở trên.`
              : 'Không gửi được qua MQTT lẫn USB Serial.'
          }
        } : prev);
        return;
      }

      setCalibModal((prev) => prev ? {
        ...prev,
        sending: false,
        feedback: {
          ok: Boolean(res?.sent),
          acked: false,
          via: 'mqtt',
          message: res?.message || `Đã gửi lệnh "${rawCmd}" qua MQTT tới ${slotId}, nhưng chưa nhận phản hồi từ ESP32.`
        }
      } : prev);
    } catch (err) {
      if (usbMatchesSlot && rawCmd) {
        const usbOk = await sendUsbCommand(rawCmd);
        setCalibModal((prev) => prev ? {
          ...prev,
          sending: false,
          feedback: {
            ok: usbOk,
            acked: usbOk,
            via: 'usb',
            message: usbOk
              ? `Đã gửi lệnh "${rawCmd}" trực tiếp qua cáp USB Serial tới ${slotId}!`
              : err.message
          }
        } : prev);
        return;
      }
      setCalibModal((prev) => prev ? {
        ...prev,
        sending: false,
        feedback: { ok: false, acked: false, message: err.message || 'Lỗi gửi lệnh xuống cân!' }
      } : prev);
    }
  };

  const quickScaleAction = async (slotId, action) => {
    const cleanSlotId = String(slotId || usbTargetSlotId || 'KH1_1').trim().toUpperCase() || 'KH1_1';
    let rawCmd = 't';
    if (action === 'hxreset') rawCmd = 'hxreset';
    else if (action === 'reboot') {
      if (!window.confirm(`Khởi động lại bo ESP32 của cân ${cleanSlotId} từ xa? (Cân sẽ tự kết nối lại sau 3–5 giây)`)) return;
      rawCmd = 'reboot';
    }
    const usbMatchesSlot = usbConnected && usbTargetSlotRef.current === cleanSlotId;
    try {
      const res = await apiFetch(`/shelves/${encodeURIComponent(cleanSlotId)}/command`, {
        method: 'POST',
        body: JSON.stringify({ action })
      });
      if (res?.acked) {
        showNotice(res.message || `Cân ${cleanSlotId} đã thực thi "${rawCmd}" thành công!`);
        fetchShelves();
        return;
      }
      if (usbMatchesSlot) {
        await sendUsbCommand(rawCmd);
        return;
      }
      showNotice(res?.message || `Đã gửi "${rawCmd}" qua MQTT tới ${cleanSlotId} (chưa thấy ACK từ ESP32).`);
    } catch (err) {
      if (usbMatchesSlot) {
        await sendUsbCommand(rawCmd);
        return;
      }
      showNotice(`Lỗi gửi lệnh tới ${cleanSlotId}: ${err.message}`);
    }
  };

  const connectUsbScale = async () => {
    if (usbConnected) {
      await disconnectUsbScale();
      return;
    }

    if (!('serial' in navigator)) {
      setUsbError('Trình duyệt không hỗ trợ Web Serial. Hãy dùng Chrome/Edge trên HTTPS hoặc localhost, hoặc chạy file CHAY_CAU_NOI_USB_CAN.bat.');
      return;
    }

    setUsbError('');
    setUsbConnecting(true);

    try {
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });
      usbPortRef.current = port;
      usbKeepReadingRef.current = true;
      setUsbConnected(true);
      setUsbConnecting(false);
      showNotice(`Đã kết nối ESP32 qua USB -> đẩy dữ liệu vào ${usbTargetSlotRef.current}`);

      const decoder = new TextDecoder();
      let buffer = '';
      const lastSentBySlot = {};
      let inFlight = false;

      const reader = port.readable.getReader();
      usbReaderRef.current = reader;

      while (usbKeepReadingRef.current) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('{') || !line.endsWith('}')) continue;

          try {
            const parsed = JSON.parse(line);
            if (parsed.weight === undefined) continue;

            const weightVal = Number(parsed.weight);
            if (Number.isNaN(weightVal)) continue;

            const isStable = parsed.stable === undefined ? true : Boolean(parsed.stable);
            const pcsVal = parsed.pcs !== undefined ? Number(parsed.pcs) : null;
            const factorVal = parsed.factor !== undefined && Number.isFinite(Number(parsed.factor)) ? Number(parsed.factor) : undefined;
            const unitWeightVal = parsed.unit_weight !== undefined && Number.isFinite(Number(parsed.unit_weight)) ? Number(parsed.unit_weight) : undefined;
            const errorVal = typeof parsed.error === 'string' && parsed.error.trim() ? parsed.error.trim() : null;
            const diffPctVal = parsed.diff_pct !== undefined && Number.isFinite(Number(parsed.diff_pct)) ? Number(parsed.diff_pct) : null;
            const targetSlot = (parsed.slot_id && typeof parsed.slot_id === 'string' && parsed.slot_id.trim())
              ? parsed.slot_id.trim().toUpperCase()
              : usbTargetSlotRef.current;

            setUsbLastLog({ slot_id: targetSlot, weight: weightVal, pcs: pcsVal, stable: isStable, factor: factorVal, error: errorVal });

            // Cap nhat UI ngay lap tuc khong can cho phan hoi mang (giu nguyen so am nhu man OLED)
            const rawRounded = Math.round(weightVal * 10) / 10;
            const roundedWeight = Object.is(rawRounded, -0) ? 0 : rawRounded;
            const nowIso = new Date().toISOString();
            setSensorReadings((prev) => ({
              ...prev,
              [targetSlot]: {
                ...(prev[targetSlot] || {}),
                slot_id: targetSlot,
                weight: roundedWeight,
                pcs: pcsVal,
                stable: isStable,
                factor: factorVal !== undefined ? factorVal : prev[targetSlot]?.factor,
                unit_weight: unitWeightVal !== undefined ? unitWeightVal : prev[targetSlot]?.unit_weight,
                weight_mismatch: errorVal === 'weight_mismatch' ? true : (errorVal === null && roundedWeight <= 5 ? false : prev[targetSlot]?.weight_mismatch),
                mismatch_diff_pct: diffPctVal !== null ? diffPctVal : (errorVal === null && roundedWeight <= 5 ? null : prev[targetSlot]?.mismatch_diff_pct),
                updated_at: nowIso
              }
            }));
            setShelves((prev) =>
              prev.map((s) => {
                if (s.slot_id !== targetSlot) return s;
                const unitW = s.product?.weight_per_unit || s.expected_unit_weight || 48;
                return {
                  ...s,
                  current_total_weight: roundedWeight,
                  scale_stable: isStable,
                  scale_pcs: pcsVal,
                  last_sensor_at: nowIso,
                  estimated_quantity: unitW > 0 ? Math.max(0, Math.round(roundedWeight / unitW)) : s.estimated_quantity
                };
              })
            );

            const now = Date.now();
            if (!lastSentBySlot[targetSlot]) {
              lastSentBySlot[targetSlot] = { weight: null, stable: null, error: null, at: 0 };
            }
            const slotState = lastSentBySlot[targetSlot];
            const weightMoved = slotState.weight === null || Math.abs(weightVal - slotState.weight) >= 0.2;
            const stableFlipped = isStable !== slotState.stable;
            const errorFlipped = errorVal !== slotState.error;
            const heartbeatDue = now - slotState.at >= 1500;

            if ((weightMoved || stableFlipped || errorFlipped) && now - slotState.at >= 80 || heartbeatDue) {
              const payload = {
                slot_id: targetSlot,
                weight: weightVal,
                pcs: pcsVal,
                stable: isStable,
                ...(factorVal !== undefined ? { factor: factorVal } : {}),
                ...(unitWeightVal !== undefined ? { unit_weight: unitWeightVal } : {}),
                ...(errorVal ? { error: errorVal } : {}),
                ...(diffPctVal !== null ? { diff_pct: diffPctVal } : {})
              };

              if (socket.connected) {
                slotState.weight = weightVal;
                slotState.stable = isStable;
                slotState.error = errorVal;
                slotState.at = now;
                socket.emit('sensor_reading', { ...payload, token: getAuthToken() });
              } else if (!inFlight) {
                inFlight = true;
                slotState.weight = weightVal;
                slotState.stable = isStable;
                slotState.error = errorVal;
                slotState.at = now;

                apiFetch('/shelves/sensor-reading', {
                  method: 'POST',
                  body: JSON.stringify(payload)
                })
                  .catch((err) => {
                    setUsbError(`Lỗi đẩy dữ liệu cân: ${err.message}`);
                  })
                  .finally(() => {
                    inFlight = false;
                  });
              }
            }
          } catch {
            // Ignore malformed partial JSON lines
          }
        }
      }
    } catch (err) {
      if (err?.name !== 'NotFoundError') {
        setUsbError(
          err?.message?.includes('Failed to open serial port')
            ? 'Không mở được cổng COM (hãy đóng Serial Monitor trong Arduino IDE trước rồi thử lại).'
            : `Lỗi cổng USB Serial: ${err.message}`
        );
      }
    } finally {
      await disconnectUsbScale();
    }
  };

  const fetchOrders = async () => {
    try {
      const res = await apiFetch('/orders');
      if (res.data) setOrders(res.data);
    } catch (err) {
      console.warn(err);
    }
  };

  const fetchSettings = async () => {
    try {
      const res = await apiFetch('/settings');
      if (res.data) {
        setSettings(res.data);
        setSettingsForm({
          ...res.data,
          demo_mode_enabled: Boolean(res.data.demo_mode_enabled)
        });
      }
    } catch (err) {
      console.warn(err);
    }
  };

  const fetchActiveShoppers = async () => {
    try {
      const [shopperRes, cartsRes] = await Promise.all([
        apiFetch('/auth/current-shopper').catch(() => null),
        apiFetch('/cart/active-carts').catch(() => null)
      ]);
      const cartsList = Array.isArray(cartsRes?.data) ? cartsRes.data : [];
      setActiveCarts(cartsList);
      setActiveShopperCount(cartsList.length > 0 ? cartsList.length : (shopperRes?.data?.shopper ? 1 : 0));
    } catch {
      setActiveShopperCount(0);
    }
  };

  const fetchWebhookLogs = async () => {
    try {
      const res = await apiFetch('/webhook/logs');
      if (Array.isArray(res?.data)) setWebhookLogs(res.data);
    } catch {
      // ignore
    }
  };

  const handleClearWebhookLogs = async () => {
    if (!window.confirm('Bạn có chắc muốn xóa toàn bộ nhật ký Webhook SePay không?')) return;
    try {
      await apiFetch('/webhook/logs', { method: 'DELETE' });
      setWebhookLogs([]);
      setStatusMsg('✓ Đã xóa toàn bộ nhật ký Webhook SePay');
    } catch (err) {
      alert('Lỗi xóa nhật ký Webhook: ' + err.message);
    }
  };

  const handleEnrollCustomerFace = async (user) => {
    if (!user?._id) return;
    setEnrollingFaceUserId(user._id);
    try {
      showNotice(`Đang chụp khuôn mặt cho "${user.name}" từ Camera Khách Hàng... Hãy nhìn thẳng vào camera!`);
      const res = await apiFetch('/ai/enroll-face', {
        method: 'POST',
        body: JSON.stringify({ user_id: user._id, samples: 4 })
      });
      showNotice(res.message || `✓ Đã lưu Face ID cho ${user.name}!`);
      await Promise.all([fetchCustomers(), fetchAiStatus()]);
    } catch (err) {
      alert(err.message || 'Không chụp được khuôn mặt. Hãy kiểm tra Camera AI đang bật và khách đứng trước Camera Khách Hàng!');
    } finally {
      setEnrollingFaceUserId(null);
    }
  };

  const handleDeleteCustomerFace = async (user) => {
    if (!user?._id) return;
    if (!window.confirm(`Xóa dữ liệu khuôn mặt Face ID của "${user.name}"?`)) return;
    try {
      const res = await apiFetch(`/ai/enroll-face/${encodeURIComponent(user._id)}`, { method: 'DELETE' });
      showNotice(res.message || `Đã xóa Face ID của ${user.name}`);
      await Promise.all([fetchCustomers(), fetchAiStatus()]);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteActiveBill = async (cart, releaseCustomer = false) => {
    if (!cart?._id) return;
    const label = cart.customer_name || 'khách hàng';
    const promptMsg = releaseCustomer
      ? `Xóa hóa đơn lỗi #${cart.order_code} của "${label}" (${formatVND(cart.total_amount)}) và cho khách ra khỏi cửa hàng (không bắt thanh toán)?`
      : `Xóa hóa đơn lỗi #${cart.order_code} của "${label}" (${formatVND(cart.total_amount)}) để khách không phải thanh toán nhầm?`;
    if (!window.confirm(promptMsg)) return;
    try {
      const res = await apiFetch(
        `/cart/${encodeURIComponent(cart._id)}${releaseCustomer ? '?release_customer=true' : ''}`,
        { method: 'DELETE' }
      );
      showNotice(res.message || `Đã xóa hóa đơn lỗi #${cart.order_code}`);
      await Promise.all([fetchActiveShoppers(), fetchCustomers(), fetchOrders()]);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleRemoveBillItem = async (cartId, productId, itemName) => {
    if (!cartId || !productId) return;
    if (!window.confirm(`Xóa món "${itemName}" khỏi hóa đơn đang mở?`)) return;
    try {
      const res = await apiFetch(
        `/cart/${encodeURIComponent(cartId)}/items/${encodeURIComponent(productId)}`,
        { method: 'DELETE' }
      );
      showNotice(res.message || `Đã bỏ "${itemName}" khỏi hóa đơn`);
      await Promise.all([fetchActiveShoppers(), fetchCustomers()]);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleConfirmActiveBillPaid = async (cart) => {
    if (!cart?._id) return;
    if (!window.confirm(`Xác nhận đã nhận đủ ${formatVND(cart.total_amount)} cho đơn #${cart.order_code} (${cart.customer_name}) và mở cổng ra ngay?`)) {
      return;
    }
    try {
      const res = await apiFetch(`/cart/${encodeURIComponent(cart._id)}/confirm-paid`, {
        method: 'POST'
      });
      showNotice(res.message || `Đã xác nhận thanh toán đơn #${cart.order_code} và mở cổng ra!`);
      await Promise.all([fetchActiveShoppers(), fetchCustomers(), fetchOrders(), fetchGateState()]);
    } catch (err) {
      alert(err.message);
    }
  };

  // Product CRUD
  const handleSaveProduct = async (e) => {
    e.preventDefault();
    try {
      if (editingProductId) {
        await apiFetch(`/products/${editingProductId}`, {
          method: 'PUT',
          body: JSON.stringify(productForm)
        });
        showNotice('Đã cập nhật sản phẩm thành công!');
      } else {
        await apiFetch('/products', {
          method: 'POST',
          body: JSON.stringify(productForm)
        });
        showNotice('Đã tạo sản phẩm mới thành công!');
      }
      setEditingProductId(null);
      setProductForm({ name: '', sku: '', barcode: '', price: '', weight_per_unit: '', stock: '', image: '', category: 'Nước giải khát' });
      fetchProducts();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleEditProduct = (prod) => {
    setEditingProductId(prod._id);
    setProductForm({
      name: prod.name,
      sku: prod.sku,
      barcode: prod.barcode || '',
      price: prod.price,
      weight_per_unit: prod.weight_per_unit,
      stock: prod.stock || 0,
      image: prod.image || '',
      category: prod.category || 'Nước giải khát'
    });
    setActiveTab('products');
  };

  const handleDeleteProduct = async (id) => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa sản phẩm này?')) return;
    try {
      await apiFetch(`/products/${id}`, { method: 'DELETE' });
      showNotice('Đã xóa sản phẩm');
      fetchProducts();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleRestoreDefaultProducts = async () => {
    if (!window.confirm('Khôi phục lại danh mục sản phẩm mẫu mặc định (Coca, RedBull, Lay\'s, Aquafina, Vật 48g)?')) return;
    try {
      const res = await apiFetch('/products/restore-defaults', { method: 'POST' });
      showNotice(res.message || 'Đã khôi phục danh mục sản phẩm mẫu!');
      await Promise.all([fetchProducts(), fetchShelves()]);
    } catch (err) {
      alert(err.message);
    }
  };

  // Physical Shelves & 3x3 Slot Helpers
  const getStandardSlotId = (shelfId, slotNum) => {
    const shelfNum = Number(String(shelfId || 'SHELF_01').replace(/\D/g, '')) || 1;
    return `KH${shelfNum}_${slotNum}`;
  };

  const handleCreatePhysicalShelf = async (e) => {
    e.preventDefault();
    if (!newPhysicalShelfName.trim()) return;
    try {
      const res = await apiFetch('/shelves/physical', {
        method: 'POST',
        body: JSON.stringify({ name: newPhysicalShelfName.trim(), rows: 3, cols: 3 })
      });
      setNewPhysicalShelfName('');
      setShowAddPhysicalShelfModal(false);
      showNotice(res.message || 'Đã thêm kệ hàng vật lý mới!');
      await fetchShelves();
      if (res.data?.id) setSelectedShelfId(res.data.id);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeletePhysicalShelf = async (shelfId, shelfName) => {
    if (!window.confirm(`Xóa "${shelfName}" và toàn bộ các cân trên kệ này?`)) return;
    try {
      const res = await apiFetch(`/shelves/physical/${shelfId}`, { method: 'DELETE' });
      showNotice(res.message || `Đã xóa kệ ${shelfName}`);
      await fetchShelves();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleUploadImageFile = async (file, onSuccess) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('Vui lòng chọn file hình ảnh hợp lệ (JPG, PNG, WEBP, GIF).');
      return;
    }
    setUploadingImage(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Không thể đọc file ảnh'));
        reader.onload = () => {
          const img = new window.Image();
          img.onerror = () => resolve(reader.result);
          img.onload = () => {
            const maxDim = 640;
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
              if (width >= height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
            resolve(canvas.toDataURL(outMime, 0.86));
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      });

      const res = await apiFetch('/products/upload-image', {
        method: 'POST',
        body: JSON.stringify({ dataUrl, filename: file.name })
      });
      if (res?.url) {
        onSuccess(res.url);
        showNotice('Đã tải ảnh sản phẩm lên thành công!');
      }
    } catch (err) {
      alert(err.message || 'Lỗi tải ảnh sản phẩm');
    } finally {
      setUploadingImage(false);
    }
  };

  const openSlotConfigModal = (slotNumber, existingSlot = null) => {
    const shelfId = existingSlot?.shelf_id || selectedShelfId || 'SHELF_01';
    const shelfObj = physicalShelves.find((ps) => ps.id === shelfId);
    const defaultProduct = products[0] || null;
    const defaultSlotId = existingSlot?.slot_id || getStandardSlotId(shelfId, slotNumber);
    const liveReading = sensorReadings[defaultSlotId];
    const defaultUnitWeight = existingSlot
      ? existingSlot.expected_unit_weight || existingSlot.product?.weight_per_unit || 48
      : defaultProduct?.weight_per_unit || 48;
    const initialTotalWeight = liveReading
      ? liveReading.weight
      : (existingSlot ? (existingSlot.current_total_weight ?? 0) : defaultUnitWeight);
    const initialProdId = existingSlot
      ? (existingSlot.product_id || existingSlot.product?._id || '')
      : (defaultProduct?._id || '');
    const matchedProd = products.find((p) => p._id === initialProdId) || existingSlot?.product || defaultProduct;

    setSlotModalData({
      shelf_id: shelfId,
      shelf_name: shelfObj?.name || shelfId,
      slot_number: slotNumber,
      slot_id: defaultSlotId,
      product_id: initialProdId,
      product_image: matchedProd?.image || '',
      expected_unit_weight: defaultUnitWeight,
      current_total_weight: initialTotalWeight,
      isCustomProduct: existingSlot ? false : !defaultProduct,
      customProdName: '',
      customProdWeight: '48',
      customProdPrice: '15000',
      customProdImage: '',
      isExisting: Boolean(existingSlot)
    });
  };

  const handleSaveSlotConfig = async (e) => {
    e.preventDefault();
    if (!slotModalData) return;

    if (!slotModalData.isCustomProduct && !slotModalData.product_id) {
      alert('Vui lòng chọn một sản phẩm trong danh sách hoặc chuyển sang tab "Tự nhập sản phẩm cho cân"!');
      return;
    }

    try {
      const unitWeight = Number(
        slotModalData.expected_unit_weight || (slotModalData.isCustomProduct ? slotModalData.customProdWeight : 48)
      );
      const payload = {
        shelf_id: slotModalData.shelf_id,
        slot_number: slotModalData.slot_number,
        slot_id: slotModalData.slot_id,
        expected_unit_weight: unitWeight,
        current_total_weight:
          slotModalData.current_total_weight !== '' && slotModalData.current_total_weight !== undefined
            ? Number(slotModalData.current_total_weight)
            : unitWeight
      };

      if (slotModalData.isCustomProduct) {
        payload.product_id = '__NEW_CUSTOM_PRODUCT__';
        payload.product_name = slotModalData.customProdName;
        payload.product_price = Number(slotModalData.customProdPrice) || 15000;
        payload.product_image = slotModalData.customProdImage || '';
      } else {
        payload.product_id = slotModalData.product_id;
        payload.product_image = slotModalData.product_image ?? '';
      }

      const res = await apiFetch('/shelves/configure-slot', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      setSlotModalData(null);
      showNotice(res.message || 'Đã lưu cấu hình cân thành công!');
      await Promise.all([fetchShelves(), fetchProducts()]);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleClearSlot = async (shelfId, slotNumber, slotId) => {
    if (!window.confirm(`Gỡ cân ${slotId} khỏi Ô ${slotNumber}?`)) return;
    try {
      const res = await apiFetch(`/shelves/slot/${shelfId}/${slotNumber}`, { method: 'DELETE' });
      setSlotModalData(null);
      showNotice(res.message || `Đã giải phóng Ô ${slotNumber}`);
      await fetchShelves();
    } catch (err) {
      alert(err.message);
    }
  };

  const openRestockModal = (slot, mode = 'add', units = 1) => {
    setRestockModalSlot(slot);
    setRestockMode(mode);
    setRestockUnits(units);
  };

  // Shelf Slot Actions
  const handleSaveShelf = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/shelves', {
        method: 'POST',
        body: JSON.stringify(shelfForm)
      });
      showNotice(`Đã thêm Kệ/Slot ${shelfForm.slot_id}`);
      setShelfForm({ slot_id: '', product_id: '', current_total_weight: '', expected_unit_weight: '' });
      fetchShelves();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleRestockShelf = async (slotId, units = 10, mode = 'add') => {
    try {
      const res = await apiFetch(`/shelves/${slotId}/restock`, {
        method: 'POST',
        body: JSON.stringify({ units, mode })
      });
      setRestockModalSlot(null);
      showNotice(res.message || `Đã bổ sung hàng cho kệ ${slotId}`);
      fetchShelves();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteShelf = async (slotId) => {
    if (!window.confirm(`Xóa cấu hình kệ ${slotId}?`)) return;
    try {
      await apiFetch(`/shelves/${slotId}`, { method: 'DELETE' });
      showNotice(`Đã xóa kệ ${slotId}`);
      fetchShelves();
    } catch (err) {
      alert(err.message);
    }
  };

  // Order Refund
  const handleRefundOrder = async (orderId) => {
    const reason = window.prompt('Nhập lý do hoàn tiền/hủy đơn:', 'Khách khiếu nại thao tác nhầm trên kệ');
    if (!reason) return;
    try {
      await apiFetch(`/orders/${orderId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
      showNotice('Đã hoàn tiền và hoàn kho sản phẩm thành công!');
      fetchOrders();
      fetchProducts();
    } catch (err) {
      alert(err.message);
    }
  };

  // Settings Save
  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm)
      });
      showNotice('Đã lưu cấu hình tài khoản ngân hàng và SePay!');
      fetchSettings();
    } catch (err) {
      alert(err.message);
    }
  };

  const showNotice = (msg) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(''), 4000);
  };

  // Computations for dashboard
  const todayRevenue = orders
    .filter((o) => o.payment_status === 'Completed')
    .reduce((sum, o) => sum + (o.total_amount || 0), 0);

  const lowStockShelves = shelves.filter((s) => s.status === 'Needs Restock');

  return (
    <div className="space-y-5 pb-10">
      {/* Compact Toolbar + Status Toast */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-2xl font-bold text-[#1D1D1F] tracking-tight">Bảng điều khiển</h1>
          {statusMsg && (
            <span className="text-xs font-medium text-emerald-700 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 rounded-full animate-fade-in inline-flex items-center gap-1.5">
              <CheckCircle className="w-3.5 h-3.5" /> {statusMsg}
            </span>
          )}
        </div>

        <button
          onClick={fetchAll}
          className="px-3.5 py-2 bg-white hover:bg-[#EFEFF4] border border-black/[0.08] rounded-xl text-[#1D1D1F] text-xs font-semibold transition inline-flex items-center gap-1.5 shadow-sm"
          title="Làm mới dữ liệu"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#0071E3] ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Global Wrong-Item / Foreign Object Alert Banner (synced with ESP32 OLED) */}
      {mismatchAlerts.length > 0 && (
        <div
          role="alert"
          className="bg-rose-50 border-2 border-rose-500 rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-rose-950 shadow-md"
        >
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 animate-pulse shadow-sm">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="text-xs leading-relaxed min-w-0">
              <div className="font-extrabold text-rose-700 uppercase tracking-wide flex flex-wrap items-center gap-2">
                <span>Cảnh báo sai loại vật phẩm trên kệ ({mismatchAlerts.length})</span>
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold normal-case">
                  Đang chặn cộng/trừ nhầm giỏ hàng
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {mismatchAlerts.map((alert) => (
                  <span
                    key={alert.slot_id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-rose-300 text-rose-900 font-semibold shadow-sm"
                  >
                    <span className="font-mono font-black text-rose-700">{alert.slot_id}</span>
                    {alert.product_name && <span>• {alert.product_name}:</span>}
                    <span className="font-mono">
                      đo <strong>{Number(alert.measured_weight || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}g</strong>
                      {alert.expected_unit_weight > 0 ? ` ≠ mẫu ${alert.expected_unit_weight}g` : ''}
                      {alert.diff_pct !== null && alert.diff_pct !== undefined ? ` (lệch ${Number(alert.diff_pct).toFixed(1)}%)` : ''}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>
          {activeTab !== 'shelves' && (
            <button
              type="button"
              onClick={() => {
                if (mismatchAlerts[0]?.shelf_id) {
                  setSelectedShelfId(mismatchAlerts[0].shelf_id);
                }
                setActiveTab('shelves');
              }}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-sm shrink-0"
            >
              Xem Kệ Hàng
            </button>
          )}
        </div>
      )}

      {/* Sensor / Camera Offline Health Alert Banner (IT-10) */}
      {offlineAlerts.length > 0 && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-300 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-rose-900 shadow-sm"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle aria-hidden="true" className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed">
              <span className="font-bold">Cảnh báo mất kết nối thiết bị ({offlineAlerts.length}): </span>
              {offlineAlerts.map((a, idx) => (
                <span key={a.key || idx} className="inline-block mr-2">
                  <strong className="font-mono">{a.source === 'camera' ? 'CAMERA AI' : (a.slot_id || 'LOADCELL')}</strong>
                  {a.reason ? ` — ${a.reason}` : ''}
                </span>
              ))}
              <span className="text-rose-700">· Giỏ hàng đã xác nhận được bảo toàn, tạm chặn giao dịch ảo.</span>
            </div>
          </div>
        </div>
      )}

      {/* Camera ↔ Loadcell Fusion Rejection Banner (IT-07 / IT-08 / IT-09) */}
      {fusionAlerts.length > 0 && (
        <div
          role="alert"
          className="bg-amber-50 border-2 border-amber-400 rounded-2xl px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-amber-950 shadow-sm"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertTriangle aria-hidden="true" className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed space-y-1 min-w-0">
              <div className="font-extrabold text-amber-900 flex flex-wrap items-center gap-2">
                <span>Cảnh báo kiểm tra ghép nối Camera ↔ Cân ({fusionAlerts.length})</span>
                <span className="px-2 py-0.5 rounded-full bg-amber-700 text-white text-[10px] font-bold">
                  Đã chặn cộng tiền nhầm
                </span>
              </div>
              {fusionAlerts.map((fa) => (
                <div key={fa.key} className="text-amber-900 font-medium">
                  {fa.slot_id && <span className="font-mono font-bold mr-1.5">[{fa.slot_id}]</span>}
                  {fa.reason && <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 font-bold mr-1.5">{fa.reason}</span>}
                  <span>{fa.message}</span>
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFusionAlerts([])}
            aria-label="Đóng cảnh báo ghép nối"
            className="min-h-7 min-w-7 px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold transition inline-flex items-center justify-center shrink-0"
          >
            <X aria-hidden="true" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 8-Tab Admin Navigation Bar (Unified Apple/Google Pill Segmented Bar) */}
      <div className="flex flex-wrap gap-1 bg-[#EFEFF4] p-1 rounded-2xl">
        <button
          onClick={() => setActiveTab('dashboard')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'dashboard' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <LayoutDashboard className={`w-3.5 h-3.5 ${activeTab === 'dashboard' ? 'text-[#0071E3]' : ''}`} /> Dashboard
        </button>

        <button
          onClick={() => setActiveTab('products')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'products' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <Package className={`w-3.5 h-3.5 ${activeTab === 'products' ? 'text-[#0071E3]' : ''}`} /> Sản Phẩm ({products.length})
        </button>

        <button
          onClick={() => setActiveTab('shelves')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'shelves' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <Layers className={`w-3.5 h-3.5 ${activeTab === 'shelves' ? 'text-[#0071E3]' : ''}`} /> Kệ Hàng &amp; Cảm Biến ({shelves.length})
          {mismatchAlerts.length > 0 && (
            <span
              className="px-1.5 h-4 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center font-extrabold animate-pulse tabular-nums"
              title="Có ô kệ đang bị đặt sai loại vật phẩm"
            >
              ⚠️ {mismatchAlerts.length}
            </span>
          )}
          {lowStockShelves.length > 0 && (
            <span className="min-w-4 h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] flex items-center justify-center font-bold tabular-nums">
              {lowStockShelves.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('orders')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'orders' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <FileText className={`w-3.5 h-3.5 ${activeTab === 'orders' ? 'text-[#0071E3]' : ''}`} /> Đơn Hàng ({orders.length})
        </button>

        <button
          onClick={() => setActiveTab('customers')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'customers' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <Users className={`w-3.5 h-3.5 ${activeTab === 'customers' ? 'text-[#0071E3]' : ''}`} /> Khách Hàng ({customers.length})
          {customers.filter((c) => c.is_in_store).length > 0 && (
            <span className="min-w-4 h-4 px-1 rounded-full bg-[#30D158] text-white text-[10px] flex items-center justify-center font-bold tabular-nums">
              {customers.filter((c) => c.is_in_store).length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('rfid_gate')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'rfid_gate' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <Radio className={`w-3.5 h-3.5 ${activeTab === 'rfid_gate' ? 'text-[#0071E3]' : 'text-emerald-600'}`} />
          <span>Cổng RFID &amp; Quét Thẻ</span>
          {gateData.counts?.inside > 0 && (
            <span className="min-w-4 h-4 px-1 rounded-full bg-[#30D158] text-white text-[10px] flex items-center justify-center font-bold tabular-nums">
              {gateData.counts.inside}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('camera_ai')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'camera_ai' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <Camera className={`w-3.5 h-3.5 ${activeTab === 'camera_ai' ? 'text-[#0071E3]' : ''}`} />
          <span>Camera AI Kệ Hàng</span>
          {aiState.running && (
            <span className="w-2 h-2 rounded-full bg-[#30D158] animate-ping" />
          )}
        </button>

        <button
          onClick={() => setActiveTab('settings')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'settings' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <SettingsIcon className={`w-3.5 h-3.5 ${activeTab === 'settings' ? 'text-[#0071E3]' : ''}`} /> Cài Đặt Ngân Hàng &amp; VietQR
        </button>
      </div>

      {/* TAB 1: DASHBOARD */}
      {activeTab === 'dashboard' && (
        <AdminDashboardTab
          todayRevenue={todayRevenue}
          orders={orders}
          activeShopperCount={activeShopperCount}
          lowStockShelves={lowStockShelves}
          shelves={shelves}
          handleRestockShelf={handleRestockShelf}
        />
      )}

      {/* TAB 2: PRODUCTS */}
      {activeTab === 'products' && (
        <AdminProductsTab
          products={products}
          productForm={productForm}
          setProductForm={setProductForm}
          editingProductId={editingProductId}
          setEditingProductId={setEditingProductId}
          uploadingImage={uploadingImage}
          handleUploadImageFile={handleUploadImageFile}
          handleSaveProduct={handleSaveProduct}
          handleEditProduct={handleEditProduct}
          handleDeleteProduct={handleDeleteProduct}
          handleRestoreDefaultProducts={handleRestoreDefaultProducts}
        />
      )}

      {/* TAB 3: SHELVES - PHYSICAL SHELVES & 3X3 SCALE MATRIX */}
      {activeTab === 'shelves' && (
        <div className="space-y-6">
          {/* 1. PHYSICAL SHELVES TABS BAR */}
          <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400 mr-2 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-blue-600" /> Kệ Vật Lý:
              </span>
              {physicalShelves.map((ps) => {
                const isSelected = ps.id === selectedShelfId;
                const shelfSlots = shelves.filter(
                  (s) => (s.shelf_id === ps.id || (!s.shelf_id && ps.id === 'SHELF_01'))
                );
                return (
                  <button
                    key={ps.id}
                    onClick={() => setSelectedShelfId(ps.id)}
                    className={`flex items-center gap-2.5 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20 scale-105'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    <span>🏢 {String(ps.name || 'Kệ Hàng Số 1').replace(/\s*\(Gian Trưng Bày Chính\)\s*/i, '').trim()}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                        isSelected ? 'bg-blue-700/80 text-blue-100' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {shelfSlots.length}/9 cân
                    </span>
                  </button>
                );
              })}

              <button
                onClick={() => setShowAddPhysicalShelfModal(true)}
                className="flex items-center gap-1.5 px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-2xl text-xs font-bold transition"
                title="Thêm kệ hàng vật lý mới"
              >
                <Plus className="w-4 h-4" /> Thêm Kệ Mới
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={fetchShelves}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Làm mới
              </button>
              {physicalShelves.length > 1 && (
                <button
                  onClick={() => {
                    const curr = physicalShelves.find((ps) => ps.id === selectedShelfId);
                    if (curr) handleDeletePhysicalShelf(curr.id, curr.name);
                  }}
                  className="flex items-center gap-1 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-bold transition border border-rose-200"
                  title="Xóa kệ hàng vật lý này"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Xóa kệ này
                </button>
              )}
            </div>
          </div>

          {/* 2. HARDWARE SCALE TELEMETRY BAR (ESP32 USB SERIAL & WIFI MQTT) */}
          <div className="bg-white px-5 py-3.5 rounded-2xl border border-slate-200 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-wrap">
                <div className={`w-2.5 h-2.5 rounded-full ${usbConnected ? 'bg-emerald-500 animate-ping' : Object.keys(sensorReadings).length > 0 ? 'bg-blue-500' : 'bg-slate-300'}`} />
                <div className="text-xs font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                  <span>Cân ESP32 + HX711 (Wi-Fi MQTT & USB)</span>
                  {usbConnected && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200">
                      USB 115200 baud
                    </span>
                  )}
                </div>
              </div>

            <div className="flex items-center gap-2 flex-wrap">
              <label className="text-[11px] font-bold text-slate-600">Mã cân:</label>
              <input
                type="text"
                value={usbTargetSlotId}
                onChange={(e) => setUsbTargetSlotId(e.target.value.toUpperCase())}
                disabled={usbConnected}
                placeholder="KH1_1"
                className="w-24 px-2.5 py-1.5 text-xs font-mono font-black uppercase rounded-xl border border-slate-300 bg-slate-50 text-blue-700 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => quickScaleAction(usbTargetSlotId, 'tare')}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold transition"
                title="Trừ bì nhanh về 0g từ xa qua Wi-Fi MQTT (hoặc USB) khi cân trống bị trôi"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Về 0g
              </button>
              <button
                type="button"
                onClick={() => quickScaleAction(usbTargetSlotId, 'reboot')}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition"
                title="Khởi động lại bo ESP32 từ xa qua Wi-Fi MQTT (tương đương rút điện cắm lại)"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reboot ESP32
              </button>
              <button
                type="button"
                onClick={() => openScaleCalibModal(usbTargetSlotId)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition shadow-sm bg-amber-500 hover:bg-amber-600 text-white"
                title="Hiệu chỉnh cân từ xa (Chống trôi / Tare 0g / c xx / Reset HX711 / Reboot ESP32)"
              >
                <Sliders className="w-3.5 h-3.5" /> Hiệu chỉnh cân (c xx)
              </button>
              <button
                type="button"
                onClick={connectUsbScale}
                disabled={usbConnecting}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition shadow-sm ${
                  usbConnected
                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
                {usbConnecting ? 'Đang mở cổng...' : usbConnected ? 'Ngắt Cân USB' : 'Kết Nối Cân USB'}
              </button>
              {usbConnected && (
                <>
                  <button
                    type="button"
                    onClick={() => sendUsbCommand('t')}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition"
                    title="Gửi lệnh Tare (về 0g) xuống ESP32 qua USB"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Tare 0g
                  </button>
                  <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl p-0.5 pl-2">
                    <input
                      type="number"
                      step="0.1"
                      min="1"
                      value={usbCalibGrams}
                      onChange={(e) => setUsbCalibGrams(e.target.value)}
                      placeholder="391"
                      aria-label="Khối lượng vật mẫu USB (gram)"
                      className="w-16 text-xs font-mono font-bold bg-transparent text-slate-800 focus:outline-none"
                    />
                    <span className="text-[10px] font-bold text-slate-400 pr-1">g</span>
                    <button
                      type="button"
                      onClick={() => {
                        const g = Number(usbCalibGrams);
                        if (Number.isFinite(g) && g > 0) sendUsbCommand(`c ${g}`);
                      }}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition"
                      title="Gửi lệnh c <gram> qua USB Serial"
                    >
                      c {usbCalibGrams || 'xx'}
                    </button>
                  </div>
                </>
              )}
              {usbLastLog && (
                <span className="px-2.5 py-1 bg-slate-900 text-emerald-300 rounded-xl text-[11px] font-mono font-bold">
                  {usbLastLog.slot_id}: {usbLastLog.weight}g {usbLastLog.stable ? '●' : '⏳'}
                </span>
              )}
            </div>
          </div>

          {usbError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-2.5 rounded-2xl text-xs font-semibold flex items-center justify-between">
              <span>⚠️ {usbError}</span>
              <button onClick={() => setUsbError('')} className="text-rose-500 hover:text-rose-800 font-bold ml-3">✕</button>
            </div>
          )}

          {/* 3. ACTIVE SHELF OVERVIEW BANNER */}
          {(() => {
            const currentShelf = physicalShelves.find((ps) => ps.id === selectedShelfId) || physicalShelves[0] || {
              id: 'SHELF_01',
              name: 'Kệ Hàng Số 1'
            };
            const currentShelfSlots = shelves.filter(
              (s) => (s.shelf_id === currentShelf.id || (!s.shelf_id && currentShelf.id === 'SHELF_01'))
            );
            const totalWeight = currentShelfSlots.reduce((sum, s) => sum + (Number(s.current_total_weight) || 0), 0);
            const totalItems = currentShelfSlots.reduce((sum, s) => sum + (Number(s.estimated_quantity) || 0), 0);
            const restockCount = currentShelfSlots.filter((s) => s.status === 'Needs Restock').length;

            return (
              <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 p-6 rounded-3xl text-white shadow-xl relative overflow-hidden">
                <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-blue-500/10 pointer-events-none blur-3xl rounded-full" />
                <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="px-2.5 py-1 bg-blue-500/30 text-blue-300 border border-blue-400/40 rounded-xl text-xs font-mono font-bold tracking-wider">
                        {currentShelf.id}
                      </span>
                      <h2 className="text-xl font-black text-white flex items-center gap-2">
                        {String(currentShelf.name || 'Kệ Hàng Số 1').replace(/\s*\(Gian Trưng Bày Chính\)\s*/i, '').trim()}
                      </h2>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="bg-white/10 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-white/10 text-center min-w-[100px]">
                      <span className="text-[10px] uppercase font-bold text-slate-300 block">Số Cân Đã Gắn</span>
                      <strong className="text-lg font-black text-emerald-400 font-mono">
                        {currentShelfSlots.length} / 9
                      </strong>
                    </div>
                    <div className="bg-white/10 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-white/10 text-center min-w-[110px]">
                      <span className="text-[10px] uppercase font-bold text-slate-300 block">Tổng Tải Trọng</span>
                      <strong className="text-lg font-black text-blue-300 font-mono">
                        {totalWeight.toLocaleString()}g
                      </strong>
                    </div>
                    <div className="bg-white/10 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-white/10 text-center min-w-[100px]">
                      <span className="text-[10px] uppercase font-bold text-slate-300 block">Tổng Số Lượng</span>
                      <strong className="text-lg font-black text-amber-300 font-mono">
                        {totalItems} món
                      </strong>
                    </div>
                    {restockCount > 0 && (
                      <div className="bg-rose-500/20 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-rose-400/30 text-center">
                        <span className="text-[10px] uppercase font-bold text-rose-300 block">Cảnh Báo Hết</span>
                        <strong className="text-lg font-black text-rose-400 font-mono">
                          {restockCount} ô
                        </strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 3. THE 3X3 GRID MATRIX (9 PHYSICAL SCALE SLOTS) */}
          <div className="space-y-6">
            {[
              { rowNum: 1, title: 'TẦNG 1 (HÀNG TRÊN CÙNG)', slots: [1, 2, 3] },
              { rowNum: 2, title: 'TẦNG 2 (HÀNG GIỮA)', slots: [4, 5, 6] },
              { rowNum: 3, title: 'TẦNG 3 (HÀNG DƯỚI CÙNG)', slots: [7, 8, 9] }
            ].map((row) => (
              <div key={row.rowNum} className="space-y-3">
                <div className="flex items-center gap-2 px-1">
                  <div className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-600">
                    {row.title}
                  </h4>
                  <div className="flex-1 h-px bg-slate-200" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {row.slots.map((slotNum) => {
                    const slot = shelves.find(
                      (s) =>
                        (s.shelf_id === selectedShelfId || (!s.shelf_id && selectedShelfId === 'SHELF_01')) &&
                        Number(s.slot_number) === slotNum
                    );

                    // CASE A: SLOT HAS CONFIGURED SCALE
                    if (slot) {
                      const isLowStock = slot.status === 'Needs Restock';
                      const prodName = slot.product?.name || 'Sản phẩm chưa đặt tên';
                      const prodImage = slot.product?.image;
                      const liveTelemetry = sensorReadings[slot.slot_id];
                      const hasLiveSensor = Boolean(liveTelemetry || slot.last_sensor_at);
                      const isScaleStable = liveTelemetry?.stable ?? slot.scale_stable ?? true;
                      const currentWeightVal = liveTelemetry?.weight !== undefined ? liveTelemetry.weight : slot.current_total_weight;
                      const displayWeight = Number(currentWeightVal || 0).toLocaleString('vi-VN', {
                        maximumFractionDigits: 1
                      });
                      const slotMismatchAlert = mismatchAlerts.find((a) => a.slot_id === slot.slot_id);
                      const isMismatch = Boolean(
                        liveTelemetry?.weight_mismatch ||
                        slot.weight_mismatch ||
                        slotMismatchAlert
                      );
                      const mismatchDiffPct =
                        liveTelemetry?.mismatch_diff_pct ??
                        slotMismatchAlert?.diff_pct ??
                        slot.mismatch_diff_pct ??
                        null;
                      const mismatchExpected =
                        liveTelemetry?.mismatch_expected_unit ??
                        slotMismatchAlert?.expected_unit_weight ??
                        slot.expected_unit_weight ??
                        slot.product?.weight_per_unit ??
                        0;

                      return (
                        <div
                          key={slotNum}
                          className={`rounded-3xl p-5 border transition-all duration-200 shadow-sm hover:shadow-md flex flex-col justify-between relative group ${
                            isMismatch
                              ? 'bg-rose-50/40 border-rose-500 ring-4 ring-rose-100'
                              : isLowStock
                                ? 'bg-white border-rose-300 ring-2 ring-rose-100'
                                : 'bg-white border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          {/* Card Header */}
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-3">
                              <div className="flex items-center gap-2">
                                <span className="px-2.5 py-1 bg-slate-900 text-white font-mono font-bold text-xs rounded-xl shadow-sm">
                                  Ô {String(slotNum).padStart(2, '0')}
                                </span>
                                <span className={`px-2.5 py-1 border font-mono font-extrabold text-xs rounded-xl flex items-center gap-1.5 ${
                                  isMismatch
                                    ? 'bg-rose-100 text-rose-800 border-rose-300'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}>
                                  <span className={`w-2 h-2 rounded-full animate-pulse ${isMismatch ? 'bg-rose-600' : 'bg-emerald-500'}`} />
                                  {slot.slot_id}
                                </span>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  isMismatch
                                    ? 'bg-rose-600 text-white shadow-sm animate-pulse'
                                    : isLowStock
                                      ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                      : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                                }`}
                              >
                                {isMismatch ? '⚠️ SAI VẬT PHẨM' : isLowStock ? '⚠️ Cần bổ sung' : '✓ Hoạt động'}
                              </span>
                            </div>

                            {/* Product Info */}
                            <div className="flex items-start gap-3 my-3">
                              {prodImage ? (
                                <img
                                  src={resolveImageUrl(prodImage)}
                                  onError={(e) => { e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE; }}
                                  alt={prodName}
                                  className="w-14 h-14 object-cover rounded-2xl border border-slate-100 shadow-sm shrink-0 bg-slate-50"
                                />
                              ) : (
                                <div className="w-14 h-14 bg-gradient-to-br from-blue-50 to-indigo-100 text-blue-600 rounded-2xl flex items-center justify-center font-bold text-xl shrink-0 border border-blue-200/60 shadow-sm">
                                  📦
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <h4
                                  className="font-black text-slate-900 text-sm leading-snug line-clamp-2"
                                  title={prodName}
                                >
                                  {prodName}
                                </h4>
                                <p className="text-xs font-extrabold text-blue-600 mt-1">
                                  {formatVND(slot.product?.price || 0)}
                                </p>
                              </div>
                            </div>

                            {/* Scale Calibration & Metrics Grid */}
                            <div className={`grid grid-cols-3 gap-2 p-3 rounded-2xl border text-center my-3 ${
                              isMismatch ? 'bg-white border-rose-300' : 'bg-slate-50 border-slate-200'
                            }`}>
                              <div>
                                <span className="text-[10px] text-slate-500 block font-medium">Chuẩn 1 món</span>
                                <strong className="text-xs font-mono font-extrabold text-slate-800">
                                  {slot.expected_unit_weight || 48}g
                                </strong>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-500 block font-medium">
                                  Tải trọng cân {hasLiveSensor ? (isScaleStable ? '●' : '⏳') : ''}
                                </span>
                                <strong className={`text-xs font-mono font-extrabold ${
                                  isMismatch
                                    ? 'text-rose-600'
                                    : Number(currentWeightVal || 0) < 0
                                      ? 'text-amber-600'
                                      : 'text-blue-600'
                                }`}>
                                  {displayWeight}g
                                </strong>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-500 block font-medium">Ước tính SL</span>
                                <strong className={`text-xs font-mono font-black ${isMismatch ? 'text-rose-600' : 'text-emerald-600'}`}>
                                  {isMismatch
                                    ? 'Sai vật!'
                                    : `${liveTelemetry?.pcs !== undefined && liveTelemetry?.pcs !== null
                                      ? liveTelemetry.pcs
                                      : (slot.estimated_quantity || 0)} món`}
                                </strong>
                              </div>
                            </div>

                            {isMismatch && (
                              <div
                                role="alert"
                                className="mb-3 px-3 py-2 rounded-xl bg-rose-600 text-white text-[11px] font-bold flex items-start gap-2 shadow-sm"
                              >
                                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-200" />
                                <div className="leading-snug">
                                  <div>SAI LOẠI VẬT PHẨM TRÊN Ô {slot.slot_id}!</div>
                                  <div className="font-medium text-rose-100 mt-0.5">
                                    Đang cân {displayWeight}g{mismatchExpected > 0 ? ` ≠ bội số mẫu ${mismatchExpected}g` : ''}
                                    {mismatchDiffPct !== null ? ` (lệch ${Number(mismatchDiffPct).toFixed(1)}%)` : ''}. Hãy kiểm tra lại vật đặt trên cân.
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Card Footer Actions */}
                          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5 flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => quickScaleAction(slot.slot_id, 'tare')}
                                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg text-xs font-bold transition border border-emerald-200 flex items-center gap-1"
                                title="Trừ bì nhanh về 0g từ xa qua Wi-Fi khi cân bị trôi"
                              >
                                <RotateCcw className="w-3 h-3" /> 0g
                              </button>
                              <button
                                type="button"
                                onClick={() => openScaleCalibModal(slot.slot_id, slot)}
                                className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-xs font-bold transition border border-amber-200 flex items-center gap-1"
                                title="Hiệu chỉnh cân, khử trôi, reset HX711 hoặc khởi động lại ESP32 từ xa"
                              >
                                <Sliders className="w-3.5 h-3.5" /> Hiệu chỉnh
                              </button>
                              <button
                                type="button"
                                onClick={() => openSlotConfigModal(slotNum, slot)}
                                className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-bold transition border border-blue-200 flex items-center gap-1"
                                title="Cấu hình lại chiếc cân này (sản phẩm, khối lượng chuẩn, mã Node)"
                              >
                                <Edit3 className="w-3.5 h-3.5" /> Sửa
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleClearSlot(selectedShelfId, slotNum, slot.slot_id)}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition"
                              title="Giải phóng / Gỡ cân khỏi ô này"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    }

                    // CASE B: EMPTY SLOT (NO SCALE CONFIGURED YET)
                    const standardSlotId = getStandardSlotId(selectedShelfId, slotNum);
                    const unconfiguredLive = sensorReadings[standardSlotId];
                    const unconfiguredMismatchAlert = mismatchAlerts.find((a) => a.slot_id === standardSlotId);
                    const isUnconfiguredMismatch = Boolean(
                      unconfiguredLive?.weight_mismatch || unconfiguredMismatchAlert
                    );
                    const unconfiguredDiffPct =
                      unconfiguredLive?.mismatch_diff_pct ?? unconfiguredMismatchAlert?.diff_pct ?? null;

                    return (
                      <div
                        key={slotNum}
                        onClick={() => openSlotConfigModal(slotNum, null)}
                        className={`rounded-3xl p-6 border-2 border-dashed transition-all duration-200 flex flex-col items-center justify-center text-center cursor-pointer min-h-[260px] group shadow-inner ${
                          isUnconfiguredMismatch
                            ? 'bg-rose-50/80 hover:bg-rose-50 border-rose-500 ring-4 ring-rose-100'
                            : unconfiguredLive
                              ? 'bg-emerald-50/50 hover:bg-emerald-50 border-emerald-300 hover:border-emerald-500'
                              : 'bg-slate-50/70 hover:bg-blue-50/40 border-slate-300 hover:border-blue-400'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full mb-3">
                          <span className="px-2.5 py-1 bg-slate-200 text-slate-700 font-mono font-bold text-xs rounded-xl">
                            Ô {String(slotNum).padStart(2, '0')}
                          </span>
                          <span className={`px-2 py-0.5 rounded-lg font-mono text-[11px] font-black border flex items-center gap-1 ${
                            isUnconfiguredMismatch
                              ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${isUnconfiguredMismatch ? 'bg-amber-200 animate-ping' : unconfiguredLive ? 'bg-emerald-500 animate-ping' : 'bg-blue-500'}`} />
                            {isUnconfiguredMismatch ? `⚠️ ${standardSlotId}` : standardSlotId}
                          </span>
                        </div>

                        <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 group-hover:text-blue-600 group-hover:border-blue-300 group-hover:scale-110 transition shadow-sm my-2">
                          <Scale className="w-7 h-7" />
                        </div>

                        <h4 className="font-bold text-slate-700 text-sm group-hover:text-blue-700 transition">
                          Ô Trống — Chưa Gắn Cân
                        </h4>

                        {isUnconfiguredMismatch ? (
                          <div
                            role="alert"
                            className="my-2 px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold shadow-sm"
                          >
                            ⚠️ SAI LOẠI VẬT! Đo {unconfiguredLive?.weight ?? unconfiguredMismatchAlert?.measured_weight ?? 0}g
                            {unconfiguredDiffPct !== null ? ` (lệch ${Number(unconfiguredDiffPct).toFixed(1)}%)` : ''}
                          </div>
                        ) : unconfiguredLive ? (
                          <div className="my-2 px-3 py-1.5 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-mono font-extrabold">
                            📡 Đang đo thực tế: {unconfiguredLive.weight}g ({unconfiguredLive.stable ? 'Ổn định' : 'Đang cân'})
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 max-w-[200px] mt-1 mb-4">
                            Chiếc cân vật lý mặc định: <strong className="font-mono text-blue-600">{standardSlotId}</strong>
                          </p>
                        )}

                        <div className="flex items-center gap-2 mt-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openSlotConfigModal(slotNum, null);
                            }}
                            className="px-4 py-2 bg-white hover:bg-blue-600 text-blue-700 hover:text-white rounded-xl text-xs font-bold border border-blue-300 shadow-sm transition flex items-center gap-1.5"
                          >
                            <Plus className="w-4 h-4" /> Gắn Cân {standardSlotId}
                          </button>
                          {unconfiguredLive && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openScaleCalibModal(standardSlotId, null);
                              }}
                              className="px-3 py-2 bg-amber-50 hover:bg-amber-500 text-amber-800 hover:text-white rounded-xl text-xs font-bold border border-amber-300 shadow-sm transition flex items-center gap-1"
                              title="Hiệu chỉnh cân từ xa"
                            >
                              <Sliders className="w-3.5 h-3.5" /> Hiệu chỉnh
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* 4. EXPANDABLE SUMMARY TABLE OF ALL CONFIGURED SCALES */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <h3 className="font-bold text-slate-900 text-sm mb-4 flex items-center gap-2">
              <Grid className="w-4 h-4 text-blue-600" /> Danh sách cân ({shelves.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-100 text-slate-800 uppercase font-bold text-[11px]">
                  <tr>
                    <th className="p-3 rounded-l-xl">Kệ & Vị Trí</th>
                    <th className="p-3">Mã Node Cân</th>
                    <th className="p-3">Sản Phẩm Gán</th>
                    <th className="p-3">Cân Nặng Đơn Vị</th>
                    <th className="p-3">Tải Trọng Hiện Tại</th>
                    <th className="p-3">Ước Tính SL</th>
                    <th className="p-3">Trạng Thái</th>
                    <th className="p-3 rounded-r-xl text-right">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shelves.map((s) => {
                    const parentShelf = physicalShelves.find((ps) => ps.id === s.shelf_id);
                    return (
                      <tr key={s._id} className="hover:bg-slate-50 transition">
                        <td className="p-3 font-semibold text-slate-900">
                          {parentShelf?.name || s.shelf_id || 'Kệ 1'} • Ô {s.slot_number || '—'}
                        </td>
                        <td className="p-3 font-mono font-bold text-blue-600 text-sm">{s.slot_id}</td>
                        <td className="p-3">
                          <p className="font-bold text-slate-900">{s.product?.name || 'Chưa gán'}</p>
                          <span className="text-[10px] text-blue-600 font-bold">{formatVND(s.product?.price || 0)}</span>
                        </td>
                        <td className="p-3 font-mono font-bold text-slate-800">{s.expected_unit_weight || 48}g</td>
                        <td className="p-3 font-mono font-bold text-blue-600">{s.current_total_weight || 0}g</td>
                        <td className="p-3 font-bold text-emerald-600">{s.estimated_quantity || 0} món</td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              s.status === 'Needs Restock' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {s.status === 'Needs Restock' ? 'Cần bổ sung' : 'Active'}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            <button
                              onClick={() => handleRestockShelf(s.slot_id, 1, 'add')}
                              className="px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg font-bold text-xs transition border border-emerald-200"
                              title="Thêm nhanh 1 món (+1)"
                            >
                              +1
                            </button>
                            <button
                              onClick={() => openRestockModal(s, 'add', 1)}
                              className="px-2.5 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg font-bold text-xs transition border border-blue-200"
                              title="Bổ sung số lượng"
                            >
                              Bổ sung...
                            </button>
                            <button
                              onClick={() => openSlotConfigModal(s.slot_number || 1, s)}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                              title="Chỉnh sửa cân"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteShelf(s.slot_id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition ml-1"
                              title="Xóa slot"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: ORDERS */}
      {activeTab === 'orders' && (
        <AdminOrdersTab
          orders={orders}
          activeCarts={activeCarts}
          fetchOrders={() => {
            fetchOrders();
            fetchActiveShoppers();
          }}
          handleClearOrders={handleClearOrders}
          handleRefundOrder={handleRefundOrder}
          handleDeleteActiveBill={handleDeleteActiveBill}
          handleRemoveBillItem={handleRemoveBillItem}
          handleConfirmActiveBillPaid={handleConfirmActiveBillPaid}
        />
      )}

      {/* TAB 5: SETTINGS */}
      {activeTab === 'settings' && (
        <AdminSettingsTab
          settingsForm={settingsForm}
          setSettingsForm={setSettingsForm}
          handleSaveSettings={handleSaveSettings}
          webhookLogs={webhookLogs}
          fetchWebhookLogs={fetchWebhookLogs}
          handleClearWebhookLogs={handleClearWebhookLogs}
        />
      )}

      {/* TAB 6: CUSTOMERS MONITORING & ACCOUNT DIRECTORY */}
      {activeTab === 'customers' && (
        <AdminCustomersTab
          customers={customers}
          allAccounts={allAccounts}
          aiState={aiState}
          enrollingFaceUserId={enrollingFaceUserId}
          setShowAddAccountModal={setShowAddAccountModal}
          fetchCustomers={() => {
            fetchCustomers();
            fetchActiveShoppers();
          }}
          openCustomerDetail={openCustomerDetail}
          handleResetUserPassword={handleResetUserPassword}
          handleDeleteUser={handleDeleteUser}
          handleEnrollCustomerFace={handleEnrollCustomerFace}
          handleDeleteCustomerFace={handleDeleteCustomerFace}
          handleDeleteActiveBill={handleDeleteActiveBill}
          handleRemoveBillItem={handleRemoveBillItem}
          handleConfirmActiveBillPaid={handleConfirmActiveBillPaid}
        />
      )}

      {/* TAB 7: RFID GATE & CARD MANAGEMENT */}
      {activeTab === 'rfid_gate' && (
        <AdminRfidGateTab
          rfidPortConnected={rfidPortConnected}
          rfidPortConnecting={rfidPortConnecting}
          rfidError={rfidError}
          setRfidError={setRfidError}
          connectRfidSerial={connectRfidSerial}
          disconnectRfidSerial={disconnectRfidSerial}
          handleExportGateCsv={handleExportGateCsv}
          gateData={gateData}
          rfidLastScan={rfidLastScan}
          fetchGateState={fetchGateState}
          handleClearGateEvents={handleClearGateEvents}
          gateSearchQuery={gateSearchQuery}
          setGateSearchQuery={setGateSearchQuery}
          setShowAddCardModal={setShowAddCardModal}
          handleScanCard={handleScanCard}
          setEditingCustomer={setEditingCustomer}
          setEditCustomerName={setEditCustomerName}
          setEditCustomerPhone={setEditCustomerPhone}
          setEditCardUid={setEditCardUid}
          setShowEditCardModal={setShowEditCardModal}
          handleDeleteCard={handleDeleteCard}
        />
      )}

      {/* TAB 8: CAMERA AI SHELF MONITORING */}
      {activeTab === 'camera_ai' && (
        <AdminAiCameraTab
          aiState={aiState}
          aiLoading={aiLoading}
          aiConfigForm={aiConfigForm}
          setAiConfigForm={setAiConfigForm}
          streamKey={streamKey}
          setStreamKey={setStreamKey}
          toggleAi={toggleAi}
          fetchAiStatus={fetchAiStatus}
          applyAiConfig={applyAiConfig}
          toggleCameraFlip={toggleCameraFlip}
          resetAiCustomers={resetAiCustomers}
          editingAiCustomerId={editingAiCustomerId}
          setEditingAiCustomerId={setEditingAiCustomerId}
          aiCustomerNameInput={aiCustomerNameInput}
          setAiCustomerNameInput={setAiCustomerNameInput}
          saveAiCustomerLabel={saveAiCustomerLabel}
          customers={customers}
          enrollingFaceUserId={enrollingFaceUserId}
          handleEnrollCustomerFace={handleEnrollCustomerFace}
          handleDeleteCustomerFace={handleDeleteCustomerFace}
        />
      )}

      {/* ======================================================== */}
      {/* GLOBAL MODALS (RENDERED AT ROOT LEVEL, WORKS ON ANY TAB) */}
      {/* ======================================================== */}

{/* Modal Customer Full Detail: Current Cart + Entry/Exit + Payments + Complaints */}
          {selectedCustomerHistory && (() => {
            const c = selectedCustomerHistory;
            const visits = c.gate_visits || [];
            const custOrders = c.orders || [];
            const custComplaints = c.complaints || [];
            const refundedOrders = custOrders.filter((o) => o.payment_status === 'Refunded');
            const activeCart = c.current_cart;

            return (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
                <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 max-h-[88vh] flex flex-col">
                  {/* Modal Header */}
                  <div className="flex items-start justify-between pb-4 border-b border-slate-200 gap-3">
                    <div className="flex items-center gap-3">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-lg ${
                        c.is_in_store ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                      }`}>
                        {c.name?.charAt(0) || 'K'}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-black text-lg text-slate-900">{c.name}</h3>
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            c.is_in_store ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {c.is_in_store ? 'Đang trong cửa hàng' : 'Ngoài cửa hàng'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 font-mono">
                          SĐT: {c.phone_number} • Thẻ RFID: {c.rfid_card_id} • Tổng đã chi: <strong className="text-emerald-600">{formatVND(c.total_spent || 0)}</strong>
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setSelectedCustomerHistory(null)}
                      className="p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Scrollable Body */}
                  <div className="flex-1 overflow-y-auto py-4 space-y-5 pr-1">
                    {/* 1. CURRENTLY HELD ITEMS & AMOUNT */}
                    <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50/70 border border-blue-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                          <Package className="w-4 h-4 text-blue-600" />
                          Hiện Tại Khách Đã Lấy Gì
                          {activeCart?.order_code && (
                            <span className="font-mono text-xs text-blue-600">#{activeCart.order_code}</span>
                          )}
                        </h4>
                        <span className="text-base font-black text-blue-700 font-mono">
                          {formatVND(activeCart?.total_amount || 0)}
                        </span>
                      </div>

                      {activeCart && activeCart.items && activeCart.items.length > 0 ? (
                        <div className="bg-white/90 rounded-xl border border-blue-100 divide-y divide-slate-100 px-3">
                          {activeCart.items.map((item, idx) => (
                            <div key={idx} className="py-2 flex items-center justify-between text-xs">
                              <div className="flex items-center gap-2.5">
                                {item.image && (
                                  <img src={item.image} alt={item.name} className="w-8 h-8 rounded-lg object-cover border" />
                                )}
                                <div>
                                  <p className="font-bold text-slate-800">{item.name}</p>
                                  <span className="text-[11px] text-slate-500 font-mono">
                                    {formatVND(item.price)} x {item.quantity}
                                  </span>
                                </div>
                              </div>
                              <span className="font-mono font-bold text-blue-700">{formatVND(item.subtotal)}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 italic">
                          {c.is_in_store ? 'Khách đang ở trong cửa hàng nhưng chưa lấy sản phẩm nào.' : 'Không có giỏ hàng đang mở.'}
                        </p>
                      )}
                    </div>

                    {/* Section Filter Pills */}
                    <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
                      {[
                        { id: 'all', label: 'Tất Cả Lịch Sử' },
                        { id: 'visits', label: `Lịch Sử Ra Vào (${visits.length})` },
                        { id: 'payments', label: `Thanh Toán (${custOrders.length})` },
                        { id: 'complaints', label: `Khiếu Nại (${custComplaints.length + refundedOrders.length})` }
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setCustomerDetailTab(t.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                            customerDetailTab === t.id ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    {/* 2. ENTRY / EXIT HISTORY */}
                    {(customerDetailTab === 'all' || customerDetailTab === 'visits') && (
                      <div className="space-y-2">
                        <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider flex items-center gap-1.5">
                          <Clock className="w-4 h-4 text-indigo-600" />
                          Lịch Sử Ra / Vào Cửa Hàng ({visits.length})
                        </h4>
                        {visits.length === 0 ? (
                          <p className="text-xs text-slate-400 italic bg-slate-50 rounded-xl p-3 border border-slate-200">
                            Chưa có lượt ra vào cổng nào được ghi nhận.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {visits.map((v) => (
                              <div key={v.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div>
                                  <span className="font-bold text-emerald-700">Vào: </span>
                                  <span className="font-mono text-slate-700">{new Date(v.entryAt).toLocaleString('vi-VN')}</span>
                                  <span className="text-[10px] text-slate-400 ml-1">({v.entrySource || 'RFID'})</span>
                                </div>
                                <div>
                                  {v.exitAt ? (
                                    <>
                                      <span className="font-bold text-blue-700">Ra: </span>
                                      <span className="font-mono text-slate-700">{new Date(v.exitAt).toLocaleString('vi-VN')}</span>
                                      <span className="text-[10px] text-slate-400 ml-1">({v.exitSource || 'RFID'})</span>
                                    </>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                                      Đang ở trong cửa hàng
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 3. PAYMENT HISTORY */}
                    {(customerDetailTab === 'all' || customerDetailTab === 'payments') && (
                      <div className="space-y-2">
                        <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider flex items-center gap-1.5">
                          <CreditCard className="w-4 h-4 text-emerald-600" />
                          Lịch Sử Thanh Toán & Hóa Đơn ({custOrders.length})
                        </h4>
                        {custOrders.length === 0 ? (
                          <p className="text-xs text-slate-400 italic bg-slate-50 rounded-xl p-3 border border-slate-200">
                            Khách hàng này chưa có hóa đơn thanh toán nào.
                          </p>
                        ) : (
                          <div className="space-y-2.5">
                            {custOrders.map((ord) => (
                              <div key={ord._id} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                                <div className="flex justify-between items-center text-xs">
                                  <div>
                                    <span className="font-mono font-bold text-blue-600">#{ord.order_code}</span>
                                    <span className="text-slate-400 ml-2">{new Date(ord.created_at).toLocaleString('vi-VN')}</span>
                                  </div>
                                  <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] ${
                                    ord.payment_status === 'Completed'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : ord.payment_status === 'Refunded'
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}>
                                    {ord.payment_status === 'Completed' ? '✓ Đã thanh toán' : ord.payment_status === 'Refunded' ? 'Đã hoàn tiền' : ord.payment_status}
                                  </span>
                                </div>

                                <div className="divide-y divide-slate-200/60 text-xs">
                                  {(ord.items || []).map((i, idx) => (
                                    <div key={idx} className="py-1 flex justify-between text-slate-700">
                                      <span>• {i.name} (x{i.quantity})</span>
                                      <span className="font-mono font-semibold">{formatVND(i.subtotal)}</span>
                                    </div>
                                  ))}
                                </div>

                                <div className="pt-1.5 border-t border-slate-200 flex justify-between items-center text-xs font-bold">
                                  <span className="text-slate-600">Tổng thanh toán:</span>
                                  <span className="text-sm font-black text-slate-900 font-mono">{formatVND(ord.total_amount)}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 4. COMPLAINTS & REFUNDS */}
                    {(customerDetailTab === 'all' || customerDetailTab === 'complaints') && (
                      <div className="space-y-2">
                        <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-600" />
                          Khiếu Nại & Hoàn Tiền ({custComplaints.length + refundedOrders.length})
                        </h4>
                        {custComplaints.length === 0 && refundedOrders.length === 0 ? (
                          <p className="text-xs text-slate-400 italic bg-slate-50 rounded-xl p-3 border border-slate-200">
                            Không có khiếu nại hoặc yêu cầu hoàn tiền nào.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {custComplaints.map((cm) => (
                              <div key={cm._id} className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-slate-900">
                                    {cm.title} {cm.order_code ? <span className="font-mono text-blue-600">#{cm.order_code}</span> : null}
                                  </span>
                                  <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                    cm.status === 'Resolved' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                                  }`}>
                                    {cm.status === 'Resolved' ? 'Đã xử lý' : 'Chờ xử lý'}
                                  </span>
                                </div>
                                <p className="text-slate-700">{cm.content}</p>
                                {cm.admin_note && (
                                  <p className="text-emerald-700 font-medium">Ghi chú xử lý: {cm.admin_note}</p>
                                )}
                                <div className="flex items-center justify-between pt-1">
                                  <span className="text-[10px] text-slate-400">{new Date(cm.created_at).toLocaleString('vi-VN')}</span>
                                  {cm.status !== 'Resolved' && (
                                    <button
                                      type="button"
                                      onClick={() => handleResolveComplaint(cm._id)}
                                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold transition"
                                    >
                                      Đánh dấu đã xử lý
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}

                            {refundedOrders.map((ord) => (
                              <div key={`ref-${ord._id}`} className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 text-xs space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-rose-800">
                                    Hoàn tiền đơn <span className="font-mono">#{ord.order_code}</span>
                                  </span>
                                  <span className="font-mono font-bold text-rose-700">{formatVND(ord.total_amount)}</span>
                                </div>
                                <p className="text-slate-700">Lý do: {ord.refund_reason || 'Khiếu nại của khách hàng'}</p>
                                {ord.refunded_at && (
                                  <p className="text-[10px] text-slate-400">{new Date(ord.refunded_at).toLocaleString('vi-VN')}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-slate-200 text-right">
                    <button
                      onClick={() => setSelectedCustomerHistory(null)}
                      className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800"
                    >
                      Đóng
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          <RfidRegisterModal
            isOpen={showAddAccountModal}
            onClose={() => {
              setShowAddAccountModal(false);
              setAddAccountScan(null);
            }}
            onCreated={(user, msg) => {
              showNotice(msg || `Đã tạo tài khoản và liên kết thẻ RFID cho ${user?.name || ''}!`);
              fetchCustomers();
              fetchGateState();
            }}
            endpoint="/auth/admin/create-account"
            title="Điền thông tin tài khoản mới"
            subtitle="Bước 1/2: Chạm thẻ RFID mới vào đầu đọc để đăng ký tài khoản"
            externalRfidConnected={rfidPortConnected}
            onConnectExternalRfid={connectRfidSerial}
            incomingScan={addAccountScan}
          />

      {/* MODAL: CẤU HÌNH CHIẾC CÂN CHO Ô 3X3 (SLOT CONFIG MODAL) */}
      {slotModalData && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-blue-50 text-blue-600 rounded-2xl">
                  <Scale className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">
                    Cấu hình ô {slotModalData.slot_number}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {slotModalData.shelf_name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSlotModalData(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSlotConfig} className="space-y-4 pt-4">
              {/* Mã Cân Node ID (Chuẩn hóa KH1_1, KH1_2...) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Cpu className="w-4 h-4 text-blue-600" /> Mã Định Danh Của Cân (Node ID) *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setSlotModalData({
                        ...slotModalData,
                        slot_id: getStandardSlotId(slotModalData.shelf_id, slotModalData.slot_number)
                      })
                    }
                    className="text-[10px] text-blue-600 hover:underline font-mono font-bold bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-200"
                    title="Bấm để đặt mã chuẩn tự động"
                  >
                    Dùng chuẩn: {getStandardSlotId(slotModalData.shelf_id, slotModalData.slot_number)}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={slotModalData.slot_id}
                    onChange={(e) =>
                      setSlotModalData({
                        ...slotModalData,
                        slot_id: e.target.value.toUpperCase()
                      })
                    }
                    placeholder={getStandardSlotId(slotModalData.shelf_id, slotModalData.slot_number)}
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-mono font-black uppercase focus:ring-2 focus:ring-blue-500 focus:outline-none bg-slate-50 text-blue-700"
                  />
                  <Cpu className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  💡 Khớp với <code>SHELF_SLOT_ID = "{slotModalData.slot_id}"</code> trong code ESP32 của bạn.
                </p>
              </div>

              {/* Chọn Hình Thức Gán Sản Phẩm: Có Sẵn Hoặc Tự Nhập */}
              <div>
                <label className="text-xs font-bold text-slate-800 block mb-1.5">
                  Sản phẩm gán vào chiếc cân này *
                </label>

                <div className="flex rounded-2xl bg-slate-100 p-1 mb-3">
                  <button
                    type="button"
                    onClick={() => setSlotModalData({ ...slotModalData, isCustomProduct: false })}
                    className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                      !slotModalData.isCustomProduct
                        ? 'bg-white text-blue-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Package className="w-3.5 h-3.5" /> Chọn từ kho ({products.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlotModalData({ ...slotModalData, isCustomProduct: true })}
                    className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                      slotModalData.isCustomProduct
                        ? 'bg-white text-blue-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" /> Tự nhập sản phẩm cho cân
                  </button>
                </div>

                {!slotModalData.isCustomProduct ? (
                  <div className="space-y-3">
                    {products.length > 0 ? (
                      <select
                        value={slotModalData.product_id}
                        onChange={(e) => {
                          const val = e.target.value;
                          const prod = products.find((p) => p._id === val);
                          setSlotModalData({
                            ...slotModalData,
                            product_id: val,
                            product_image: prod ? (prod.image || '') : '',
                            expected_unit_weight: prod ? prod.weight_per_unit : slotModalData.expected_unit_weight,
                            current_total_weight: prod ? prod.weight_per_unit : slotModalData.current_total_weight
                          });
                        }}
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white font-medium"
                      >
                        <option value="">-- Chọn một sản phẩm trong danh sách --</option>
                        {products.map((p) => (
                          <option key={p._id} value={p._id}>
                            {p.name} ({p.weight_per_unit}g) — {formatVND(p.price || 0)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 flex items-center justify-between">
                        <span>Kho hàng đang trống (chưa có sản phẩm).</span>
                        <button
                          type="button"
                          onClick={handleRestoreDefaultProducts}
                          className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold"
                        >
                          Khôi phục mẫu
                        </button>
                      </div>
                    )}

                    {/* Chỉnh sửa ảnh sản phẩm ngay khi cấu hình kệ */}
                    {slotModalData.product_id && (
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                        <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                          Ảnh sản phẩm hiển thị trên kệ &amp; giỏ hàng
                        </label>
                        <div className="flex items-center gap-3">
                          <img
                            src={resolveImageUrl(slotModalData.product_image)}
                            onError={(e) => { e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE; }}
                            alt="Ảnh sản phẩm"
                            className="w-14 h-14 object-cover rounded-2xl border border-slate-200 bg-white shadow-sm shrink-0"
                          />
                          <div className="flex-1 space-y-1.5 min-w-0">
                            <input
                              type="text"
                              value={slotModalData.product_image || ''}
                              onChange={(e) =>
                                setSlotModalData({ ...slotModalData, product_image: e.target.value })
                              }
                              placeholder="Dán link ảnh https://... hoặc bấm Tải ảnh"
                              className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                            />
                            <div className="flex items-center gap-2">
                              <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold cursor-pointer transition">
                                <Upload className="w-3 h-3" />
                                {uploadingImage ? 'Đang tải...' : 'Tải ảnh từ máy'}
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  disabled={uploadingImage}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                      handleUploadImageFile(file, (url) =>
                                        setSlotModalData((prev) => (prev ? { ...prev, product_image: url } : prev))
                                      );
                                    }
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              {slotModalData.product_image && (
                                <button
                                  type="button"
                                  onClick={() => setSlotModalData({ ...slotModalData, product_image: '' })}
                                  className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                >
                                  Dùng ảnh mặc định
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 bg-gradient-to-br from-blue-50/80 to-indigo-50/80 border border-blue-200 rounded-2xl space-y-3 animate-fade-in shadow-inner">
                    <div className="flex items-center gap-1.5 text-xs font-black text-blue-900 uppercase tracking-wider">
                      <Sparkles className="w-4 h-4 text-blue-600" /> Nhập Sản Phẩm Trực Tiếp Cho Cân
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-0.5">
                        Tên sản phẩm *
                      </label>
                      <input
                        type="text"
                        required
                        value={slotModalData.customProdName}
                        onChange={(e) =>
                          setSlotModalData({ ...slotModalData, customProdName: e.target.value })
                        }
                        placeholder="VD: Vật mẫu cân 48g, Bánh quy, Nước ngọt..."
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none bg-white font-medium"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-bold text-slate-700 block mb-0.5">
                          Khối lượng chuẩn 1 món (g) *
                        </label>
                        <input
                          type="number"
                          required
                          value={slotModalData.customProdWeight}
                          onChange={(e) => {
                            const w = e.target.value;
                            setSlotModalData({
                              ...slotModalData,
                              customProdWeight: w,
                              expected_unit_weight: w,
                              current_total_weight: w
                            });
                          }}
                          placeholder="48"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-mono font-bold focus:outline-none bg-white"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-slate-700 block mb-0.5">
                          Giá bán (VNĐ) *
                        </label>
                        <input
                          type="number"
                          required
                          value={slotModalData.customProdPrice}
                          onChange={(e) =>
                            setSlotModalData({ ...slotModalData, customProdPrice: e.target.value })
                          }
                          placeholder="15000"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-mono font-bold focus:outline-none bg-white"
                        />
                      </div>
                    </div>
                    {/* Ảnh sản phẩm tùy chỉnh */}
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1 mb-1">
                        <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                        Ảnh sản phẩm (Link URL hoặc Tải từ máy)
                      </label>
                      <div className="flex items-center gap-2.5">
                        <img
                          src={resolveImageUrl(slotModalData.customProdImage)}
                          onError={(e) => { e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE; }}
                          alt="Xem trước"
                          className="w-12 h-12 object-cover rounded-xl border border-blue-200 bg-white shrink-0"
                        />
                        <div className="flex-1 space-y-1.5 min-w-0">
                          <input
                            type="text"
                            value={slotModalData.customProdImage || ''}
                            onChange={(e) =>
                              setSlotModalData({ ...slotModalData, customProdImage: e.target.value })
                            }
                            placeholder="https://... hoặc tải ảnh từ máy"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-none bg-white"
                          />
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold cursor-pointer transition">
                              <Upload className="w-3 h-3" />
                              {uploadingImage ? 'Đang tải...' : 'Tải ảnh từ máy'}
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                disabled={uploadingImage}
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    handleUploadImageFile(file, (url) =>
                                      setSlotModalData((prev) => (prev ? { ...prev, customProdImage: url } : prev))
                                    );
                                  }
                                  e.target.value = '';
                                }}
                              />
                            </label>
                            {slotModalData.customProdImage && (
                              <button
                                type="button"
                                onClick={() => setSlotModalData({ ...slotModalData, customProdImage: '' })}
                                className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition"
                              >
                                Xóa ảnh
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Hiệu Chuẩn Khối Lượng Tịnh & Tải Trọng Đang Đo */}
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Thông số cân nặng
                  </span>
                  <button
                    type="button"
                    onClick={() => openScaleCalibModal(slotModalData.slot_id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold transition"
                  >
                    <Sliders className="w-3 h-3" /> Hiệu chỉnh cân ESP32 (t / c xx)
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Khối lượng chuẩn 1 món (g) *
                  </label>
                  <input
                    type="number"
                    required
                    value={slotModalData.expected_unit_weight}
                    onChange={(e) =>
                      setSlotModalData({
                        ...slotModalData,
                        expected_unit_weight: e.target.value
                      })
                    }
                    placeholder="48"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-mono font-black focus:outline-none bg-white text-slate-900"
                  />
                  <span className="text-[10px] text-slate-400 block mt-0.5">
                    Dùng chia độ lệch tải trọng
                  </span>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-700 block">
                      Tải trọng hiện tại trên cân (g)
                    </label>
                    {sensorReadings[slotModalData.slot_id] && (
                      <button
                        type="button"
                        onClick={() =>
                          setSlotModalData({
                            ...slotModalData,
                            current_total_weight: sensorReadings[slotModalData.slot_id].weight
                          })
                        }
                        className="text-[10px] font-mono font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 rounded"
                      >
                        Đọc cân: {sensorReadings[slotModalData.slot_id].weight}g
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    step="0.1"
                    value={slotModalData.current_total_weight}
                    onChange={(e) =>
                      setSlotModalData({
                        ...slotModalData,
                        current_total_weight: e.target.value
                      })
                    }
                    placeholder="48"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-mono font-black focus:outline-none bg-white text-blue-600"
                  />
                  <span className="text-[10px] text-slate-400 block mt-0.5">
                    Vật đang đặt trên cân thực tế
                  </span>
                </div>
                </div>
              </div>

              {/* Dự tính số lượng */}
              <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs text-emerald-800">
                <span className="font-semibold">Dự tính số lượng trên cân:</span>
                <strong className="font-mono font-black text-sm text-emerald-900">
                  {slotModalData.expected_unit_weight > 0
                    ? Math.round(Number(slotModalData.current_total_weight || 0) / Number(slotModalData.expected_unit_weight))
                    : 0}{' '}
                  món
                </strong>
              </div>

              {/* Buttons */}
              <div className="pt-2 flex items-center gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 transition flex items-center justify-center gap-1.5"
                >
                  <CheckCircle className="w-4 h-4" /> Lưu Cấu Hình Chiếc Cân
                </button>
                {slotModalData.isExisting && (
                  <button
                    type="button"
                    onClick={() =>
                      handleClearSlot(
                        slotModalData.shelf_id,
                        slotModalData.slot_number,
                        slotModalData.slot_id
                      )
                    }
                    className="px-3 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold transition flex items-center gap-1"
                    title="Giải phóng ô này"
                  >
                    <Trash2 className="w-4 h-4" /> Gỡ cân
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSlotModalData(null)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                >
                  Hủy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: THÊM KỆ HÀNG VẬT LÝ MỚI */}
      {showAddPhysicalShelfModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                <Layers className="w-5 h-5 text-blue-600" /> Thêm Kệ Hàng Vật Lý Mới
              </h3>
              <button
                onClick={() => setShowAddPhysicalShelfModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePhysicalShelf} className="space-y-4 pt-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Tên Kệ Hàng Mới *
                </label>
                <input
                  type="text"
                  required
                  value={newPhysicalShelfName}
                  onChange={(e) => setNewPhysicalShelfName(e.target.value)}
                  placeholder="VD: Kệ Số 2 (Gian Đồ Uống & Bánh Snack)"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Hệ thống sẽ tự động khởi tạo ma trận 3 tầng x 3 ô (9 vị trí cân Loadcell) cho kệ này.
                </p>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md transition"
                >
                  Xác Nhận Tạo Kệ
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddPhysicalShelfModal(false)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                >
                  Hủy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: BỔ SUNG HÀNG VÀO KỆ */}
      {restockModalSlot && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900">Bổ Sung Hàng Vào Kệ</h3>
                  <p className="text-xs text-slate-500 font-mono">
                    Slot: {restockModalSlot.slot_id} • {restockModalSlot.product?.name || 'Sản phẩm'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setRestockModalSlot(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <div className="my-4 p-3 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between text-xs">
              <div>
                <span className="text-slate-500 block">Hiện tại trên kệ:</span>
                <strong className="text-slate-900 text-sm">{restockModalSlot.estimated_quantity} món</strong>
              </div>
              <div className="text-right">
                <span className="text-slate-500 block">Trọng lượng cảm biến:</span>
                <strong className="text-blue-600 font-mono text-sm">{restockModalSlot.current_total_weight}g</strong>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Hình thức thao tác</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRestockMode('add')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                      restockMode === 'add'
                        ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-sm'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    ➕ Xếp thêm vào kệ (+N)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestockMode('set')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                      restockMode === 'set'
                        ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-sm'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    🎯 Đặt lại tổng số (=N)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {restockMode === 'add' ? 'Chọn nhanh số món xếp thêm:' : 'Chọn nhanh tổng số lượng:'}
                </label>
                <div className="flex gap-2 flex-wrap">
                  {[1, 2, 3, 5, 10].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setRestockUnits(num)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition border ${
                        restockUnits === num
                          ? 'bg-blue-600 text-white border-blue-600 shadow'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-transparent'
                      }`}
                    >
                      {restockMode === 'add' ? `+${num} món` : `${num} món`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {restockMode === 'add' ? 'Hoặc tự nhập số món thêm vào:' : 'Hoặc tự nhập tổng số món:'}
                </label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={restockUnits}
                  onChange={(e) => setRestockUnits(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-2xl text-xs text-emerald-800">
                <span className="font-semibold block">Dự tính sau khi lưu:</span>
                <strong className="text-sm font-bold text-emerald-900">
                  {restockMode === 'add' 
                    ? (restockModalSlot.estimated_quantity + restockUnits) 
                    : restockUnits} món
                </strong>
                {' '}(~
                {((restockMode === 'add' 
                  ? (restockModalSlot.estimated_quantity + restockUnits) 
                  : restockUnits) * (restockModalSlot.expected_unit_weight || 100))}g)
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => handleRestockShelf(restockModalSlot.slot_id, restockUnits, restockMode)}
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-md transition"
                >
                  {restockMode === 'add' ? `Xác nhận thêm +${restockUnits} món` : `Xác nhận đặt ${restockUnits} món`}
                </button>
                <button
                  type="button"
                  onClick={() => setRestockModalSlot(null)}
                  className="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-sm font-semibold hover:bg-slate-200"
                >
                  Hủy
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Add New RFID Card */}
      {showAddCardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <Radio className="w-5 h-5 text-blue-600" />
                Đăng Ký Thẻ RFID Khách Hàng Mới
              </h3>
              <button
                onClick={() => setShowAddCardModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleRegisterCardSubmit} className="space-y-3 pt-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Họ và tên khách hàng *</label>
                <input
                  type="text"
                  required
                  placeholder="VD: Nguyễn Văn A"
                  value={newCardForm.name}
                  onChange={(e) => setNewCardForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Mã Thẻ RFID (UID) *</label>
                <input
                  type="text"
                  required
                  placeholder="VD: 4F BC 4B 41 hoặc 4FBC4B41"
                  value={newCardForm.uid}
                  onChange={(e) => setNewCardForm((p) => ({ ...p, uid: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-blue-600 focus:outline-none focus:border-blue-500"
                />
                <p className="text-[10px] text-slate-400 mt-1">Gõ mã HEX hoặc quẹt thẻ trên đầu đọc để tự điền.</p>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Số điện thoại</label>
                <input
                  type="tel"
                  placeholder="VD: 0901234567"
                  value={newCardForm.phone_number}
                  onChange={(e) => setNewCardForm((p) => ({ ...p, phone_number: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Ghi chú</label>
                <input
                  type="text"
                  placeholder="VD: Khách VIP / Thẻ nhân viên"
                  value={newCardForm.note}
                  onChange={(e) => setNewCardForm((p) => ({ ...p, note: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCardModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-sm"
                >
                  Lưu & Cấp Thẻ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit Customer RFID Card */}
      {showEditCardModal && editingCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-amber-600" />
                <span>Gán / Đổi Mã Thẻ RFID Khách Hàng</span>
              </h3>
              <button
                onClick={() => setShowEditCardModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleEditCardSubmit} className="space-y-3.5 pt-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Tên khách hàng *</label>
                <input
                  type="text"
                  required
                  placeholder="VD: khachhang1"
                  value={editCustomerName}
                  onChange={(e) => setEditCustomerName(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Số điện thoại (dùng để đăng nhập web) *</label>
                <input
                  type="text"
                  required
                  placeholder="VD: 0763644017"
                  value={editCustomerPhone}
                  onChange={(e) => setEditCustomerPhone(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">Mã UID Thẻ RFID *</label>
                  {rfidLastScan?.event?.uid && (
                    <button
                      type="button"
                      onClick={() => setEditCardUid(rfidLastScan.event.uid)}
                      className="text-[11px] text-blue-600 font-bold hover:underline"
                    >
                      Lấy mã vừa quét ({rfidLastScan.event.uid})
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  placeholder="VD: 9A 8A 77 41 hoặc quét thẻ..."
                  value={editCardUid}
                  onChange={(e) => setEditCardUid(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold focus:outline-none focus:border-blue-500"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Nhập mã HEX của thẻ hoặc đưa thẻ vào đầu đọc RC522 để tự động điền.
                </p>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditCardModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-sm"
                >
                  Lưu & Áp Dụng
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NATIVE <dialog>: REMOTE ESP32 SCALE CALIBRATION (Wi-Fi MQTT + USB Serial) */}
      <dialog
        ref={calibDialogRef}
        aria-labelledby="scale-calib-dialog-title"
        closedby="any"
        className="w-full max-w-lg rounded-3xl p-0 border border-slate-200 bg-white text-slate-900 shadow-2xl overflow-hidden m-auto"
      >
        {calibModal && (() => {
          const live = sensorReadings[calibModal.slotId] || null;
          const liveAgeSec = live?.updated_at
            ? Math.max(0, Math.round((Date.now() - new Date(live.updated_at).getTime()) / 1000))
            : null;
          const isOnline = liveAgeSec !== null && liveAgeSec <= 15;
          const isUsbActiveForSlot = usbConnected && usbTargetSlotRef.current === calibModal.slotId;
          const presetWeights = Array.from(
            new Set(
              [
                calibModal.productUnitWeight ? Number(calibModal.productUnitWeight) : null,
                48,
                330,
                355,
                391,
                500
              ].filter((v) => Number.isFinite(v) && v > 0)
            )
          ).sort((a, b) => a - b);

          return (
            <div className="flex flex-col max-h-[90vh]">
              {/* Dialog Header */}
              <div className="px-6 py-4 bg-slate-900 text-white flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-400/30 font-mono text-[11px] font-black">
                      {calibModal.slotId}
                    </span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      isOnline
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                        : 'bg-slate-700 text-slate-300 border-slate-600'
                    }`}>
                      <Wifi className="w-3 h-3" />
                      {isOnline ? 'Wi-Fi MQTT Online' : 'Chưa thấy tín hiệu cân'}
                    </span>
                    {isUsbActiveForSlot && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-200 border border-blue-400/30">
                        <Cpu className="w-3 h-3" /> USB sẵn sàng
                      </span>
                    )}
                  </div>
                  <h1 id="scale-calib-dialog-title" className="text-base font-extrabold tracking-tight mt-1.5">
                    Hiệu chỉnh cân từ xa (t / c xx)
                  </h1>
                  <p className="text-xs text-slate-400 truncate">{calibModal.slotLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => calibDialogRef.current?.close()}
                  aria-label="Đóng cửa sổ hiệu chỉnh cân"
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 transition shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Dialog Body */}
              <div className="p-6 space-y-4 overflow-y-auto">
                {/* Live Telemetry Strip */}
                <div className="rounded-2xl bg-slate-950 text-white p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                      Cân đang đo thực tế
                    </div>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span className={`text-3xl font-mono font-black tabular-nums ${
                        live && Number(live.weight) < 0 ? 'text-amber-400' : 'text-emerald-400'
                      }`}>
                        {live ? `${Number(live.weight).toFixed(1)} g` : '-- g'}
                      </span>
                      {live && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          live.stable
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}>
                          {live.stable ? '● Ổn định' : '⏳ Đang cân...'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[10px] font-semibold text-slate-400 uppercase">Hệ số (calFactor)</div>
                    <div className="font-mono text-sm font-black text-sky-300 tabular-nums mt-0.5">
                      {live?.factor !== undefined && live?.factor !== null ? Number(live.factor).toFixed(2) : 'Chưa đọc'}
                    </div>
                    <button
                      type="button"
                      disabled={calibModal.sending}
                      onClick={() => handleRemoteScaleCommand('info')}
                      className="mt-1 text-[10px] font-bold text-slate-300 hover:text-white underline disabled:opacity-50"
                    >
                      Đọc thông số (i)
                    </button>
                  </div>
                </div>

                {/* Step 1: Anti-Drift & Remote Recovery (Tare 0g / Reset HX711 / Reboot ESP32) */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
                  <div>
                    <div className="text-xs font-extrabold text-slate-900">
                      Bước 1 · Khắc phục trôi cân &amp; Reset từ xa (không cần rút điện ESP32)
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Khi cân trống bị trôi, bấm <strong>Trừ bì 0g</strong>. Nếu số nhảy loạn hoặc đơ, bấm <strong>Reset HX711</strong> hoặc <strong>Reboot ESP32</strong>.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={calibModal.sending}
                      onClick={() => handleRemoteScaleCommand('tare')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                      title="Gửi lệnh t: đưa mốc cân trống về 0g"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Trừ bì 0g (t)
                    </button>
                    <button
                      type="button"
                      disabled={calibModal.sending}
                      onClick={() => handleRemoteScaleCommand('hxreset')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                      title="Khởi động lại chip HX711 (power down/up) + trừ bì 0g trong 0.5s mà không mất Wi-Fi"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Reset HX711
                    </button>
                    <button
                      type="button"
                      disabled={calibModal.sending}
                      onClick={() => handleRemoteScaleCommand('reboot')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                      title="Khởi động lại hoàn toàn bo ESP32 từ xa (tương đương bấm nút EN / rút điện cắm lại)"
                    >
                      <Cpu className="w-3.5 h-3.5" /> Reboot ESP32
                    </button>
                  </div>

                  {/* Khử trôi KHÔNG CẦN nhấc hàng đang đặt trên kệ */}
                  <div className="pt-2.5 border-t border-slate-200 space-y-2">
                    <div className="text-[11px] font-bold text-slate-700">
                      Khử trôi không cần nhấc hàng <code className="px-1 py-0.5 bg-slate-200 rounded text-[10px]">w xx</code>
                      <span className="font-normal text-slate-500"> (dịch mốc 0 về đúng tổng gram đang có trên kệ, giữ nguyên hệ số):</span>
                    </div>
                    {calibModal.productUnitWeight && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {[0, 1, 2, 3].map((qty) => {
                          const targetG = Math.round(qty * Number(calibModal.productUnitWeight));
                          return (
                            <button
                              key={qty}
                              type="button"
                              disabled={calibModal.sending}
                              onClick={() => {
                                setCalibModal((prev) => prev ? { ...prev, driftTargetGrams: String(targetG) } : prev);
                                handleRemoteScaleCommand('fix_drift', { grams: targetG });
                              }}
                              className="px-2 py-1 rounded-lg text-[11px] font-mono font-bold bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-slate-200 hover:border-emerald-300 transition disabled:opacity-50"
                            >
                              {qty === 0 ? 'Trống (0g)' : `${qty} món (${targetG}g)`}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="50000"
                        value={calibModal.driftTargetGrams ?? '0'}
                        onChange={(e) => setCalibModal((prev) => prev ? { ...prev, driftTargetGrams: e.target.value } : prev)}
                        placeholder="Tổng gram thật trên cân (VD: 782)"
                        aria-label="Tổng khối lượng thật trên cân để khử trôi"
                        className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-xs font-bold text-slate-900"
                      />
                      <button
                        type="button"
                        disabled={calibModal.sending}
                        onClick={() => handleRemoteScaleCommand('fix_drift')}
                        className="shrink-0 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50"
                      >
                        Khóa mốc này
                      </button>
                    </div>
                  </div>
                </div>

                {/* Step 2: Calibrate with known weight (c xx) */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRemoteScaleCommand('calibrate');
                  }}
                  className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 space-y-3"
                >
                  <div>
                    <div className="text-xs font-extrabold text-slate-900">
                      Bước 2 · Hiệu chỉnh bằng vật mẫu <code className="px-1.5 py-0.5 bg-blue-100 text-blue-800 rounded text-[11px]">c xx</code>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Đặt 1 vật có khối lượng chuẩn lên cân, chờ số ngừng nhảy rồi nhập số gram thực tế:
                    </p>
                  </div>

                  {/* Quick weight presets */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-semibold text-slate-500 mr-0.5">Chọn nhanh:</span>
                    {presetWeights.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setCalibModal((prev) => prev ? { ...prev, grams: String(w) } : prev)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border transition ${
                          Number(calibModal.grams) === w
                            ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-blue-700'
                        }`}
                      >
                        {w}g
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <label htmlFor="calib-grams-input" className="sr-only">
                      Khối lượng vật mẫu thực tế (gram)
                    </label>
                    <div className="relative flex-1">
                      <input
                        id="calib-grams-input"
                        type="number"
                        step="0.1"
                        min="0.1"
                        max="50000"
                        required
                        autoFocus
                        value={calibModal.grams}
                        onChange={(e) => setCalibModal((prev) => prev ? { ...prev, grams: e.target.value } : prev)}
                        placeholder="VD: 391"
                        className="w-full px-3.5 py-2.5 pr-12 rounded-xl border border-blue-300 bg-white font-mono text-sm font-black text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                        gram
                      </span>
                    </div>
                    <button
                      type="submit"
                      disabled={calibModal.sending}
                      className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {calibModal.sending ? 'Đang gửi...' : `Hiệu chỉnh (c ${calibModal.grams || 'xx'})`}
                    </button>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(calibModal.syncUnitWeight)}
                      onChange={(e) => setCalibModal((prev) => prev ? { ...prev, syncUnitWeight: e.target.checked } : prev)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    Đồng thời cập nhật khối lượng chuẩn 1 món trên web bằng {calibModal.grams || '...'}g
                  </label>
                </form>

                {/* Live Feedback / ESP32 ACK Banner */}
                {calibModal.feedback && (
                  <div
                    role="status"
                    className={`rounded-2xl px-4 py-3 text-xs font-semibold border flex items-start gap-2.5 ${
                      calibModal.feedback.ok && calibModal.feedback.acked
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : calibModal.feedback.ok
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {calibModal.feedback.ok && calibModal.feedback.acked ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <div>{calibModal.feedback.message}</div>
                      {calibModal.feedback.factor !== undefined && calibModal.feedback.factor !== null && (
                        <div className="font-mono text-[11px] opacity-90">
                          Hệ số mới lưu trên EEPROM ESP32: <strong>{Number(calibModal.feedback.factor).toFixed(2)}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Advanced Settings (Direct Factor / Reset) */}
                <details className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3">
                  <summary className="text-xs font-bold text-slate-700 cursor-pointer select-none">
                    Nâng cao (Nhập trực tiếp hệ số cal / Reset mặc định r)
                  </summary>
                  <div className="mt-3 pt-3 border-t border-slate-200 space-y-3">
                    <div className="flex items-center gap-2">
                      <label htmlFor="calib-factor-input" className="text-[11px] font-bold text-slate-600 shrink-0">
                        Hệ số <code className="px-1 bg-slate-200 rounded">cal</code>:
                      </label>
                      <input
                        id="calib-factor-input"
                        type="number"
                        step="0.01"
                        value={calibModal.factorInput}
                        onChange={(e) => setCalibModal((prev) => prev ? { ...prev, factorInput: e.target.value } : prev)}
                        placeholder="VD: 420.5"
                        className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-xs font-bold text-slate-900"
                      />
                      <button
                        type="button"
                        disabled={calibModal.sending}
                        onClick={() => handleRemoteScaleCommand('set_factor')}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold transition disabled:opacity-50"
                      >
                        Áp dụng
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500">
                        Khôi phục hệ số gốc 420.0 về mặc định <code className="px-1 bg-slate-200 rounded">r</code>
                      </span>
                      <button
                        type="button"
                        disabled={calibModal.sending}
                        onClick={() => handleRemoteScaleCommand('reset')}
                        className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition disabled:opacity-50"
                      >
                        Reset mặc định (r)
                      </button>
                    </div>
                  </div>
                </details>
              </div>

              {/* Dialog Footer */}
              <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Mọi hệ số được lưu trực tiếp vào bộ nhớ ESP32 (mất điện không mất).
                </span>
                <button
                  type="button"
                  onClick={() => calibDialogRef.current?.close()}
                  className="px-4 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition"
                >
                  Đóng
                </button>
              </div>
            </div>
          );
        })()}
      </dialog>

    </div>
  );
}
