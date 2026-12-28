import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  apiFetch,
  getAuthToken,
  setAuthToken,
  buildAuthenticatedUrl,
  socket
} from '../services/api';
import BrandLogo from './BrandLogo';
import {
  Camera,
  Video,
  RefreshCw,
  Maximize2,
  Minimize2,
  Users,
  Package,
  LayoutGrid,
  Play,
  Square,
  Lock,
  Eye,
  EyeOff,
  PanelBottomClose,
  PanelBottomOpen,
  Shield,
  FlipHorizontal2,
  FlipVertical2
} from 'lucide-react';

function readStoredAdminUser() {
  if (typeof window === 'undefined') return null;
  try {
    if (!getAuthToken()) return null;
    const raw = sessionStorage.getItem('ttg_user') || localStorage.getItem('ttg_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.role === 'admin' ? parsed : null;
  } catch {
    return null;
  }
}

export default function CameraKiosk() {
  const [adminUser, setAdminUser] = useState(readStoredAdminUser);
  const [isConnected, setIsConnected] = useState(socket.connected);

  // Inline dark login form (only shown if opened in a fresh window without Admin session)
  const [loginId, setLoginId] = useState('quanly1');
  const [loginPass, setLoginPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Camera monitor state
  const [viewMode, setViewMode] = useState('both'); // 'both' | 'shelf' | 'person'
  const [showHud, setShowHud] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [streamKey, setStreamKey] = useState(() => Date.now());
  const [aiLoading, setAiLoading] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [shelfImgError, setShelfImgError] = useState(false);
  const [personImgError, setPersonImgError] = useState(false);
  const [shelfFrameLoaded, setShelfFrameLoaded] = useState(false);
  const [personFrameLoaded, setPersonFrameLoaded] = useState(false);
  const prevStreamSigRef = useRef('');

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
    shelf_mirror: false,
    shelf_flip_v: false,
    person_mirror: true,
    person_flip_v: false,
    customer_detected: false,
    customer_count: 0,
    store_active_count: 0,
    customers_present: [],
    customer_labels: {},
    recent_interactions: [],
    detections_count: 0,
    product_counts: {}
  });

  const fetchAiStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/ai/status');
      if (res && res.success) {
        const nextRunning = Boolean(res.running);
        const nextFps = res.stats?.fps || 0;
        const nextPersonFps = res.stats?.person_fps || 0;
        const nextDual = res.stats?.dual_cam ?? Boolean(res.config?.dual_cam);
        const nextSource = res.stats?.source ?? 1;
        const nextPersonSource = res.stats?.person_source ?? res.config?.person_source ?? 0;

        // Auto-refresh MJPEG URL whenever AI transitions offline->online, starts producing frames, or changes camera source
        const sig = `${nextRunning}|${nextFps > 0}|${nextPersonFps > 0}|${nextDual}|${nextSource}|${nextPersonSource}`;
        if (prevStreamSigRef.current && prevStreamSigRef.current !== sig && nextRunning) {
          setShelfImgError(false);
          setPersonImgError(false);
          setShelfFrameLoaded(false);
          setPersonFrameLoaded(false);
          setStreamKey(Date.now());
        }
        prevStreamSigRef.current = sig;

        setAiState({
          running: nextRunning,
          streamUrl: res.streamUrl || '/api/ai/video_feed',
          personStreamUrl: res.personStreamUrl || '/api/ai/video_feed_person',
          fps: nextFps,
          person_fps: nextPersonFps,
          resolution: res.stats?.resolution || [1280, 720],
          person_resolution: res.stats?.person_resolution || [640, 480],
          device: res.stats?.device || '0',
          source: nextSource,
          dual_cam: nextDual,
          person_source: nextPersonSource,
          shelf_mirror: Boolean(res.stats?.shelf_mirror ?? res.config?.shelf_mirror ?? false),
          shelf_flip_v: Boolean(res.stats?.shelf_flip_v ?? res.config?.shelf_flip_v ?? false),
          person_mirror: Boolean(res.stats?.person_mirror ?? res.config?.person_mirror ?? true),
          person_flip_v: Boolean(res.stats?.person_flip_v ?? res.config?.person_flip_v ?? false),
          customer_detected: Boolean(res.stats?.customer_detected),
          customer_count: res.stats?.customer_count || 0,
          store_active_count: res.stats?.store_active_count ?? 0,
          customers_present: res.stats?.customers_present || [],
          customer_labels: res.stats?.customer_labels || {},
          recent_interactions: res.stats?.recent_interactions || [],
          detections_count: res.stats?.detections_count || 0,
          product_counts: res.stats?.product_counts || {}
        });
      }
    } catch {
      // silent retry on next poll
    }
  }, []);

  useEffect(() => {
    const onConnect = () => setIsConnected(true);
    const onDisconnect = () => setIsConnected(false);
    const onAuthExpired = (evt) => {
      setAdminUser(null);
      setLoginError(evt?.detail?.message || 'Phiên quản lý đã hết hạn, vui lòng đăng nhập lại.');
    };
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    window.addEventListener('ttg:auth-expired', onAuthExpired);
    document.addEventListener('fullscreenchange', onFsChange);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      window.removeEventListener('ttg:auth-expired', onAuthExpired);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  useEffect(() => {
    if (!adminUser) return undefined;
    fetchAiStatus();
    const timer = setInterval(fetchAiStatus, 1800);
    return () => clearInterval(timer);
  }, [adminUser, fetchAiStatus]);

  // Watchdog: if AI reports live frames (fps > 0) but MJPEG <img> hasn't painted yet (or errored), auto-reconnect
  useEffect(() => {
    if (!adminUser || !aiState.running) return undefined;
    const needsShelf = (viewMode === 'both' || viewMode === 'shelf') && aiState.fps > 0 && (!shelfFrameLoaded || shelfImgError);
    const needsPerson = ((viewMode === 'both' && aiState.dual_cam) || viewMode === 'person') && aiState.person_fps > 0 && (!personFrameLoaded || personImgError);
    if (!needsShelf && !needsPerson) return undefined;

    const retryTimer = setTimeout(() => {
      setShelfImgError(false);
      setPersonImgError(false);
      setStreamKey(Date.now());
    }, 3500);
    return () => clearTimeout(retryTimer);
  }, [
    adminUser,
    aiState.running,
    aiState.fps,
    aiState.person_fps,
    aiState.dual_cam,
    viewMode,
    shelfFrameLoaded,
    personFrameLoaded,
    shelfImgError,
    personImgError,
    streamKey
  ]);

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError('');
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: loginId, password: loginPass })
      });
      if (res.user?.role !== 'admin') {
        setLoginError('Cửa sổ Camera giám sát chỉ dành cho tài khoản Quản lý.');
        return;
      }
      if (res.token) {
        setAuthToken(res.token);
        if (rememberDevice) {
          localStorage.setItem('ttg_token', res.token);
          localStorage.setItem('ttg_user', JSON.stringify(res.user));
        }
      }
      sessionStorage.setItem('ttg_user', JSON.stringify(res.user));
      setAdminUser(res.user);
      setLoginPass('');
      setStreamKey(Date.now());
      setShelfImgError(false);
      setPersonImgError(false);
    } catch (err) {
      setLoginError(err.message || 'Đăng nhập thất bại');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleToggleAi = async () => {
    setAiLoading(true);
    setStatusNotice('');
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
          product_counts: {}
        }));
        setShelfFrameLoaded(false);
        setPersonFrameLoaded(false);
        setStatusNotice('Đã tắt Camera AI và giải phóng camera!');
      } else {
        const res = await apiFetch('/ai/start', {
          method: 'POST',
          body: JSON.stringify({
            source: aiState.source ?? 1,
            dual_cam: true,
            person_source: aiState.person_source ?? 0,
            mode: 'both',
            conf: 0.35
          })
        });
        setStatusNotice(res.message || 'Đã khởi động Camera AI');
        setShelfImgError(false);
        setPersonImgError(false);
        setStreamKey(Date.now());
      }
      setTimeout(fetchAiStatus, 700);
    } catch (err) {
      setStatusNotice(`Lỗi Camera AI: ${err.message}`);
    } finally {
      setAiLoading(false);
      setTimeout(() => setStatusNotice(''), 4000);
    }
  };

  const handleReloadStreams = () => {
    setShelfImgError(false);
    setPersonImgError(false);
    setShelfFrameLoaded(false);
    setPersonFrameLoaded(false);
    setStreamKey(Date.now());
    fetchAiStatus();
  };

  const handleToggleFlip = async (field) => {
    const nextVal = !Boolean(aiState[field]);
    setAiState((prev) => ({ ...prev, [field]: nextVal }));
    try {
      await apiFetch('/ai/control', {
        method: 'POST',
        body: JSON.stringify({ [field]: nextVal })
      });
      setTimeout(fetchAiStatus, 250);
    } catch (err) {
      setStatusNotice(`Lỗi lật camera: ${err.message}`);
      setTimeout(() => setStatusNotice(''), 3000);
    }
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen unsupported or blocked
    }
  };

  const shelfBaseUrl = buildAuthenticatedUrl(aiState.streamUrl || '/api/ai/video_feed');
  const personBaseUrl = buildAuthenticatedUrl(aiState.personStreamUrl || '/api/ai/video_feed_person');
  const shelfFeedSrc = `${shelfBaseUrl}${shelfBaseUrl.includes('?') ? '&' : '?'}t=${streamKey}`;
  const personFeedSrc = `${personBaseUrl}${personBaseUrl.includes('?') ? '&' : '?'}t=${streamKey}`;

  const showShelfCam = viewMode === 'both' || viewMode === 'shelf';
  const showPersonCam = (viewMode === 'both' && aiState.dual_cam) || viewMode === 'person';
  const isDualGrid = showShelfCam && showPersonCam;

  // Compact dark Admin Auth gate when opened without Admin token
  if (!adminUser) {
    return (
      <div className="min-h-screen bg-[#0B0D12] flex flex-col text-zinc-100">
        <header className="sticky top-0 z-40 bg-[#12151C]/80 backdrop-blur-xl border-b border-white/[0.08] px-5 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="w-8 h-8 shrink-0" />
            <span className="font-semibold text-white tracking-tight text-sm">TAP TAKE GO</span>
            <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/[0.08] text-zinc-200 border border-white/10 inline-flex items-center gap-1.5">
              <Camera className="w-3 h-3 text-[#0A84FF]" /> Camera Giám Sát
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span>{isConnected ? 'Trực tuyến' : 'Mất kết nối'}</span>
            <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-[#30D158]' : 'bg-rose-500'}`} />
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <form
            onSubmit={handleAdminLogin}
            className="w-full max-w-sm bg-[#12151C] border border-white/[0.08] rounded-3xl p-7 shadow-2xl space-y-5"
          >
            <div className="text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#0A84FF]/15 text-[#0A84FF] border border-[#0A84FF]/30 flex items-center justify-center mb-3">
                <Shield className="w-6 h-6" />
              </div>
              <h1 className="text-lg font-bold text-white tracking-tight">Mở Cửa Sổ Camera Giám Sát</h1>
              <p className="text-xs text-zinc-400 mt-1">
                Xác thực tài khoản Quản lý để xem luồng Camera AI trực tiếp.
              </p>
            </div>

            {loginError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-medium">
                {loginError}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label htmlFor="cam-login-id" className="text-xs font-semibold text-zinc-300 block mb-1">
                  Tài khoản Quản lý
                </label>
                <input
                  id="cam-login-id"
                  type="text"
                  required
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="quanly1"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#0B0D12] border border-white/10 text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#0A84FF]"
                />
              </div>

              <div>
                <label htmlFor="cam-login-pass" className="text-xs font-semibold text-zinc-300 block mb-1">
                  Mật khẩu
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="cam-login-pass"
                    type={showPass ? 'text' : 'password'}
                    required
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl bg-[#0B0D12] border border-white/10 text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#0A84FF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-200"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="accent-[#0A84FF] rounded"
                />
                <span>Ghi nhớ trên màn hình giám sát này (7 ngày)</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-2.5 bg-[#0A84FF] hover:bg-[#0071E3] disabled:opacity-60 text-white rounded-xl text-sm font-semibold transition"
            >
              {loginLoading ? 'Đang xác thực...' : 'Mở Camera'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0D12] flex flex-col text-zinc-100 select-none">
      {/* Minimal Obsidian Top Bar (matches ExitCheckoutKiosk) */}
      <header className="sticky top-0 z-40 bg-[#12151C]/85 backdrop-blur-xl border-b border-white/[0.08] px-4 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo className="w-7 h-7 shrink-0" />
          <span className="font-semibold text-white tracking-tight text-sm hidden sm:inline">TAP TAKE GO</span>
          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/[0.08] text-zinc-200 border border-white/10 inline-flex items-center gap-1.5">
            <Camera className="w-3 h-3 text-[#0A84FF]" /> Camera Giám Sát
          </span>
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border inline-flex items-center gap-1.5 ${
              aiState.running
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-zinc-800 text-zinc-400 border-white/10'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                aiState.running ? 'bg-emerald-400 animate-ping' : 'bg-zinc-500'
              }`}
            />
            {aiState.running ? 'LIVE' : 'Tạm dừng'}
          </span>
          {statusNotice && (
            <span className="hidden lg:inline-block text-xs text-sky-300 bg-sky-500/10 border border-sky-500/20 px-2.5 py-0.5 rounded-full truncate max-w-[260px]">
              {statusNotice}
            </span>
          )}
        </div>

        {/* Camera Layout & Quick Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Segmented View Mode */}
          <div className="flex items-center bg-white/[0.06] p-0.5 rounded-xl border border-white/[0.08] text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setViewMode('both')}
              className={`px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1 ${
                viewMode === 'both' ? 'bg-[#0A84FF] text-white shadow' : 'text-zinc-400 hover:text-white'
              }`}
              title="Xem cả 2 Camera"
            >
              <LayoutGrid className="w-3 h-3" /> 2 Cam
            </button>
            <button
              type="button"
              onClick={() => setViewMode('shelf')}
              className={`px-2.5 py-1 rounded-lg transition ${
                viewMode === 'shelf' ? 'bg-[#0A84FF] text-white shadow' : 'text-zinc-400 hover:text-white'
              }`}
              title="Chỉ phóng to Camera Kệ Hàng"
            >
              Cam Kệ
            </button>
            <button
              type="button"
              onClick={() => setViewMode('person')}
              className={`px-2.5 py-1 rounded-lg transition ${
                viewMode === 'person' ? 'bg-amber-500 text-slate-950 shadow' : 'text-zinc-400 hover:text-white'
              }`}
              title="Chỉ phóng to Camera Khách Hàng"
            >
              Cam Khách
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleAi}
            disabled={aiLoading}
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition inline-flex items-center gap-1 ${
              aiState.running
                ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30'
                : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30'
            }`}
            title={aiState.running ? 'Dừng Camera AI' : 'Bật Camera AI'}
          >
            {aiState.running ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span className="hidden sm:inline">{aiLoading ? '...' : aiState.running ? 'Dừng' : 'Bật AI'}</span>
          </button>

          <button
            type="button"
            onClick={handleReloadStreams}
            className="p-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 border border-white/[0.08] transition"
            title="Tải lại luồng video"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowHud((v) => !v)}
            className="p-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 border border-white/[0.08] transition"
            title={showHud ? 'Ẩn thanh thông số AI' : 'Hiện thanh thông số AI'}
          >
            {showHud ? <PanelBottomClose className="w-3.5 h-3.5" /> : <PanelBottomOpen className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="p-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 border border-white/[0.08] transition"
            title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <span
            title={isConnected ? 'Kết nối ổn định' : 'Mất kết nối'}
            className={`w-2 h-2 rounded-full ml-1 ${isConnected ? 'bg-[#30D158]' : 'bg-rose-500'}`}
          />
        </div>
      </header>

      {/* Main Video Grid — maximizes viewport for side-by-side shelf monitoring */}
      <main className="flex-1 p-3 sm:p-4 flex flex-col gap-3 min-h-0">
        <div
          className={`flex-1 grid gap-3 min-h-0 ${
            isDualGrid ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {/* Viewport 1: Shelf / Product Camera */}
          {showShelfCam && (
            <section className="bg-[#12151C] rounded-2xl border border-white/[0.08] overflow-hidden flex flex-col min-h-[280px] shadow-2xl">
              <div className="px-3.5 py-2 border-b border-white/[0.06] flex items-center justify-between text-xs bg-black/25">
                <div className="flex items-center gap-2 font-semibold text-zinc-200 truncate">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                  <span className="truncate">Camera Kệ Hàng (Sản phẩm &amp; Tay chạm)</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleFlip('shelf_mirror')}
                    className={`p-1 rounded-lg border transition ${
                      aiState.shelf_mirror
                        ? 'bg-[#0A84FF]/20 text-sky-300 border-[#0A84FF]/50'
                        : 'bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 border-white/10'
                    }`}
                    title="Lật ngang Cam Kệ"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleFlip('shelf_flip_v')}
                    className={`p-1 rounded-lg border transition ${
                      aiState.shelf_flip_v
                        ? 'bg-[#0A84FF]/20 text-sky-300 border-[#0A84FF]/50'
                        : 'bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 border-white/10'
                    }`}
                    title="Lật dọc Cam Kệ"
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                  </button>
                  <span className="ml-1">{aiState.fps} FPS</span>
                  <span className="hidden sm:inline">
                    {aiState.resolution?.[0]}×{aiState.resolution?.[1]}
                  </span>
                </div>
              </div>

              <div className="relative flex-1 bg-black flex items-center justify-center min-h-[240px] aspect-video">
                {aiState.running && !shelfImgError ? (
                  <>
                    <img
                      key={`kiosk-shelf-${streamKey}`}
                      src={shelfFeedSrc}
                      alt="Luồng Camera Kệ Hàng AI"
                      className="w-full h-full max-h-[calc(100vh-170px)] object-contain block"
                      onLoad={() => setShelfFrameLoaded(true)}
                      onError={() => {
                        setShelfFrameLoaded(false);
                        setShelfImgError(true);
                      }}
                    />
                    {!shelfFrameLoaded && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 text-zinc-300 text-xs gap-2 pointer-events-none">
                        <RefreshCw className="w-5 h-5 animate-spin text-[#0A84FF]" />
                        <span>Đang kết nối luồng Camera Kệ Hàng...</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center p-6 max-w-xs">
                    <Video className="w-10 h-10 mx-auto mb-2.5 text-zinc-600" />
                    <p className="text-sm font-semibold text-zinc-300">
                      {aiState.running
                        ? 'Chưa nhận được hình từ Camera Kệ Hàng'
                        : 'Camera AI đang tạm dừng'}
                    </p>
                    <p className="text-xs text-zinc-500 mt-1">
                      {aiState.running
                        ? 'Kiểm tra máy chạy Camera AI rồi bấm tải lại luồng.'
                        : 'Bấm nút bên dưới để khởi động Camera AI.'}
                    </p>
                    <button
                      type="button"
                      onClick={aiState.running ? handleReloadStreams : handleToggleAi}
                      disabled={aiLoading}
                      className="mt-4 px-4 py-2 bg-[#0A84FF] hover:bg-[#0071E3] text-white rounded-xl text-xs font-semibold transition inline-flex items-center gap-1.5"
                    >
                      {aiState.running ? <RefreshCw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {aiState.running ? 'Tải lại luồng' : 'Khởi động Camera AI'}
                    </button>
                  </div>
                )}

                {aiState.running && !shelfImgError && (
                  <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-black/70 backdrop-blur-md px-2.5 py-1 rounded-lg border border-white/10 text-[11px] font-mono text-white">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                    <span>SHELF CAM</span>
                    <span className="text-zinc-400">• {aiState.detections_count || 0} SP</span>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Viewport 2: Person / Customer Re-ID Camera */}
          {showPersonCam && (
            <section className="bg-[#12151C] rounded-2xl border border-amber-500/20 overflow-hidden flex flex-col min-h-[280px] shadow-2xl">
              <div className="px-3.5 py-2 border-b border-white/[0.06] flex items-center justify-between text-xs bg-black/25">
                <div className="flex items-center gap-2 font-semibold text-zinc-200 truncate">
                  <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                  <span className="truncate">Camera Khách Hàng (Định danh &amp; Theo dõi)</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-amber-300/90 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleFlip('person_mirror')}
                    className={`p-1 rounded-lg border transition ${
                      aiState.person_mirror
                        ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                        : 'bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 border-white/10'
                    }`}
                    title="Lật ngang Cam Khách"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleFlip('person_flip_v')}
                    className={`p-1 rounded-lg border transition ${
                      aiState.person_flip_v
                        ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                        : 'bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 border-white/10'
                    }`}
                    title="Lật dọc Cam Khách"
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                  </button>
                  <span className="ml-1">{aiState.person_fps || 0} FPS</span>
                  <span className="hidden sm:inline">
                    {aiState.person_resolution?.[0] || 640}×{aiState.person_resolution?.[1] || 480}
                  </span>
                </div>
              </div>

              <div className="relative flex-1 bg-black flex items-center justify-center min-h-[240px] aspect-video">
                {aiState.running && aiState.dual_cam && !personImgError ? (
                  <>
                    <img
                      key={`kiosk-person-${streamKey}`}
                      src={personFeedSrc}
                      alt="Luồng Camera Theo Dõi Khách Hàng"
                      className="w-full h-full max-h-[calc(100vh-170px)] object-contain block"
                      onLoad={() => setPersonFrameLoaded(true)}
                      onError={() => {
                        setPersonFrameLoaded(false);
                        setPersonImgError(true);
                      }}
                    />
                    {!personFrameLoaded && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 text-zinc-300 text-xs gap-2 pointer-events-none">
                        <RefreshCw className="w-5 h-5 animate-spin text-amber-400" />
                        <span>Đang kết nối luồng Camera Khách Hàng...</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center p-6 max-w-xs">
                    <Users className="w-10 h-10 mx-auto mb-2.5 text-zinc-600" />
                    <p className="text-sm font-semibold text-zinc-300">
                      {!aiState.running
                        ? 'Camera Khách Hàng đang tạm dừng'
                        : !aiState.dual_cam
                        ? 'Chế độ 2 Camera đang tắt'
                        : 'Chưa nhận được hình từ Camera Khách Hàng'}
                    </p>
                    <button
                      type="button"
                      onClick={aiState.running ? handleReloadStreams : handleToggleAi}
                      className="mt-4 px-4 py-2 bg-white/10 hover:bg-white/15 text-zinc-200 rounded-xl text-xs font-semibold transition inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Tải lại
                    </button>
                  </div>
                )}

                {aiState.running && aiState.dual_cam && !personImgError && (
                  <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-black/70 backdrop-blur-md px-2.5 py-1 rounded-lg border border-amber-400/30 text-[11px] font-mono text-amber-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping" />
                    <span>PERSON CAM</span>
                    <span className="text-zinc-300">• {aiState.customer_count || 0} khách</span>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Optional Compact Live Telemetry HUD Strip */}
        {showHud && (
          <footer className="bg-[#12151C] rounded-2xl border border-white/[0.08] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            {/* Customers in frame */}
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold ${
                  aiState.customer_detected
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-white/[0.05] text-zinc-400 border border-white/[0.06]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                {aiState.customer_detected
                  ? `${aiState.customer_count || 1} khách RFID trước kệ`
                  : Number(aiState.store_active_count ?? 0) === 0
                    ? 'Chờ quẹt thẻ RFID'
                    : 'Kệ đang trống'}
              </span>

              {Array.isArray(aiState.customers_present) &&
                aiState.customers_present.slice(0, 3).map((p, idx) => {
                  const label =
                    p.display_name ||
                    (p.customer_id ? aiState.customer_labels?.[p.customer_id] : null) ||
                    'Khách RFID';
                  const tag = p.reaching ? ' [Đang bốc]' : p.near_shelf ? ' [Gần kệ]' : '';
                  return (
                    <span
                      key={p.customer_id || idx}
                      className={`px-2 py-0.5 rounded-md font-medium truncate max-w-[180px] border ${
                        p.reaching
                          ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                          : 'bg-[#0A84FF]/15 text-sky-300 border-[#0A84FF]/25'
                      }`}
                    >
                      {label}
                      {tag}
                    </span>
                  );
                })}
            </div>

            {/* Detected products summary */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-zinc-500 inline-flex items-center gap-1 mr-1">
                <Package className="w-3.5 h-3.5" /> Sản phẩm:
              </span>
              {aiState.product_counts && Object.keys(aiState.product_counts).length > 0 ? (
                Object.entries(aiState.product_counts).map(([name, count]) => (
                  <span
                    key={name}
                    className="px-2 py-0.5 rounded-md bg-white/[0.06] text-zinc-200 border border-white/[0.08] font-mono text-[11px]"
                  >
                    {name} ×{count}
                  </span>
                ))
              ) : (
                <span className="text-zinc-500 italic">Chưa thấy sản phẩm</span>
              )}
            </div>

            {/* Latest interaction */}
            {Array.isArray(aiState.recent_interactions) && aiState.recent_interactions.length > 0 && (
              <div className="flex items-center gap-1.5 text-[11px] bg-amber-500/10 border border-amber-500/25 text-amber-200 px-2.5 py-1 rounded-lg">
                <span className="font-semibold">
                  {(aiState.recent_interactions[0].customer_id &&
                    aiState.customer_labels?.[aiState.recent_interactions[0].customer_id]) ||
                    aiState.recent_interactions[0].display_name ||
                    aiState.recent_interactions[0].customer_id}
                </span>
                <span className="text-amber-400">→</span>
                <span className="font-bold text-emerald-300">{aiState.recent_interactions[0].product}</span>
              </div>
            )}
          </footer>
        )}
      </main>
    </div>
  );
}
