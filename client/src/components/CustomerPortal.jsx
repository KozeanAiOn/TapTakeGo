import React, { useState, useEffect } from 'react';
import { apiFetch, getAuthToken, formatVND, socket, resolveApiUrl, resolveImageUrl, getStaticVietQrUrl, PRODUCT_PLACEHOLDER_IMAGE } from '../services/api';
import ChangePasswordDialog from './ChangePasswordDialog';
import { 
  Smartphone, 
  ShoppingBag, 
  CreditCard, 
  Clock, 
  CheckCircle2, 
  User, 
  RefreshCw, 
  AlertCircle,
  LogIn,
  UserPlus,
  ArrowRight,
  QrCode,
  DoorOpen,
  Sparkles,
  ShieldCheck,
  KeyRound,
  X,
  Trash2
} from 'lucide-react';

export default function CustomerPortal({ user, onOpenAuthModal }) {
  const [currentUser, setCurrentUser] = useState(user || null);
  const [activeCart, setActiveCart] = useState(null);
  const [isInStore, setIsInStore] = useState(false);
  const [orders, setOrders] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [activeTab, setActiveTab] = useState('cart'); // 'cart', 'history', or 'complaints'
  const [complaintOrderCode, setComplaintOrderCode] = useState('');
  const [complaintContent, setComplaintContent] = useState('');
  const [complaintSubmitting, setComplaintSubmitting] = useState(false);
  const [complaintNotice, setComplaintNotice] = useState('');
  const [loading, setLoading] = useState(false);

  // Dedicated Checkout Window states for THIS customer
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [qrInfo, setQrInfo] = useState(null);
  const [staticQrInfo, setStaticQrInfo] = useState(null);
  const [settings, setSettings] = useState(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [paymentSuccessOrder, setPaymentSuccessOrder] = useState(null);
  const [countdown, setCountdown] = useState(5);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState('');

  // Audio chime for successful payment
  const playSuccessChime = () => {
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime);
      osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.15);
      osc.frequency.setValueAtTime(1174.66, audioCtx.currentTime + 0.3);

      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.8);

      osc.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start();
      osc.stop(audioCtx.currentTime + 0.8);
    } catch {
      // Audio playback blocked without user interaction
    }
  };

  useEffect(() => {
    fetchSettings();

    if (user) {
      setCurrentUser(user);
      loadCustomerData(user);
    } else {
      const saved = sessionStorage.getItem('ttg_user');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setCurrentUser(parsed);
          loadCustomerData(parsed);
        } catch {
          loadDefaultCustomer();
        }
      } else {
        loadDefaultCustomer();
      }
    }

    // Socket event listeners
    const onCartUpdated = (updatedCart) => {
      // ONLY update if cart belongs to current user
      if (updatedCart && updatedCart.user_id === currentUser?._id) {
        setActiveCart(updatedCart);
        setIsInStore(true);
        if (updatedCart.vietQR && updatedCart.total_amount > 0) {
          setQrInfo(updatedCart.vietQR);
        } else {
          setQrInfo(null);
          setShowCheckoutModal(false);
        }
      } else if (!updatedCart) {
        setActiveCart(null);
        setQrInfo(null);
        setShowCheckoutModal(false);
        setIsInStore(false);
      }
    };

    const onCustomerAtGate = (data) => {
      if (data.user_id === currentUser?._id || data.cart?.user_id === currentUser?._id) {
        setActiveCart(data.cart);
        setQrInfo(data.qrData);
        setShowCheckoutModal(true);
      }
    };

    const onPaymentSuccess = (data) => {
      // Check if payment was for THIS customer
      const orderUserId = data.user_id || data.order?.user_id;
      if (orderUserId === currentUser?._id) {
        setPaymentSuccessOrder(data.order);
        setShowCheckoutModal(true);
        setActiveCart(null);
        setIsInStore(false);
        playSuccessChime();

        if (currentUser) loadCustomerData(currentUser);

        let count = 5;
        const timer = setInterval(() => {
          count -= 1;
          setCountdown(count);
          if (count <= 0) {
            clearInterval(timer);
            setPaymentSuccessOrder(null);
            setShowCheckoutModal(false);
            setQrInfo(null);
          }
        }, 1000);
      }
    };

    const onUsersUpdated = () => {
      if (currentUser) loadCustomerData(currentUser);
    };
    const onOrdersCleared = (payload) => {
      if (!payload?.user_id || payload.user_id === currentUser?._id) {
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
  }, [currentUser?._id, user]);

  const fetchSettings = async () => {
    try {
      const [res, qrRes] = await Promise.all([
        apiFetch('/settings'),
        apiFetch('/settings/static-qr').catch(() => null)
      ]);
      if (res.data) setSettings(res.data);
      if (qrRes?.data) setStaticQrInfo(qrRes.data);
    } catch (err) {
      console.warn(err);
    }
  };

  const handleClearCustomerOrders = async () => {
    if (!currentUser || orders.length === 0) return;
    if (!window.confirm(`Xóa toàn bộ ${orders.length} hóa đơn trong lịch sử thanh toán của bạn?`)) return;
    try {
      await apiFetch(`/orders?user_id=${encodeURIComponent(currentUser._id)}`, { method: 'DELETE' });
      setOrders([]);
    } catch (err) {
      alert(err.message || 'Không thể xóa lịch sử hóa đơn');
    }
  };

  const loadDefaultCustomer = async () => {
    if (!getAuthToken()) return;
    try {
      const res = await apiFetch('/auth/users');
      const firstCustomer = res.data?.find((u) => u.role !== 'admin') || res.data?.[0];
      if (firstCustomer) {
        setCurrentUser(firstCustomer);
        loadCustomerData(firstCustomer);
      }
    } catch (err) {
      console.warn(err);
    }
  };

  const loadCustomerData = async (usr) => {
    if (!usr) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/auth/profile/${usr._id || usr.phone_number}`);
      if (res.data) {
        setIsInStore(res.data.is_in_store);
        setActiveCart(res.data.current_cart);
        setOrders(res.data.orders || []);
        setComplaints(res.data.complaints || []);
        if (res.data.current_cart?.vietQR && res.data.current_cart?.total_amount > 0) {
          setQrInfo(res.data.current_cart.vietQR);
        } else {
          setQrInfo(null);
        }
      }
    } catch (err) {
      console.warn('Error loading customer profile:', err);
    } finally {
      setLoading(false);
    }
  };

  // Open dedicated checkout window for THIS customer
  const handleOpenCheckoutModal = async () => {
    if (!currentUser) return;
    setCheckoutLoading(true);
    try {
      const res = await apiFetch('/cart/checkout', {
        method: 'POST',
        body: JSON.stringify({ user_id: currentUser._id })
      });
      if (res.cart) {
        setActiveCart(res.cart);
        setQrInfo(res.qrData);
        setShowCheckoutModal(true);
      }
    } catch (err) {
      alert(err.message || 'Không thể tạo mã VietQR');
    } finally {
      setCheckoutLoading(false);
    }
  };

  // Customer simulates payment for THEIR OWN cart
  const handleCustomerSimulatePayment = async () => {
    if (!currentUser || !activeCart) return;
    setCheckoutLoading(true);
    try {
      await apiFetch('/simulator/simulate-payment', {
        method: 'POST',
        body: JSON.stringify({ 
          user_id: currentUser._id, 
          order_code: activeCart.order_code 
        })
      });
    } catch (err) {
      alert(err.message || 'Lỗi mô phỏng thanh toán');
    } finally {
      setCheckoutLoading(false);
    }
  };

  // Clear customer's own cart
  const handleClearCart = async () => {
    if (!window.confirm('Bạn có chắc chắn muốn hủy giỏ hàng hiện tại?')) return;
    try {
      await apiFetch('/cart/clear', {
        method: 'POST',
        body: JSON.stringify({ user_id: currentUser._id })
      });
      setActiveCart(null);
      setShowCheckoutModal(false);
      loadCustomerData(currentUser);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleSubmitComplaint = async (e) => {
    e.preventDefault();
    if (!currentUser || !complaintContent.trim()) return;
    setComplaintSubmitting(true);
    setComplaintNotice('');
    try {
      const res = await apiFetch('/auth/complaints', {
        method: 'POST',
        body: JSON.stringify({
          user_id: currentUser._id,
          order_code: complaintOrderCode.trim(),
          title: complaintOrderCode.trim()
            ? `Khiếu nại đơn #${complaintOrderCode.trim()}`
            : 'Khiếu nại / Góp ý mua sắm',
          content: complaintContent.trim()
        })
      });
      if (res && res.success) {
        setComplaintContent('');
        setComplaintOrderCode('');
        setComplaintNotice('Đã gửi khiếu nại tới Quản lý!');
        loadCustomerData(currentUser);
      }
    } catch (err) {
      alert(err.message || 'Lỗi gửi khiếu nại');
    } finally {
      setComplaintSubmitting(false);
    }
  };

  const resolvedQr = activeCart?.vietQR || qrInfo;
  const fallbackQrUrl =
    activeCart && activeCart.total_amount > 0
      ? `https://img.vietqr.io/image/${settings?.bank_id || 'MB'}-${settings?.bank_account || '090123456789'}-qr_only.png?amount=${activeCart.total_amount}&addInfo=${encodeURIComponent(activeCart.order_code || '')}&accountName=${encodeURIComponent(settings?.account_name || 'TAP TAKE GO STORE')}`
      : null;
  // Prefer official VietQR image URL (compact2 branded card) with genuine EMVCo base64QR fallback if offline
  const paymentQrSrc = resolvedQr?.vietQrUrl || fallbackQrUrl || resolvedQr?.base64QR;
  const offlineQrFallback = resolvedQr?.base64QR || null;

  // Normal bank QR when there is no active order / bill
  const staticQrSrc = staticQrInfo?.vietQrUrl || getStaticVietQrUrl(settings) || staticQrInfo?.base64QR;
  const staticQrFallback = staticQrInfo?.base64QR || null;

  return (
    <div className="max-w-2xl mx-auto pb-12">
      {/* Apple Wallet-inspired Titanium Membership & RFID Pass Card */}
      <div className="bg-gradient-to-br from-[#1C1E24] via-[#15171C] to-[#0E1014] border border-white/10 rounded-[26px] p-5 sm:p-6 text-white shadow-[0_18px_40px_-18px_rgba(15,23,42,0.55)] mb-5 relative overflow-hidden">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center font-semibold text-lg border border-white/10 shrink-0">
              {currentUser?.name ? currentUser.name.charAt(0).toUpperCase() : <User className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold tracking-tight truncate">{currentUser?.name || 'Khách hàng'}</h2>
              <p className="text-zinc-400 text-xs flex items-center gap-1.5 font-mono">
                <Smartphone className="w-3.5 h-3.5 opacity-75" />
                {currentUser?.phone_number || '—'}
              </p>
            </div>
          </div>

          <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium shrink-0 ${
            isInStore ? 'bg-[#30D158]/15 text-[#30D158] border border-[#30D158]/25' : 'bg-white/[0.08] text-zinc-300 border border-white/10'
          }`}>
            <span className={`w-2 h-2 rounded-full ${isInStore ? 'bg-[#30D158]' : 'bg-zinc-400'}`} />
            {isInStore ? 'Trong cửa hàng' : 'Ngoài cửa hàng'}
          </span>
        </div>

        {/* RFID Card Row */}
        <div className="bg-white/[0.07] rounded-2xl px-4 py-3 border border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <CreditCard className="w-5 h-5 text-[#0A84FF] shrink-0" />
            <div>
              <p className="text-[11px] text-zinc-400">Thẻ RFID liên kết</p>
              <p className="font-mono font-semibold tracking-wider text-sm">{currentUser?.rfid_card_id || 'Chưa cấp thẻ'}</p>
            </div>
          </div>
          {currentUser?.rfid_card_id && (
            <div className="bg-white p-1 rounded-xl shadow-sm">
              <img 
                src={resolveApiUrl(`/api/settings/qr-image?text=${encodeURIComponent(currentUser.rfid_card_id)}`)}
                alt="QR RFID"
                className="w-9 h-9 object-contain rounded-lg"
              />
            </div>
          )}
        </div>

        <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center justify-end gap-2">
          {currentUser && (
            <button
              type="button"
              onClick={() => setShowChangePassword(true)}
              className="px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-xl font-medium text-xs transition inline-flex items-center gap-1.5 text-white"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#0A84FF]" /> Đổi mật khẩu
            </button>
          )}
          {onOpenAuthModal && (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-xl font-medium text-xs transition inline-flex items-center gap-1.5 text-white"
            >
              <UserPlus className="w-3.5 h-3.5" /> Đổi tài khoản
            </button>
          )}
        </div>
      </div>

      {passwordNotice && (
        <div
          role="status"
          aria-live="polite"
          className="mb-4 px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between gap-2 animate-fade-in"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {passwordNotice}
          </span>
          <button
            type="button"
            onClick={() => setPasswordNotice('')}
            aria-label="Đóng thông báo"
            className="text-emerald-600 hover:text-emerald-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1 mb-5 bg-[#EFEFF4] rounded-2xl p-1">
        <button
          onClick={() => setActiveTab('cart')}
          className={`py-2.5 px-3 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all ${
            activeTab === 'cart'
              ? 'bg-white text-[#1D1D1F] shadow-sm'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <ShoppingBag className={`w-4 h-4 shrink-0 ${activeTab === 'cart' ? 'text-[#0071E3]' : ''}`} />
          <span>Giỏ hàng</span>
          {activeCart?.items?.length > 0 && (
            <span className="min-w-5 h-5 px-1 rounded-full bg-[#0071E3] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
              {activeCart.items.reduce((sum, i) => sum + i.quantity, 0)}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('history')}
          className={`py-2.5 px-3 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all ${
            activeTab === 'history'
              ? 'bg-white text-[#1D1D1F] shadow-sm'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <Clock className={`w-4 h-4 shrink-0 ${activeTab === 'history' ? 'text-[#0071E3]' : ''}`} />
          <span>Hóa đơn ({orders.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('complaints')}
          className={`py-2.5 px-3 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all ${
            activeTab === 'complaints'
              ? 'bg-white text-[#1D1D1F] shadow-sm'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          <AlertCircle className={`w-4 h-4 shrink-0 ${activeTab === 'complaints' ? 'text-[#0071E3]' : ''}`} />
          <span>Khiếu nại ({complaints.length})</span>
        </button>
      </div>

      {/* Tab Content: Real-time Virtual Cart */}
      {activeTab === 'cart' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <h3 className="font-bold text-slate-900 text-base">Sản phẩm đã lấy</h3>
            <button
              onClick={() => currentUser && loadCustomerData(currentUser)}
              disabled={loading}
              className="text-xs text-blue-600 hover:text-blue-700 flex items-center gap-1 font-semibold disabled:opacity-50 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Làm mới
            </button>
          </div>

          {!activeCart || !activeCart.items || activeCart.items.length === 0 ? (
            <div className="space-y-4">
              <div className="bg-white rounded-3xl p-8 text-center border border-slate-200/80 shadow-sm">
                <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl mx-auto flex items-center justify-center mb-4">
                  <ShoppingBag className="w-8 h-8" />
                </div>
                <h4 className="text-base font-bold text-slate-900 mb-1">Giỏ hàng của bạn đang trống</h4>
                <p className="text-slate-500 text-xs max-w-xs mx-auto">
                  {isInStore
                    ? 'Nhấc sản phẩm trên kệ để tự động thêm vào giỏ và tạo mã VietQR.'
                    : 'Quẹt thẻ RFID tại cổng vào để bắt đầu mua sắm.'}
                </p>
              </div>

              {/* STATIC NORMAL BANK QR WHEN NO ORDER EXISTS YET */}
              <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-semibold mb-1">
                      <QrCode className="w-3.5 h-3.5" /> Mã QR Chuyển Khoản
                    </span>
                    <h4 className="text-sm font-bold text-slate-900">Mã QR ngân hàng cửa hàng (Chưa có đơn hàng)</h4>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                  <div className="sm:col-span-6 flex justify-center">
                    <div className="bg-white p-1.5 rounded-2xl border border-slate-200">
                      <img
                        src={staticQrSrc}
                        onError={(e) => {
                          if (staticQrFallback && e.currentTarget.src !== staticQrFallback) {
                            e.currentTarget.src = staticQrFallback;
                          }
                        }}
                        alt="Mã QR ngân hàng cửa hàng"
                        className="w-56 h-56 sm:w-64 sm:h-64 object-contain rounded-xl"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-6 space-y-2 text-xs">
                    <div className="bg-slate-50 rounded-2xl p-3.5 space-y-1.5 border border-slate-200">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Ngân hàng:</span>
                        <span className="font-bold text-slate-900">{settings?.bank_id || 'MB'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Số tài khoản:</span>
                        <span className="font-mono font-bold text-slate-900">{settings?.bank_account || '090123456789'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Chủ tài khoản:</span>
                        <span className="font-bold text-slate-900">{settings?.account_name || 'TAP TAKE GO STORE'}</span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Khi bạn lấy sản phẩm, hệ thống sẽ tự động chuyển sang mã VietQR kèm đúng số tiền theo hóa đơn.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm">
                {/* Order code header */}
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                  <div>
                    <span className="text-xs text-slate-400">Mã đơn</span>
                    <span className="font-mono font-bold text-blue-600 ml-1.5 text-sm">#{activeCart.order_code}</span>
                  </div>
                  <button
                    onClick={handleClearCart}
                    className="text-xs text-rose-500 hover:text-rose-700 flex items-center gap-1 font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Hủy giỏ
                  </button>
                </div>

                <div className="divide-y divide-slate-100">
                  {activeCart.items.map((item, idx) => (
                    <div key={idx} className="py-4 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <img 
                          src={resolveImageUrl(item.image)} 
                          onError={(e) => { e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE; }}
                          alt={item.name} 
                          className="w-14 h-14 object-cover rounded-2xl bg-slate-100 border border-slate-200 flex-shrink-0"
                        />
                        <div>
                          <h4 className="font-bold text-slate-900 text-sm">{item.name}</h4>
                          <p className="text-xs text-slate-500 font-mono">
                            {formatVND(item.price)} x {item.quantity} {item.weight_per_unit ? `(~${item.weight_per_unit}g/món)` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="text-right">
                        <p className="font-extrabold text-blue-600 text-base">{formatVND(item.subtotal)}</p>
                        <span className="inline-block text-xs font-semibold px-2 py-0.5 bg-slate-100 text-slate-700 rounded-full">
                          SL: {item.quantity}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Total Summary */}
                <div className="mt-6 pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500 font-medium">Tổng thanh toán</p>
                    <p className="text-2xl font-extrabold text-slate-900 tabular-nums">{formatVND(activeCart.total_amount)}</p>
                  </div>
                  
                  <button
                    onClick={handleOpenCheckoutModal}
                    disabled={checkoutLoading}
                    className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition"
                  >
                    <QrCode className="w-4 h-4 text-blue-600" />
                    Phóng To Mã QR
                  </button>
                </div>
              </div>

              {/* INLINE PAYMENT QR WHEN CUSTOMER HAS TAKEN ITEMS */}
              {activeCart.total_amount > 0 && (
                <div className="bg-[#14171F] text-white rounded-3xl p-6 border border-white/10 shadow-xl">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold mb-1">
                        <QrCode className="w-3.5 h-3.5" /> VietQR
                      </span>
                      <h4 className="text-base font-bold">Thanh toán đơn #{activeCart.order_code}</h4>
                    </div>
                    <span className="text-xl font-black text-amber-400 font-mono">{formatVND(activeCart.total_amount)}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                    <div className="sm:col-span-6 flex justify-center">
                      <div className="bg-white p-1.5 rounded-2xl shadow-lg">
                        {paymentQrSrc ? (
                          <img
                            src={paymentQrSrc}
                            onError={(e) => {
                              if (offlineQrFallback && e.currentTarget.src !== offlineQrFallback) {
                                e.currentTarget.src = offlineQrFallback;
                              }
                            }}
                            alt="VietQR Thanh Toán"
                            className="w-56 h-56 sm:w-64 sm:h-64 object-contain rounded-xl"
                          />
                        ) : (
                          <div className="w-56 h-56 sm:w-64 sm:h-64 bg-slate-100 text-slate-500 text-xs flex items-center justify-center rounded-xl">
                            Đang tạo mã QR...
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="sm:col-span-6 space-y-2.5 text-xs">
                      <div className="bg-white/10 rounded-2xl p-3.5 space-y-1.5 border border-white/10">
                        <div className="flex justify-between">
                          <span className="text-blue-200">Ngân hàng:</span>
                          <span className="font-bold text-white">{settings?.bank_id || 'MB'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-blue-200">Số tài khoản:</span>
                          <span className="font-mono font-bold text-white">{settings?.bank_account || '090123456789'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-blue-200">Chủ tài khoản:</span>
                          <span className="font-bold text-white">{settings?.account_name || 'TAP TAKE GO STORE'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-blue-200">Nội dung CK:</span>
                          <span className="font-mono font-bold text-amber-300">{activeCart.order_code}</span>
                        </div>
                      </div>

                      {settings?.demo_mode_enabled && (
                        <button
                          onClick={handleCustomerSimulatePayment}
                          disabled={checkoutLoading}
                          className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.99]"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Mô phỏng đã thanh toán
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab Content: Order History */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <h3 className="font-bold text-slate-900 text-base">Lịch sử hóa đơn ({orders.length})</h3>
            <div className="flex items-center gap-3">
              <button
                onClick={() => currentUser && loadCustomerData(currentUser)}
                className="text-xs text-blue-600 font-bold hover:underline flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Làm mới
              </button>
              <button
                onClick={handleClearCustomerOrders}
                disabled={orders.length === 0}
                className="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-600 text-xs font-bold flex items-center gap-1 transition"
                title="Xóa lịch sử hóa đơn"
              >
                <Trash2 className="w-3.5 h-3.5" /> Xóa
              </button>
            </div>
          </div>

          {orders.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 text-center border border-slate-200 shadow-sm text-slate-500">
              Bạn chưa có hóa đơn mua sắm nào.
            </div>
          ) : (
            orders.map((ord) => (
              <div key={ord._id} className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm">
                <div className="flex items-center justify-between mb-3 border-b border-slate-100 pb-3">
                  <div>
                    <span className="font-mono font-bold text-blue-600 text-sm">#{ord.order_code}</span>
                    <p className="text-xs text-slate-400">{new Date(ord.created_at).toLocaleString('vi-VN')}</p>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                    ord.payment_status === 'Completed'
                      ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                      : ord.payment_status === 'Refunded'
                      ? 'bg-rose-100 text-rose-700 border border-rose-200'
                      : 'bg-amber-100 text-amber-700 border border-amber-200'
                  }`}>
                    {ord.payment_status === 'Completed' ? '✓ Đã thanh toán' : ord.payment_status === 'Refunded' ? 'Đã hoàn tiền' : 'Đang xử lý'}
                  </span>
                </div>

                <div className="space-y-2 mb-3">
                  {ord.items.map((i, idx) => (
                    <div key={idx} className="flex justify-between text-xs text-slate-700">
                      <span>• {i.name} (x{i.quantity})</span>
                      <span className="font-semibold">{formatVND(i.subtotal)}</span>
                    </div>
                  ))}
                </div>

                <div className="flex justify-between items-center pt-2 border-t border-slate-100 font-bold text-sm">
                  <span className="text-slate-600">Tổng cộng:</span>
                  <span className="text-emerald-600 text-base">{formatVND(ord.total_amount)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab Content: Complaints */}
      {activeTab === 'complaints' && (
        <div className="space-y-4">
          <form onSubmit={handleSubmitComplaint} className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-500" />
              Gửi khiếu nại
            </h3>

            {complaintNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                ✓ {complaintNotice}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1">
                <label className="text-xs font-bold text-slate-700 block mb-1">Mã đơn (nếu có)</label>
                <input
                  type="text"
                  value={complaintOrderCode}
                  onChange={(e) => setComplaintOrderCode(e.target.value)}
                  placeholder="VD: TTG1234"
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-bold text-slate-700 block mb-1">Nội dung khiếu nại *</label>
                <input
                  type="text"
                  required
                  value={complaintContent}
                  onChange={(e) => setComplaintContent(e.target.value)}
                  placeholder="VD: Cân tính sai số lượng, sản phẩm bị lỗi, trừ tiền nhầm..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="text-right">
              <button
                type="submit"
                disabled={complaintSubmitting}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition"
              >
                {complaintSubmitting ? 'Đang gửi...' : 'Gửi Khiếu Nại'}
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {complaints.length === 0 ? (
              <div className="bg-white rounded-3xl p-8 text-center border border-slate-200 text-slate-500 text-sm">
                Bạn chưa có khiếu nại nào.
              </div>
            ) : (
              complaints.map((cm) => (
                <div key={cm._id} className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">
                      {cm.title} {cm.order_code ? <span className="font-mono text-blue-600">#{cm.order_code}</span> : null}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] ${
                      cm.status === 'Resolved' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {cm.status === 'Resolved' ? 'Đã xử lý' : 'Chờ xử lý'}
                    </span>
                  </div>
                  <p className="text-slate-700">{cm.content}</p>
                  {cm.admin_note && (
                    <p className="text-emerald-700 bg-emerald-50 px-2.5 py-1.5 rounded-lg font-medium">
                      Phản hồi từ Quản lý: {cm.admin_note}
                    </p>
                  )}
                  <p className="text-[10px] text-slate-400">{new Date(cm.created_at).toLocaleString('vi-VN')}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* DEDICATED INDIVIDUAL CHECKOUT MODAL / WINDOW PER CUSTOMER */}
      {/* ======================================================== */}
      {showCheckoutModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in">
          {paymentSuccessOrder ? (
            /* SUCCESS CELEBRATION WINDOW */
            <div className="bg-gradient-to-br from-emerald-600 via-teal-600 to-green-700 rounded-3xl p-8 text-white max-w-lg w-full text-center shadow-2xl relative overflow-hidden animate-fade-in">
              <div className="w-20 h-20 bg-white text-emerald-600 rounded-full flex items-center justify-center mb-4 mx-auto shadow-2xl animate-bounce">
                <CheckCircle2 className="w-12 h-12" />
              </div>

              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-emerald-100 text-xs font-bold uppercase tracking-wider mb-2">
                <Sparkles className="w-4 h-4 text-amber-300" />
                Giao Dịch Đã Xác Thực Thành Công
              </span>

              <h2 className="text-2xl sm:text-3xl font-black mb-2">CẢM ƠN {currentUser?.name}!</h2>
              <p className="text-sm text-emerald-100 mb-6">
                Hóa đơn <span className="font-mono font-bold text-white bg-white/20 px-2 py-0.5 rounded">#{paymentSuccessOrder.order_code}</span> trị giá <span className="font-bold text-white">{formatVND(paymentSuccessOrder.total_amount)}</span> đã hoàn tất.
              </p>

              <div className="bg-white/15 backdrop-blur-lg border border-white/30 rounded-2xl p-4 mb-6">
                <div className="flex items-center justify-center gap-3 text-lg font-black text-amber-200 mb-1">
                  <DoorOpen className="w-6 h-6 animate-pulse" /> CỔNG TỪ RA ĐANG MỞ
                </div>
                <p className="text-xs text-emerald-100">
                  Cửa sổ sẽ tự đóng sau <strong className="text-white text-sm">{countdown}s</strong>.
                </p>
              </div>

              <button
                onClick={() => {
                  setShowCheckoutModal(false);
                  setPaymentSuccessOrder(null);
                }}
                className="px-6 py-2.5 bg-white text-emerald-800 rounded-xl font-bold text-xs hover:bg-emerald-50 transition"
              >
                Đóng Cửa Sổ Ngay
              </button>
            </div>
          ) : (
            /* ACTIVE CHECKOUT & VIETQR MODAL */
            <div className="bg-[#14171F] rounded-[28px] max-w-3xl w-full border border-white/10 shadow-2xl text-white overflow-hidden flex flex-col max-h-[90vh]">
              {/* Modal Top Header */}
              <div className="p-5 border-b border-white/[0.08] flex items-center justify-between bg-[#0E1015]">
                <div className="flex items-center gap-2.5">
                  <div className="w-3 h-3 rounded-full bg-emerald-500 animate-ping" />
                  <div>
                    <h3 className="font-black text-lg text-white">
                      CỬA SỔ THANH TOÁN: {currentUser?.name}
                    </h3>
                    <p className="text-xs text-slate-400 font-mono">
                      Mã hóa đơn: <strong className="text-amber-300 font-bold">#{activeCart?.order_code}</strong> • SĐT: {currentUser?.phone_number}
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setShowCheckoutModal(false)}
                  className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Content: Left VietQR, Right Bill */}
              <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                {/* Left Column: Dynamic VietQR */}
                <div className="md:col-span-6 flex flex-col items-center justify-center text-center">
                  <p className="text-xs text-blue-300 font-bold mb-2 flex items-center gap-1">
                    <QrCode className="w-4 h-4 text-blue-400" /> QUÉT VIETQR BẰNG APP NGÂN HÀNG
                  </p>

                  <div className="bg-white p-1.5 rounded-2xl shadow-xl border-2 border-blue-500/40">
                    {paymentQrSrc ? (
                      <img 
                        src={paymentQrSrc}
                        onError={(e) => {
                          if (offlineQrFallback && e.currentTarget.src !== offlineQrFallback) {
                            e.currentTarget.src = offlineQrFallback;
                          }
                        }}
                        alt="VietQR" 
                        className="w-60 h-60 sm:w-64 sm:h-64 object-contain rounded-xl"
                      />
                    ) : (
                      <div className="w-60 h-60 sm:w-64 sm:h-64 bg-slate-100 flex items-center justify-center text-slate-400 text-xs rounded-xl">
                        Đang tạo mã QR...
                      </div>
                    )}
                  </div>

                  {/* Transfer Details */}
                  <div className="w-full mt-3 bg-slate-950/80 rounded-xl p-2.5 border border-slate-800 text-[11px] text-left space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Ngân hàng:</span>
                      <span className="font-bold text-white">{settings?.bank_id || 'MB'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Số tài khoản:</span>
                      <span className="font-mono font-bold text-white">{settings?.bank_account || '090123456789'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Nội dung CK:</span>
                      <span className="font-mono font-bold text-amber-300 bg-amber-950/60 px-1.5 rounded">{activeCart?.order_code}</span>
                    </div>
                  </div>
                </div>

                {/* Right Column: Bill details */}
                <div className="md:col-span-6 bg-slate-950/50 p-4 rounded-2xl border border-slate-800 flex flex-col justify-between h-full">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
                      <ShoppingBag className="w-4 h-4 text-blue-400" />
                      Chi tiết giỏ của {currentUser?.name}
                    </h4>

                    <div className="divide-y divide-slate-800 max-h-60 overflow-y-auto pr-1">
                      {activeCart?.items?.map((item, idx) => (
                        <div key={idx} className="py-2.5 flex justify-between items-center text-xs">
                          <div>
                            <p className="font-bold text-slate-200">{item.name}</p>
                            <span className="text-[11px] text-slate-400 font-mono">
                              {formatVND(item.price)} x {item.quantity}
                            </span>
                          </div>
                          <span className="font-mono font-bold text-blue-400">{formatVND(item.subtotal)}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800 mt-4 flex justify-between items-center">
                    <span className="text-xs uppercase text-slate-400 font-semibold">Cần Chuyển:</span>
                    <span className="text-2xl font-black text-amber-400 font-mono">{formatVND(activeCart?.total_amount || 0)}</span>
                  </div>
                </div>
              </div>

              {/* Modal Footer with Simulation Button */}
              <div className="p-4 bg-slate-950/80 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Chỉ thanh toán cho đơn của {currentUser?.name}</span>
                </div>

                {settings?.demo_mode_enabled && (
                  <button
                    onClick={handleCustomerSimulatePayment}
                    disabled={checkoutLoading}
                    className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.99]"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Mô phỏng đã thanh toán
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <ChangePasswordDialog
        isOpen={showChangePassword}
        onClose={() => setShowChangePassword(false)}
        onSuccess={(msg) => {
          setPasswordNotice(msg || 'Đổi mật khẩu thành công!');
          setTimeout(() => setPasswordNotice(''), 4000);
        }}
        variant="modal"
      />
    </div>
  );
}
