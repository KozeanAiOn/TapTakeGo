import React, { useState, useEffect } from 'react';
import {
  apiFetch,
  socket,
  isNativeApp,
  getServerUrl,
  setServerUrl,
  DEFAULT_REMOTE_SERVER,
  normalizeServerUrl
} from './services/api';
import CustomerPortal from './components/CustomerPortal';
import ExitCheckoutKiosk from './components/ExitCheckoutKiosk';
import AdminPortal from './components/AdminPortal';
import BrandLogo from './components/BrandLogo';
import {
  Smartphone,
  Tv,
  Settings,
  User,
  Shield,
  LogOut,
  Lock,
  Phone,
  CheckCircle2,
  Eye,
  EyeOff
} from 'lucide-react';

export default function App() {
  const isKioskRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname.toLowerCase().startsWith('/kiosk') ||
      new URLSearchParams(window.location.search).get('view') === 'kiosk');

  const isApkCustomerApp =
    typeof window !== 'undefined' &&
    (isNativeApp() || new URLSearchParams(window.location.search).get('app') === 'customer');

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = sessionStorage.getItem('ttg_user') || (isApkCustomerApp ? localStorage.getItem('ttg_user') : null);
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
      const saved = sessionStorage.getItem('ttg_user');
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

  // Auth form states
  const [authTab, setAuthTab] = useState('login');
  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPass, setRegPass] = useState('');
  const [showRegPass, setShowRegPass] = useState(false);

  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');

  useEffect(() => {
    const onConnect = () => setIsConnected(true);
    const onDisconnect = () => setIsConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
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
      setAuthSuccess('Đăng nhập thành công!');
      setTimeout(() => {
        setCurrentUser(res.user);
        sessionStorage.setItem('ttg_user', JSON.stringify(res.user));
        if (isApkCustomerApp) localStorage.setItem('ttg_user', JSON.stringify(res.user));
        setCurrentView(res.user.role === 'admin' ? 'admin' : 'customer');
      }, 300);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    setAuthSuccess('');
    try {
      const res = await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: regName,
          phone_number: regPhone,
          password: regPass
        })
      });
      setAuthSuccess('Tạo tài khoản thành công!');
      setTimeout(() => {
        setCurrentUser(res.user);
        sessionStorage.setItem('ttg_user', JSON.stringify(res.user));
        if (isApkCustomerApp) localStorage.setItem('ttg_user', JSON.stringify(res.user));
        setCurrentView('customer');
      }, 450);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    setCurrentUser(null);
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
      <div className="min-h-screen bg-[#090D16] flex flex-col text-slate-100">
        <header className="bg-slate-900/80 backdrop-blur-md border-b border-slate-800/80 px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="w-8 h-8 shrink-0" />
            <span className="font-extrabold text-white tracking-tight text-sm">TAP TAKE GO</span>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 inline-flex items-center gap-1">
              <Tv className="w-3 h-3" /> Exit Kiosk
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>{isConnected ? 'Trực tuyến' : 'Mất kết nối'}</span>
            <span
              title={isConnected ? 'Đã kết nối' : 'Mất kết nối'}
              className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-400' : 'bg-rose-500'}`}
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
  // 1. LANDING AUTH SCREEN (CLEAN & MINIMAL)
  // ==========================================
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden">
        {/* Subtle refined radial aura */}
        <div
          className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[680px] h-[420px] rounded-full opacity-60 blur-3xl"
          style={{
            background:
              'radial-gradient(circle at 35% 40%, rgba(37, 99, 235, 0.14), transparent 62%), radial-gradient(circle at 70% 45%, rgba(16, 185, 129, 0.12), transparent 60%)'
          }}
        />

        <main className="w-full max-w-[400px] relative z-10 animate-fade-in">
          <div className="bg-white rounded-3xl shadow-[0_20px_50px_-20px_rgba(15,23,42,0.12)] border border-slate-200/80 p-7 sm:p-8">
            {/* Brand Lockup */}
            <div className="text-center mb-6">
              <BrandLogo className="w-16 h-16 mx-auto mb-3 drop-shadow-sm" />
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">TAP TAKE GO</h1>
              <p className="text-xs text-slate-500 mt-1">Cửa hàng thông minh không người bán</p>
            </div>

            {/* Clean Segmented Switcher */}
            <div className="grid grid-cols-2 bg-slate-100/90 p-1 rounded-xl mb-6 border border-slate-200/70" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'login'}
                onClick={() => { setAuthTab('login'); setAuthError(''); setAuthSuccess(''); }}
                className={`py-2 rounded-lg font-semibold text-xs transition-all ${
                  authTab === 'login'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'register'}
                onClick={() => { setAuthTab('register'); setAuthError(''); setAuthSuccess(''); }}
                className={`py-2 rounded-lg font-semibold text-xs transition-all ${
                  authTab === 'register'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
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
                  className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl text-sm font-semibold shadow-sm shadow-blue-600/20 transition active:scale-[0.99]"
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
              /* REGISTER FORM */
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <div>
                  <label htmlFor="reg-name" className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Họ và tên
                  </label>
                  <input
                    id="reg-name"
                    name="name"
                    type="text"
                    required
                    autoComplete="name"
                    enterKeyHint="next"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                  />
                </div>

                <div>
                  <label htmlFor="reg-phone" className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Số điện thoại
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reg-phone"
                      name="tel"
                      type="tel"
                      required
                      autoComplete="tel"
                      inputMode="tel"
                      enterKeyHint="next"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="0912345678"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono transition"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-password" className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reg-password"
                      name="new-password"
                      type={showRegPass ? 'text' : 'password'}
                      required
                      minLength={3}
                      autoComplete="new-password"
                      enterKeyHint="done"
                      value={regPass}
                      onChange={(e) => setRegPass(e.target.value)}
                      placeholder="Tối thiểu 3 ký tự"
                      className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPass((v) => !v)}
                      aria-label={showRegPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 rounded-lg transition"
                    >
                      {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl text-sm font-semibold shadow-sm shadow-blue-600/20 transition active:scale-[0.99]"
                >
                  {authLoading ? 'Đang tạo tài khoản...' : 'Tạo tài khoản'}
                </button>
              </form>
            )}
          </div>

          <p className="text-center text-[11px] text-slate-400 mt-5">
            Tap Take Go • Smart Retail
          </p>
        </main>
        {serverConfigModal}
      </div>
    );
  }

  // ==========================================
  // 2. LOGGED-IN SPACE (CUSTOMER OR ADMIN)
  // ==========================================
  const isAdmin = currentUser.role === 'admin';

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col text-slate-900">
      {/* Clean Minimal Top Header */}
      <header className="sticky top-0 z-50 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-15 py-2.5 flex items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo className="w-9 h-9 shrink-0" />
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-extrabold text-slate-900 tracking-tight text-base truncate">
                TAP TAKE GO
              </span>
              <span
                className={`hidden sm:inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  isAdmin
                    ? 'bg-blue-50 text-blue-700 border border-blue-200/70'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                }`}
              >
                {isAdmin ? 'Quản lý' : 'Khách hàng'}
              </span>
            </div>
          </div>

          {/* Dedicated Role View Indicator */}
          <nav aria-label="Điều hướng chính" className="hidden md:flex items-center bg-slate-100/90 p-1 rounded-xl border border-slate-200/70">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setCurrentView('admin')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-900 shadow-sm"
              >
                <Settings className="w-3.5 h-3.5 text-blue-600" />
                <span>Quản Trị & Giám Sát</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCurrentView('customer')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-900 shadow-sm"
              >
                <Smartphone className="w-3.5 h-3.5 text-blue-600" />
                <span>Giỏ Hàng & Thẻ Của Tôi</span>
              </button>
            )}
          </nav>

          {/* Account & Status */}
          <div className="flex items-center gap-2 shrink-0">
            {isApkCustomerApp && (
              <button
                type="button"
                onClick={() => {
                  setServerUrlInput(getServerUrl() || DEFAULT_REMOTE_SERVER);
                  setShowServerConfigModal(true);
                }}
                title="Đổi địa chỉ Server"
                className="p-2 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded-xl transition flex items-center gap-1 text-xs font-semibold"
              >
                <Settings className="w-4 h-4" />
                <span className="hidden sm:inline">Server</span>
              </button>
            )}

            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-100/90 text-slate-700 border border-slate-200/70">
              {isAdmin ? (
                <>
                  <Shield className="w-3.5 h-3.5 text-blue-600" />
                  <span>{currentUser.username || 'quanly1'}</span>
                </>
              ) : (
                <>
                  <User className="w-3.5 h-3.5 text-blue-600" />
                  <span className="max-w-[110px] truncate">{currentUser.name}</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="Đăng xuất"
              className="px-2.5 py-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition flex items-center gap-1.5 text-xs font-semibold"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>

            <span
              title={isConnected ? 'Đã kết nối real-time' : 'Mất kết nối'}
              className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-rose-500'}`}
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
        {!isAdmin && <CustomerPortal user={currentUser} />}
        {isAdmin && <AdminPortal />}
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-slate-200/70 bg-white/60 py-3 text-center text-[11px] text-slate-400">
        Tap Take Go • Smart Retail
      </footer>
      {serverConfigModal}
    </div>
  );
}
