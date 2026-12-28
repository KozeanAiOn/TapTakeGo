import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  apiFetch,
  formatVND,
  socket,
  resolveApiUrl,
  resolveImageUrl,
  getStaticVietQrUrl,
  getServerUrl,
  setServerUrl,
  normalizeServerUrl,
  DEFAULT_REMOTE_SERVER,
  PRODUCT_PLACEHOLDER_IMAGE
} from '../../services/api';
import BrandLogo from '../BrandLogo';
import ChangePasswordDialog from '../ChangePasswordDialog';
import {
  Home,
  ShoppingBag,
  Receipt,
  User,
  CreditCard,
  QrCode,
  RefreshCw,
  CheckCircle2,
  Copy,
  Check,
  Download,
  Trash2,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  DoorOpen,
  Sparkles,
  ShieldCheck,
  AlertCircle,
  KeyRound,
  LogOut,
  Settings,
  X,
  Store,
  Send
} from 'lucide-react';

function useNativeDialog(dialogRef, isOpen, onClose) {
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [dialogRef, isOpen]);

  // Light-dismiss pointer fallback when <dialog closedby="any"> is unsupported
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return undefined;
    const isOutside = (e) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e) => {
      if (pressedOutside && isOutside(e)) {
        onClose();
      }
      pressedOutside = false;
    };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, [dialogRef, onClose]);
}

