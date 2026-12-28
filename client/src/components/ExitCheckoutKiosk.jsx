import React, { useState, useEffect, useMemo } from 'react';
import {
  apiFetch,
  formatVND,
  socket,
  resolveImageUrl,
  getStaticVietQrUrl,
  PRODUCT_PLACEHOLDER_IMAGE
} from '../services/api';
import {
  CheckCircle2,
  QrCode,
  ShieldCheck,
  Sparkles,
  ShoppingBag,
  DoorOpen,
  CreditCard,
  RefreshCw,
  Users,
  Maximize2,
  Minimize2,
  LayoutGrid
} from 'lucide-react';

function buildDynamicQrFallback(settings, cart) {
  const bankId = String(settings?.bank_id || 'MB').trim().toUpperCase();
  const bankAccount = String(settings?.bank_account || '').trim();
  const accountName = String(settings?.account_name || 'TAP TAKE GO STORE').trim();
  const amount = Math.max(0, Math.round(Number(cart?.total_amount) || 0));
  if (!bankAccount || amount <= 0) return null;
  const params = new URLSearchParams();
  params.set('amount', String(amount));
  if (cart?.order_code) params.set('addInfo', String(cart.order_code));
  if (accountName) params.set('accountName', accountName);
  return `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(bankAccount)}-qr_only.png?${params.toString()}`;
}

function getCartQrSources(cart, settings) {
  const primary = cart?.vietQR?.vietQrUrl || buildDynamicQrFallback(settings, cart) || cart?.vietQR?.base64QR || null;
  const fallback = cart?.vietQR?.base64QR || buildDynamicQrFallback(settings, cart) || null;
  return { primary, fallback };
}

function hasBillItems(cart) {
  return Boolean(
    cart &&
      cart.status !== 'Completed' &&
      cart.status !== 'Cancelled' &&
      Array.isArray(cart.items) &&
      cart.items.length > 0 &&
      Number(cart.total_amount) > 0
  );
}

