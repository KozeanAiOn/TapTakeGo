import React, { useState, useEffect, useRef } from 'react';
import { apiFetch, formatVND, socket, resolveImageUrl, PRODUCT_PLACEHOLDER_IMAGE } from '../services/api';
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
  Eye,
  EyeOff,
  Key,
  Shield,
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
  Zap,
  CheckCircle2,
  Activity,
  Wifi,
  CreditCard,
  GitBranch,
  UploadCloud,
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
  const [showPasswords, setShowPasswords] = useState({});
  const [showAddAccountModal, setShowAddAccountModal] = useState(false);
  const [newAccForm, setNewAccForm] = useState({
    name: '',
    phone_number: '',
    password: '',
    rfid_card_id: '',
    role: 'customer'
  });
  const [selectedCustomerHistory, setSelectedCustomerHistory] = useState(null);
  const [customerDetailTab, setCustomerDetailTab] = useState('all'); // 'all' | 'visits' | 'payments' | 'complaints'
  const [settings, setSettings] = useState(null);
  const [activeShopperCount, setActiveShopperCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Physical Shelves & 3x3 Slot Management State
  const [physicalShelves, setPhysicalShelves] = useState([
    { id: 'SHELF_01', name: 'Kệ Hàng Số 1 (Gian Trưng Bày Chính)', rows: 3, cols: 3 }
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
  const [offlineAlerts, setOfflineAlerts] = useState([]);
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
  const [testUidInput, setTestUidInput] = useState('4F BC 4B 41');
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
    source: 1,
    dual_cam: true,
    person_source: 0,
    model_mode: 'both',
    customer_detected: false,
    customer_count: 0,
    customers_present: [],
    customer_labels: {},
    recent_interactions: [],
    detections_count: 0,
    product_counts: {},
    detections: []
  });
  const [aiLoading, setAiLoading] = useState(false);
  const [editingAiCustomerId, setEditingAiCustomerId] = useState(null);
  const [aiCustomerNameInput, setAiCustomerNameInput] = useState('');
  const [aiConfigForm, setAiConfigForm] = useState({
    source: 1, // Camera 1: Camo (Kệ hàng / Vật phẩm)
    dual_cam: true,
    person_source: 0, // Camera 0: Webcam Laptop (Nhận diện khách)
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
    store_name: '',
    address: ''
  });

  // Git Push State
  const [gitStatus, setGitStatus] = useState({ changedFiles: [], lastCommit: '', clean: true });
  const [gitCommitMsg, setGitCommitMsg] = useState('');
  const [gitPushing, setGitPushing] = useState(false);
  const [gitMsg, setGitMsg] = useState('');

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
    const onPaymentSuccess = () => { fetchOrders(); fetchCustomers(); };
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

    const onScaleCameraUnmatched = (payload) => {
      if (payload?.message) {
        setStatusMsg(payload.message);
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
    socket.on('payment_success', onPaymentSuccess);
    socket.on('cart_updated', onCartUpdated);
    socket.on('users_status_updated', onUsersUpdated);
    socket.on('gate_scan_event', onGateScan);
    socket.on('scale_camera_unmatched', onScaleCameraUnmatched);
    socket.on('sensor_health_alert', onSensorHealthAlert);

    return () => {
      socket.off('shelf_updated', onShelfUpdated);
      socket.off('sensor_reading', onSensorReading);
      socket.off('payment_success', onPaymentSuccess);
      socket.off('cart_updated', onCartUpdated);
      socket.off('users_status_updated', onUsersUpdated);
      socket.off('gate_scan_event', onGateScan);
      socket.off('scale_camera_unmatched', onScaleCameraUnmatched);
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
      fetchAiStatus();
      const interval = setInterval(fetchAiStatus, 2000);
      return () => clearInterval(interval);
    } else if (activeTab === 'rfid_gate') {
      fetchGateState();
      const interval = setInterval(fetchGateState, 3000);
      return () => clearInterval(interval);
    } else if (activeTab === 'settings') {
      fetchGitStatus();
    }
  }, [activeTab]);

  useEffect(() => {
    usbTargetSlotRef.current = (usbTargetSlotId || 'KH1_1').trim().toUpperCase() || 'KH1_1';
  }, [usbTargetSlotId]);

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
      fetchSystemHealth()
    ]);
    setLoading(false);
  };

  const fetchSystemHealth = async () => {
    try {
      const res = await apiFetch('/shelves/health');
      if (res && Array.isArray(res.offlineDevices)) {
        setOfflineAlerts(res.offlineDevices);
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
      setNewAccForm((prev) => ({ ...prev, rfid_card_id: cleanUid }));
      setStatusMsg(`✓ Đã tự điền mã thẻ RFID "${cleanUid}" vào form tạo tài khoản!`);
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
          source: res.stats?.source ?? 1,
          dual_cam: res.stats?.dual_cam ?? Boolean(res.config?.dual_cam),
          person_source: res.stats?.person_source ?? res.config?.person_source ?? 0,
          model_mode: res.stats?.model_mode || 'both',
          customer_detected: Boolean(res.stats?.customer_detected),
          customer_count: res.stats?.customer_count || 0,
          customers_present: res.stats?.customers_present || [],
          customer_labels: res.stats?.customer_labels || {},
          recent_interactions: res.stats?.recent_interactions || [],
          detections_count: res.stats?.detections_count || 0,
          product_counts: res.stats?.product_counts || {},
          detections: res.stats?.detections || []
        });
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
        setStatusMsg('Đã dừng Camera AI');
      } else {
        const res = await apiFetch('/ai/start', {
          method: 'POST',
          body: JSON.stringify(aiConfigForm)
        });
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
      setStatusMsg('Đã cập nhật cấu hình Camera AI');
      setTimeout(fetchAiStatus, 500);
    } catch (e) {
      setStatusMsg('Lỗi cập nhật: ' + e.message);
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

  const toggleShowPassword = (id) => {
    setShowPasswords((prev) => ({ ...prev, [id]: !prev[id] }));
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

  const handleCreateAccountSubmit = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/auth/admin/create-account', {
        method: 'POST',
        body: JSON.stringify(newAccForm)
      });
      showNotice(`Đã tạo tài khoản cho ${newAccForm.name}!`);
      setShowAddAccountModal(false);
      setNewAccForm({ name: '', phone_number: '', password: '', rfid_card_id: '', role: 'customer' });
      fetchCustomers();
    } catch (err) {
      alert(err.message);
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
    if (!port?.writable) return;
    try {
      const writer = port.writable.getWriter();
      await writer.write(new TextEncoder().encode(`${cmd}\n`));
      writer.releaseLock();
      showNotice(`Đã gửi lệnh "${cmd}" xuống ESP32 qua USB!`);
    } catch (err) {
      setUsbError(`Không gửi được lệnh xuống ESP32: ${err.message}`);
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
            const targetSlot = (parsed.slot_id && typeof parsed.slot_id === 'string' && parsed.slot_id.trim())
              ? parsed.slot_id.trim().toUpperCase()
              : usbTargetSlotRef.current;

            setUsbLastLog({ slot_id: targetSlot, weight: weightVal, pcs: pcsVal, stable: isStable });

            // Cap nhat UI ngay lap tuc khong can cho phan hoi mang
            const roundedWeight = Math.max(0, Math.round(weightVal * 10) / 10);
            const nowIso = new Date().toISOString();
            setSensorReadings((prev) => ({
              ...prev,
              [targetSlot]: {
                slot_id: targetSlot,
                weight: roundedWeight,
                pcs: pcsVal,
                stable: isStable,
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
                  estimated_quantity: unitW > 0 ? Math.round(roundedWeight / unitW) : s.estimated_quantity
                };
              })
            );

            const now = Date.now();
            if (!lastSentBySlot[targetSlot]) {
              lastSentBySlot[targetSlot] = { weight: null, stable: null, at: 0 };
            }
            const slotState = lastSentBySlot[targetSlot];
            const weightMoved = slotState.weight === null || Math.abs(weightVal - slotState.weight) >= 0.2;
            const stableFlipped = isStable !== slotState.stable;
            const heartbeatDue = now - slotState.at >= 1500;

            if ((weightMoved || stableFlipped) && now - slotState.at >= 80 || heartbeatDue) {
              const payload = {
                slot_id: targetSlot,
                weight: weightVal,
                pcs: pcsVal,
                stable: isStable
              };

              if (socket.connected) {
                slotState.weight = weightVal;
                slotState.stable = isStable;
                slotState.at = now;
                socket.emit('sensor_reading', payload);
              } else if (!inFlight) {
                inFlight = true;
                slotState.weight = weightVal;
                slotState.stable = isStable;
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
        setSettingsForm(res.data);
      }
    } catch (err) {
      console.warn(err);
    }
  };

  const fetchActiveShoppers = async () => {
    try {
      const res = await apiFetch('/auth/current-shopper');
      setActiveShopperCount(res.data.shopper ? 1 : 0);
    } catch {
      setActiveShopperCount(0);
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

  const fetchGitStatus = async () => {
    try {
      const res = await apiFetch('/settings/git-status');
      if (res.success) {
        setGitStatus(res);
      }
    } catch (e) {
      console.warn('Lỗi kiểm tra git:', e);
    }
  };

  const handleGitPush = async () => {
    setGitPushing(true);
    setGitMsg('Đang đẩy mã nguồn lên GitHub...');
    try {
      const res = await apiFetch('/settings/git-push', {
        method: 'POST',
        body: JSON.stringify({ message: gitCommitMsg || undefined })
      });
      if (res.success) {
        setGitMsg('✅ ' + (res.message || 'Đã đẩy lên GitHub thành công!'));
        setGitCommitMsg('');
        fetchGitStatus();
      } else {
        setGitMsg('❌ ' + (res.message || 'Không thể đẩy lên GitHub'));
      }
    } catch (e) {
      setGitMsg('❌ Lỗi: ' + e.message);
    } finally {
      setGitPushing(false);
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
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">Bảng điều khiển</h1>
          {statusMsg && (
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full animate-fade-in inline-flex items-center gap-1.5">
              <CheckCircle className="w-3.5 h-3.5" /> {statusMsg}
            </span>
          )}
        </div>

        <button
          onClick={fetchAll}
          className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200/80 rounded-xl text-slate-600 hover:text-slate-900 text-xs font-semibold transition inline-flex items-center gap-1.5 shadow-sm"
          title="Làm mới dữ liệu"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Sensor / Camera Offline Health Alert Banner (IT-19) */}
      {offlineAlerts.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-rose-800 shadow-sm">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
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

      {/* 8-Tab Admin Navigation Bar */}
      <div className="flex flex-wrap gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200/80 shadow-sm">
        <button
          onClick={() => setActiveTab('dashboard')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'dashboard' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
          }`}
        >
          <LayoutDashboard className="w-3.5 h-3.5" /> Dashboard
        </button>

        <button
          onClick={() => setActiveTab('products')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'products' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
          }`}
        >
          <Package className="w-3.5 h-3.5" /> Sản Phẩm ({products.length})
        </button>

        <button
          onClick={() => setActiveTab('shelves')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'shelves' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
          }`}
        >
          <Layers className="w-3.5 h-3.5" /> Kệ Hàng &amp; Cảm Biến ({shelves.length})
          {lowStockShelves.length > 0 && (
            <span className="min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center font-bold tabular-nums">
              {lowStockShelves.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('orders')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'orders' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
          }`}
        >
          <FileText className="w-3.5 h-3.5" /> Đơn Hàng ({orders.length})
        </button>

        <button
          onClick={() => setActiveTab('customers')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'customers' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
          }`}
        >
          <Users className="w-3.5 h-3.5" /> Khách Hàng ({customers.length})
          {customers.filter((c) => c.is_in_store).length > 0 && (
            <span className="min-w-4 h-4 px-1 rounded-full bg-emerald-500 text-white text-[10px] flex items-center justify-center font-bold tabular-nums">
              {customers.filter((c) => c.is_in_store).length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('rfid_gate')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'rfid_gate'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 hover:text-blue-600 hover:bg-blue-50/70'
          }`}
        >
          <Radio className={`w-3.5 h-3.5 ${activeTab === 'rfid_gate' ? 'text-white' : 'text-emerald-500'}`} />
          <span>Cổng RFID &amp; Quét Thẻ</span>
          {gateData.counts?.inside > 0 && (
            <span className="min-w-4 h-4 px-1 rounded-full bg-emerald-500 text-white text-[10px] flex items-center justify-center font-bold tabular-nums">
              {gateData.counts.inside}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('camera_ai')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'camera_ai'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:text-indigo-600 hover:bg-indigo-50/70'
          }`}
        >
          <Camera className={`w-3.5 h-3.5 ${activeTab === 'camera_ai' ? 'text-white' : 'text-indigo-500'}`} />
          <span>Camera AI Kệ Hàng</span>
          {aiState.running && (
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          )}
        </button>

        <button
          onClick={() => setActiveTab('settings')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs transition-all ${
            activeTab === 'settings' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
          }`}
        >
          <SettingsIcon className="w-3.5 h-3.5" /> Cài Đặt Ngân Hàng &amp; VietQR
        </button>
      </div>

      {/* TAB 1: DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="space-y-5">
          {/* 4 Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <DollarSign className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">Doanh thu hôm nay</p>
                <p className="text-xl font-extrabold text-slate-900 tabular-nums">{formatVND(todayRevenue)}</p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">Hóa đơn</p>
                <p className="text-xl font-extrabold text-slate-900 tabular-nums">{orders.length} đơn</p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">Đang mua sắm</p>
                <p className="text-xl font-extrabold text-slate-900 tabular-nums">{activeShopperCount} khách</p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex items-center gap-3.5">
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                lowStockShelves.length > 0 ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500'
              }`}>
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">Kệ cần bổ sung</p>
                <p className={`text-xl font-extrabold tabular-nums ${lowStockShelves.length > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                  {lowStockShelves.length} kệ
                </p>
              </div>
            </div>
          </div>

          {/* Shelf Realtime Health Matrix */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                Trạng thái kệ hàng
              </h2>
              <span className="text-[11px] text-slate-400 font-mono">HX711</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {shelves.map((slot) => {
                const isLow = slot.status === 'Needs Restock';
                return (
                  <div key={slot._id} className={`p-4 rounded-2xl border transition-all ${
                    isLow ? 'bg-rose-50/70 border-rose-200' : 'bg-slate-50 border-slate-200'
                  }`}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-mono font-bold text-xs bg-slate-900 text-white px-2 py-0.5 rounded">
                        {slot.slot_id}
                      </span>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        isLow ? 'bg-rose-200 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                      }`}>
                        {isLow ? 'Sắp Hết' : 'Bình Thường'}
                      </span>
                    </div>

                    <h4 className="font-bold text-slate-800 text-sm truncate">{slot.product?.name || 'Chưa gán SP'}</h4>
                    <p className="text-xs text-slate-500 mb-3">
                      Ước tính còn: <strong className="text-slate-900 font-bold">{slot.estimated_quantity} món</strong>
                    </p>

                    <div className="flex justify-between items-center text-xs font-mono text-slate-600 bg-white p-2 rounded-xl border border-slate-200 mb-3">
                      <span>Cân nặng:</span>
                      <strong className="text-blue-600 font-bold">{slot.current_total_weight}g</strong>
                    </div>

                    {isLow && (
                      <button
                        onClick={() => handleRestockShelf(slot.slot_id, 10)}
                        className="w-full py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Nạp Đầy Kệ (10 Món)
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PRODUCTS */}
      {activeTab === 'products' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Form: Add / Edit Product */}
          <div className="lg:col-span-4 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm h-fit">
            <h3 className="font-bold text-slate-900 text-base mb-4 flex items-center gap-2">
              {editingProductId ? <Edit3 className="w-5 h-5 text-blue-600" /> : <Plus className="w-5 h-5 text-blue-600" />}
              {editingProductId ? 'Chỉnh Sửa Sản Phẩm' : 'Thêm Sản Phẩm Mới'}
            </h3>

            <form onSubmit={handleSaveProduct} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Tên sản phẩm *</label>
                <input
                  type="text"
                  required
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  placeholder="VD: Coca Cola Sleek 330ml"
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Mã SKU</label>
                  <input
                    type="text"
                    value={productForm.sku}
                    onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                    placeholder="BEV-COCA-330"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Cân nặng chuẩn (g) *</label>
                  <input
                    type="number"
                    required
                    value={productForm.weight_per_unit}
                    onChange={(e) => setProductForm({ ...productForm, weight_per_unit: e.target.value })}
                    placeholder="390"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Đơn giá (VND) *</label>
                  <input
                    type="number"
                    required
                    value={productForm.price}
                    onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                    placeholder="12000"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Số lượng tồn kho</label>
                  <input
                    type="number"
                    value={productForm.stock}
                    onChange={(e) => setProductForm({ ...productForm, stock: e.target.value })}
                    placeholder="20"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Ảnh sản phẩm (Link URL hoặc Tải từ máy)</label>
                <div className="flex items-center gap-2.5">
                  <img
                    src={resolveImageUrl(productForm.image)}
                    onError={(e) => { e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE; }}
                    alt="Xem trước sản phẩm"
                    className="w-11 h-11 object-cover rounded-xl bg-slate-100 border border-slate-200 shrink-0"
                  />
                  <div className="flex-1 space-y-1.5 min-w-0">
                    <input
                      type="text"
                      value={productForm.image}
                      onChange={(e) => setProductForm({ ...productForm, image: e.target.value })}
                      placeholder="https://... hoặc tải ảnh từ máy"
                      className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="flex items-center gap-1.5">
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
                              handleUploadImageFile(file, (url) => setProductForm((prev) => ({ ...prev, image: url })));
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {productForm.image && (
                        <button
                          type="button"
                          onClick={() => setProductForm({ ...productForm, image: '' })}
                          className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition"
                        >
                          Xóa ảnh
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-md transition"
                >
                  {editingProductId ? 'Lưu Thay Đổi' : 'Thêm Vào Kho'}
                </button>
                {editingProductId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProductId(null);
                      setProductForm({ name: '', sku: '', barcode: '', price: '', weight_per_unit: '', stock: '', image: '', category: 'Nước giải khát' });
                    }}
                    className="px-4 py-2.5 bg-slate-200 text-slate-700 rounded-xl text-sm font-semibold"
                  >
                    Hủy
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Right Table: Product List */}
          <div className="lg:col-span-8 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <h3 className="font-bold text-slate-900 text-base">Danh Mục Sản Phẩm ({products.length})</h3>
              <button
                type="button"
                onClick={handleRestoreDefaultProducts}
                className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                title="Khôi phục lại các sản phẩm mẫu (Coca, RedBull, Lay's, Aquafina, Vật 48g)"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Khôi Phục Sản Phẩm Mẫu
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-100 text-slate-800 uppercase font-bold text-[11px]">
                  <tr>
                    <th className="p-3 rounded-l-xl">Sản Phẩm</th>
                    <th className="p-3">SKU</th>
                    <th className="p-3">Cân Nặng</th>
                    <th className="p-3">Giá Bán</th>
                    <th className="p-3">Kho</th>
                    <th className="p-3 rounded-r-xl text-right">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {products.map((p) => (
                    <tr key={p._id} className="hover:bg-slate-50 transition">
                      <td className="p-3 flex items-center gap-3">
                        <img
                          src={resolveImageUrl(p.image)}
                          onError={(e) => { e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE; }}
                          alt={p.name}
                          className="w-10 h-10 object-cover rounded-lg bg-slate-100 border"
                        />
                        <div>
                          <p className="font-bold text-slate-900 text-sm">{p.name}</p>
                          <span className="text-[10px] text-slate-400">{p.category}</span>
                        </div>
                      </td>
                      <td className="p-3 font-mono">{p.sku}</td>
                      <td className="p-3 font-mono font-bold text-blue-600">{p.weight_per_unit}g</td>
                      <td className="p-3 font-bold text-slate-900">{formatVND(p.price)}</td>
                      <td className="p-3 font-mono">{p.stock}</td>
                      <td className="p-3 text-right space-x-1">
                        <button
                          onClick={() => handleEditProduct(p)}
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                          title="Sửa"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteProduct(p._id)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition"
                          title="Xóa"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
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
                    <span>🏢 {ps.name}</span>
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

          {/* 2. HARDWARE SCALE TELEMETRY BAR (ESP32 USB SERIAL & WIFI) */}
          <div className="bg-white px-5 py-3.5 rounded-2xl border border-slate-200 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-wrap">
                <div className={`w-2.5 h-2.5 rounded-full ${usbConnected ? 'bg-emerald-500 animate-ping' : 'bg-slate-300'}`} />
                <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                  <span>Cân USB (ESP32 + HX711)</span>
                  {usbConnected && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200">
                      115200 baud
                    </span>
                  )}
                </div>
              </div>

            <div className="flex items-center gap-2 flex-wrap">
              <label className="text-[11px] font-bold text-slate-600">Đẩy vào ô:</label>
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
                <button
                  type="button"
                  onClick={() => sendUsbCommand('t')}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition"
                  title="Gửi lệnh Tare (về 0g) xuống ESP32"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Tare 0g
                </button>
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
                    <div className="flex items-center gap-2.5 mb-2">
                      <span className="px-2.5 py-1 bg-blue-500/30 text-blue-300 border border-blue-400/40 rounded-xl text-xs font-mono font-bold tracking-wider">
                        {currentShelf.id}
                      </span>
                      <h2 className="text-xl font-black text-white flex items-center gap-2">
                        {currentShelf.name} — MA TRẬN 3x3 CẢM BIẾN CÂN
                      </h2>
                    </div>
                    <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                      💡 <strong>Mô hình định danh 1:1:</strong> Mỗi ô trong ma trận 3x3 đại diện cho 1 chiếc cân Loadcell vật lý (Node ID). Bạn chỉ cần cấu hình sản phẩm và khối lượng chuẩn (g) ở chiếc cân đó để cân nặng và số lượng không bao giờ bị hiểu nhầm!
                    </p>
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

                      return (
                        <div
                          key={slotNum}
                          className={`bg-white rounded-3xl p-5 border transition-all duration-200 shadow-sm hover:shadow-md flex flex-col justify-between relative group ${
                            isLowStock
                              ? 'border-rose-300 ring-2 ring-rose-100'
                              : 'border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          {/* Card Header */}
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-3">
                              <div className="flex items-center gap-2">
                                <span className="px-2.5 py-1 bg-slate-900 text-white font-mono font-bold text-xs rounded-xl shadow-sm">
                                  Ô {String(slotNum).padStart(2, '0')}
                                </span>
                                <span className="px-2.5 py-1 bg-blue-50 text-blue-700 border border-blue-200 font-mono font-extrabold text-xs rounded-xl flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                  {slot.slot_id}
                                </span>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  isLowStock
                                    ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                    : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                                }`}
                              >
                                {isLowStock ? '⚠️ Cần bổ sung' : '✓ Hoạt động'}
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
                            <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 rounded-2xl border border-slate-200 text-center my-3">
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
                                <strong className="text-xs font-mono font-extrabold text-blue-600">
                                  {displayWeight}g
                                </strong>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-500 block font-medium">Ước tính SL</span>
                                <strong className="text-xs font-mono font-black text-emerald-600">
                                  {liveTelemetry?.pcs !== undefined && liveTelemetry?.pcs !== null
                                    ? liveTelemetry.pcs
                                    : (slot.estimated_quantity || 0)} món
                                </strong>
                              </div>
                            </div>
                          </div>

                          {/* Card Footer Actions */}
                          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5 flex-wrap">
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => handleRestockShelf(slot.slot_id, 1, 'add')}
                                className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-bold transition border border-emerald-200"
                                title="Thêm nhanh 1 món (+1)"
                              >
                                +1
                              </button>
                              <button
                                onClick={() => handleRestockShelf(slot.slot_id, 2, 'add')}
                                className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-bold transition border border-emerald-200"
                                title="Thêm nhanh 2 món (+2)"
                              >
                                +2
                              </button>
                              <button
                                onClick={() => openRestockModal(slot)}
                                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition"
                                title="Bổ sung số lượng tùy ý"
                              >
                                Bổ sung...
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => openSlotConfigModal(slotNum, slot)}
                                className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-bold transition border border-blue-200 flex items-center gap-1"
                                title="Cấu hình lại chiếc cân này (sản phẩm, khối lượng chuẩn, mã Node)"
                              >
                                <Edit3 className="w-3.5 h-3.5" /> Sửa
                              </button>
                              <button
                                onClick={() => handleClearSlot(selectedShelfId, slotNum, slot.slot_id)}
                                className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition"
                                title="Giải phóng / Gỡ cân khỏi ô này"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    // CASE B: EMPTY SLOT (NO SCALE CONFIGURED YET)
                    const standardSlotId = getStandardSlotId(selectedShelfId, slotNum);
                    const unconfiguredLive = sensorReadings[standardSlotId];

                    return (
                      <div
                        key={slotNum}
                        onClick={() => openSlotConfigModal(slotNum, null)}
                        className={`rounded-3xl p-6 border-2 border-dashed transition-all duration-200 flex flex-col items-center justify-center text-center cursor-pointer min-h-[260px] group shadow-inner ${
                          unconfiguredLive
                            ? 'bg-emerald-50/50 hover:bg-emerald-50 border-emerald-300 hover:border-emerald-500'
                            : 'bg-slate-50/70 hover:bg-blue-50/40 border-slate-300 hover:border-blue-400'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full mb-3">
                          <span className="px-2.5 py-1 bg-slate-200 text-slate-700 font-mono font-bold text-xs rounded-xl">
                            Ô {String(slotNum).padStart(2, '0')}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 font-mono text-[11px] font-black border border-blue-200 flex items-center gap-1">
                            <span className={`w-1.5 h-1.5 rounded-full ${unconfiguredLive ? 'bg-emerald-500 animate-ping' : 'bg-blue-500'}`} />
                            {standardSlotId}
                          </span>
                        </div>

                        <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 group-hover:text-blue-600 group-hover:border-blue-300 group-hover:scale-110 transition shadow-sm my-2">
                          <Scale className="w-7 h-7" />
                        </div>

                        <h4 className="font-bold text-slate-700 text-sm group-hover:text-blue-700 transition">
                          Ô Trống — Chưa Gắn Cân
                        </h4>

                        {unconfiguredLive ? (
                          <div className="my-2 px-3 py-1.5 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-mono font-extrabold">
                            📡 Đang đo thực tế: {unconfiguredLive.weight}g ({unconfiguredLive.stable ? 'Ổn định' : 'Đang cân'})
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 max-w-[200px] mt-1 mb-4">
                            Chiếc cân vật lý mặc định: <strong className="font-mono text-blue-600">{standardSlotId}</strong>
                          </p>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openSlotConfigModal(slotNum, null);
                          }}
                          className="px-4 py-2 bg-white hover:bg-blue-600 text-blue-700 hover:text-white rounded-xl text-xs font-bold border border-blue-300 shadow-sm transition flex items-center gap-1.5 mt-1"
                        >
                          <Plus className="w-4 h-4" /> Gắn Cân {standardSlotId}
                        </button>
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
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-slate-900 text-base">Đơn hàng ({orders.length})</h3>
            <button
              onClick={fetchOrders}
              className="text-xs text-blue-600 hover:underline flex items-center gap-1 font-bold"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Làm mới
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-100 text-slate-800 uppercase font-bold text-[11px]">
                <tr>
                  <th className="p-3 rounded-l-xl">Mã Đơn</th>
                  <th className="p-3">Khách Hàng</th>
                  <th className="p-3">Chi Tiết Hàng</th>
                  <th className="p-3">Tổng Tiền</th>
                  <th className="p-3">Trạng Thái</th>
                  <th className="p-3">Thời Gian</th>
                  <th className="p-3 rounded-r-xl text-right">Xử Lý Khiếu Nại</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <tr key={o._id} className="hover:bg-slate-50 transition">
                    <td className="p-3 font-mono font-bold text-blue-600">#{o.order_code}</td>
                    <td className="p-3">
                      <p className="font-bold text-slate-900">{o.customer_name || 'Khách vãng lai'}</p>
                      <span className="text-[10px] text-slate-400">{o.phone_number}</span>
                    </td>
                    <td className="p-3">
                      <ul className="space-y-0.5">
                        {o.items.map((i, idx) => (
                          <li key={idx} className="text-slate-600">
                            • {i.name} x<strong>{i.quantity}</strong>
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="p-3 font-extrabold text-slate-900 text-sm">{formatVND(o.total_amount)}</td>
                    <td className="p-3">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                        o.payment_status === 'Completed'
                          ? 'bg-emerald-100 text-emerald-700'
                          : o.payment_status === 'Refunded'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-700'
                      }`}>
                        {o.payment_status === 'Completed' ? 'Thành công' : o.payment_status === 'Refunded' ? 'Đã hoàn tiền' : 'Chờ xử lý'}
                      </span>
                    </td>
                    <td className="p-3 text-slate-400">{new Date(o.created_at).toLocaleString('vi-VN')}</td>
                    <td className="p-3 text-right">
                      {o.payment_status === 'Completed' ? (
                        <button
                          onClick={() => handleRefundOrder(o._id)}
                          className="px-3 py-1 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg font-bold text-xs transition"
                        >
                          Hoàn Tiền / Hủy
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">Đã xử lý</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: SETTINGS */}
      {activeTab === 'settings' && (
        <div className="max-w-2xl bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
          <h3 className="font-bold text-slate-900 text-base mb-4 flex items-center gap-2">
            <SettingsIcon className="w-4 h-4 text-blue-600" />
            Ngân hàng VietQR &amp; SePay
          </h3>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Mã Ngân Hàng (Bank BIN/Shortcode) *</label>
                <select
                  value={settingsForm.bank_id}
                  onChange={(e) => setSettingsForm({ ...settingsForm, bank_id: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-semibold focus:outline-none"
                >
                  <option value="MB">MBBank (Ngân hàng Quân Đội)</option>
                  <option value="VCB">Vietcombank (Ngoại Thương)</option>
                  <option value="TCB">Techcombank (Kỹ Thương)</option>
                  <option value="ACB">ACB (Á Châu)</option>
                  <option value="TPB">TPBank (Tiên Phong)</option>
                  <option value="VPB">VPBank (Việt Nam Thịnh Vượng)</option>
                  <option value="BIDV">BIDV (Đầu Tư & Phát Triển)</option>
                  <option value="ICB">VietinBank (Công Thương)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Số Tài Khoản Ngân Hàng *</label>
                <input
                  type="text"
                  required
                  value={settingsForm.bank_account}
                  onChange={(e) => setSettingsForm({ ...settingsForm, bank_account: e.target.value })}
                  placeholder="090123456789"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-mono font-bold focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Tên Chủ Tài Khoản (Không dấu) *</label>
              <input
                type="text"
                required
                value={settingsForm.account_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, account_name: e.target.value })}
                placeholder="TAP TAKE GO STORE"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-bold uppercase focus:outline-none"
              />
            </div>

            <div className="border-t border-slate-200 pt-4">
              <label className="text-xs font-bold text-slate-700 block mb-1">
                SePay Webhook Token / API Secret
              </label>
              <input
                type="text"
                value={settingsForm.sepay_token}
                onChange={(e) => setSettingsForm({ ...settingsForm, sepay_token: e.target.value })}
                placeholder="Nhập secret token từ SePay dashboard"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 font-mono focus:outline-none"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Địa chỉ Webhook cấu hình trên SePay:{' '}
                <code className="bg-slate-100 px-1.5 py-0.5 rounded text-blue-600 font-bold break-all">
                  {(typeof window !== 'undefined' ? window.location.origin : 'https://taptakego.tail9f43b5.ts.net')}/api/webhook/payment
                </code>
              </p>
            </div>

            <div className="border-t border-slate-200 pt-4">
              <label className="text-xs font-bold text-slate-700 block mb-1">Tên Cửa Hàng & Địa Chỉ</label>
              <input
                type="text"
                value={settingsForm.store_name}
                onChange={(e) => setSettingsForm({ ...settingsForm, store_name: e.target.value })}
                placeholder="Tap Take Go - Cửa Hàng Số 1"
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 mb-2 focus:outline-none"
              />
              <input
                type="text"
                value={settingsForm.address}
                onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })}
                placeholder="Địa chỉ..."
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-md transition flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4" /> Lưu Cấu Hình Ngân Hàng
            </button>
          </form>

          {/* GIT SYNC CARD */}
          <div className="mt-8 pt-6 border-t border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h4 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <GitBranch className="w-5 h-5 text-purple-600" />
                Đồng Bộ Mã Nguồn Lên GitHub
              </h4>
              <button
                type="button"
                onClick={fetchGitStatus}
                className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Kiểm tra
              </button>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 mb-4 text-xs font-mono space-y-1.5">
              <div className="text-slate-500 font-sans font-semibold">Repository Remote:</div>
              <div className="text-purple-700 font-bold break-all bg-purple-50/50 p-2 rounded-lg border border-purple-100">
                https://github.com/KozeanAiOn/TapTakeGo.git
              </div>
              {gitStatus.lastCommit && (
                <div className="text-slate-600 pt-1">
                  Commit gần nhất: <span className="font-semibold text-slate-900">{gitStatus.lastCommit}</span>
                </div>
              )}
              <div className="pt-1 flex items-center gap-2 font-sans font-bold">
                Trạng thái:
                {gitStatus.clean ? (
                  <span className="text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Thư mục sạch, không có thay đổi chờ commit
                  </span>
                ) : (
                  <span className="text-amber-600 flex items-center gap-1">
                    <Activity className="w-3.5 h-3.5" /> Có {gitStatus.changedFiles?.length || 0} tệp tin đã thay đổi
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Ghi chú commit (Tùy chọn):</label>
                <input
                  type="text"
                  value={gitCommitMsg}
                  onChange={(e) => setGitCommitMsg(e.target.value)}
                  placeholder="VD: Cập nhật hệ thống Tap Take Go..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>

              <button
                type="button"
                onClick={handleGitPush}
                disabled={gitPushing}
                className={`w-full py-3 rounded-xl text-sm font-bold shadow-md transition flex items-center justify-center gap-2 ${
                  gitPushing 
                    ? 'bg-purple-400 cursor-not-allowed text-white' 
                    : 'bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white active:scale-[0.99]'
                }`}
              >
                {gitPushing ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Đang đẩy lên GitHub...
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-4 h-4" />
                    Đẩy Lên GitHub Ngay (Git Push)
                  </>
                )}
              </button>

              {gitMsg && (
                <div className={`p-3 rounded-xl text-xs font-semibold ${gitMsg.startsWith('✅') ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
                  {gitMsg}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: CUSTOMERS MONITORING & ACCOUNT DIRECTORY */}
      {activeTab === 'customers' && (
        <div className="space-y-6">
          {/* Top Header Card */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-600" />
              Khách hàng &amp; Tài khoản
            </h3>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setShowAddAccountModal(true)}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 shadow-sm active:scale-[0.99]"
              >
                <UserPlus className="w-4 h-4" /> Tạo tài khoản
              </button>

              <span className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5 tabular-nums">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {customers.filter((c) => c.is_in_store).length} trong cửa hàng
              </span>

              <button
                onClick={fetchCustomers}
                className="p-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-700 transition"
                title="Làm mới"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 1. IN-STORE CUSTOMERS TILES (CURRENTLY IN STORE & ITEMS TAKEN) */}
          {(() => {
            const inStoreCustomers = customers.filter((c) => c.is_in_store);
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-900 text-base flex items-center gap-2">
                    <DoorOpen className="w-5 h-5 text-emerald-600" />
                    Khách Đang Trong Cửa Hàng ({inStoreCustomers.length})
                  </h4>
                  <span className="text-xs text-slate-500">
                    Bấm vào tên khách hàng để xem chi tiết giỏ hàng, lịch sử ra vào, thanh toán & khiếu nại
                  </span>
                </div>

                {inStoreCustomers.length === 0 ? (
                  <div className="bg-white rounded-3xl p-8 border border-dashed border-slate-300 text-center text-sm text-slate-500">
                    Hiện tại chưa có khách hàng nào đang ở trong cửa hàng.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {inStoreCustomers.map((c) => {
                      const cart = c.current_cart;
                      const aiHeldItems = (aiState.recent_interactions || []).filter(
                        (ev) =>
                          ev.display_name &&
                          c.name &&
                          ev.display_name.toLowerCase().trim() === c.name.toLowerCase().trim()
                      );

                      return (
                        <div
                          key={c._id}
                          className="bg-white rounded-3xl p-5 border-2 border-emerald-400/80 ring-2 ring-emerald-400/15 shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-black text-base shrink-0">
                                  {c.name.charAt(0)}
                                </div>
                                <div className="min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => openCustomerDetail(c)}
                                    className="font-black text-slate-900 hover:text-blue-600 text-base text-left truncate block max-w-full underline-offset-2 hover:underline"
                                    title="Bấm để xem chi tiết khách hàng"
                                  >
                                    {c.name}
                                  </button>
                                  <p className="text-[11px] text-slate-500 font-mono truncate">
                                    SĐT: {c.phone_number} • {c.rfid_card_id}
                                  </p>
                                </div>
                              </div>

                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                                Trong Shop
                              </span>
                            </div>

                            {/* Items picked up */}
                            <div className="my-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                  <Package className="w-3.5 h-3.5 text-blue-600" /> Món Đã Lấy
                                </span>
                                {cart?.items?.length > 0 && (
                                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                                    {cart.items.reduce((s, i) => s + i.quantity, 0)} món
                                  </span>
                                )}
                              </div>

                              {cart && cart.items && cart.items.length > 0 ? (
                                <div className="space-y-1.5">
                                  <div className="divide-y divide-slate-200/60 max-h-32 overflow-y-auto pr-1">
                                    {cart.items.map((item, idx) => (
                                      <div key={idx} className="py-1.5 flex items-center justify-between text-xs">
                                        <span className="font-semibold text-slate-800 truncate pr-2">
                                          • {item.name} <span className="text-slate-500 font-mono">(x{item.quantity})</span>
                                        </span>
                                        <span className="font-bold text-blue-600 font-mono shrink-0">{formatVND(item.subtotal)}</span>
                                      </div>
                                    ))}
                                  </div>
                                  <div className="pt-1.5 border-t border-slate-200 flex justify-between items-center text-xs font-bold">
                                    <span className="text-slate-600">Tạm tính:</span>
                                    <span className="text-sm text-blue-700 font-black font-mono">{formatVND(cart.total_amount)}</span>
                                  </div>
                                </div>
                              ) : aiHeldItems.length > 0 ? (
                                <div className="space-y-1">
                                  <p className="text-[11px] font-semibold text-amber-700">Camera AI đang nhận diện cầm:</p>
                                  {aiHeldItems.map((ev, idx) => (
                                    <div key={idx} className="text-xs font-bold text-slate-800 bg-amber-50 px-2 py-1 rounded-lg border border-amber-200">
                                      • {ev.product} ({ev.action || 'Có cầm'})
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-slate-400 italic">Khách chưa lấy món nào.</p>
                              )}
                            </div>
                          </div>

                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                            <span className="text-slate-500">
                              {(c.complaints || []).filter((cm) => cm.status !== 'Resolved').length > 0 ? (
                                <span className="text-rose-600 font-bold">
                                  {(c.complaints || []).filter((cm) => cm.status !== 'Resolved').length} khiếu nại mới
                                </span>
                              ) : (
                                <span>{c.total_orders_count} đơn • {(c.gate_visits || []).length} lượt ra/vào</span>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => openCustomerDetail(c)}
                              className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold rounded-xl transition flex items-center gap-1"
                            >
                              <FileText className="w-3.5 h-3.5" /> Chi tiết
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* 2. MASTER ACCOUNT & PASSWORD DIRECTORY TABLE */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between mb-4">
              <h4 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <Key className="w-5 h-5 text-indigo-600" />
                Tất Cả Khách Hàng & Tài Khoản Hệ Thống ({allAccounts.length || customers.length + 1} tài khoản)
              </h4>
              <span className="text-xs text-slate-500">
                Bấm vào tên khách hàng để xem chi tiết • Quản lý <code>quanly1</code> có quyền tra cứu & đổi mật khẩu
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-100 text-slate-800 uppercase font-bold text-[11px]">
                  <tr>
                    <th className="p-3 rounded-l-xl">Họ Và Tên</th>
                    <th className="p-3">Tên Đăng Nhập / SĐT</th>
                    <th className="p-3">Mật Khẩu</th>
                    <th className="p-3">Mã Thẻ RFID</th>
                    <th className="p-3">Vai Trò</th>
                    <th className="p-3">Tình Trạng</th>
                    <th className="p-3 rounded-r-xl text-right">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allAccounts.map((acc) => {
                    const isVisible = showPasswords[acc._id];
                    const isAdmin = acc.role === 'admin';
                    const matchedCustomer = !isAdmin ? customers.find((c) => c._id === acc._id) : null;
                    return (
                      <tr key={acc._id} className="hover:bg-slate-50/80 transition">
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs ${
                              isAdmin ? 'bg-indigo-100 text-indigo-700' : 'bg-blue-100 text-blue-700'
                            }`}>
                              {acc.name ? acc.name.charAt(0) : 'U'}
                            </div>
                            {matchedCustomer ? (
                              <button
                                type="button"
                                onClick={() => openCustomerDetail(matchedCustomer)}
                                className="font-bold text-slate-900 hover:text-blue-600 hover:underline text-left"
                                title="Xem chi tiết khách hàng"
                              >
                                {acc.name}
                              </button>
                            ) : (
                              <span className="font-bold text-slate-900">{acc.name}</span>
                            )}
                          </div>
                        </td>

                        <td className="p-3 font-mono font-bold text-blue-600 text-xs">
                          {acc.username || acc.phone_number}
                        </td>

                        <td className="p-3">
                          <div className="inline-flex items-center gap-2 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                            <span className="font-mono font-bold text-slate-800">
                              {isVisible ? acc.password : '••••••••'}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleShowPassword(acc._id)}
                              className="text-slate-400 hover:text-slate-700 transition"
                              title={isVisible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                            >
                              {isVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </td>

                        <td className="p-3 font-mono font-bold text-slate-700 text-xs">
                          {acc.rfid_card_id}
                        </td>

                        <td className="p-3">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            isAdmin
                              ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}>
                            {isAdmin ? <Shield className="w-3 h-3 text-indigo-600" /> : <Users className="w-3 h-3" />}
                            {isAdmin ? 'Quản Lý' : 'Khách Hàng'}
                          </span>
                        </td>

                        <td className="p-3">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            acc.is_in_store
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 animate-pulse'
                              : 'bg-slate-100 text-slate-500'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${acc.is_in_store ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                            {acc.is_in_store ? 'Trong shop' : 'Ngoài shop'}
                          </span>
                        </td>

                        <td className="p-3 text-right space-x-1.5">
                          <button
                            onClick={() => handleResetUserPassword(acc._id, acc.name)}
                            className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg text-xs font-bold transition inline-flex items-center gap-1"
                            title="Đổi mật khẩu tài khoản này"
                          >
                            <Key className="w-3 h-3" /> Đổi MK
                          </button>

                          {!isAdmin && (
                            <button
                              onClick={() => handleDeleteUser(acc._id, acc.name)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition inline-flex items-center"
                              title="Xóa tài khoản"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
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

      {/* ======================================================== */}
      {/* TAB: RFID GATE & CARD MANAGEMENT (INTEGRATED TAP GATE)   */}
      {/* ======================================================== */}
      {activeTab === 'rfid_gate' && (
        <div className="space-y-6">
          {/* Top Control Bar */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Radio className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-2">
                  <span>Cổng RFID</span>
                  <span className="text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold px-2 py-0.5 rounded-full">
                    Vào / Ra tự động
                  </span>
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              {/* Web Serial Connect Button */}
              {rfidPortConnected ? (
                <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-300 px-3.5 py-2 rounded-2xl text-xs font-bold text-emerald-800">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping"></span>
                  <span>ESP32 RFID Đang Kết Nối (115200 baud)</span>
                  <button
                    onClick={disconnectRfidSerial}
                    className="ml-2 px-2.5 py-1 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl transition"
                  >
                    Ngắt kết nối
                  </button>
                </div>
              ) : (
                <button
                  onClick={connectRfidSerial}
                  disabled={rfidPortConnecting}
                  className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-bold transition shadow-sm"
                >
                  <Radio className="w-4 h-4" />
                  <span>{rfidPortConnecting ? 'Đang kết nối COM...' : 'Kết Nối Đầu Đọc RFID USB'}</span>
                </button>
              )}

              {/* Quick CSV Export */}
              <a
                href="/api/gate/export.csv"
                download="tap-take-go-gate-history.csv"
                className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl text-xs font-bold transition border border-slate-200 flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" /> Xuất CSV
              </a>
            </div>
          </div>

          {rfidError && (
            <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold flex items-center justify-between">
              <span>⚠️ {rfidError}</span>
              <button onClick={() => setRfidError('')} className="font-bold underline ml-2">Đóng</button>
            </div>
          )}

          {/* 4 Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
                ↘
              </div>
              <div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Lượt Quét Vào Hôm Nay</p>
                <p className="text-2xl font-black text-slate-900 mt-0.5">
                  {gateData.events?.filter((e) => e.mode === 'ENTRY' && e.result === 'GRANTED').length || 0}
                </p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                ↗
              </div>
              <div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Lượt Quét Ra Hôm Nay</p>
                <p className="text-2xl font-black text-slate-900 mt-0.5">
                  {gateData.events?.filter((e) => e.mode === 'EXIT' && e.result === 'GRANTED').length || 0}
                </p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center font-bold">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Khách Đang Trong Cửa Hàng</p>
                <p className="text-2xl font-black text-amber-600 mt-0.5">
                  {gateData.counts?.inside || 0}
                </p>
              </div>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
                <CreditCard className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Thẻ RFID Đã Đăng Ký</p>
                <p className="text-2xl font-black text-slate-900 mt-0.5">
                  {gateData.customers?.length || 0}
                </p>
              </div>
            </div>
          </div>

          {/* Quick Test Card Tap Bar */}
          <div className="bg-slate-900 text-white p-5 rounded-3xl shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Zap className="w-6 h-6 text-amber-400" />
                <div>
                  <h4 className="font-bold text-sm">Thử Nghiệm Quét Thẻ Nhanh</h4>
                  <p className="text-xs text-slate-400">Chọn một thẻ đã đăng ký hoặc bấm nhanh thẻ C001-C005 bên dưới để mô phỏng lượt chạm thẻ RFID.</p>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full md:w-auto">
                <select
                  value={testUidInput}
                  onChange={(e) => setTestUidInput(e.target.value)}
                  className="bg-slate-800 border border-slate-700 text-white px-3 py-2 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-blue-500"
                >
                  {gateData.customers?.map((c) => (
                    <option key={c.id} value={c.uid}>
                      {c.name} ({c.uid}) {c.is_in_store ? '• [Đang Ở Trong]' : '• [Bên Ngoài]'}
                    </option>
                  ))}
                </select>

                <button
                  onClick={() => handleScanCard(testUidInput, 'DEMO')}
                  className="px-4 py-2 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white rounded-xl text-xs font-bold transition shadow"
                >
                  Quét Thẻ Này
                </button>
              </div>
            </div>

            {/* Quick Registered Customer Card Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-800">
              <span className="text-xs font-bold text-slate-400">Chạm Nhanh Khách Đã Đăng Ký:</span>
              {(!gateData.customers || gateData.customers.length === 0) ? (
                <span className="text-xs text-slate-400 italic">
                  Chưa có khách hàng nào — hãy tạo tài khoản khách ở mục Khách Hàng (kèm mã thẻ RFID).
                </span>
              ) : (
                gateData.customers.map((card) => {
                  const isInside = Boolean(card.is_in_store);
                  return (
                    <button
                      key={card.id}
                      onClick={() => handleScanCard(card.uid, 'ADMIN_MANUAL')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                        isInside
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                      }`}
                      title={`Thẻ ${card.uid} — ${isInside ? 'Nhấn để quét RA' : 'Nhấn để quét VÀO'}`}
                    >
                      <span className={`w-2 h-2 rounded-full ${isInside ? 'bg-white animate-pulse' : 'bg-slate-500'}`}></span>
                      <span>{card.name}</span>
                      <span className="text-[10px] font-mono opacity-75">({card.uid})</span>
                      <span className="text-[10px] opacity-90">{isInside ? '[Ở TRONG]' : '[Ở NGOÀI]'}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 2-Column Grid: Left (Last Scan & Events) | Right (Customer Cards Directory) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left 5 Cols: Last Scan & Real-time Log */}
            <div className="lg:col-span-5 space-y-6">
              {/* Last Scan Result Card */}
              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <Activity className="w-4 h-4 text-blue-600 animate-pulse" />
                    <span>Lần Quét Gần Nhất (Ai Đã Vào/Ra)</span>
                  </h3>
                  {rfidLastScan && (
                    <span className={`px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider ${
                      (rfidLastScan.mode === 'ENTRY' || rfidLastScan.event?.mode === 'ENTRY' || rfidLastScan.type === 'ENTRY')
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : (rfidLastScan.mode === 'EXIT' || rfidLastScan.event?.mode === 'EXIT' || rfidLastScan.type === 'EXIT')
                        ? 'bg-blue-100 text-blue-800 border border-blue-300'
                        : (rfidLastScan.mode === 'EXIT_CHECKOUT' || rfidLastScan.type === 'EXIT_CHECKOUT')
                        ? 'bg-amber-100 text-amber-800 border border-amber-300'
                        : 'bg-slate-100 text-slate-700'
                    }`}>
                      {(rfidLastScan.mode === 'ENTRY' || rfidLastScan.event?.mode === 'ENTRY' || rfidLastScan.type === 'ENTRY')
                        ? '🟢 VỪA VÀO CỬA HÀNG'
                        : (rfidLastScan.mode === 'EXIT' || rfidLastScan.event?.mode === 'EXIT' || rfidLastScan.type === 'EXIT')
                        ? '🔵 VỪA RA CỬA HÀNG'
                        : (rfidLastScan.mode === 'EXIT_CHECKOUT' || rfidLastScan.type === 'EXIT_CHECKOUT')
                        ? '🟡 ĐANG THANH TOÁN KIOSK'
                        : 'THẺ ĐÃ QUÉT'}
                    </span>
                  )}
                </div>

                {rfidLastScan ? (
                  <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-50 to-blue-50/40 border border-slate-200 space-y-4">
                    <div className="flex items-center gap-4">
                      <div className={`w-14 h-14 rounded-2xl flex items-center justify-center font-black text-2xl shadow-sm ${
                        (rfidLastScan.mode === 'ENTRY' || rfidLastScan.event?.mode === 'ENTRY' || rfidLastScan.type === 'ENTRY')
                          ? 'bg-emerald-500 text-white'
                          : 'bg-blue-600 text-white'
                      }`}>
                        {(rfidLastScan.user?.name || rfidLastScan.event?.customerName || 'K')[0]}
                      </div>
                      <div className="flex-1">
                        <p className="text-xs text-slate-500 font-bold uppercase tracking-wider">Khách Hàng</p>
                        <h4 className="text-xl font-black text-slate-900 leading-tight">
                          {rfidLastScan.user?.name || rfidLastScan.event?.customerName || 'Khách Thẻ Mới'}
                        </h4>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span className="font-mono text-xs px-2.5 py-0.5 bg-white border border-slate-200 rounded-md font-bold text-slate-700">
                            UID: {rfidLastScan.event?.uid || rfidLastScan.user?.rfid_card_id || '—'}
                          </span>
                          {rfidLastScan.user?.phone_number && (
                            <span className="text-xs text-slate-500 font-semibold">
                              SĐT: {rfidLastScan.user.phone_number}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-200/80 text-xs space-y-2">
                      <div className="p-3 bg-white rounded-xl border border-slate-200">
                        <p className="text-slate-500 font-medium">Thông báo trạng thái:</p>
                        <p className="font-bold text-slate-900 text-sm mt-0.5">
                          {rfidLastScan.notice || rfidLastScan.message || 'Quét thẻ thành công.'}
                        </p>
                      </div>

                      {rfidLastScan.cart && (
                        <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 flex items-center justify-between">
                          <div>
                            <p className="text-[11px] font-bold uppercase text-blue-700">Giỏ Hàng Tự Động</p>
                            <p className="font-bold">Mã Đơn: #{rfidLastScan.cart.order_code} ({rfidLastScan.cart.items?.length || 0} sản phẩm)</p>
                          </div>
                          <p className="text-base font-black text-blue-700">
                            {formatVND(rfidLastScan.cart.total_amount || 0)}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-10 text-slate-400 text-xs">
                    <Radio className="w-10 h-10 mx-auto mb-2 text-blue-400 opacity-60 animate-pulse" />
                    <p className="font-bold text-slate-600 text-sm">Chưa có lượt quét thẻ nào</p>
                    <p className="mt-1">Đưa thẻ RC522 vào đầu đọc hoặc nhấn các nút thẻ nhanh bên trên để thử nghiệm.</p>
                  </div>
                )}
              </div>

              {/* Real-time Events Log */}
              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    Nhật Ký Quẹt Thẻ ({gateData.events?.length || 0})
                  </h3>
                  <button onClick={fetchGateState} className="text-xs text-blue-600 font-bold hover:underline">
                    Làm mới
                  </button>
                </div>

                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {(!gateData.events || gateData.events.length === 0) ? (
                    <p className="text-xs text-slate-400 text-center py-8">Chưa có lịch sử sự kiện.</p>
                  ) : (
                    gateData.events.slice(0, 20).map((evt) => (
                      <div key={evt.id} className="p-3 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2.5">
                          <span className={`w-7 h-7 rounded-xl flex items-center justify-center font-bold text-xs ${
                            evt.mode === 'ENTRY' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                          }`}>
                            {evt.mode === 'ENTRY' ? '↘' : '↗'}
                          </span>
                          <div>
                            <p className="font-bold text-slate-900">{evt.customerName || 'Thẻ Lạ'}</p>
                            <p className="text-[10px] text-slate-400 font-mono">UID: {evt.uid} • {evt.source}</p>
                          </div>
                        </div>

                        <div className="text-right">
                          <span className={`px-2 py-0.5 rounded-full font-bold text-[9px] ${
                            evt.result === 'GRANTED' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {evt.result === 'GRANTED' ? (evt.mode === 'ENTRY' ? 'VÀO' : 'RA') : 'TỪ CHỐI'}
                          </span>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {new Date(evt.time).toLocaleTimeString('vi-VN')}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Right 7 Cols: Customer & RFID Directory */}
            <div className="lg:col-span-7 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    Danh Sách Thẻ RFID & Khách Hàng ({gateData.customers?.length || 0})
                  </h3>
                  <p className="text-xs text-slate-500">Mỗi thẻ được định danh 1:1 với khách hàng và tự động mở cổng.</p>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <input
                    type="text"
                    placeholder="Tìm tên, SĐT, UID..."
                    value={gateSearchQuery}
                    onChange={(e) => setGateSearchQuery(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs w-full sm:w-44 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    onClick={() => setShowAddCardModal(true)}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" /> Thêm Thẻ
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      <th className="py-2.5 px-3">Khách Hàng</th>
                      <th className="py-2.5 px-3">Mã UID RFID</th>
                      <th className="py-2.5 px-3">Trạng Thái</th>
                      <th className="py-2.5 px-3 text-right">Thao Tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {gateData.customers
                      ?.filter((c) =>
                        [c.name, c.uid, c.phone_number, c.note].join(' ').toLowerCase().includes(gateSearchQuery.toLowerCase())
                      )
                      .map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50/80 transition">
                          <td className="py-3 px-3">
                            <p className="font-bold text-slate-900">{c.name}</p>
                            <p className="text-[10px] text-slate-400 font-mono">SĐT: {c.phone_number} {c.note ? `• ${c.note}` : ''}</p>
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-blue-600">
                            {c.uid}
                          </td>
                          <td className="py-3 px-3">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                              c.is_in_store
                                ? 'bg-emerald-100 text-emerald-800 animate-pulse'
                                : 'bg-slate-100 text-slate-600'
                            }`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${c.is_in_store ? 'bg-emerald-500' : 'bg-slate-400'}`}></span>
                              {c.is_in_store ? 'Đang trong cửa hàng' : 'Bên ngoài'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                            <button
                              onClick={() => handleScanCard(c.uid, 'ADMIN_MANUAL')}
                              className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold rounded-lg transition"
                              title="Kích hoạt quét thẻ cho khách này"
                            >
                              Quẹt Ngay
                            </button>
                            <button
                              onClick={() => {
                                setEditingCustomer(c);
                                setEditCustomerName(c.name || '');
                                setEditCustomerPhone(c.phone_number || '');
                                setEditCardUid(c.uid || '');
                                setShowEditCardModal(true);
                              }}
                              className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold rounded-lg transition"
                              title="Sửa tên, SĐT và gán thẻ RFID cho khách này"
                            >
                              Sửa Thẻ
                            </button>
                            <button
                              onClick={() => handleDeleteCard(c.id, c.name)}
                              className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold rounded-lg transition"
                              title="Xóa thẻ"
                            >
                              Xóa
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB: CAMERA AI SHELF MONITORING (INTEGRATED C:\yolo_shelf) */}
      {/* ======================================================== */}
      {activeTab === 'camera_ai' && (
        <div className="space-y-6">
          {/* Top Control Bar */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Camera className="w-4 h-4" />
              </div>
              <h2 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-2">
                <span>Camera AI</span>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  aiState.running ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'
                }`}>
                  {aiState.running ? 'Đang chạy' : 'Tạm dừng'}
                </span>
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              {/* Start / Stop Toggle Button */}
              <button
                onClick={toggleAi}
                disabled={aiLoading}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-bold transition shadow-sm ${
                  aiState.running
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>{aiLoading ? 'Đang xử lý...' : (aiState.running ? 'Dừng Camera AI' : 'Khởi Động Camera AI')}</span>
              </button>

              <button
                onClick={fetchAiStatus}
                className="p-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-700 transition"
                title="Làm mới trạng thái"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Quick Settings Toolbar */}
          <div className="bg-slate-900 text-white p-4 rounded-3xl shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-2 cursor-pointer bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-xl font-bold">
                <input
                  type="checkbox"
                  checked={Boolean(aiConfigForm.dual_cam)}
                  onChange={(e) => setAiConfigForm((p) => ({ ...p, dual_cam: e.target.checked }))}
                  className="accent-purple-500 w-3.5 h-3.5 cursor-pointer"
                />
                <span>2 Camera Song Song</span>
              </label>

              <div className="flex items-center gap-2">
                <span className="text-slate-400 font-bold">Cam Vật Phẩm:</span>
                <select
                  value={aiConfigForm.source}
                  onChange={(e) => {
                    const s = Number(e.target.value);
                    setAiConfigForm((p) => ({ ...p, source: s }));
                  }}
                  className="bg-slate-800 border border-slate-700 text-white px-2.5 py-1 rounded-xl text-xs font-bold focus:outline-none"
                >
                  <option value={1}>⭐ Camera 1: App CAMO / USB</option>
                  <option value={0}>Camera 0: Webcam Laptop</option>
                  <option value={2}>Camera 2</option>
                  <option value={3}>Camera 3</option>
                </select>
              </div>

              {aiConfigForm.dual_cam && (
                <div className="flex items-center gap-2">
                  <span className="text-amber-300 font-bold">Cam Khách Hàng:</span>
                  <select
                    value={aiConfigForm.person_source}
                    onChange={(e) => {
                      const ps = Number(e.target.value);
                      setAiConfigForm((p) => ({ ...p, person_source: ps }));
                    }}
                    className="bg-slate-800 border border-amber-500/40 text-white px-2.5 py-1 rounded-xl text-xs font-bold focus:outline-none"
                  >
                    <option value={0}>⭐ Camera 0: Webcam Laptop</option>
                    <option value={1}>Camera 1: App CAMO / USB</option>
                    <option value={2}>Camera 2</option>
                    <option value={3}>Camera 3</option>
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2">
                <span className="text-slate-400 font-bold">Chế độ Model:</span>
                <select
                  value={aiConfigForm.mode}
                  onChange={(e) => setAiConfigForm((p) => ({ ...p, mode: e.target.value }))}
                  className="bg-slate-800 border border-slate-700 text-white px-2.5 py-1 rounded-xl text-xs font-bold focus:outline-none"
                >
                  <option value="both">Cả Hai (Sản Phẩm + Khách Hàng)</option>
                  <option value="products">Chỉ Sản Phẩm (products_best.pt)</option>
                  <option value="person">Chỉ Khách Hàng (yolo11n-pose)</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-slate-400 font-bold">Độ tin cậy:</span>
                <input
                  type="range"
                  min="0.15"
                  max="0.85"
                  step="0.05"
                  value={aiConfigForm.conf}
                  onChange={(e) => setAiConfigForm((p) => ({ ...p, conf: parseFloat(e.target.value) }))}
                  className="w-24 accent-purple-500 cursor-pointer"
                />
                <span className="font-mono font-bold text-purple-300">{(aiConfigForm.conf * 100).toFixed(0)}%</span>
              </div>
            </div>

            <button
              onClick={applyAiConfig}
              className="px-4 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition shadow"
            >
              Áp Dụng Cài Đặt
            </button>
          </div>

          {/* Main Visual Stream & Telemetry Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left 8 Cols: Dual Video Stream Viewports */}
            <div className="lg:col-span-8 space-y-6">
              {/* Window 1: Shelf / Product Camera */}
              <div className="bg-slate-950 rounded-3xl p-4 border border-slate-800 shadow-xl flex flex-col justify-between">
                <div className="flex items-center justify-between px-1 pb-2 text-xs text-slate-300">
                  <span className="font-bold flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                    Cửa Sổ 1: Camera Kệ Hàng (Nhận Diện Vật Phẩm &amp; Tay Chạm)
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">SRC {aiState.source}</span>
                </div>
                <div className="relative rounded-2xl overflow-hidden bg-black aspect-video flex items-center justify-center">
                  {aiState.running ? (
                    <img
                      key={streamKey}
                      src={aiState.streamUrl || '/api/ai/video_feed'}
                      alt="AI Video Feed"
                      className="w-full h-full object-contain"
                      onError={(e) => {
                        if (!e.target.src.includes('127.0.0.1')) {
                          e.target.src = 'http://127.0.0.1:5001/video_feed';
                        }
                      }}
                    />
                  ) : (
                    <div className="text-center p-8 text-slate-500">
                      <Video className="w-12 h-12 mx-auto mb-3 opacity-30" />
                      <p className="text-sm font-bold text-slate-400">Camera AI Giám Sát Đang Tạm Dừng</p>
                      <p className="text-xs text-slate-600 mt-1">Bấm nút "Khởi Động Camera AI" phía trên để mở luồng hình ảnh trực tiếp.</p>
                      <button
                        onClick={toggleAi}
                        className="mt-4 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition"
                      >
                        Bật Camera Ngay
                      </button>
                    </div>
                  )}

                  {/* HUD Overlay Badges */}
                  {aiState.running && (
                    <div className="absolute top-3 left-3 flex items-center gap-2 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-700 text-[11px] text-white">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                      <span className="font-bold">LIVE</span>
                      <span className="text-slate-400 font-mono">| {aiState.fps} FPS</span>
                      <span className="text-slate-400 font-mono">| Dev: {aiState.device}</span>
                    </div>
                  )}
                </div>

                {/* Bottom Stream Status Info */}
                <div className="mt-3 flex flex-wrap items-center justify-between text-xs text-slate-400 px-2 gap-2">
                  <span>Độ phân giải: <strong>{aiState.resolution?.[0]} x {aiState.resolution?.[1]} px</strong></span>
                  <div className="flex items-center gap-3">
                    <span>Luồng: <strong className="text-purple-400 font-mono">/api/ai/video_feed</strong></span>
                    <button
                      onClick={() => setStreamKey(Date.now())}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px] font-bold transition flex items-center gap-1 border border-slate-700"
                      title="Tải lại luồng video"
                    >
                      <RefreshCw className="w-3 h-3" /> Tải lại luồng
                    </button>
                  </div>
                </div>
              </div>

              {/* Window 2 (Below): Person / Customer Re-ID Camera */}
              {(aiConfigForm.dual_cam || aiState.dual_cam) && (
                <div className="bg-slate-950 rounded-3xl p-4 border border-amber-500/30 shadow-xl flex flex-col justify-between">
                  <div className="flex items-center justify-between px-1 pb-2 text-xs text-slate-300">
                    <span className="font-bold flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                      Cửa Sổ 2: Camera Theo Dõi Khách Hàng (Định Danh Dáng / Áo / Mặt)
                    </span>
                    <span className="font-mono text-[11px] text-amber-300">SRC {aiState.person_source ?? aiConfigForm.person_source}</span>
                  </div>
                  <div className="relative rounded-2xl overflow-hidden bg-black aspect-video flex items-center justify-center">
                    {aiState.running && aiState.dual_cam ? (
                      <img
                        key={`person-${streamKey}`}
                        src={aiState.personStreamUrl || '/api/ai/video_feed_person'}
                        alt="Person Re-ID Video Feed"
                        className="w-full h-full object-contain"
                        onError={(e) => {
                          if (!e.target.src.includes('127.0.0.1')) {
                            e.target.src = 'http://127.0.0.1:5001/video_feed_person';
                          }
                        }}
                      />
                    ) : (
                      <div className="text-center p-8 text-slate-500">
                        <Users className="w-10 h-10 mx-auto mb-2 opacity-30" />
                        <p className="text-sm font-bold text-slate-400">
                          {aiState.running ? 'Hãy bấm "Áp Dụng Cài Đặt" để bật Camera Khách Hàng' : 'Camera Theo Dõi Khách Hàng Đang Tạm Dừng'}
                        </p>
                      </div>
                    )}

                    {aiState.running && aiState.dual_cam && (
                      <div className="absolute top-3 left-3 flex items-center gap-2 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-xl border border-amber-500/40 text-[11px] text-white">
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping"></span>
                        <span className="font-bold">PERSON CAM</span>
                        <span className="text-slate-300 font-mono">| {aiState.person_fps || 0} FPS</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between text-xs text-slate-400 px-2 gap-2">
                    <span>Độ phân giải: <strong>{aiState.person_resolution?.[0] || 640} x {aiState.person_resolution?.[1] || 480} px</strong></span>
                    <div className="flex items-center gap-3">
                      <span>Luồng: <strong className="text-amber-300 font-mono">/api/ai/video_feed_person</strong></span>
                      <button
                        onClick={() => setStreamKey(Date.now())}
                        className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px] font-bold transition flex items-center gap-1 border border-slate-700"
                      >
                        <RefreshCw className="w-3 h-3" /> Tải lại luồng
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right 4 Cols: Telemetry & Detections Analysis */}
            <div className="lg:col-span-4 space-y-6">
              {/* Customer Engagement Card */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Trạng Thái Khách Hàng Trước Kệ
                  </h3>
                  <button
                    onClick={resetAiCustomers}
                    disabled={!aiState.running}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 text-[11px] font-bold transition flex items-center gap-1"
                    title="Xóa ID cũ (C002, C003...) và lịch sử chạm món để nhận diện lại từ C001"
                  >
                    <RefreshCw className="w-3 h-3" /> Làm mới ID
                  </button>
                </div>

                <div className={`p-4 rounded-2xl border transition flex items-center gap-3.5 ${
                  aiState.customer_detected
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}>
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-lg ${
                    aiState.customer_detected ? 'bg-emerald-500 text-white animate-bounce' : 'bg-slate-200 text-slate-400'
                  }`}>
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="font-black text-sm">
                      {aiState.customer_detected ? 'Phát Hiện Khách Hàng!' : 'Khu Vực Trống (Không Có Khách)'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {aiState.customer_detected
                        ? `Có ${aiState.customer_count || 1} người đang đứng trước kệ hàng.`
                        : 'Sẵn sàng theo dõi khi có khách tiếp cận.'}
                    </p>
                  </div>
                </div>

                {aiState.customer_detected && Array.isArray(aiState.customers_present) && aiState.customers_present.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {aiState.customers_present.map((person, idx) => {
                      const cid = person.customer_id;
                      const assignedName = person.display_name || (cid ? aiState.customer_labels?.[cid] : null);
                      const isEditing = cid && editingAiCustomerId === cid;
                      const isReturning = person.reason === 'returned' || person.reason === 'face_anchor_returned';
                      const isNew = person.reason === 'new_customer';

                      return (
                        <div key={cid || `pending-${idx}`} className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`px-2 py-0.5 rounded-lg font-mono font-bold text-[11px] shrink-0 ${
                                assignedName ? 'bg-emerald-100 text-emerald-800' : cid ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                              }`}>
                                {assignedName ? 'Đã định danh' : (cid || 'PENDING')}
                              </span>
                              <div className="truncate">
                                <span className="font-bold text-slate-900">
                                  {assignedName ? assignedName : (cid ? `Khách ${cid}` : 'Đang nhận diện...')}
                                </span>
                                <span className="ml-1.5 text-[10px] text-slate-500 font-mono">
                                  ({Math.round((person.confidence || 0) * 100)}%)
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {cid && (
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  isReturning
                                    ? 'bg-indigo-100 text-indigo-700'
                                    : isNew
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : 'bg-slate-200 text-slate-700'
                                }`}>
                                  {isReturning ? 'Quay lại' : isNew ? 'Mới vào' : 'Đang theo dõi'}
                                </span>
                              )}
                              {cid && (
                                <button
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingAiCustomerId(null);
                                    } else {
                                      setEditingAiCustomerId(cid);
                                      setAiCustomerNameInput(assignedName || '');
                                    }
                                  }}
                                  className="px-2 py-0.5 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-[10px] font-bold text-slate-700 transition"
                                >
                                  {isEditing ? 'Đóng' : 'Đặt tên'}
                                </button>
                              )}
                            </div>
                          </div>

                          {isEditing && (
                            <div className="mt-2 pt-2 border-t border-slate-200 flex flex-col gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={aiCustomerNameInput}
                                  onChange={(e) => setAiCustomerNameInput(e.target.value)}
                                  placeholder="Nhập tên (vd: Thắng)..."
                                  className="flex-1 px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-blue-500"
                                />
                                <button
                                  onClick={() => saveAiCustomerLabel(cid, aiCustomerNameInput)}
                                  className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold transition"
                                >
                                  Lưu
                                </button>
                              </div>
                              {customers && customers.filter((u) => u.role !== 'admin').length > 0 && (
                                <select
                                  value=""
                                  onChange={(e) => {
                                    if (e.target.value) {
                                      const picked = customers.find((u) => u._id === e.target.value);
                                      if (picked) {
                                        saveAiCustomerLabel(cid, picked.name, picked._id);
                                      }
                                    }
                                  }}
                                  className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-[11px] text-slate-700 focus:outline-none"
                                >
                                  <option value="">-- Hoặc chọn nhanh khách trong hệ thống --</option>
                                  {customers.filter((u) => u.role !== 'admin').map((u) => (
                                    <option key={u._id} value={u._id}>
                                      {u.name} ({u.rfid_card_id || u._id})
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Detected Products Breakdown */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex flex-col">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Sản Phẩm Đang Thấy ({aiState.detections_count || 0})
                  </h3>
                  <span className="text-[10px] bg-purple-100 text-purple-700 font-bold px-2 py-0.5 rounded-full">
                    YOLO Best
                  </span>
                </div>

                <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                  {(!aiState.product_counts || Object.keys(aiState.product_counts).length === 0) ? (
                    <div className="text-center py-8 text-slate-400 text-xs">
                      <Package className="w-8 h-8 mx-auto mb-2 opacity-30" />
                      Chưa phát hiện sản phẩm nào trong tầm nhìn camera.
                    </div>
                  ) : (
                    Object.entries(aiState.product_counts).map(([name, count]) => (
                      <div key={name} className="p-3 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                          <span className="font-bold text-slate-900">{name}</span>
                        </div>
                        <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 font-mono font-bold rounded-lg text-xs">
                          x{count} món
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Recent Cross-Camera Interactions */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex flex-col">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Liên Kết 2 Camera (Ai Chạm Món Gì)
                  </h3>
                  <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded-full">
                    {aiState.dual_cam ? 'Dual-Cam ON' : 'Single Cam'}
                  </span>
                </div>

                <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                  {(!aiState.recent_interactions || aiState.recent_interactions.length === 0) ? (
                    <div className="text-center py-5 text-slate-400 text-xs">
                      Chưa ghi nhận tương tác chạm/cầm sản phẩm nào.
                    </div>
                  ) : (
                    aiState.recent_interactions.map((ev, idx) => (
                      <div key={`${ev.customer_id || 'x'}-${ev.product || idx}`} className="p-2.5 bg-amber-50/70 rounded-xl border border-amber-200 flex items-center justify-between text-xs">
                        <div className="min-w-0 truncate">
                          <span className="font-bold text-slate-900">
                            {(ev.customer_id && aiState.customer_labels?.[ev.customer_id]) || ev.display_name || `Khách ${ev.customer_id}`}
                          </span>
                          <span className="text-slate-500 mx-1">→</span>
                          <span className="font-bold text-emerald-700">{ev.product}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 ml-2">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                            {ev.action || 'Có cầm'}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">{ev.time}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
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

          {/* Modal Create New Account Directly From Admin */}
          {showAddAccountModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
              <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
                <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                  <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                    <UserPlus className="w-5 h-5 text-blue-600" />
                    Thêm Tài Khoản Người Dùng Mới
                  </h3>
                  <button
                    onClick={() => setShowAddAccountModal(false)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100"
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleCreateAccountSubmit} className="space-y-3 pt-4">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">Họ và tên *</label>
                    <input
                      type="text"
                      required
                      value={newAccForm.name}
                      onChange={(e) => setNewAccForm({ ...newAccForm, name: e.target.value })}
                      placeholder="VD: Hoàng Tuấn Kiệt"
                      className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">Số điện thoại / Tên đăng nhập *</label>
                    <input
                      type="text"
                      required
                      value={newAccForm.phone_number}
                      onChange={(e) => setNewAccForm({ ...newAccForm, phone_number: e.target.value })}
                      placeholder="0933445566"
                      className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:outline-none font-mono"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">Mật khẩu *</label>
                    <input
                      type="text"
                      required
                      value={newAccForm.password}
                      onChange={(e) => setNewAccForm({ ...newAccForm, password: e.target.value })}
                      placeholder="123456"
                      className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:outline-none font-mono"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-700">Mã thẻ RFID (UID của thẻ)</label>
                      {lastScannedUid && (
                        <button
                          type="button"
                          onClick={() => setNewAccForm({ ...newAccForm, rfid_card_id: lastScannedUid })}
                          className="text-[11px] font-bold text-blue-600 hover:underline font-mono"
                        >
                          Dùng thẻ vừa quét ({lastScannedUid})
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={newAccForm.rfid_card_id}
                      onChange={(e) => setNewAccForm({ ...newAccForm, rfid_card_id: e.target.value })}
                      placeholder="Quẹt thẻ qua đầu đọc USB hoặc nhập UID (VD: 4F BC 4B 41)"
                      className="w-full px-3.5 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-none focus:border-blue-500"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      {rfidPortConnected
                        ? '📡 Đầu đọc RFID USB đang kết nối: chạm thẻ vào đầu đọc ngay lúc này để tự động điền UID!'
                        : '💡 Mẹo: Kết nối đầu đọc RFID USB ở tab Cổng Vào RFID trước, sau đó chạm thẻ khi mở bảng này để tự điền UID.'}
                    </p>
                  </div>

                  <div className="pt-2 flex gap-2">
                    <button
                      type="submit"
                      className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-md transition"
                    >
                      Lưu & Cấp Thẻ
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddAccountModal(false)}
                      className="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-sm font-semibold hover:bg-slate-200"
                    >
                      Hủy
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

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
              <div className="grid grid-cols-2 gap-3 p-3.5 bg-slate-50 rounded-2xl border border-slate-200">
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

    </div>
  );
}