export default function MobileCustomerApp({
  user,
  isApkApp,
  isConnected,
  onLogout
}) {
  const [activeTab, setActiveTab] = useState('home'); // 'home' | 'cart' | 'orders' | 'account'
  const [activeCart, setActiveCart] = useState(null);
  const [isInStore, setIsInStore] = useState(false);
  const [orders, setOrders] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [settings, setSettings] = useState(null);
  const [staticQrInfo, setStaticQrInfo] = useState(null);
  const [qrInfo, setQrInfo] = useState(null);

  const [loading, setLoading] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [expandedOrderId, setExpandedOrderId] = useState(null);
  const [showStaticQr, setShowStaticQr] = useState(false);

  // Complaint state
  const [complaintOrderCode, setComplaintOrderCode] = useState('');
  const [complaintContent, setComplaintContent] = useState('');
  const [complaintSubmitting, setComplaintSubmitting] = useState(false);

  // Toast & Copy state
  const [toast, setToast] = useState(null); // { type: 'success'|'error'|'info', text: '' }
  const [copiedKey, setCopiedKey] = useState('');
  const toastTimerRef = useRef(null);
  const countdownTimerRef = useRef(null);

  // Dialog sheets
  const [showPassSheet, setShowPassSheet] = useState(false);
  const [showCheckoutSheet, setShowCheckoutSheet] = useState(false);
  const [paymentSuccessOrder, setPaymentSuccessOrder] = useState(null);
  const [countdown, setCountdown] = useState(5);
  const [confirmState, setConfirmState] = useState(null); // { title, description, confirmLabel, onConfirm }
  const [showChangePasswordSheet, setShowChangePasswordSheet] = useState(false);
  const [showServerSheet, setShowServerSheet] = useState(false);
  const [serverInput, setServerInput] = useState(() => getServerUrl() || DEFAULT_REMOTE_SERVER);
  const [serverStatus, setServerStatus] = useState('');
  const [serverTesting, setServerTesting] = useState(false);

  const passDialogRef = useRef(null);
  const checkoutDialogRef = useRef(null);
  const confirmDialogRef = useRef(null);
  const serverDialogRef = useRef(null);

  const closeCheckoutSheet = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setShowCheckoutSheet(false);
    setPaymentSuccessOrder(null);
  }, []);

  useNativeDialog(passDialogRef, showPassSheet, () => setShowPassSheet(false));
  useNativeDialog(checkoutDialogRef, showCheckoutSheet, closeCheckoutSheet);
  useNativeDialog(confirmDialogRef, Boolean(confirmState), () => setConfirmState(null));
  useNativeDialog(serverDialogRef, showServerSheet, () => setShowServerSheet(false));

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    };
  }, []);

  const showToast = useCallback((text, type = 'info') => {
    setToast({ text, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const playSuccessChime = () => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const audioCtx = new AudioCtx();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime);
      osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.14);
      osc.frequency.setValueAtTime(1174.66, audioCtx.currentTime + 0.28);
      gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.75);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.75);
    } catch {
      // Blocked without prior gesture
    }
  };

  const fetchSettings = useCallback(async () => {
    try {
      const [res, qrRes] = await Promise.all([
        apiFetch('/settings'),
        apiFetch('/settings/static-qr').catch(() => null)
      ]);
      if (res?.data) setSettings(res.data);
      if (qrRes?.data) setStaticQrInfo(qrRes.data);
    } catch {
      // ignore transient network errors
    }
  }, []);

  const loadCustomerData = useCallback(async (usr, silent = false) => {
    if (!usr) return;
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch(`/auth/profile/${usr._id || usr.phone_number}`);
      if (res?.data) {
        setIsInStore(Boolean(res.data.is_in_store));
        setActiveCart(res.data.current_cart || null);
        setOrders(res.data.orders || []);
        setComplaints(res.data.complaints || []);
        if (res.data.current_cart?.vietQR && res.data.current_cart?.total_amount > 0) {
          setQrInfo(res.data.current_cart.vietQR);
        } else {
          setQrInfo(null);
        }
      }
    } catch (err) {
      if (!silent) showToast(err.message || 'Không tải được dữ liệu tài khoản', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [showToast]);

  // Initial load + auto-resume when user returns from Banking App
  useEffect(() => {
    fetchSettings();
    if (user) loadCustomerData(user);

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        if (!socket.connected) socket.connect();
        fetchSettings();
        if (user) loadCustomerData(user, true);
      }
    };
    const handleOnline = () => {
      if (!socket.connected) socket.connect();
      if (user) loadCustomerData(user, true);
    };

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleOnline);
    };
  }, [user, fetchSettings, loadCustomerData]);

  // Realtime Socket.IO listeners
  useEffect(() => {
    if (!user) return undefined;

    const onCartUpdated = (updatedCart) => {
      if (updatedCart && updatedCart.user_id === user._id) {
        if (updatedCart.status === 'Cancelled' || updatedCart.status === 'Completed') {
          setActiveCart(null);
          setQrInfo(null);
          if (updatedCart.status === 'Cancelled') setShowCheckoutSheet(false);
          return;
        }
        setActiveCart(updatedCart);
        setIsInStore(true);
        if (updatedCart.vietQR && updatedCart.total_amount > 0) {
          setQrInfo(updatedCart.vietQR);
        } else {
          setQrInfo(null);
          setShowCheckoutSheet(false);
        }
      }
    };

    const onCustomerAtGate = (data) => {
      if (data.user_id === user._id || data.cart?.user_id === user._id) {
        setActiveCart(data.cart);
        setQrInfo(data.qrData);
        setActiveTab('cart');
        setShowCheckoutSheet(true);
      }
    };

    const onPaymentSuccess = (data) => {
      const orderUserId = data.user_id || data.order?.user_id;
      if (orderUserId === user._id) {
        setPaymentSuccessOrder(data.order);
        setShowCheckoutSheet(true);
        setActiveCart(null);
        setIsInStore(false);
        setCountdown(5);
        playSuccessChime();
        loadCustomerData(user, true);

        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        let count = 5;
        countdownTimerRef.current = setInterval(() => {
          count -= 1;
          setCountdown(count);
          if (count <= 0) {
            clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
            setPaymentSuccessOrder(null);
            setShowCheckoutSheet(false);
            setQrInfo(null);
          }
        }, 1000);
      }
    };

    const onUsersUpdated = () => loadCustomerData(user, true);
    const onOrdersCleared = (payload) => {
      if (!payload?.user_id || payload.user_id === user._id) {
        setOrders([]);
      }
    };

    socket.on('cart_updated', onCartUpdated);
    socket.on('customer_at_gate', onCustomerAtGate);
    socket.on('payment_success', onPaymentSuccess);
    socket.on('users_status_updated', onUsersUpdated);
    socket.on('orders_cleared', onOrdersCleared);

    return () => {
      socket.off('cart_updated', onCartUpdated);
      socket.off('customer_at_gate', onCustomerAtGate);
      socket.off('payment_success', onPaymentSuccess);
      socket.off('users_status_updated', onUsersUpdated);
      socket.off('orders_cleared', onOrdersCleared);
    };
  }, [user, loadCustomerData]);

  const copyText = async (value, key, label) => {
    const clean = String(value || '').trim();
    if (!clean) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(clean);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = clean;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedKey(key);
      showToast(`Đã sao chép ${label}`, 'success');
      setTimeout(() => setCopiedKey(''), 1800);
    } else {
      showToast('Không thể sao chép trên thiết bị này', 'error');
    }
  };

  const handleOpenCheckout = async () => {
    if (!user || !activeCart) return;
    setCheckoutLoading(true);
    try {
      const res = await apiFetch('/cart/checkout', {
        method: 'POST',
        body: JSON.stringify({ user_id: user._id })
      });
      if (res.cart) {
        setActiveCart(res.cart);
        setQrInfo(res.qrData);
        setShowCheckoutSheet(true);
      }
    } catch (err) {
      showToast(err.message || 'Không thể tạo mã VietQR', 'error');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleSimulatePayment = async () => {
    if (!user || !activeCart) return;
    setCheckoutLoading(true);
    try {
      await apiFetch('/simulator/simulate-payment', {
        method: 'POST',
        body: JSON.stringify({ user_id: user._id, order_code: activeCart.order_code })
      });
    } catch (err) {
      showToast(err.message || 'Không thể mô phỏng thanh toán', 'error');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const requestClearCart = () => {
    setConfirmState({
      title: 'Hủy giỏ hàng hiện tại?',
      description: 'Các sản phẩm trong giỏ tạm sẽ bị xóa. Nếu bạn vẫn cầm sản phẩm, hãy đặt lại lên kệ.',
      confirmLabel: 'Hủy giỏ',
      destructive: true,
      onConfirm: async () => {
        try {
          await apiFetch('/cart/clear', {
            method: 'POST',
            body: JSON.stringify({ user_id: user._id })
          });
          setActiveCart(null);
          setQrInfo(null);
          setShowCheckoutSheet(false);
          showToast('Đã hủy giỏ hàng', 'success');
        } catch (err) {
          showToast(err.message || 'Lỗi hủy giỏ hàng', 'error');
        }
      }
    });
  };

  const requestClearOrders = () => {
    if (orders.length === 0) return;
    setConfirmState({
      title: `Xóa ${orders.length} hóa đơn lịch sử?`,
      description: 'Hành động này sẽ xóa toàn bộ danh sách hóa đơn cũ của bạn và không thể hoàn tác.',
      confirmLabel: 'Xóa tất cả',
      destructive: true,
      onConfirm: async () => {
        try {
          await apiFetch(`/orders?user_id=${encodeURIComponent(user._id)}`, { method: 'DELETE' });
          setOrders([]);
          showToast('Đã xóa lịch sử hóa đơn', 'success');
        } catch (err) {
          showToast(err.message || 'Không thể xóa lịch sử', 'error');
        }
      }
    });
  };

  const requestLogout = () => {
    setConfirmState({
      title: 'Đăng xuất tài khoản?',
      description: 'Bạn sẽ cần đăng nhập lại bằng số điện thoại và mật khẩu ở lần mở sau.',
      confirmLabel: 'Đăng xuất',
      destructive: true,
      onConfirm: () => onLogout()
    });
  };

  const handleSubmitComplaint = async (e) => {
    e.preventDefault();
    if (!user || !complaintContent.trim()) return;
    setComplaintSubmitting(true);
    try {
      const res = await apiFetch('/auth/complaints', {
        method: 'POST',
        body: JSON.stringify({
          user_id: user._id,
          order_code: complaintOrderCode.trim(),
          title: complaintOrderCode.trim()
            ? `Khiếu nại đơn #${complaintOrderCode.trim()}`
            : 'Hỗ trợ / Khiếu nại mua sắm',
          content: complaintContent.trim()
        })
      });
      if (res?.success) {
        setComplaintContent('');
        setComplaintOrderCode('');
        showToast('Đã gửi yêu cầu hỗ trợ tới Quản lý!', 'success');
        loadCustomerData(user, true);
      }
    } catch (err) {
      showToast(err.message || 'Không gửi được khiếu nại', 'error');
    } finally {
      setComplaintSubmitting(false);
    }
  };

  const handleTestAndSaveServer = async (e) => {
    e.preventDefault();
    const clean = normalizeServerUrl(serverInput);
    if (!clean) {
      setServerStatus('Nhập URL máy chủ hợp lệ.');
      return;
    }
    setServerTesting(true);
    setServerStatus('Đang kiểm tra kết nối...');
    try {
      const resp = await fetch(`${clean}/api/health`);
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.status) throw new Error(`HTTP ${resp.status}`);
      setServerUrl(clean);
      setServerStatus('Kết nối thành công! Đang áp dụng...');
      setTimeout(() => window.location.reload(), 350);
    } catch (err) {
      setServerStatus(`Chưa kết nối được (${err.message}).`);
    } finally {
      setServerTesting(false);
    }
  };

  const totalItemsCount = (activeCart?.items || []).reduce((sum, i) => sum + (i.quantity || 0), 0);
  const totalSpent = orders
    .filter((o) => o.payment_status === 'Completed')
    .reduce((sum, o) => sum + (o.total_amount || 0), 0);

  const resolvedQr = activeCart?.vietQR || qrInfo;
  const fallbackQrUrl =
    activeCart && activeCart.total_amount > 0
      ? `https://img.vietqr.io/image/${settings?.bank_id || 'MB'}-${settings?.bank_account || '090123456789'}-qr_only.png?amount=${activeCart.total_amount}&addInfo=${encodeURIComponent(activeCart.order_code || '')}&accountName=${encodeURIComponent(settings?.account_name || 'TAP TAKE GO STORE')}`
      : null;
  const paymentQrSrc = resolvedQr?.vietQrUrl || fallbackQrUrl || resolvedQr?.base64QR;
  const offlineQrFallback = resolvedQr?.base64QR || null;
  const staticQrSrc = staticQrInfo?.vietQrUrl || getStaticVietQrUrl(settings) || staticQrInfo?.base64QR;
  const staticQrFallback = staticQrInfo?.base64QR || null;

  const hasPayableCart = Boolean(activeCart && activeCart.items?.length > 0 && activeCart.total_amount > 0);
  const firstName = (user?.name || 'Khách hàng').trim().split(/\s+/).slice(-1)[0];

  return (
    <div className="min-h-[100dvh] bg-[#F5F5F7] text-[#1D1D1F] flex flex-col">
      {/* Floating In-App Toast Notification (replaces browser alert()) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-3 left-4 right-4 z-[80] flex justify-center pointer-events-none safe-top"
        >
          <div
            className={`px-4 py-2.5 rounded-2xl shadow-lg text-xs font-bold flex items-center gap-2 max-w-sm animate-fade-in border ${
              toast.type === 'success'
                ? 'bg-[#111827] text-emerald-300 border-emerald-500/30'
                : toast.type === 'error'
                ? 'bg-rose-600 text-white border-rose-500'
                : 'bg-[#1D1D1F] text-white border-white/10'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <Sparkles className="w-4 h-4 shrink-0 text-[#0A84FF]" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      {/* Compact Native Sticky Top Header */}
      <header className="sticky top-0 z-40 apple-glass border-b border-black/[0.06] safe-top">
        <div className="max-w-lg mx-auto px-4 pb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo className="w-9 h-9 shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#6E6E73] leading-none">Xin chào,</p>
              <h1 className="text-[15px] font-extrabold text-[#1D1D1F] truncate leading-snug">
                {user?.name || firstName}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                isInStore
                  ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/25'
                  : 'bg-black/[0.04] text-[#6E6E73] border-black/[0.06]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isInStore ? 'bg-emerald-500 animate-ping' : isConnected ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
              {isInStore ? 'Trong shop' : isConnected ? 'Sẵn sàng' : 'Mất mạng'}
            </span>

            <button
              type="button"
              onClick={() => {
                fetchSettings();
                loadCustomerData(user);
              }}
              disabled={loading}
              aria-label="Làm mới dữ liệu"
              className="w-10 h-10 rounded-full bg-white border border-black/[0.06] flex items-center justify-center text-[#1D1D1F] active:scale-95 transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#0071E3]' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Main View — generous bottom padding so nothing hides under fixed bottom bar */}
      <main
        className={`flex-1 max-w-lg w-full mx-auto px-4 pt-4 ${
          hasPayableCart && activeTab === 'cart' ? 'pb-44' : 'pb-28'
        }`}
      >
        {/* ===================== TAB 1: HOME ===================== */}
        {activeTab === 'home' && (
          <div className="space-y-4 animate-fade-in">
            {/* Interactive Apple-Wallet Style RFID Pass Card */}
            <section
              aria-label="Thẻ thành viên RFID"
              className="bg-gradient-to-br from-[#1C1F26] via-[#151820] to-[#0D1016] text-white rounded-[26px] p-5 border border-white/10 shadow-[0_18px_38px_-16px_rgba(15,23,42,0.55)] relative overflow-hidden"
            >
              <div
                className="pointer-events-none absolute -top-16 -right-12 w-44 h-44 rounded-full opacity-25 blur-2xl"
                style={{ background: 'radial-gradient(circle, #0A84FF, transparent 70%)' }}
              />

              <div className="flex items-start justify-between gap-3 mb-5 relative">
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                    Thẻ Thành Viên Tap Take Go
                  </p>
                  <h2 className="text-lg font-extrabold tracking-tight truncate mt-0.5">
                    {user?.name || 'Khách hàng'}
                  </h2>
                  <p className="text-xs text-zinc-400 font-mono mt-0.5">{user?.phone_number || '—'}</p>
                </div>

                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border ${
                    isInStore
                      ? 'bg-[#30D158]/15 text-[#30D158] border-[#30D158]/30'
                      : 'bg-white/[0.08] text-zinc-300 border-white/10'
                  }`}
                >
                  {isInStore ? 'Đang mua sắm' : 'Ngoài cửa hàng'}
                </span>
              </div>

              {/* RFID UID + Tap-to-Zoom Pass Button */}
              <div className="bg-white/[0.08] backdrop-blur-md rounded-2xl p-3.5 border border-white/10 flex items-center justify-between gap-3 relative">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#0A84FF]/20 text-[#0A84FF] flex items-center justify-center shrink-0">
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] text-zinc-400">Mã thẻ RFID liên kết</p>
                    <p
                      className={`text-sm truncate ${
                        user?.rfid_card_id
                          ? 'font-mono font-bold tracking-wider text-white'
                          : 'font-semibold text-zinc-300'
                      }`}
                    >
                      {user?.rfid_card_id || 'Chưa gắn thẻ'}
                    </p>
                  </div>
                </div>

                {user?.rfid_card_id && (
                  <button
                    type="button"
                    onClick={() => setShowPassSheet(true)}
                    aria-label="Phóng to mã QR thẻ RFID"
                    className="bg-white p-1.5 rounded-xl shadow active:scale-95 transition shrink-0"
                  >
                    <img
                      src={resolveApiUrl(`/api/settings/qr-image?text=${encodeURIComponent(user.rfid_card_id)}`)}
                      alt="Mã QR thẻ RFID"
                      className="w-10 h-10 object-contain rounded-lg"
                    />
                  </button>
                )}
              </div>
            </section>

            {/* Live Active Shopping Banner (jumps straight to Cart / Pay) */}
            {hasPayableCart ? (
              <button
                type="button"
                onClick={() => setActiveTab('cart')}
                className="w-full text-left bg-[#0071E3] text-white rounded-[22px] p-4 shadow-md flex items-center justify-between gap-3 active:scale-[0.98] transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-blue-100">
                      Đang có {totalItemsCount} món trong giỏ
                    </p>
                    <p className="text-lg font-extrabold tabular-nums leading-tight">
                      {formatVND(activeCart.total_amount)}
                    </p>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white text-[#0071E3] text-xs font-extrabold shrink-0">
                  <span>Thanh toán</span>
                  <ChevronRight className="w-4 h-4" />
                </div>
              </button>
            ) : (
              <div className="bg-white rounded-[22px] p-4 border border-black/[0.06] flex items-center gap-3.5 shadow-sm">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                  <DoorOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#1D1D1F]">
                    {isInStore ? 'Bạn đang ở trong cửa hàng' : 'Sẵn sàng mua sắm'}
                  </p>
                  <p className="text-xs text-[#6E6E73] mt-0.5">
                    {isInStore
                      ? 'Nhấc món hàng trên kệ, giỏ hàng sẽ tự cập nhật theo thời gian thực.'
                      : 'Chạm thẻ RFID tại cổng vào để mở cửa và kích hoạt giỏ hàng tự động.'}
                  </p>
                </div>
              </div>
            )}

            {/* Quick Stats Row */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className="bg-white rounded-[22px] p-4 border border-black/[0.06] text-left active:scale-[0.98] transition"
              >
                <p className="text-[11px] font-semibold text-[#6E6E73]">Hóa đơn đã mua</p>
                <p className="text-xl font-extrabold text-[#1D1D1F] tabular-nums mt-1">
                  {orders.length} <span className="text-xs font-semibold text-[#6E6E73]">đơn</span>
                </p>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className="bg-white rounded-[22px] p-4 border border-black/[0.06] text-left active:scale-[0.98] transition"
              >
                <p className="text-[11px] font-semibold text-[#6E6E73]">Tổng chi tiêu</p>
                <p className="text-xl font-extrabold text-[#0071E3] tabular-nums mt-1 truncate">
                  {formatVND(totalSpent)}
                </p>
              </button>
            </div>

            {/* Store Info & Collapsible Normal Bank QR */}
            <div className="bg-white rounded-[22px] border border-black/[0.06] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowStaticQr((v) => !v)}
                className="w-full p-4 flex items-center justify-between gap-3 text-left min-h-14"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#0071E3]/10 text-[#0071E3] flex items-center justify-center shrink-0">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1D1D1F] truncate">
                      {settings?.store_name || 'Tap Take Go Store'}
                    </p>
                    <p className="text-xs text-[#6E6E73] truncate">
                      Xem mã QR ngân hàng cửa hàng
                    </p>
                  </div>
                </div>
                {showStaticQr ? (
                  <ChevronUp className="w-5 h-5 text-[#6E6E73] shrink-0" />
                ) : (
                  <ChevronDown className="w-5 h-5 text-[#6E6E73] shrink-0" />
                )}
              </button>

              {showStaticQr && (
                <div className="px-4 pb-5 pt-2 border-t border-black/[0.05] space-y-3 animate-fade-in">
                  <div className="flex justify-center">
                    <div className="bg-white p-2 rounded-2xl border border-slate-200 shadow-sm">
                      <img
                        src={staticQrSrc}
                        onError={(e) => {
                          if (staticQrFallback && e.currentTarget.src !== staticQrFallback) {
                            e.currentTarget.src = staticQrFallback;
                          }
                        }}
                        alt="Mã QR ngân hàng cửa hàng"
                        className="w-52 h-52 object-contain rounded-xl"
                      />
                    </div>
                  </div>
                  <div className="bg-[#F5F5F7] rounded-2xl p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#6E6E73]">Ngân hàng</span>
                      <span className="font-bold">{settings?.bank_id || 'MB'}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#6E6E73]">Số tài khoản</span>
                      <button
                        type="button"
                        onClick={() => copyText(settings?.bank_account, 'static_stk', 'số tài khoản')}
                        className="inline-flex items-center gap-1.5 font-mono font-bold text-[#0071E3]"
                      >
                        <span>{settings?.bank_account || '—'}</span>
                        {copiedKey === 'static_stk' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#6E6E73]">Chủ tài khoản</span>
                      <span className="font-bold text-right">{settings?.account_name || 'TAP TAKE GO STORE'}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===================== TAB 2: LIVE CART ===================== */}
        {activeTab === 'cart' && (
          <div className="space-y-4 animate-fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-[#1D1D1F]">Giỏ hàng trực tiếp</h2>
                {activeCart?.order_code && (
                  <p className="text-xs font-mono text-[#0071E3] font-semibold">
                    Đơn #{activeCart.order_code}
                  </p>
                )}
              </div>
              {hasPayableCart && (
                <button
                  type="button"
                  onClick={requestClearCart}
                  className="min-h-11 px-3 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold inline-flex items-center gap-1.5 active:scale-95 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Hủy giỏ
                </button>
              )}
            </div>

            {!hasPayableCart ? (
              <div className="bg-white rounded-[26px] p-7 text-center border border-black/[0.06] space-y-3">
                <div className="w-16 h-16 rounded-2xl bg-[#0071E3]/10 text-[#0071E3] mx-auto flex items-center justify-center">
                  <ShoppingBag className="w-8 h-8" />
                </div>
                <h3 className="text-base font-bold text-[#1D1D1F]">Chưa có sản phẩm nào</h3>
                <p className="text-xs text-[#6E6E73] max-w-xs mx-auto leading-relaxed">
                  {isInStore
                    ? 'Hãy nhấc sản phẩm từ kệ cân thông minh — hệ thống sẽ tự động cộng vào giỏ hàng của bạn ngay lập tức.'
                    : 'Quẹt thẻ RFID tại cổng vào cửa hàng trước khi lấy sản phẩm trên kệ.'}
                </p>
                <button
                  type="button"
                  onClick={() => loadCustomerData(user)}
                  className="min-h-11 px-5 rounded-2xl bg-[#EFEFF4] text-[#1D1D1F] text-xs font-bold inline-flex items-center gap-1.5 active:scale-95 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Kiểm tra lại
                </button>
              </div>
            ) : (
              <>
                {/* Item List */}
                <div className="bg-white rounded-[24px] border border-black/[0.06] divide-y divide-black/[0.05] overflow-hidden">
                  {activeCart.items.map((item, idx) => (
                    <div key={idx} className="p-4 flex items-center gap-3.5">
                      <img
                        src={resolveImageUrl(item.image)}
                        onError={(e) => {
                          e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE;
                        }}
                        alt={item.name}
                        className="w-14 h-14 rounded-2xl object-cover bg-[#F5F5F7] border border-black/[0.06] shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <h3 className="text-sm font-bold text-[#1D1D1F] truncate">{item.name}</h3>
                        <p className="text-xs text-[#6E6E73] font-mono mt-0.5">
                          {formatVND(item.price)} × {item.quantity}
                          {item.weight_per_unit ? ` • ${item.weight_per_unit}g` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-extrabold text-[#0071E3] tabular-nums">
                          {formatVND(item.subtotal)}
                        </p>
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-[#EFEFF4] text-[#1D1D1F] text-[11px] font-bold tabular-nums">
                          SL: {item.quantity}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Quick 1-Phone Transfer Info Card */}
                <div className="bg-[#14171F] text-white rounded-[24px] p-4 border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-400 inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                      Chuyển khoản nhanh trên điện thoại
                    </span>
                    <button
                      type="button"
                      onClick={handleOpenCheckout}
                      disabled={checkoutLoading}
                      className="text-xs font-bold text-[#0A84FF]"
                    >
                      Mở QR lớn
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 text-xs">
                    <div className="bg-white/[0.07] rounded-xl px-3 py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] text-zinc-400">Số tài khoản ({settings?.bank_id || 'MB'})</p>
                        <p className="font-mono font-bold text-sm">{settings?.bank_account || '—'}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText(settings?.bank_account, 'cart_stk', 'số tài khoản')}
                        className="min-h-9 px-3 rounded-lg bg-white/10 text-white text-xs font-bold inline-flex items-center gap-1 active:scale-95"
                      >
                        {copiedKey === 'cart_stk' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        Chép
                      </button>
                    </div>

                    <div className="bg-white/[0.07] rounded-xl px-3 py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] text-zinc-400">Nội dung chuyển khoản (bắt buộc)</p>
                        <p className="font-mono font-bold text-sm text-amber-300">{activeCart.order_code}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText(activeCart.order_code, 'cart_memo', 'nội dung chuyển khoản')}
                        className="min-h-9 px-3 rounded-lg bg-amber-400/20 text-amber-200 text-xs font-bold inline-flex items-center gap-1 active:scale-95"
                      >
                        {copiedKey === 'cart_memo' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        Chép
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ===================== TAB 3: ORDER HISTORY ===================== */}
        {activeTab === 'orders' && (
          <div className="space-y-4 animate-fade-in">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-[#1D1D1F]">Lịch sử hóa đơn ({orders.length})</h2>
              {orders.length > 0 && (
                <button
                  type="button"
                  onClick={requestClearOrders}
                  className="min-h-11 px-3 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold inline-flex items-center gap-1.5 active:scale-95"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Xóa hết
                </button>
              )}
            </div>

            {orders.length === 0 ? (
              <div className="bg-white rounded-[26px] p-8 text-center border border-black/[0.06] space-y-2">
                <Receipt className="w-10 h-10 text-[#6E6E73]/40 mx-auto" />
                <p className="text-sm font-bold text-[#1D1D1F]">Chưa có hóa đơn nào</p>
                <p className="text-xs text-[#6E6E73]">
                  Các giao dịch thanh toán thành công sẽ tự động lưu tại đây.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((ord) => {
                  const isOpen = expandedOrderId === ord._id;
                  const itemCount = (ord.items || []).reduce((s, i) => s + (i.quantity || 0), 0);
                  return (
                    <article
                      key={ord._id}
                      className="bg-white rounded-[22px] border border-black/[0.06] overflow-hidden shadow-sm"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedOrderId(isOpen ? null : ord._id)}
                        className="w-full p-4 text-left flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-sm text-[#0071E3]">
                              #{ord.order_code}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                ord.payment_status === 'Completed'
                                  ? 'bg-emerald-500/10 text-emerald-700'
                                  : ord.payment_status === 'Refunded'
                                  ? 'bg-rose-500/10 text-rose-700'
                                  : 'bg-amber-500/10 text-amber-700'
                              }`}
                            >
                              {ord.payment_status === 'Completed'
                                ? 'Đã thanh toán'
                                : ord.payment_status === 'Refunded'
                                ? 'Đã hoàn tiền'
                                : 'Đang xử lý'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#6E6E73] mt-1">
                            {new Date(ord.created_at).toLocaleString('vi-VN')} • {itemCount} món
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-extrabold text-sm text-[#1D1D1F] tabular-nums">
                            {formatVND(ord.total_amount)}
                          </span>
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4 text-[#6E6E73]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#6E6E73]" />
                          )}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="px-4 pb-4 pt-2 border-t border-black/[0.05] bg-[#F5F5F7]/50 space-y-2 animate-fade-in">
                          {(ord.items || []).map((item, idx) => (
                            <div key={idx} className="flex justify-between text-xs">
                              <span className="text-[#1D1D1F] font-medium">
                                {item.name} <span className="text-[#6E6E73] font-mono">×{item.quantity}</span>
                              </span>
                              <span className="font-bold tabular-nums">{formatVND(item.subtotal)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ===================== TAB 4: ACCOUNT & SUPPORT ===================== */}
        {activeTab === 'account' && (
          <div className="space-y-4 animate-fade-in">
            {/* Profile Summary */}
            <div className="bg-white rounded-[24px] p-4 border border-black/[0.06] flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-[#0071E3]/10 text-[#0071E3] flex items-center justify-center font-extrabold text-xl shrink-0">
                {user?.name ? user.name.charAt(0).toUpperCase() : <User className="w-6 h-6" />}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-extrabold text-[#1D1D1F] truncate">{user?.name}</h2>
                <p className="text-xs text-[#6E6E73] font-mono">{user?.phone_number}</p>
                <p className="text-[11px] text-[#0071E3] font-semibold mt-0.5">
                  RFID:{' '}
                  <span className={user?.rfid_card_id ? 'font-mono' : ''}>
                    {user?.rfid_card_id || 'Chưa gắn thẻ'}
                  </span>
                </p>
              </div>
            </div>

            {/* Support & Complaint Form */}
            <form
              onSubmit={handleSubmitComplaint}
              className="bg-white rounded-[24px] p-4 border border-black/[0.06] space-y-3"
            >
              <h3 className="text-sm font-bold text-[#1D1D1F] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-500" />
                Gửi hỗ trợ / khiếu nại
              </h3>

              <div>
                <label htmlFor="m-comp-order" className="text-xs font-semibold text-[#6E6E73] block mb-1">
                  Chọn hóa đơn liên quan (tùy chọn)
                </label>
                <select
                  id="m-comp-order"
                  value={complaintOrderCode}
                  onChange={(e) => setComplaintOrderCode(e.target.value)}
                  className="w-full min-h-11 px-3 text-xs font-semibold rounded-xl border border-slate-200 bg-[#F5F5F7] focus:bg-white focus:outline-none focus:border-[#0071E3]"
                >
                  <option value="">-- Không chọn đơn cụ thể --</option>
                  {orders.slice(0, 10).map((o) => (
                    <option key={o._id} value={o.order_code}>
                      #{o.order_code} • {formatVND(o.total_amount)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="m-comp-text" className="text-xs font-semibold text-[#6E6E73] block mb-1">
                  Nội dung cần hỗ trợ *
                </label>
                <textarea
                  id="m-comp-text"
                  rows={3}
                  required
                  value={complaintContent}
                  onChange={(e) => setComplaintContent(e.target.value)}
                  placeholder="Mô tả ngắn vấn đề bạn gặp phải (tính nhầm món, sản phẩm lỗi...)"
                  className="w-full p-3 text-sm rounded-xl border border-slate-200 bg-[#F5F5F7] focus:bg-white focus:outline-none focus:border-[#0071E3]"
                />
              </div>

              <button
                type="submit"
                disabled={complaintSubmitting}
                className="w-full min-h-11 bg-[#0071E3] hover:bg-[#005BB5] disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
              >
                <Send className="w-3.5 h-3.5" />
                {complaintSubmitting ? 'Đang gửi...' : 'Gửi tới Quản lý'}
              </button>
            </form>

            {/* Submitted Complaints List */}
            {complaints.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-[#6E6E73] uppercase tracking-wider px-1">
                  Yêu cầu đã gửi ({complaints.length})
                </h3>
                {complaints.map((cm) => (
                  <div key={cm._id} className="bg-white rounded-2xl p-3.5 border border-black/[0.06] text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#1D1D1F] truncate">{cm.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          cm.status === 'Resolved'
                            ? 'bg-emerald-500/10 text-emerald-700'
                            : 'bg-amber-500/10 text-amber-700'
                        }`}
                      >
                        {cm.status === 'Resolved' ? 'Đã xử lý' : 'Đang chờ'}
                      </span>
                    </div>
                    <p className="text-[#6E6E73]">{cm.content}</p>
                    {cm.admin_note && (
                      <p className="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 font-medium">
                        Phản hồi: {cm.admin_note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* App Settings, Change Password & Logout */}
            <div className="bg-white rounded-[24px] border border-black/[0.06] divide-y divide-black/[0.05] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowChangePasswordSheet(true)}
                className="w-full min-h-14 px-4 flex items-center justify-between text-left active:bg-slate-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <KeyRound className="w-5 h-5 text-[#0071E3] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1D1D1F]">Đổi mật khẩu</p>
                    <p className="text-[11px] text-[#6E6E73] truncate">
                      Yêu cầu xác nhận mật khẩu cũ trước khi đổi
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#6E6E73] shrink-0" />
              </button>

              {isApkApp && (
                <button
                  type="button"
                  onClick={() => {
                    setServerInput(getServerUrl() || DEFAULT_REMOTE_SERVER);
                    setServerStatus('');
                    setShowServerSheet(true);
                  }}
                  className="w-full min-h-14 px-4 flex items-center justify-between text-left active:bg-slate-50"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Settings className="w-5 h-5 text-[#0071E3] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1D1D1F]">Địa chỉ máy chủ</p>
                      <p className="text-[11px] text-[#6E6E73] font-mono truncate">
                        {getServerUrl() || DEFAULT_REMOTE_SERVER}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#6E6E73] shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={requestLogout}
                className="w-full min-h-14 px-4 flex items-center justify-between text-left text-rose-600 active:bg-rose-50"
              >
                <div className="flex items-center gap-3">
                  <LogOut className="w-5 h-5 shrink-0" />
                  <span className="text-sm font-bold">Đăng xuất tài khoản</span>
                </div>
                <ChevronRight className="w-4 h-4 opacity-60" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Sticky Floating Checkout Bar on Cart Tab */}
      {activeTab === 'cart' && hasPayableCart && (
        <div
          className="fixed left-0 right-0 z-40 px-4"
          style={{ bottom: 'calc(4.6rem + env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="max-w-lg mx-auto bg-[#1C1F26] text-white rounded-2xl p-3.5 shadow-2xl border border-white/10 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] text-zinc-400">Tổng thanh toán ({totalItemsCount} món)</p>
              <p className="text-lg font-extrabold text-amber-400 tabular-nums leading-tight">
                {formatVND(activeCart.total_amount)}
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenCheckout}
              disabled={checkoutLoading}
              className="min-h-11 px-4 rounded-xl bg-[#0A84FF] hover:bg-[#0071E3] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow active:scale-95 transition"
            >
              <QrCode className="w-4 h-4" />
              {checkoutLoading ? 'Đang tạo...' : 'Thanh toán QR'}
            </button>
          </div>
        </div>
      )}

      {/* Native Fixed 4-Tab Bottom Navigation Bar */}
      <nav
        aria-label="Điều hướng chính ứng dụng"
        className="fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-xl border-t border-black/[0.08] mobile-bottom-nav"
      >
        <div className="max-w-lg mx-auto grid grid-cols-4 gap-1 pt-1.5">
          {[
            { id: 'home', label: 'Trang chủ', icon: Home },
            { id: 'cart', label: 'Giỏ hàng', icon: ShoppingBag, badge: totalItemsCount },
            { id: 'orders', label: 'Hóa đơn', icon: Receipt },
            { id: 'account', label: 'Tài khoản', icon: User }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }}
                aria-current={active ? 'page' : undefined}
                className={`min-h-12 rounded-2xl flex flex-col items-center justify-center gap-0.5 relative transition active:scale-95 ${
                  active ? 'text-[#0071E3]' : 'text-[#6E6E73]'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                  {tab.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className={`text-[11px] leading-tight ${active ? 'font-bold' : 'font-medium'}`}>
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ===================== SHEET 1: LARGE RFID PASS QR ===================== */}
      <dialog
        ref={passDialogRef}
        closedby="any"
        aria-labelledby="m-pass-title"
        onClose={() => setShowPassSheet(false)}
        className="mobile-sheet"
      >
        <div className="bg-white p-6 safe-bottom text-center space-y-4 shadow-2xl">
          <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto sm:hidden" />
          <div className="flex items-center justify-between">
            <h2 id="m-pass-title" className="text-base font-extrabold text-[#1D1D1F]">
              Thẻ Thành Viên RFID
            </h2>
            <button
              type="button"
              onClick={() => setShowPassSheet(false)}
              aria-label="Đóng"
              className="w-10 h-10 rounded-full bg-[#F5F5F7] flex items-center justify-center text-[#6E6E73]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {user?.rfid_card_id && (
            <div className="inline-block p-3 rounded-3xl bg-white border border-slate-200 shadow-sm">
              <img
                src={resolveApiUrl(`/api/settings/qr-image?text=${encodeURIComponent(user.rfid_card_id)}`)}
                alt="Mã QR thẻ RFID phóng to"
                className="w-52 h-52 object-contain"
              />
            </div>
          )}

          <div>
            <p className="font-mono font-extrabold text-lg tracking-wider text-[#1D1D1F]">
              {user?.rfid_card_id}
            </p>
            <p className="text-xs text-[#6E6E73] mt-0.5">{user?.name} • {user?.phone_number}</p>
          </div>

          <button
            type="button"
            onClick={() => copyText(user?.rfid_card_id, 'pass_uid', 'mã thẻ RFID')}
            className="w-full min-h-12 rounded-2xl bg-[#EFEFF4] text-[#1D1D1F] font-bold text-xs inline-flex items-center justify-center gap-1.5"
          >
            {copiedKey === 'pass_uid' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            Sao chép mã thẻ
          </button>
        </div>
      </dialog>

      {/* ===================== SHEET 2: VIETQR CHECKOUT & SUCCESS ===================== */}
      <dialog
        ref={checkoutDialogRef}
        closedby="any"
        aria-labelledby="m-checkout-title"
        onClose={closeCheckoutSheet}
        className="mobile-sheet"
      >
        {paymentSuccessOrder ? (
          <div className="bg-gradient-to-br from-emerald-600 via-teal-600 to-green-700 text-white p-6 safe-bottom text-center space-y-4 shadow-2xl">
            <div className="w-16 h-16 bg-white text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-xl animate-bounce">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <div>
              <h2 id="m-checkout-title" className="text-2xl font-black">
                Thanh toán thành công!
              </h2>
              <p className="text-xs text-emerald-100 mt-1">
                Đơn <strong className="font-mono">#{paymentSuccessOrder.order_code}</strong> •{' '}
                <strong>{formatVND(paymentSuccessOrder.total_amount)}</strong>
              </p>
            </div>
            <div className="bg-white/15 border border-white/25 rounded-2xl p-4">
              <p className="text-base font-black text-amber-200 flex items-center justify-center gap-2">
                <DoorOpen className="w-5 h-5" /> CỔNG RA ĐANG MỞ
              </p>
              <p className="text-xs text-emerald-100 mt-1">Tự động đóng sau {countdown}s</p>
            </div>
            <button
              type="button"
              onClick={closeCheckoutSheet}
              className="w-full min-h-12 bg-white text-emerald-800 rounded-2xl font-extrabold text-sm"
            >
              Hoàn tất
            </button>
          </div>
        ) : (
          <div className="bg-[#14171F] text-white p-5 safe-bottom space-y-4 max-h-[90dvh] overflow-y-auto shadow-2xl">
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden" />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 id="m-checkout-title" className="text-base font-extrabold truncate">
                  Thanh toán VietQR
                </h2>
                <p className="text-xs text-zinc-400 font-mono">
                  #{activeCart?.order_code} • <strong className="text-amber-400">{formatVND(activeCart?.total_amount || 0)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCheckoutSheet(false)}
                aria-label="Đóng cửa sổ thanh toán"
                className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scannable VietQR */}
            <div className="flex flex-col items-center">
              <div className="bg-white p-2 rounded-2xl shadow-xl">
                {paymentQrSrc ? (
                  <img
                    src={paymentQrSrc}
                    onError={(e) => {
                      if (offlineQrFallback && e.currentTarget.src !== offlineQrFallback) {
                        e.currentTarget.src = offlineQrFallback;
                      }
                    }}
                    alt="Mã VietQR thanh toán"
                    className="w-60 h-60 object-contain rounded-xl"
                  />
                ) : (
                  <div className="w-60 h-60 flex items-center justify-center text-xs text-slate-500">
                    Đang tạo mã QR...
                  </div>
                )}
              </div>

              {paymentQrSrc && (
                <a
                  href={paymentQrSrc}
                  download={`VietQR-${activeCart?.order_code || 'TapTakeGo'}.png`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2.5 text-xs font-bold text-[#0A84FF] inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Lưu ảnh QR để quét bằng app ngân hàng
                </a>
              )}
            </div>

            {/* Quick Copy Transfer Rows */}
            <div className="bg-white/[0.06] rounded-2xl p-3.5 border border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Ngân hàng / STK</span>
                <button
                  type="button"
                  onClick={() => copyText(settings?.bank_account, 'sheet_stk', 'số tài khoản')}
                  className="font-mono font-bold text-white inline-flex items-center gap-1.5"
                >
                  <span>{settings?.bank_id || 'MB'} • {settings?.bank_account || '—'}</span>
                  {copiedKey === 'sheet_stk' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-sky-400" />}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Số tiền</span>
                <button
                  type="button"
                  onClick={() => copyText(activeCart?.total_amount, 'sheet_amt', 'số tiền')}
                  className="font-mono font-bold text-amber-300 inline-flex items-center gap-1.5"
                >
                  <span>{formatVND(activeCart?.total_amount || 0)}</span>
                  {copiedKey === 'sheet_amt' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-sky-400" />}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Nội dung CK</span>
                <button
                  type="button"
                  onClick={() => copyText(activeCart?.order_code, 'sheet_memo', 'nội dung chuyển khoản')}
                  className="font-mono font-bold text-amber-300 inline-flex items-center gap-1.5"
                >
                  <span>{activeCart?.order_code}</span>
                  {copiedKey === 'sheet_memo' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-sky-400" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 py-2 rounded-xl">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Tự động xác nhận &amp; mở cổng ngay khi chuyển khoản</span>
            </div>

            {settings?.demo_mode_enabled && (
              <button
                type="button"
                onClick={handleSimulatePayment}
                disabled={checkoutLoading}
                className="w-full min-h-12 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold rounded-2xl text-xs inline-flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" /> Mô phỏng đã thanh toán
              </button>
            )}
          </div>
        )}
      </dialog>

      {/* ===================== SHEET 3: IN-APP CONFIRM DIALOG ===================== */}
      <dialog
        ref={confirmDialogRef}
        closedby="any"
        aria-labelledby="m-confirm-title"
        onClose={() => setConfirmState(null)}
        className="mobile-sheet"
      >
        {confirmState && (
          <div className="bg-white p-6 safe-bottom space-y-4 shadow-2xl">
            <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto sm:hidden" />
            <div>
              <h2 id="m-confirm-title" className="text-base font-extrabold text-[#1D1D1F]">
                {confirmState.title}
              </h2>
              <p className="text-xs text-[#6E6E73] mt-1 leading-relaxed">
                {confirmState.description}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmState(null)}
                className="min-h-12 rounded-2xl bg-[#EFEFF4] text-[#1D1D1F] font-bold text-sm"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmState.onConfirm;
                  setConfirmState(null);
                  if (fn) await fn();
                }}
                className={`min-h-12 rounded-2xl font-bold text-sm text-white ${
                  confirmState.destructive ? 'bg-rose-600' : 'bg-[#0071E3]'
                }`}
              >
                {confirmState.confirmLabel || 'Xác nhận'}
              </button>
            </div>
          </div>
        )}
      </dialog>

      {/* ===================== SHEET 4: APK SERVER CONFIG ===================== */}
      <dialog
        ref={serverDialogRef}
        closedby="any"
        aria-labelledby="m-app-server-title"
        onClose={() => setShowServerSheet(false)}
        className="mobile-sheet"
      >
        <form onSubmit={handleTestAndSaveServer} className="bg-white p-6 safe-bottom space-y-4 shadow-2xl">
          <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto sm:hidden" />
          <div className="flex items-center justify-between">
            <h2 id="m-app-server-title" className="text-base font-extrabold text-[#1D1D1F] flex items-center gap-2">
              <Store className="w-4 h-4 text-[#0071E3]" /> Máy chủ cửa hàng
            </h2>
            <button
              type="button"
              onClick={() => setShowServerSheet(false)}
              aria-label="Đóng"
              className="w-10 h-10 rounded-full bg-[#F5F5F7] flex items-center justify-center text-[#6E6E73]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <input
            type="url"
            required
            autoCapitalize="none"
            spellCheck={false}
            value={serverInput}
            onChange={(e) => setServerInput(e.target.value)}
            placeholder="https://taptakego.tail9f43b5.ts.net"
            className="w-full min-h-12 px-3.5 text-xs font-mono rounded-2xl border border-slate-200 bg-[#F5F5F7] focus:bg-white focus:outline-none focus:border-[#0071E3]"
          />
          {serverStatus && (
            <p className="p-3 rounded-xl bg-[#F5F5F7] text-xs font-medium text-[#1D1D1F]">{serverStatus}</p>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                const clean = normalizeServerUrl(serverInput);
                if (!clean) return;
                setServerUrl(clean);
                window.location.reload();
              }}
              className="min-h-12 rounded-2xl bg-[#EFEFF4] text-[#1D1D1F] font-bold text-xs"
            >
              Lưu nhanh
            </button>
            <button
              type="submit"
              disabled={serverTesting}
              className="min-h-12 rounded-2xl bg-[#0071E3] text-white font-bold text-xs disabled:opacity-60"
            >
              {serverTesting ? 'Đang kiểm tra...' : 'Kiểm tra & Lưu'}
            </button>
          </div>
        </form>
      </dialog>
      {/* ===================== SHEET 5: CHANGE PASSWORD ===================== */}
      <ChangePasswordDialog
        isOpen={showChangePasswordSheet}
        onClose={() => setShowChangePasswordSheet(false)}
        onSuccess={(msg) => showToast(msg || 'Đổi mật khẩu thành công!', 'success')}
        variant="sheet"
      />
    </div>
  );
}
