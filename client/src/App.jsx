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
import { 
  Smartphone, 
  Tv, 
  Settings, 
  Cpu, 
  ShoppingBag, 
  Radio, 
  ShieldCheck, 
  Activity,
  User,
  Shield,
  LogOut,
  Lock,
  Phone,
  CreditCard,
  CheckCircle2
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

  // Auth form states for landing screen
  const [authTab, setAuthTab] = useState('login'); // 'login' or 'register'
  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');

  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPass, setRegPass] = useState('');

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
        setAuthError('Đây là app dành riêng cho Khách Hàng. Quản lý vui lòng dùng trình duyệt Web.');
        return;
      }
      setAuthSuccess('Đăng nhập thành công!');
      setTimeout(() => {
        setCurrentUser(res.user);
        sessionStorage.setItem('ttg_user', JSON.stringify(res.user));
        if (isApkCustomerApp) localStorage.setItem('ttg_user', JSON.stringify(res.user));
        if (res.user.role === 'admin') {
          setCurrentView('admin');
        } else {
          setCurrentView('customer');
        }
      }, 400);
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
      setAuthSuccess('Đăng ký tài khoản thành công! Đang chuyển vào cửa hàng...');
      setTimeout(() => {
        setCurrentUser(res.user);
        sessionStorage.setItem('ttg_user', JSON.stringify(res.user));
        if (isApkCustomerApp) localStorage.setItem('ttg_user', JSON.stringify(res.user));
        setCurrentView('customer');
      }, 700);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const setQuickAdmin = () => {
    setAuthTab('login');
    setLoginId('quanly1');
    setLoginPass('quanly1');
  };

  const handleLogout = () => {
    setCurrentUser(null);
    sessionStorage.removeItem('ttg_user');
    localStorage.removeItem('ttg_user');
    setLoginId('');
    setLoginPass('');
    setAuthError('');
    setAuthSuccess('');
    setAuthTab('login');
  };

  const handleTestAndSaveServer = async (e) => {
    e.preventDefault();
    const clean = normalizeServerUrl(serverUrlInput);
    if (!clean) {
      setServerTestStatus('Vui lòng nhập đường dẫn máy chủ hợp lệ (VD: https://taptakego.tail9f43b5.ts.net)');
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
      setServerTestStatus('✓ Kết nối thành công! Đang áp dụng...');
      setTimeout(() => window.location.reload(), 500);
    } catch (err) {
      setServerTestStatus(`⚠️ Chưa kết nối được (${err.message}). Vẫn lưu URL? Bấm "Lưu trực tiếp".`);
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
    <div className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleTestAndSaveServer}
        className="bg-white text-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
            <Settings className="w-5 h-5 text-blue-600" />
            Đổi Địa Chỉ Server (Tailscale / LAN)
          </h3>
          <button
            type="button"
            onClick={() => { setShowServerConfigModal(false); setServerTestStatus(''); }}
            className="text-slate-400 hover:text-slate-700 font-bold px-2 py-1"
          >
            ✕
          </button>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">URL Máy Chủ Backend</label>
          <input
            type="url"
            required
            value={serverUrlInput}
            onChange={(e) => setServerUrlInput(e.target.value)}
            placeholder="https://taptakego.tail9f43b5.ts.net"
            className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-[11px] text-slate-500 mt-1.5">
            Khi chuyển sang domain Tailscale hoặc IP mới, bạn chỉ cần nhập lại link ở đây mà không cần cài lại file APK.
          </p>
        </div>

        {serverTestStatus && (
          <div className="p-2.5 rounded-xl bg-slate-100 text-xs font-semibold text-slate-700">
            {serverTestStatus}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="submit"
            disabled={serverTesting}
            className="flex-1 py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition"
          >
            {serverTesting ? 'Đang kiểm tra...' : 'Kiểm Tra & Lưu'}
          </button>
          <button
            type="button"
            onClick={handleSaveServerDirect}
            className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold transition"
          >
            Lưu trực tiếp
          </button>
        </div>
      </form>
    </div>
  ) : null;

  // ==========================================
  // 0. STANDALONE EXIT KIOSK TAB (/kiosk)
  // ==========================================
  if (isKioskRoute) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col text-slate-100 font-['Plus_Jakarta_Sans',sans-serif]">
        <header className="bg-slate-900/90 backdrop-blur-md border-b border-slate-800 px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-black text-base">
              🛒
            </div>
            <div className="flex items-center gap-2">
              <span className="font-black text-white tracking-tight text-base">TAP TAKE GO</span>
              <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                <Tv className="w-3 h-3" /> Màn Hình Cửa Ra Độc Lập
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>{isConnected ? 'Kết nối Real-time' : 'Mất kết nối'}</span>
            <span
              title={isConnected ? 'Socket.io Đang Kết Nối' : 'Mất Kết Nối'}
              className={`w-2.5 h-2.5 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}
            />
          </div>
        </header>
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <ExitCheckoutKiosk />
        </main>
      </div>
    );
  }

  // ==========================================
  // 1. LANDING AUTH SCREEN (IF NOT LOGGED IN)
  // ==========================================
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 flex flex-col items-center justify-center p-4 relative overflow-hidden font-['Plus_Jakarta_Sans',sans-serif]">
        {/* Ambient background blur elements */}
        <div className="absolute -top-32 -left-32 w-96 h-96 bg-blue-600/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-indigo-600/20 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-md w-full bg-white/95 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/20 p-8 relative z-10 animate-fade-in">
          {/* Logo & Brand Header */}
          <div className="text-center mb-6">
            <div className="w-16 h-16 rounded-3xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center text-3xl font-black mx-auto mb-3 shadow-xl shadow-blue-500/25">
              🛒
            </div>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">TAP TAKE GO</h1>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              Cửa Hàng Tiện Lợi Thông Minh Không Người Bán • IoT & VietQR
            </p>
          </div>

          {/* Tab Switcher */}
          <div className="flex bg-slate-100 p-1.5 rounded-2xl mb-6 border border-slate-200">
            <button
              onClick={() => { setAuthTab('login'); setAuthError(''); }}
              className={`flex-1 py-2.5 rounded-xl font-bold text-xs transition-all ${
                authTab === 'login' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đăng Nhập
            </button>
            <button
              onClick={() => { setAuthTab('register'); setAuthError(''); }}
              className={`flex-1 py-2.5 rounded-xl font-bold text-xs transition-all ${
                authTab === 'register' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đăng Ký Khách Hàng
            </button>
          </div>

          {/* Feedback messages */}
          {authError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold rounded-xl mb-4">
              {authError}
            </div>
          )}
          {authSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold rounded-xl mb-4 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> {authSuccess}
            </div>
          )}

          {/* TAB 1: LOGIN FORM */}
          {authTab === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Tên đăng nhập / Số điện thoại
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    required
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    placeholder="quanly1 hoặc SĐT khách..."
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Mật khẩu</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="password"
                    required
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-sm font-bold shadow-lg shadow-blue-500/25 transition active:scale-95"
              >
                {authLoading ? 'Đang xác thực...' : 'Đăng Nhập'}
              </button>

              {/* Quick Login Button For Admin (Web only, hidden on Customer APK) */}
              {!isApkCustomerApp && (
                <div className="pt-3 border-t border-slate-100 text-center">
                  <p className="text-[11px] text-slate-400 mb-2 font-semibold">Dành cho Quản trị viên:</p>
                  <button
                    type="button"
                    onClick={setQuickAdmin}
                    className="w-full py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 border border-indigo-200"
                  >
                    <Shield className="w-3.5 h-3.5 text-indigo-600" />
                    ⚡ Điền nhanh Quản Lý (quanly1 / quanly1)
                  </button>
                </div>
              )}

              {isApkCustomerApp && (
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="truncate font-mono max-w-[210px]">
                    Server: {getServerUrl() || DEFAULT_REMOTE_SERVER}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setServerUrlInput(getServerUrl() || DEFAULT_REMOTE_SERVER);
                      setShowServerConfigModal(true);
                    }}
                    className="font-bold text-blue-600 hover:underline shrink-0"
                  >
                    Đổi URL
                  </button>
                </div>
              )}
            </form>
          ) : (
            /* TAB 2: REGISTER FORM */
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Họ và tên của bạn *</label>
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="VD: Lê Hoàng Nam"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Số điện thoại *</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    required
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="0912345678"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Mật khẩu *</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="password"
                    required
                    value={regPass}
                    onChange={(e) => setRegPass(e.target.value)}
                    placeholder="Tối thiểu 3 ký tự"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-sm font-bold shadow-lg shadow-blue-500/25 transition active:scale-95"
              >
                {authLoading ? 'Đang tạo tài khoản...' : 'Tạo Tài Khoản & Bắt Đầu Mua Sắm'}
              </button>
            </form>
          )}
        </div>

        <p className="text-center text-xs text-slate-400 mt-6 relative z-10">
          Tap Take Go — Hệ thống bán lẻ tự động • Node.js + MQTT + WebSockets + VietQR
        </p>
        {serverConfigModal}
      </div>
    );
  }

  // ==========================================
  // 2. LOGGED-IN SPACE (CUSTOMER OR ADMIN)
  // ==========================================
  const isAdmin = currentUser.role === 'admin';

  return (
    <div className="min-h-screen bg-slate-100/70 flex flex-col text-slate-800 font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-50 bg-white/90 backdrop-blur-md border-b border-slate-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Logo & Brand */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-black text-xl shadow-md shadow-blue-500/20">
              🛒
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black text-slate-900 tracking-tight text-lg">TAP TAKE GO</span>
                <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                  isAdmin ? 'bg-indigo-100 text-indigo-700' : 'bg-blue-100 text-blue-700'
                }`}>
                  {isAdmin ? 'Quản Lý Portal' : 'Khách Hàng Portal'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 hidden sm:block">
                {isAdmin ? 'Không gian Quản trị & Giám sát hệ thống' : 'Không gian Mua sắm & Giỏ hàng của bạn'}
              </p>
            </div>
          </div>

          {/* Navigation View Switcher (DEDICATED PER ROLE) */}
          <nav className="flex items-center gap-1 sm:gap-1.5 bg-slate-100 p-1 rounded-2xl border border-slate-200">
            {isAdmin ? (
              <button
                onClick={() => setCurrentView('admin')}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-white text-blue-600 shadow-sm"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Quản Trị & Giám Sát</span>
              </button>
            ) : (
              <button
                onClick={() => setCurrentView('customer')}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-white text-blue-600 shadow-sm"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Giỏ Hàng & Thẻ Của Tôi</span>
              </button>
            )}
          </nav>

          {/* User Info & Logout Button */}
          <div className="flex items-center gap-2">
            {isApkCustomerApp && (
              <button
                type="button"
                onClick={() => {
                  setServerUrlInput(getServerUrl() || DEFAULT_REMOTE_SERVER);
                  setShowServerConfigModal(true);
                }}
                title="Đổi địa chỉ Server (Tailscale / LAN)"
                className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition flex items-center gap-1 text-xs font-bold"
              >
                <Settings className="w-4 h-4" />
                <span className="hidden sm:inline">Server</span>
              </button>
            )}

            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${
              isAdmin
                ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                : 'bg-blue-100 text-blue-800 border border-blue-200'
            }`}>
              {isAdmin ? (
                <>
                  <Shield className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Quản Lý:</span> quanly1
                </>
              ) : (
                <>
                  <User className="w-3.5 h-3.5 text-blue-600" />
                  <span className="max-w-[120px] truncate">{currentUser.name}</span>
                </>
              )}
            </div>

            <button
              onClick={handleLogout}
              title="Đăng xuất khỏi tài khoản"
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition flex items-center gap-1 text-xs font-bold"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Đăng Xuất</span>
            </button>

            {/* Socket Dot */}
            <span 
              title={isConnected ? 'Socket.io Đang Kết Nối' : 'Mất Kết Nối'}
              className={`w-2.5 h-2.5 rounded-full ml-1 ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} 
            />
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {!isAdmin && <CustomerPortal user={currentUser} />}

        {isAdmin && <AdminPortal />}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 text-center text-xs text-slate-500">
        <p>
          Tap Take Go — Hệ thống bán lẻ thông minh tự động hoá • Đang đăng nhập: <strong>{currentUser.name}</strong> ({isAdmin ? 'Quản Lý' : 'Khách Hàng'})
        </p>
      </footer>
      {serverConfigModal}
    </div>
  );
}