export default function ExitCheckoutKiosk() {
  const [allActiveCarts, setAllActiveCarts] = useState([]);
  const [focusedCartId, setFocusedCartId] = useState(null);
  const [paymentSuccessOrder, setPaymentSuccessOrder] = useState(null);
  const [countdown, setCountdown] = useState(5);
  const [settings, setSettings] = useState(null);
  const [staticQrInfo, setStaticQrInfo] = useState(null);
  const [loading, setLoading] = useState(false);

  // Only show carts that actually have items/bill > 0 (ignore empty 0-item carts!)
  const billCarts = useMemo(() => {
    const valid = allActiveCarts.filter(hasBillItems);
    return valid.sort((a, b) => {
      // Checkout_Pending first, then newest updated
      const aPending = a.status === 'Checkout_Pending' ? 1 : 0;
      const bPending = b.status === 'Checkout_Pending' ? 1 : 0;
      if (aPending !== bPending) return bPending - aPending;
      return new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0);
    });
  }, [allActiveCarts]);

  // Clear focusedCartId if that bill is no longer present or only 0-1 bill remains
  useEffect(() => {
    if (billCarts.length <= 1) {
      if (focusedCartId !== null) setFocusedCartId(null);
      return;
    }
    if (focusedCartId && !billCarts.some((c) => c._id === focusedCartId)) {
      setFocusedCartId(null);
    }
  }, [billCarts, focusedCartId]);

  // Play simple chime sound via Web Audio API
  const playSuccessChime = () => {
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
      osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.15); // A5
      osc.frequency.setValueAtTime(1174.66, audioCtx.currentTime + 0.3); // D6

      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.8);

      osc.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start();
      osc.stop(audioCtx.currentTime + 0.8);
    } catch {
      // Audio not permitted without interaction
    }
  };

  const upsertCart = (incomingCart) => {
    if (!incomingCart) return;
    const isClosed = incomingCart.status === 'Completed' || incomingCart.status === 'Cancelled';
    setAllActiveCarts((prev) => {
      if (isClosed) {
        return prev.filter((c) => c._id !== incomingCart._id && c.user_id !== incomingCart.user_id);
      }
      const idx = prev.findIndex((c) => c._id === incomingCart._id || c.user_id === incomingCart.user_id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = incomingCart;
        return next;
      }
      return [...prev, incomingCart];
    });
  };

  const fetchInitialData = async () => {
    setLoading(true);
    try {
      const [setRes, qrRes, cartsRes] = await Promise.all([
        apiFetch('/settings'),
        apiFetch('/settings/static-qr').catch(() => null),
        apiFetch('/cart/active-carts')
      ]);
      if (setRes?.data) setSettings(setRes.data);
      if (qrRes?.data) setStaticQrInfo(qrRes.data);
      setAllActiveCarts(Array.isArray(cartsRes?.data) ? cartsRes.data : []);
    } catch (err) {
      console.warn('Initial kiosk fetch notice:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInitialData();
    let countdownTimer = null;

    const onCustomerAtGate = (data) => {
      if (data?.cart) {
        setPaymentSuccessOrder(null);
        upsertCart(data.cart);
        if (hasBillItems(data.cart)) {
          setFocusedCartId(data.cart._id);
        }
      }
    };

    const onCartUpdated = (updatedCart) => {
      if (!updatedCart) {
        fetchInitialData();
        return;
      }
      upsertCart(updatedCart);
    };

    const onPaymentSuccess = (data) => {
      setPaymentSuccessOrder(data.order);
      playSuccessChime();

      const paidUserId = data.user_id || data.order?.user_id;
      const paidCartId = data.cart_id;

      setAllActiveCarts((prev) =>
        prev.filter((c) => c._id !== paidCartId && c.user_id !== paidUserId)
      );
      setFocusedCartId((prevId) => (prevId === paidCartId ? null : prevId));

      if (countdownTimer) clearInterval(countdownTimer);
      let count = 5;
      setCountdown(count);
      countdownTimer = setInterval(() => {
        count -= 1;
        setCountdown(count);
        if (count <= 0) {
          clearInterval(countdownTimer);
          countdownTimer = null;
          setPaymentSuccessOrder(null);
        }
      }, 1000);
    };

    const onGateScan = (data) => {
      if (data?.type === 'EXIT_CHECKOUT' && data?.cart) {
        setPaymentSuccessOrder(null);
        upsertCart(data.cart);
        if (hasBillItems(data.cart)) {
          setFocusedCartId(data.cart._id);
        }
      }
    };

    const onOrdersCleared = () => {
      fetchInitialData();
    };

    const onConnect = () => {
      fetchInitialData();
    };

    socket.on('connect', onConnect);
    socket.on('customer_at_gate', onCustomerAtGate);
    socket.on('cart_updated', onCartUpdated);
    socket.on('payment_success', onPaymentSuccess);
    socket.on('gate_scan_event', onGateScan);
    socket.on('orders_cleared', onOrdersCleared);

    return () => {
      if (countdownTimer) clearInterval(countdownTimer);
      socket.off('connect', onConnect);
      socket.off('customer_at_gate', onCustomerAtGate);
      socket.off('cart_updated', onCartUpdated);
      socket.off('payment_success', onPaymentSuccess);
      socket.off('gate_scan_event', onGateScan);
      socket.off('orders_cleared', onOrdersCleared);
    };
  }, []);

  const handleSimulatePayment = async (cart) => {
    if (!cart) return;
    setLoading(true);
    try {
      await apiFetch('/simulator/simulate-payment', {
        method: 'POST',
        body: JSON.stringify({
          user_id: cart.user_id,
          order_code: cart.order_code
        })
      });
    } catch (err) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  // 1. PAYMENT SUCCESS CELEBRATION SCREEN
  if (paymentSuccessOrder) {
    return (
      <div className="min-h-[85vh] bg-gradient-to-br from-emerald-600 via-teal-600 to-green-700 rounded-3xl p-8 text-white flex flex-col items-center justify-center text-center shadow-2xl relative overflow-hidden animate-fade-in">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.2)_0%,transparent_70%)] pointer-events-none" />

        <div className="w-28 h-28 bg-white text-emerald-600 rounded-full flex items-center justify-center mb-6 shadow-2xl animate-bounce">
          <CheckCircle2 className="w-16 h-16" />
        </div>

        <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/20 backdrop-blur-md text-emerald-100 text-sm font-bold uppercase tracking-wider mb-3">
          <Sparkles className="w-4 h-4 text-amber-300" />
          Giao Dịch Đã Xác Thực Thành Công
        </span>

        <h1 className="text-4xl sm:text-5xl font-black mb-3 tracking-tight">
          CẢM ƠN {paymentSuccessOrder.customer_name?.toUpperCase() || 'QUÝ KHÁCH'}!
        </h1>
        <p className="text-lg text-emerald-100 max-w-lg mb-8">
          Hóa đơn{' '}
          <span className="font-mono font-bold text-white bg-white/20 px-2 py-0.5 rounded">
            #{paymentSuccessOrder.order_code}
          </span>{' '}
          đã được thanh toán <span className="font-bold text-white">{formatVND(paymentSuccessOrder.total_amount)}</span>.
        </p>

        <div className="bg-white/15 backdrop-blur-lg border-2 border-white/40 rounded-3xl p-6 max-w-md w-full shadow-xl mb-6">
          <div className="flex items-center justify-center gap-4 text-2xl font-black text-amber-200 mb-2">
            <DoorOpen className="w-10 h-10 animate-pulse" />
            CỔNG RA ĐANG MỞ
          </div>
          <p className="text-sm text-emerald-100">
            Xin vui lòng bước qua cổng từ. Màn hình tự động trở lại sau{' '}
            <strong className="text-white text-base">{countdown}s</strong>.
          </p>
        </div>

        <div className="w-48 h-2 bg-white/30 rounded-full overflow-hidden">
          <div
            className="h-full bg-white transition-all duration-1000 ease-linear rounded-full"
            style={{ width: `${(countdown / 5) * 100}%` }}
          />
        </div>
      </div>
    );
  }

  // 2. STANDBY SCREEN (0 BILLS -> NORMAL STATIC STORE QR)
  if (billCarts.length === 0) {
    const standbyQrSrc = staticQrInfo?.vietQrUrl || getStaticVietQrUrl(settings) || staticQrInfo?.base64QR;
    const standbyQrFallback = staticQrInfo?.base64QR || null;

    return (
      <div className="min-h-[82vh] bg-[#14171F] rounded-[28px] p-6 sm:p-10 text-white flex flex-col items-center justify-center text-center border border-white/[0.08] shadow-2xl">
        <div className="bg-white p-1.5 rounded-2xl shadow-2xl border border-white/15 mb-6">
          <img
            src={standbyQrSrc}
            onError={(e) => {
              if (standbyQrFallback && e.currentTarget.src !== standbyQrFallback) {
                e.currentTarget.src = standbyQrFallback;
              }
            }}
            alt="Mã QR ngân hàng cửa hàng"
            className="w-72 h-72 sm:w-80 sm:h-80 md:w-96 md:h-96 object-contain rounded-xl"
          />
        </div>

        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-2">Sẵn sàng thanh toán</h2>
        <p className="text-zinc-400 max-w-md text-sm mb-5 leading-relaxed">
          Hiện chưa có đơn hàng — hiển thị mã QR chuyển khoản bình thường. Khi khách bắt đầu lấy hàng, mã QR sẽ tự động cập nhật đúng số tiền theo hóa đơn.
        </p>

        <div className="bg-[#0B0D12] border border-white/[0.08] rounded-2xl px-5 py-3.5 text-xs space-y-1.5 mb-6 w-full max-w-xs text-left">
          <div className="flex justify-between">
            <span className="text-zinc-400">Ngân hàng</span>
            <span className="font-semibold text-white">{settings?.bank_id || 'MB'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-400">Số tài khoản</span>
            <span className="font-mono font-semibold text-white">{settings?.bank_account || '090123456789'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-400">Chủ tài khoản</span>
            <span className="font-semibold text-white">{settings?.account_name || 'TAP TAKE GO STORE'}</span>
          </div>
        </div>

        <button
          onClick={fetchInitialData}
          disabled={loading}
          className="px-5 py-2.5 bg-[#0A84FF] hover:bg-[#0071E3] text-white rounded-xl font-semibold text-xs flex items-center gap-2 transition active:scale-[0.99]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>
    );
  }

  // 3. MULTI-BILL SQUARE GRID VIEW (WHEN >= 2 BILLS AND NONE IS ZOOMED)
  const zoomedCart =
    billCarts.length === 1
      ? billCarts[0]
      : focusedCartId
        ? billCarts.find((c) => c._id === focusedCartId) || null
        : null;

  if (!zoomedCart) {
    const gridColsClass =
      billCarts.length <= 2
        ? 'grid-cols-1 md:grid-cols-2'
        : billCarts.length <= 4
          ? 'grid-cols-1 sm:grid-cols-2'
          : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

    return (
      <div className="min-h-[85vh] bg-[#14171F] rounded-[28px] p-5 sm:p-7 text-white border border-white/[0.08] shadow-2xl flex flex-col justify-between gap-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between pb-4 border-b border-white/[0.08] gap-3">
          <div>
            <div className="flex items-center gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-[#30D158] animate-ping" />
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Tap Take Go Checkout
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-[#0A84FF]/20 border border-[#0A84FF]/40 text-[#60A5FA] text-xs font-bold flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> {billCarts.length} hóa đơn
              </span>
            </div>
            <p className="text-zinc-400 text-xs sm:text-sm mt-1">
              Bấm vào từng ô hóa đơn bên dưới để phóng to mã QR thanh toán.
            </p>
          </div>

          <button
            onClick={fetchInitialData}
            disabled={loading}
            className="px-3.5 py-2 bg-white/[0.07] hover:bg-white/[0.12] rounded-xl text-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>

        {/* Multi-Bill Square Tiles */}
        <div className={`grid ${gridColsClass} gap-5 flex-1 items-stretch`}>
          {billCarts.map((cart) => {
            const { primary, fallback } = getCartQrSources(cart, settings);
            const totalUnits = cart.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
            const isAtGate = cart.status === 'Checkout_Pending';

            return (
              <button
                key={cart._id}
                type="button"
                onClick={() => setFocusedCartId(cart._id)}
                className={`group text-left bg-[#0E1015] hover:bg-[#121621] rounded-3xl p-5 border-2 transition-all duration-200 shadow-xl hover:shadow-2xl hover:scale-[1.01] active:scale-[0.99] flex flex-col justify-between aspect-square max-h-[520px] w-full ${
                  isAtGate
                    ? 'border-emerald-400/80 ring-2 ring-emerald-500/20'
                    : 'border-white/[0.10] hover:border-[#0A84FF]'
                }`}
              >
                {/* Tile Header */}
                <div className="flex items-start justify-between gap-2 w-full">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-bold text-base sm:text-lg text-white truncate">
                        {cart.customer_name || 'Khách hàng'}
                      </h2>
                      {isAtGate && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-bold">
                          Tại cổng ra
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-xs text-[#60A5FA] mt-0.5">
                      #{cart.order_code} · {totalUnits} món
                    </p>
                  </div>
                  <span className="p-2 rounded-xl bg-white/[0.06] group-hover:bg-[#0A84FF] text-zinc-300 group-hover:text-white transition shrink-0">
                    <Maximize2 className="w-4 h-4" />
                  </span>
                </div>

                {/* Centered VietQR Preview */}
                <div className="my-3 flex-1 flex items-center justify-center min-h-0">
                  <div className="bg-white p-1.5 rounded-2xl shadow-lg border border-white/20 max-h-full aspect-square flex items-center justify-center">
                    {primary ? (
                      <img
                        src={primary}
                        onError={(e) => {
                          if (fallback && e.currentTarget.src !== fallback) {
                            e.currentTarget.src = fallback;
                          }
                        }}
                        alt={`VietQR ${cart.customer_name}`}
                        className="w-40 h-40 sm:w-48 sm:h-48 lg:w-52 lg:h-52 object-contain rounded-xl"
                      />
                    ) : (
                      <div className="w-40 h-40 flex items-center justify-center text-slate-400 text-xs">
                        Đang tạo QR...
                      </div>
                    )}
                  </div>
                </div>

                {/* Tile Footer: Compact Item List + Total */}
                <div className="w-full pt-3 border-t border-white/[0.08] space-y-2">
                  <div className="text-xs text-zinc-300 truncate">
                    {cart.items
                      .slice(0, 3)
                      .map((it) => `${it.name} x${it.quantity}`)
                      .join(' · ')}
                    {cart.items.length > 3 ? ` (+${cart.items.length - 3})` : ''}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xl sm:text-2xl font-black text-amber-400 tabular-nums">
                      {formatVND(cart.total_amount)}
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-[#0A84FF]/15 group-hover:bg-[#0A84FF] text-[#60A5FA] group-hover:text-white text-[11px] font-bold transition">
                      Phóng to QR
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between text-xs text-zinc-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Đang lắng nghe thanh toán VietQR tự động cho tất cả {billCarts.length} hóa đơn
          </div>
          <span className="hidden sm:inline font-mono text-zinc-500">VietQR 24/7</span>
        </div>
      </div>
    );
  }

  // 4. SINGLE BILL OR ZOOMED BILL SCREEN (LEFT: BIG VIETQR, RIGHT: ITEMIZED BILL)
  const isMultiZoomed = billCarts.length > 1;
  const { primary: zoomedQrSrc, fallback: zoomedQrFallback } = getCartQrSources(zoomedCart, settings);

  return (
    <div className="min-h-[85vh] bg-[#14171F] rounded-[28px] p-6 sm:p-8 text-white border border-white/[0.08] shadow-2xl flex flex-col justify-between">
      {/* Kiosk Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between pb-4 border-b border-white/[0.08] gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="w-2.5 h-2.5 rounded-full bg-[#30D158] animate-ping" />
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Tap Take Go Checkout</h1>
          </div>
          <p className="text-zinc-400 text-sm mt-1">
            Khách hàng: <strong className="text-white">{zoomedCart.customer_name}</strong> · Mã hóa đơn:{' '}
            <strong className="font-mono text-[#0A84FF]">#{zoomedCart.order_code}</strong>
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isMultiZoomed && (
            <button
              type="button"
              onClick={() => setFocusedCartId(null)}
              className="px-3.5 py-2 rounded-xl bg-[#0A84FF] hover:bg-[#0071E3] text-white text-xs font-bold flex items-center gap-1.5 transition shadow-md active:scale-[0.99]"
            >
              <LayoutGrid className="w-4 h-4" />
              Quay lại {billCarts.length} ô hóa đơn
            </button>
          )}
          <span className="px-3.5 py-1.5 rounded-full bg-white/[0.07] border border-white/10 text-zinc-200 text-xs font-medium flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#0A84FF]" /> VietQR Tự Động
          </span>
          <button
            onClick={fetchInitialData}
            className="p-2 bg-white/[0.07] hover:bg-white/[0.12] rounded-xl text-zinc-300 transition"
            title="Làm mới"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Grid: Left Big VietQR (click again to return to multi-bill tiles!), Right Itemized Receipt */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 my-6 flex-1 items-center">
        {/* Left Column: Dynamic VietQR Display */}
        <div
          role={isMultiZoomed ? 'button' : undefined}
          tabIndex={isMultiZoomed ? 0 : undefined}
          onClick={isMultiZoomed ? () => setFocusedCartId(null) : undefined}
          onKeyDown={
            isMultiZoomed
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFocusedCartId(null);
                  }
                }
              : undefined
          }
          title={isMultiZoomed ? 'Bấm lại để quay về các ô hóa đơn nhỏ' : undefined}
          className={`lg:col-span-5 bg-[#0E1015] rounded-3xl p-6 border shadow-2xl flex flex-col items-center justify-center text-center relative transition ${
            isMultiZoomed
              ? 'border-[#0A84FF]/60 hover:border-[#0A84FF] cursor-pointer group'
              : 'border-white/[0.08]'
          }`}
        >
          <div className="absolute top-4 right-4 flex items-center gap-2">
            {isMultiZoomed && (
              <span className="px-2.5 py-1 rounded-xl bg-white/[0.08] group-hover:bg-[#0A84FF] text-zinc-200 group-hover:text-white text-[11px] font-bold inline-flex items-center gap-1 transition">
                <Minimize2 className="w-3.5 h-3.5" /> Thu nhỏ
              </span>
            )}
            <span className="flex h-2.5 w-2.5 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#30D158] opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#30D158]"></span>
            </span>
          </div>

          <h3 className="text-sm font-semibold text-zinc-200 mb-3 flex items-center gap-1.5">
            <QrCode className="w-4 h-4 text-[#0A84FF]" />
            Quét VietQR để thanh toán
          </h3>

          {/* Big QR Container */}
          <div className="bg-white p-1.5 rounded-2xl shadow-2xl border border-white/20">
            {zoomedQrSrc ? (
              <img
                src={zoomedQrSrc}
                onError={(e) => {
                  if (zoomedQrFallback && e.currentTarget.src !== zoomedQrFallback) {
                    e.currentTarget.src = zoomedQrFallback;
                  }
                }}
                alt="VietQR Code"
                className="w-72 h-72 sm:w-80 sm:h-80 lg:w-[340px] lg:h-[340px] object-contain rounded-xl"
              />
            ) : (
              <div className="w-72 h-72 sm:w-80 sm:h-80 bg-slate-100 flex items-center justify-center text-slate-400 text-sm rounded-2xl">
                Đang tạo mã QR...
              </div>
            )}
          </div>

          {isMultiZoomed && (
            <p className="mt-2.5 text-[11px] text-[#60A5FA] font-semibold">
              Bấm lại vào khung QR này để quay về màn hình {billCarts.length} ô hóa đơn
            </p>
          )}

          {/* Bank Transfer Details */}
          <div className="mt-4 w-full bg-slate-950/80 rounded-2xl p-3 border border-slate-800 text-xs text-left space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-400">Ngân hàng:</span>
              <span className="font-bold text-white">{settings?.bank_id || 'MB'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Số tài khoản:</span>
              <span className="font-mono font-bold text-white">{settings?.bank_account || '090123456789'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Chủ tài khoản:</span>
              <span className="font-semibold text-white">{settings?.account_name || 'TAP TAKE GO STORE'}</span>
            </div>
            <div className="flex justify-between border-t border-slate-800/80 pt-1">
              <span className="text-slate-400">Nội dung CK:</span>
              <span className="font-mono font-bold text-amber-300 bg-amber-950/50 px-1.5 rounded">
                {zoomedCart.order_code}
              </span>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2 text-xs text-emerald-400 font-semibold bg-emerald-950/40 border border-emerald-900/60 px-3.5 py-1.5 rounded-full">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
            Đang lắng nghe Webhook ngân hàng SePay...
          </div>
        </div>

        {/* Right Column: Itemized Cart Details (Bill) */}
        <div className="lg:col-span-7 bg-[#0E1015] rounded-3xl p-6 border border-white/[0.08] flex flex-col justify-between h-full">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-lg text-slate-200 flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-blue-400" />
                Hàng của {zoomedCart.customer_name} ({zoomedCart.items.length} loại)
              </h3>
              <span className="text-xs font-mono text-slate-400 bg-slate-800 px-2.5 py-1 rounded-lg">
                Định lượng Loadcell HX711
              </span>
            </div>

            <div className="divide-y divide-slate-800/80 max-h-96 overflow-y-auto pr-2">
              {zoomedCart.items.map((item, idx) => (
                <div key={idx} className="py-3.5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <img
                      src={resolveImageUrl(item.image)}
                      onError={(e) => {
                        e.currentTarget.src = PRODUCT_PLACEHOLDER_IMAGE;
                      }}
                      alt={item.name}
                      className="w-12 h-12 object-cover rounded-xl bg-slate-800 border border-slate-700 flex-shrink-0"
                    />
                    <div>
                      <h4 className="font-bold text-slate-100 text-sm">{item.name}</h4>
                      <p className="text-xs text-slate-400 font-mono">
                        {formatVND(item.price)} x {item.quantity}{' '}
                        {item.weight_per_unit ? `(${item.weight_per_unit}g)` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="font-extrabold text-white text-base">{formatVND(item.subtotal)}</p>
                    <span className="text-xs text-blue-400 font-semibold bg-blue-950/60 px-2 py-0.5 rounded border border-blue-900">
                      SL: {item.quantity}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Subtotal Banner */}
          <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between bg-slate-950/50 p-4 rounded-2xl">
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-400 font-semibold">Tổng Tiền Cần Chuyển</p>
              <p className="text-3xl font-black text-amber-400 tabular-nums">{formatVND(zoomedCart.total_amount)}</p>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-400 block mb-1">Phương thức thanh toán:</span>
              <span className="text-xs font-bold text-emerald-400 bg-emerald-950/80 border border-emerald-800 px-3 py-1 rounded-full">
                VietQR Chuyển Khoản 24/7
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Kiosk Footer */}
      <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          Cổng tự động mở ngay khi xác nhận thanh toán
        </div>

        {settings?.demo_mode_enabled && (
          <button
            onClick={() => handleSimulatePayment(zoomedCart)}
            disabled={loading}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition active:scale-[0.99]"
          >
            <CheckCircle2 className="w-4 h-4" />
            Mô phỏng thanh toán #{zoomedCart.order_code}
          </button>
        )}
      </div>
    </div>
  );
}
