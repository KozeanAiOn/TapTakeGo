import React, { useState, useEffect } from 'react';
import {
  apiFetch,
  socket,
  isNativeApp,
  getServerUrl,
  setServerUrl,
  getAuthToken,
  setAuthToken,
  DEFAULT_REMOTE_SERVER,
  normalizeServerUrl
} from './services/api';
import CustomerPortal from './components/CustomerPortal';
import ExitCheckoutKiosk from './components/ExitCheckoutKiosk';
import CameraKiosk from './components/CameraKiosk';
import AdminPortal from './components/AdminPortal';
import BrandLogo from './components/BrandLogo';
import RfidRegisterModal from './components/RfidRegisterModal';
import MobileAuthScreen from './components/mobile/MobileAuthScreen';
import MobileCustomerApp from './components/mobile/MobileCustomerApp';
import {
  Smartphone,
  Tv,
  Camera,
  Settings,
  User,
  Shield,
  LogOut,
  Lock,
  Radio,
  CheckCircle2,
  Eye,
  EyeOff
} from 'lucide-react';

export default function App() {
  const isKioskRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname.toLowerCase().startsWith('/kiosk') ||
      new URLSearchParams(window.location.search).get('view') === 'kiosk');

  const isCameraRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname.toLowerCase().startsWith('/camera') ||
      new URLSearchParams(window.location.search).get('view') === 'camera');

  const isStandalonePwa =
    typeof window !== 'undefined' &&
    (window.navigator?.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)')?.matches === true);

  const isApkCustomerApp =
    typeof window !== 'undefined' &&
    (isNativeApp() || new URLSearchParams(window.location.search).get('app') === 'customer');

  const persistMobileLogin = isApkCustomerApp || isStandalonePwa;

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      if (!getAuthToken()) {
        sessionStorage.removeItem('ttg_user');
        localStorage.removeItem('ttg_user');
        return null;
      }
      const saved = sessionStorage.getItem('ttg_user') || (persistMobileLogin ? localStorage.getItem('ttg_user') : null);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isApkCustomerApp && parsed?.role === 'admin') return null;
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });

  const [showServerConfigModal, setShowServerConfigModal] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getServerUrl() || DEFAULT_REMOTE_SERVER);
  const [serverTestStatus, setServerTestStatus] = useState('');
  const [serverTesting, setServerTesting] = useState(false);

  const [currentView, setCurrentView] = useState(() => {
    try {
      const saved =
        sessionStorage.getItem('ttg_user') ||
        (persistMobileLogin ? localStorage.getItem('ttg_user') : null);
      if (saved) {
        const u = JSON.parse(saved);
        return u.role === 'admin' ? 'admin' : 'customer';
      }
    } catch {
      // fallback
    }
    return 'customer';
  });

  const [isConnected, setIsConnected] = useState(socket.connected);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (evt) => setIsMobileViewport(evt.matches);
    setIsMobileViewport(mq.matches);
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  const useMobileCustomerUi = isApkCustomerApp || isMobileViewport;

  // Auth form states
  const [authTab, setAuthTab] = useState('login');
  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);

  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');

  useEffect(() => {
    const onConnect = () => setIsConnected(true);
    const onDisconnect = () => setIsConnected(false);
    const onAuthExpired = (evt) => {
      setCurrentUser(null);
      setAuthToken(null);
      sessionStorage.removeItem('ttg_user');
      localStorage.removeItem('ttg_user');
      setAuthSuccess('');
      setAuthTab('login');
      setAuthError(
        evt?.detail?.message ||
          'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.'
      );
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    window.addEventListener('ttg:auth-expired', onAuthExpired);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      window.removeEventListener('ttg:auth-expired', onAuthExpired);
    };
  }, []);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    setAuthSuccess('');
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: loginId, password: loginPass })
      });
      if (isApkCustomerApp && res.user?.role === 'admin') {
        setAuthError('Ứng dụng này chỉ dành cho khách hàng.');
        return;
      }
      if (res.token) setAuthToken(res.token);
      setAuthSuccess('Đăng nhập thành công!');
      setTimeout(() => {
        setCurrentUser(res.user);
        sessionStorage.setItem('ttg_user', JSON.stringify(res.user));
        if (persistMobileLogin) localStorage.setItem('ttg_user', JSON.stringify(res.user));
        setCurrentView(res.user.role === 'admin' ? 'admin' : 'customer');
      }, 300);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleMobileAuthenticated = (user, token) => {
    if (token) setAuthToken(token);
    setAuthError('');
    setAuthSuccess('');
    setCurrentUser(user);
    sessionStorage.setItem('ttg_user', JSON.stringify(user));
    if (persistMobileLogin) localStorage.setItem('ttg_user', JSON.stringify(user));
    setCurrentView(user.role === 'admin' ? 'admin' : 'customer');
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setAuthToken(null);
    sessionStorage.removeItem('ttg_user');
    localStorage.removeItem('ttg_user');
    setLoginId('');
    setLoginPass('');
    setShowLoginPass(false);
    setAuthError('');
    setAuthSuccess('');
    setAuthTab('login');
  };

  const handleTestAndSaveServer = async (e) => {
    e.preventDefault();
    const clean = normalizeServerUrl(serverUrlInput);
    if (!clean) {
      setServerTestStatus('Nhập URL máy chủ hợp lệ (VD: https://taptakego.tail9f43b5.ts.net)');
      return;
    }
    setServerTesting(true);
    setServerTestStatus('Đang kiểm tra kết nối...');
    try {
      const resp = await fetch(`${clean}/api/health`);
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.status) {
        throw new Error(`HTTP ${resp.status}`);
      }
      setServerUrl(clean);
      setServerTestStatus('Kết nối thành công! Đang áp dụng...');
      setTimeout(() => window.location.reload(), 400);
    } catch (err) {
      setServerTestStatus(`Chưa kết nối được (${err.message}).`);
    } finally {
      setServerTesting(false);
    }
  };

  const handleSaveServerDirect = () => {
    const clean = normalizeServerUrl(serverUrlInput);
    if (!clean) return;
    setServerUrl(clean);
    window.location.reload();
  };

  const serverConfigModal = showServerConfigModal ? (
    <div className="fixed inset-0 z-[100] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleTestAndSaveServer}
        className="bg-white text-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
            <Settings className="w-4 h-4 text-blue-600" />
            Địa chỉ Server
          </h3>
          <button
            type="button"
            onClick={() => { setShowServerConfigModal(false); setServerTestStatus(''); }}
            aria-label="Đóng"
            className="text-slate-400 hover:text-slate-700 font-bold px-2 py-1 rounded-lg"
          >
            ✕
          </button>
        </div>

        <div>
          <label htmlFor="server-url-input" className="text-xs font-semibold text-slate-700 block mb-1.5">
            URL máy chủ
          </label>
          <input
            id="server-url-input"
            type="url"
            required
            value={serverUrlInput}
            onChange={(e) => setServerUrlInput(e.target.value)}
            placeholder="https://taptakego.tail9f43b5.ts.net"
            className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
        </div>

        {serverTestStatus && (
          <div className="p-2.5 rounded-xl bg-slate-100 text-xs font-medium text-slate-700">
            {serverTestStatus}
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="submit"
            disabled={serverTesting}
            className="flex-1 py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition"
          >
            {serverTesting ? 'Đang kiểm tra...' : 'Kiểm tra & Lưu'}
          </button>
          <button
            type="button"
            onClick={handleSaveServerDirect}
            className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition"
          >
            Lưu trực tiếp
          </button>
        </div>
      </form>
    </div>
  ) : null;

  // ==========================================
  // 0. STANDALONE EXIT KIOSK (/kiosk)
  // ==========================================
  if (isKioskRoute) {
    return (
      <div className="min-h-screen bg-[#0B0D12] flex flex-col text-zinc-100">
        <header className="sticky top-0 z-40 bg-[#12151C]/80 backdrop-blur-xl border-b border-white/[0.08] px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="w-8 h-8 shrink-0" />
            <span className="font-semibold text-white tracking-tight text-sm">TAP TAKE GO</span>
            <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/[0.08] text-zinc-200 border border-white/10 inline-flex items-center gap-1.5">
              <Tv className="w-3 h-3 text-[#0A84FF]" /> Kiosk Thanh Toán
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span>{isConnected ? 'Trực tuyến' : 'Mất kết nối'}</span>
            <span
              title={isConnected ? 'Đã kết nối' : 'Mất kết nối'}
              className={`w-2 h-2 rounded-full ${isConnected ? 'bg-[#30D158]' : 'bg-rose-500'}`}
            />
          </div>
        </header>
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <ExitCheckoutKiosk />
        </main>
      </div>
    );
  }

  // ==========================================
  // 0b. STANDALONE CAMERA MONITOR (/camera)
  // ==========================================
  if (isCameraRoute) {
    return <CameraKiosk />;
  }

  // ==========================================
  // 1. LANDING AUTH SCREEN (MOBILE-FIRST OR DESKTOP)
  // ==========================================
  if (!currentUser) {
    if (useMobileCustomerUi) {
      return (
        <MobileAuthScreen
          isApkApp={isApkCustomerApp}
          isConnected={isConnected}
          initialError={authError}
          onAuthenticated={handleMobileAuthenticated}
        />
      );
    }

    return (
      <div className="min-h-screen bg-[#F5F5F7] flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden">
        {/* Subtle refined ambient spotlight */}
        <div
          className="pointer-events-none absolute -top-48 left-1/2 -translate-x-1/2 w-[760px] h-[440px] rounded-full opacity-70 blur-3xl"
          style={{
            background:
              'radial-gradient(circle at 38% 40%, rgba(0, 113, 227, 0.11), transparent 62%), radial-gradient(circle at 68% 45%, rgba(16, 185, 129, 0.08), transparent 60%)'
          }}
        />

        <main className="w-full max-w-[412px] relative z-10 animate-fade-in">
          <div className="apple-card rounded-[28px] p-8 sm:p-9">
            {/* Brand Lockup */}
            <div className="text-center mb-7">
              <BrandLogo className="w-16 h-16 mx-auto mb-3.5 drop-shadow-sm" />
              <h1 className="text-2xl font-bold text-[#1D1D1F] tracking-tight">Tap Take Go</h1>
              <p className="text-[13px] text-[#6E6E73] mt-1 font-normal">Cửa hàng thông minh không người bán</p>
            </div>

            {/* Clean Segmented Switcher */}
            <div className="grid grid-cols-2 bg-[#EFEFF4] p-1 rounded-2xl mb-6" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'login'}
                onClick={() => { setAuthTab('login'); setAuthError(''); setAuthSuccess(''); }}
                className={`py-2 rounded-xl font-semibold text-xs transition-all ${
                  authTab === 'login'
                    ? 'bg-white text-[#1D1D1F] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'register'}
                onClick={() => {
                  setAuthTab('register');
                  setAuthError('');
                  setAuthSuccess('');
                  setShowRegisterModal(true);
                }}
                className={`py-2 rounded-xl font-semibold text-xs transition-all ${
                  authTab === 'register'
                    ? 'bg-white text-[#1D1D1F] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                Đăng ký
              </button>
            </div>

            {/* Feedback alerts */}
            {authError && (
              <div role="alert" className="p-3 bg-rose-50 border border-rose-200/80 text-rose-700 text-xs font-medium rounded-xl mb-4">
                {authError}
              </div>
            )}
            {authSuccess && (
              <div role="status" className="p-3 bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-xs font-medium rounded-xl mb-4 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> {authSuccess}
              </div>
            )}

            {/* LOGIN FORM */}
            {authTab === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label htmlFor="login-username" className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Số điện thoại hoặc tên đăng nhập
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-username"
                      name="username"
                      type="text"
                      required
                      autoComplete="username"
                      spellCheck={false}
                      autoCapitalize="none"
                      enterKeyHint="next"
                      value={loginId}
                      onChange={(e) => setLoginId(e.target.value)}
                      placeholder="Nhập SĐT hoặc tài khoản"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      name="password"
                      type={showLoginPass ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      enterKeyHint="done"
                      value={loginPass}
                      onChange={(e) => setLoginPass(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPass((v) => !v)}
                      aria-label={showLoginPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 rounded-lg transition"
                    >
                      {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 bg-[#0071E3] hover:bg-[#005BB5] disabled:opacity-60 text-white rounded-xl text-sm font-semibold shadow-sm transition active:scale-[0.99]"
                >
                  {authLoading ? 'Đang xác thực...' : 'Đăng nhập'}
                </button>

                {isApkCustomerApp && (
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="truncate font-mono max-w-[220px]">
                      {getServerUrl() || DEFAULT_REMOTE_SERVER}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setServerUrlInput(getServerUrl() || DEFAULT_REMOTE_SERVER);
                        setShowServerConfigModal(true);
                      }}
                      className="font-semibold text-blue-600 hover:underline shrink-0"
                    >
                      Đổi server
                    </button>
                  </div>
                )}
              </form>
            ) : (
              /* REGISTER PROMPT -> OPENS TWO-STEP RFID SCAN MODAL */
              <div className="space-y-4 text-center py-2">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100">
                  <Radio className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">Đăng ký tài khoản kèm thẻ RFID</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Quét thẻ RFID mới trước, sau đó điền họ tên, số điện thoại và mật khẩu để liên kết thẻ.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRegisterModal(true)}
                  className="w-full py-2.5 bg-[#0071E3] hover:bg-[#005BB5] text-white rounded-xl text-sm font-semibold shadow-sm transition active:scale-[0.99] inline-flex items-center justify-center gap-2"
                >
                  <Radio className="w-4 h-4" /> Mở cửa sổ quét thẻ RFID đăng ký
                </button>
              </div>
            )}
          </div>

          <p className="text-center text-[11px] text-slate-400 mt-5">
            Tap Take Go • Smart Retail
          </p>
        </main>
        <RfidRegisterModal
          isOpen={showRegisterModal}
          onClose={() => {
            setShowRegisterModal(false);
            setAuthTab('login');
          }}
          onCreated={(user, msg, token) => {
            if (token) setAuthToken(token);
            setAuthSuccess(msg || 'Tạo tài khoản và liên kết thẻ RFID thành công!');
            setCurrentUser(user);
            sessionStorage.setItem('ttg_user', JSON.stringify(user));
            if (persistMobileLogin) localStorage.setItem('ttg_user', JSON.stringify(user));
            setCurrentView('customer');
          }}
          endpoint="/auth/register"
          title="Điền thông tin tài khoản"
          subtitle="Bước 1/2: Chạm thẻ RFID mới vào đầu đọc để đăng ký tài khoản"
        />
        {serverConfigModal}
      </div>
    );
  }

  // ==========================================
  // 2. LOGGED-IN SPACE (CUSTOMER OR ADMIN)
  // ==========================================
  const isAdmin = currentUser.role === 'admin';

  if (!isAdmin && useMobileCustomerUi) {
    return (
      <MobileCustomerApp
        user={currentUser}
        isApkApp={isApkCustomerApp}
        isConnected={isConnected}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F5F7] flex flex-col text-[#1D1D1F]">
      {/* Frosted Glass Minimal Top Header */}
      <header className="sticky top-0 z-50 apple-glass border-b border-black/[0.06]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo className="w-9 h-9 shrink-0" />
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-bold text-[#1D1D1F] tracking-tight text-base truncate">
                Tap Take Go
              </span>
              <span
                className={`hidden sm:inline-flex text-[11px] font-medium px-2.5 py-0.5 rounded-full ${
                  isAdmin
                    ? 'bg-[#0071E3]/10 text-[#0071E3]'
                    : 'bg-emerald-500/10 text-emerald-700'
                }`}
              >
                {isAdmin ? 'Quản lý' : 'Khách hàng'}
              </span>
            </div>
          </div>

          {/* Dedicated Role View Indicator */}
          <nav aria-label="Điều hướng chính" className="hidden md:flex items-center bg-[#EFEFF4] p-1 rounded-xl">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setCurrentView('admin')}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-[#1D1D1F] shadow-sm"
              >
                <Settings className="w-3.5 h-3.5 text-[#0071E3]" />
                <span>Quản Trị &amp; Giám Sát</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCurrentView('customer')}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-[#1D1D1F] shadow-sm"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#0071E3]" />
                <span>Giỏ Hàng &amp; Thẻ Của Tôi</span>
              </button>
            )}
          </nav>

          {/* Account & Status */}
          <div className="flex items-center gap-2 shrink-0">
            {isAdmin && (
              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    window.open('/camera', 'ttg_camera_kiosk', 'width=1160,height=740,resizable=yes')
                  }
                  title="Mở cửa sổ riêng chỉ hiển thị Camera AI (đặt cạnh Kệ Hàng)"
                  className="px-2.5 py-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-white text-xs font-semibold transition inline-flex items-center gap-1.5 shadow-sm"
                >
                  <Camera className="w-3.5 h-3.5 text-[#0A84FF]" />
                  <span>Cửa sổ Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    window.open('/kiosk', 'ttg_exit_kiosk', 'width=1160,height=740,resizable=yes')
                  }
                  title="Mở cửa sổ Kiosk Thanh Toán riêng"
                  className="px-2.5 py-1.5 rounded-xl bg-[#EFEFF4] hover:bg-slate-200 text-[#1D1D1F] text-xs font-semibold transition inline-flex items-center gap-1.5"
                >
                  <Tv className="w-3.5 h-3.5 text-[#0071E3]" />
                  <span className="hidden lg:inline">Kiosk</span>
                </button>
              </div>
            )}

            {isApkCustomerApp && (
              <button
                type="button"
                onClick={() => {
                  setServerUrlInput(getServerUrl() || DEFAULT_REMOTE_SERVER);
                  setShowServerConfigModal(true);
                }}
                title="Đổi địa chỉ Server"
                className="p-2 text-[#6E6E73] hover:text-[#0071E3] hover:bg-black/[0.04] rounded-xl transition flex items-center gap-1 text-xs font-medium"
              >
                <Settings className="w-4 h-4" />
                <span className="hidden sm:inline">Server</span>
              </button>
            )}

            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[#EFEFF4] text-[#1D1D1F]">
              {isAdmin ? (
                <>
                  <Shield className="w-3.5 h-3.5 text-[#0071E3]" />
                  <span>{currentUser.username || 'quanly1'}</span>
                </>
              ) : (
                <>
                  <User className="w-3.5 h-3.5 text-[#0071E3]" />
                  <span className="max-w-[110px] truncate">{currentUser.name}</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="Đăng xuất"
              className="px-2.5 py-1.5 text-[#6E6E73] hover:text-rose-600 hover:bg-rose-500/10 rounded-xl transition flex items-center gap-1.5 text-xs font-medium"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>

            <span
              title={isConnected ? 'Đã kết nối real-time' : 'Mất kết nối'}
              className={`w-2 h-2 rounded-full ${isConnected ? 'bg-[#30D158]' : 'bg-rose-500'}`}
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {!isAdmin && <CustomerPortal user={currentUser} />}
        {isAdmin && <AdminPortal />}
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-black/[0.06] bg-white/60 py-3.5 text-center text-[11px] text-[#6E6E73]">
        Tap Take Go · Smart Retail System
      </footer>
      {serverConfigModal}
    </div>
  );
}
