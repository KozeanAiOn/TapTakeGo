import React, { useState, useEffect, useRef } from 'react';
import {
  apiFetch,
  setAuthToken,
  getServerUrl,
  setServerUrl,
  normalizeServerUrl,
  DEFAULT_REMOTE_SERVER,
  socket
} from '../../services/api';
import BrandLogo from '../BrandLogo';
import {
  Phone,
  Lock,
  Eye,
  EyeOff,
  User,
  Radio,
  CreditCard,
  Settings,
  CheckCircle2,
  AlertCircle,
  Wifi,
  WifiOff,
  Sparkles,
  X
} from 'lucide-react';

function normalizeUid(raw) {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^0-9A-F]/g, '');
  if (cleaned.length >= 8 && cleaned.length % 2 === 0) {
    return cleaned.match(/.{1,2}/g).join(' ');
  }
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

export default function MobileAuthScreen({
  isApkApp,
  isConnected,
  initialError = '',
  onAuthenticated
}) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(initialError);
  const [successMsg, setSuccessMsg] = useState('');

  // Register flow (mobile-friendly: tap card at store gate OR enter UID / skip)
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPass, setRegPass] = useState('');
  const [showRegPass, setShowRegPass] = useState(false);
  const [regUid, setRegUid] = useState('');
  const [listeningGate, setListeningGate] = useState(false);
  const [uidCheckStatus, setUidCheckStatus] = useState(''); // '' | 'ok' | 'taken'

  // Server Config Native <dialog> (for APK)
  const serverDialogRef = useRef(null);
  const [serverDialogOpen, setServerDialogOpen] = useState(false);
  const [serverInput, setServerInput] = useState(() => getServerUrl() || DEFAULT_REMOTE_SERVER);
  const [serverStatus, setServerStatus] = useState('');
  const [serverTesting, setServerTesting] = useState(false);

  useEffect(() => {
    if (initialError) setErrorMsg(initialError);
  }, [initialError]);

  // Listen to gate RFID taps while in Register mode so phone captures card immediately
  useEffect(() => {
    if (mode !== 'register' || !listeningGate) return undefined;
    const onGateScan = async (payload) => {
      const uid = payload?.event?.uid || payload?.uid;
      if (!uid) return;
      const clean = normalizeUid(uid);
      setRegUid(clean);
      setErrorMsg('');
      try {
        const res = await apiFetch('/gate/check-uid', {
          method: 'POST',
          body: JSON.stringify({ uid: clean })
        });
        if (res.available) {
          setUidCheckStatus('ok');
          setListeningGate(false);
          setSuccessMsg(`Đã nhận thẻ RFID ${clean}!`);
        } else {
          setUidCheckStatus('taken');
          setErrorMsg(res.message || `Thẻ ${clean} đã thuộc tài khoản khác.`);
        }
      } catch (err) {
        setErrorMsg(err.message);
      }
    };
    socket.on('gate_scan_event', onGateScan);
    return () => socket.off('gate_scan_event', onGateScan);
  }, [mode, listeningGate]);

  // Native <dialog> open/close sync + light-dismiss fallback for Server Settings
  useEffect(() => {
    const dlg = serverDialogRef.current;
    if (!dlg) return;
    if (serverDialogOpen) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [serverDialogOpen]);

  useEffect(() => {
    const dlg = serverDialogRef.current;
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
      if (pressedOutside && isOutside(e)) setServerDialogOpen(false);
      pressedOutside = false;
    };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: loginId.trim(), password: loginPass })
      });
      if (isApkApp && res.user?.role === 'admin') {
        setErrorMsg('Ứng dụng này dành riêng cho Khách hàng. Quản lý vui lòng dùng trình duyệt web.');
        return;
      }
      if (res.token) setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setErrorMsg(err.message || 'Không thể đăng nhập. Kiểm tra lại kết nối và mật khẩu.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const cleanUid = regUid.trim() ? normalizeUid(regUid) : '';
      const res = await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: regName.trim(),
          phone_number: regPhone.trim(),
          password: regPass,
          rfid_card_id: cleanUid || undefined
        })
      });
      if (res.token) setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setErrorMsg(err.message || 'Đăng ký không thành công.');
    } finally {
      setLoading(false);
    }
  };

  const handleTestAndSaveServer = async (e) => {
    e.preventDefault();
    const clean = normalizeServerUrl(serverInput);
    if (!clean) {
      setServerStatus('Vui lòng nhập URL hợp lệ (VD: https://taptakego.tail9f43b5.ts.net)');
      return;
    }
    setServerTesting(true);
    setServerStatus('Đang kiểm tra kết nối tới cửa hàng...');
    try {
      const resp = await fetch(`${clean}/api/health`);
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.status) throw new Error(`HTTP ${resp.status}`);
      setServerUrl(clean);
      setServerStatus('Kết nối thành công! Đang tải lại...');
      setTimeout(() => window.location.reload(), 350);
    } catch (err) {
      setServerStatus(`Không kết nối được (${err.message}). Kiểm tra mạng hoặc địa chỉ server.`);
    } finally {
      setServerTesting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#F5F5F7] text-[#1D1D1F] flex flex-col safe-top safe-bottom">
      {/* Compact Native Top Status Strip */}
      <header className="px-5 pt-2 pb-1 flex items-center justify-between">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-black/[0.06] text-[11px] font-semibold text-[#6E6E73] shadow-sm">
          {isConnected ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-emerald-500" />
              <span>Đã kết nối cửa hàng</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-rose-500" />
              <span>Đang nối lại...</span>
            </>
          )}
        </div>

        {isApkApp && (
          <button
            type="button"
            onClick={() => {
              setServerInput(getServerUrl() || DEFAULT_REMOTE_SERVER);
              setServerStatus('');
              setServerDialogOpen(true);
            }}
            aria-label="Cấu hình địa chỉ máy chủ"
            className="min-h-11 px-3 rounded-full bg-white border border-black/[0.06] text-xs font-semibold text-[#1D1D1F] inline-flex items-center gap-1.5 active:scale-95 transition"
          >
            <Settings className="w-4 h-4 text-[#0071E3]" />
            <span>Server</span>
          </button>
        )}
      </header>

      {/* Main Content — kept near top so mobile keyboard never obscures submit button */}
      <main className="flex-1 px-5 pt-4 pb-8 max-w-md w-full mx-auto flex flex-col">
        {/* Compact Brand Hero */}
        <div className="flex items-center gap-3.5 mb-6">
          <BrandLogo className="w-14 h-14 shrink-0 drop-shadow-sm" />
          <div className="min-w-0">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#1D1D1F] leading-tight">
              Tap Take Go
            </h1>
            <p className="text-[13px] text-[#6E6E73] mt-0.5">
              Mua sắm không chờ thanh toán
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div
          role="tablist"
          aria-label="Chọn đăng nhập hoặc đăng ký"
          className="grid grid-cols-2 bg-[#E8E8ED] p-1 rounded-2xl mb-5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login');
              setErrorMsg('');
              setSuccessMsg('');
              setListeningGate(false);
            }}
            className={`min-h-11 rounded-xl text-sm font-bold transition-all ${
              mode === 'login' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73]'
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => {
              setMode('register');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`min-h-11 rounded-xl text-sm font-bold transition-all ${
              mode === 'register' ? 'bg-white text-[#1D1D1F] shadow-sm' : 'text-[#6E6E73]'
            }`}
          >
            Tạo tài khoản
          </button>
        </div>

        {/* Alerts */}
        {errorMsg && (
          <div
            role="alert"
            className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2.5 animate-fade-in"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="mb-4 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-start gap-2.5 animate-fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Form Card */}
        <div className="bg-white rounded-[26px] p-5 border border-black/[0.06] shadow-[0_8px_28px_-14px_rgba(15,23,42,0.12)]">
          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="m-login-phone" className="text-xs font-bold text-[#1D1D1F] block mb-1.5">
                  {isApkApp ? 'Số điện thoại' : 'Số điện thoại hoặc tài khoản'}
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="m-login-phone"
                    name="username"
                    type={isApkApp ? 'tel' : 'text'}
                    inputMode={isApkApp ? 'tel' : 'text'}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="next"
                    required
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    placeholder={isApkApp ? 'Nhập số điện thoại của bạn' : 'Nhập SĐT hoặc tài khoản'}
                    className="w-full min-h-12 pl-11 pr-4 text-[15px] rounded-2xl border border-slate-200 bg-[#F5F5F7]/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/25 focus:border-[#0071E3] transition"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="m-login-pass" className="text-xs font-bold text-[#1D1D1F] block mb-1.5">
                  Mật khẩu
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="m-login-pass"
                    name="password"
                    type={showLoginPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    required
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                    placeholder="Nhập mật khẩu"
                    className="w-full min-h-12 pl-11 pr-12 text-[15px] rounded-2xl border border-slate-200 bg-[#F5F5F7]/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/25 focus:border-[#0071E3] transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPass((v) => !v)}
                    aria-label={showLoginPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="w-11 h-11 flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-[#6E6E73] rounded-xl"
                  >
                    {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-12 bg-[#0071E3] hover:bg-[#005BB5] disabled:opacity-60 text-white rounded-2xl text-[15px] font-bold shadow-sm transition active:scale-[0.98]"
              >
                {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label htmlFor="m-reg-name" className="text-xs font-bold text-[#1D1D1F] block mb-1.5">
                  Họ và tên
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="m-reg-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    enterKeyHint="next"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="VD: Nguyễn Văn A"
                    className="w-full min-h-12 pl-11 pr-4 text-[15px] rounded-2xl border border-slate-200 bg-[#F5F5F7]/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/25 focus:border-[#0071E3] transition"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="m-reg-phone" className="text-xs font-bold text-[#1D1D1F] block mb-1.5">
                  Số điện thoại
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="m-reg-phone"
                    name="tel"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    enterKeyHint="next"
                    required
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="09xxxxxxxx"
                    className="w-full min-h-12 pl-11 pr-4 text-[15px] rounded-2xl border border-slate-200 bg-[#F5F5F7]/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/25 focus:border-[#0071E3] transition"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="m-reg-pass" className="text-xs font-bold text-[#1D1D1F] block mb-1.5">
                  Mật khẩu
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="m-reg-pass"
                    name="new-password"
                    type={showRegPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    enterKeyHint="next"
                    required
                    minLength={3}
                    value={regPass}
                    onChange={(e) => setRegPass(e.target.value)}
                    placeholder="Tạo mật khẩu đăng nhập"
                    className="w-full min-h-12 pl-11 pr-12 text-[15px] rounded-2xl border border-slate-200 bg-[#F5F5F7]/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071E3]/25 focus:border-[#0071E3] transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPass((v) => !v)}
                    aria-label={showRegPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="w-11 h-11 flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-[#6E6E73] rounded-xl"
                  >
                    {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Optional RFID Link: Tap at Gate or Type UID */}
              <div className="pt-1">
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="m-reg-uid" className="text-xs font-bold text-[#1D1D1F]">
                    Mã thẻ RFID (tùy chọn)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setListeningGate((v) => !v);
                      setErrorMsg('');
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 transition ${
                      listeningGate
                        ? 'bg-emerald-100 text-emerald-700 animate-pulse'
                        : 'bg-[#0071E3]/10 text-[#0071E3]'
                    }`}
                  >
                    <Radio className="w-3 h-3" />
                    {listeningGate ? 'Đang chờ chạm thẻ...' : 'Quét tại cổng'}
                  </button>
                </div>
                <div className="relative">
                  <CreditCard className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="m-reg-uid"
                    type="text"
                    autoCapitalize="characters"
                    spellCheck={false}
                    enterKeyHint="done"
                    value={regUid}
                    onChange={(e) => {
                      setRegUid(e.target.value);
                      setUidCheckStatus('');
                    }}
                    placeholder="VD: 4F BC 4B 41 (có thể để trống)"
                    className={`w-full min-h-12 pl-11 pr-4 text-sm font-mono uppercase placeholder:font-sans placeholder:normal-case rounded-2xl border bg-[#F5F5F7]/70 focus:bg-white focus:outline-none focus:ring-2 transition ${
                      uidCheckStatus === 'ok'
                        ? 'border-emerald-400 focus:ring-emerald-400/25'
                        : uidCheckStatus === 'taken'
                        ? 'border-rose-400 focus:ring-rose-400/25'
                        : 'border-slate-200 focus:ring-[#0071E3]/25 focus:border-[#0071E3]'
                    }`}
                  />
                </div>
                {listeningGate && (
                  <p className="text-[11px] text-emerald-700 font-medium mt-1.5">
                    Chạm thẻ RFID mới vào đầu đọc cổng cửa hàng, mã thẻ sẽ tự động điền vào đây.
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-12 bg-[#0071E3] hover:bg-[#005BB5] disabled:opacity-60 text-white rounded-2xl text-[15px] font-bold shadow-sm transition active:scale-[0.98]"
              >
                {loading ? 'Đang tạo tài khoản...' : 'Hoàn tất đăng ký'}
              </button>
            </form>
          )}
        </div>

        {/* Helpful App Feature Pills underneath (never pushes inputs offscreen) */}
        <div className="mt-6 grid grid-cols-3 gap-2.5 text-center">
          <div className="bg-white/80 rounded-2xl p-3 border border-black/[0.05]">
            <CreditCard className="w-4 h-4 text-[#0071E3] mx-auto mb-1" />
            <p className="text-[11px] font-bold text-[#1D1D1F]">Chạm thẻ</p>
            <p className="text-[10px] text-[#6E6E73]">Mở cổng tự động</p>
          </div>
          <div className="bg-white/80 rounded-2xl p-3 border border-black/[0.05]">
            <Sparkles className="w-4 h-4 text-emerald-600 mx-auto mb-1" />
            <p className="text-[11px] font-bold text-[#1D1D1F]">Tự tính tiền</p>
            <p className="text-[10px] text-[#6E6E73]">Kệ cân + AI</p>
          </div>
          <div className="bg-white/80 rounded-2xl p-3 border border-black/[0.05]">
            <CheckCircle2 className="w-4 h-4 text-amber-600 mx-auto mb-1" />
            <p className="text-[11px] font-bold text-[#1D1D1F]">VietQR 24/7</p>
            <p className="text-[10px] text-[#6E6E73]">Không cần xếp hàng</p>
          </div>
        </div>
      </main>

      {/* Native <dialog> Bottom Sheet for Server URL Config (APK) */}
      <dialog
        ref={serverDialogRef}
        closedby="any"
        aria-labelledby="mobile-server-cfg-title"
        onClose={() => setServerDialogOpen(false)}
        className="mobile-sheet"
      >
        <form
          onSubmit={handleTestAndSaveServer}
          className="bg-white p-6 safe-bottom space-y-4 shadow-2xl"
        >
          <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto mb-1 sm:hidden" />
          <div className="flex items-center justify-between">
            <h2 id="mobile-server-cfg-title" className="text-base font-bold text-[#1D1D1F] flex items-center gap-2">
              <Settings className="w-4 h-4 text-[#0071E3]" /> Địa chỉ máy chủ cửa hàng
            </h2>
            <button
              type="button"
              onClick={() => setServerDialogOpen(false)}
              aria-label="Đóng"
              className="w-10 h-10 rounded-full bg-[#F5F5F7] flex items-center justify-center text-[#6E6E73]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label htmlFor="m-server-url" className="text-xs font-bold text-[#1D1D1F] block mb-1.5">
              URL máy chủ Raspberry Pi
            </label>
            <input
              id="m-server-url"
              type="url"
              required
              autoCapitalize="none"
              spellCheck={false}
              value={serverInput}
              onChange={(e) => setServerInput(e.target.value)}
              placeholder="https://taptakego.tail9f43b5.ts.net"
              className="w-full min-h-12 px-3.5 text-xs font-mono rounded-2xl border border-slate-200 bg-[#F5F5F7] focus:bg-white focus:outline-none focus:border-[#0071E3]"
            />
          </div>

          {serverStatus && (
            <p className="p-3 rounded-xl bg-[#F5F5F7] text-xs font-medium text-[#1D1D1F]">
              {serverStatus}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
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
    </div>
  );
}
