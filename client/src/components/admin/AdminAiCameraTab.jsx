import React, { useState, useEffect, useRef } from 'react';
import { buildAuthenticatedUrl } from '../../services/api';
import {
  Camera,
  RefreshCw,
  Video,
  Users,
  Package,
  ExternalLink,
  FlipHorizontal2,
  FlipVertical2,
  ScanFace,
  X
} from 'lucide-react';

export default function AdminAiCameraTab({
  aiState,
  aiLoading,
  aiConfigForm,
  setAiConfigForm,
  streamKey,
  setStreamKey,
  toggleAi,
  fetchAiStatus,
  applyAiConfig,
  toggleCameraFlip,
  resetAiCustomers,
  editingAiCustomerId,
  setEditingAiCustomerId,
  aiCustomerNameInput,
  setAiCustomerNameInput,
  saveAiCustomerLabel,
  customers,
  enrollingFaceUserId,
  handleEnrollCustomerFace,
  handleDeleteCustomerFace
}) {
  const [shelfLoaded, setShelfLoaded] = useState(false);
  const [personLoaded, setPersonLoaded] = useState(false);
  const [shelfErr, setShelfErr] = useState(false);
  const [personErr, setPersonErr] = useState(false);
  const prevSigRef = useRef('');

  // Auto-refresh stream URL when AI transitions online, starts producing frames, or changes source
  useEffect(() => {
    const sig = `${Boolean(aiState.running)}|${aiState.fps > 0}|${aiState.person_fps > 0}|${Boolean(aiState.dual_cam)}|${aiState.source}|${aiState.person_source}`;
    if (prevSigRef.current && prevSigRef.current !== sig && aiState.running) {
      setShelfLoaded(false);
      setPersonLoaded(false);
      setShelfErr(false);
      setPersonErr(false);
      setStreamKey(Date.now());
    }
    prevSigRef.current = sig;
  }, [aiState.running, aiState.fps, aiState.person_fps, aiState.dual_cam, aiState.source, aiState.person_source, setStreamKey]);

  // Watchdog: recover automatically if MJPEG stream freezes/stalls without firing onError
  useEffect(() => {
    if (!aiState.running) return undefined;
    const needShelf = aiState.fps > 0 && (!shelfLoaded || shelfErr);
    const needPerson = Boolean(aiState.dual_cam) && aiState.person_fps > 0 && (!personLoaded || personErr);
    if (!needShelf && !needPerson) return undefined;

    const timer = setTimeout(() => {
      setShelfErr(false);
      setPersonErr(false);
      setStreamKey(Date.now());
    }, 3500);
    return () => clearTimeout(timer);
  }, [aiState.running, aiState.fps, aiState.person_fps, aiState.dual_cam, shelfLoaded, personLoaded, shelfErr, personErr, streamKey, setStreamKey]);

  const handleManualReload = () => {
    setShelfLoaded(false);
    setPersonLoaded(false);
    setShelfErr(false);
    setPersonErr(false);
    setStreamKey(Date.now());
    fetchAiStatus();
  };

  const shelfBase = buildAuthenticatedUrl(aiState.streamUrl || '/api/ai/video_feed');
  const personBase = buildAuthenticatedUrl(aiState.personStreamUrl || '/api/ai/video_feed_person');
  const shelfFeedSrc = `${shelfBase}${shelfBase.includes('?') ? '&' : '?'}t=${streamKey}`;
  const personFeedSrc = `${personBase}${personBase.includes('?') ? '&' : '?'}t=${streamKey}`;

  const cameraOptions = [
    { value: 'iriun', label: 'Cam Iriun' },
    { value: 'usb', label: 'Webcam USB' }
  ];

  return (
    <div className="space-y-6">
      {/* Top Control Bar */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Camera className="w-4 h-4" />
          </div>
          <h2 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Camera AI</span>
            <span
              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                aiState.running
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {aiState.running ? 'Đang chạy' : 'Tạm dừng'}
            </span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <button
            type="button"
            onClick={() =>
              window.open('/camera', 'ttg_camera_kiosk', 'width=1160,height=740,resizable=yes')
            }
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl text-xs font-bold bg-slate-900 hover:bg-black text-white transition shadow-sm"
            title="Mở cửa sổ chỉ hiển thị Camera giống Kiosk để đặt cạnh tab Kệ Hàng"
          >
            <ExternalLink className="w-4 h-4 text-sky-400" />
            <span>Mở Cửa Sổ Riêng (/camera)</span>
          </button>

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
            <span>
              {aiLoading ? 'Đang xử lý...' : aiState.running ? 'Dừng Camera AI' : 'Khởi Động Camera AI'}
            </span>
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
              value={aiConfigForm.source === 'usb' ? 'usb' : 'iriun'}
              onChange={(e) => setAiConfigForm((p) => ({ ...p, source: e.target.value }))}
              className="bg-slate-800 border border-slate-700 text-white px-2.5 py-1 rounded-xl text-xs font-bold focus:outline-none"
            >
              {cameraOptions.map((cam) => (
                <option key={cam.value} value={cam.value}>
                  {cam.label}
                </option>
              ))}
            </select>
          </div>

          {aiConfigForm.dual_cam && (
            <div className="flex items-center gap-2">
              <span className="text-amber-300 font-bold">Cam Khách Hàng:</span>
              <select
                value={aiConfigForm.person_source === 'iriun' ? 'iriun' : 'usb'}
                onChange={(e) => setAiConfigForm((p) => ({ ...p, person_source: e.target.value }))}
                className="bg-slate-800 border border-amber-500/40 text-white px-2.5 py-1 rounded-xl text-xs font-bold focus:outline-none"
              >
                {cameraOptions.map((cam) => (
                  <option key={cam.value} value={cam.value}>
                    {cam.label}
                  </option>
                ))}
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

          {aiConfigForm.dual_cam && toggleCameraFlip && (
            <button
              type="button"
              onClick={() => toggleCameraFlip('cross_cam_invert')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition inline-flex items-center gap-1.5 ${
                aiState.cross_cam_invert
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/60'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
              }`}
              title="Đảo trục đối chiếu Trái ↔ Phải giữa Camera Kệ và Camera Khách khi 2 cam đặt ngược chiều nhau"
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
              <span>Đảo trục 2 Cam: {aiState.cross_cam_invert ? 'BẬT' : 'TẮT'}</span>
            </button>
          )}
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
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2 text-xs text-slate-300">
              <span className="font-bold flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                Cửa Sổ 1: Camera Kệ Hàng (Nhận Diện Vật Phẩm &amp; Tay Chạm)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleCameraFlip && toggleCameraFlip('shelf_mirror')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition inline-flex items-center gap-1 border ${
                    aiState.shelf_mirror
                      ? 'bg-sky-500/20 text-sky-300 border-sky-400/50'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                  }`}
                  title="Lật gương trái - phải Camera Kệ Hàng"
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" /> Lật ngang
                </button>
                <button
                  type="button"
                  onClick={() => toggleCameraFlip && toggleCameraFlip('shelf_flip_v')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition inline-flex items-center gap-1 border ${
                    aiState.shelf_flip_v
                      ? 'bg-sky-500/20 text-sky-300 border-sky-400/50'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                  }`}
                  title="Lật ngược trên - dưới Camera Kệ Hàng"
                >
                  <FlipVertical2 className="w-3.5 h-3.5" /> Lật dọc
                </button>
                <span className="font-mono text-[11px] text-slate-400 ml-1">SRC {aiState.source}</span>
              </div>
            </div>
            <div className="relative rounded-2xl overflow-hidden bg-black aspect-video flex items-center justify-center">
              {aiState.running && !shelfErr ? (
                <>
                  <img
                    key={`admin-shelf-${streamKey}`}
                    src={shelfFeedSrc}
                    alt="AI Video Feed"
                    className="w-full h-full object-contain block"
                    onLoad={() => setShelfLoaded(true)}
                    onError={() => {
                      setShelfLoaded(false);
                      setShelfErr(true);
                    }}
                  />
                  {!shelfLoaded && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 text-slate-300 text-xs gap-2 pointer-events-none">
                      <RefreshCw className="w-5 h-5 animate-spin text-sky-400" />
                      <span>Đang kết nối luồng Camera Kệ Hàng...</span>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-center p-8 text-slate-500">
                  <Video className="w-12 h-12 mx-auto mb-3 opacity-30" />
                  <p className="text-sm font-bold text-slate-400">
                    {aiState.running ? 'Đang thử kết nối lại Camera Kệ Hàng...' : 'Camera AI Giám Sát Đang Tạm Dừng'}
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    {aiState.running
                      ? 'Bấm "Tải lại luồng" nếu hình chưa tự hiện.'
                      : 'Bấm nút "Khởi Động Camera AI" phía trên để mở luồng hình ảnh trực tiếp.'}
                  </p>
                  <button
                    onClick={aiState.running ? handleManualReload : toggleAi}
                    className="mt-4 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition"
                  >
                    {aiState.running ? 'Tải lại luồng' : 'Bật Camera Ngay'}
                  </button>
                </div>
              )}

              {aiState.running && !shelfErr && (
                <div className="absolute top-3 left-3 flex items-center gap-2 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-700 text-[11px] text-white">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                  <span className="font-bold">LIVE</span>
                  <span className="text-slate-400 font-mono">| {aiState.fps} FPS</span>
                  <span className="text-slate-400 font-mono">| Dev: {aiState.device}</span>
                </div>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between text-xs text-slate-400 px-2 gap-2">
              <span>
                Độ phân giải: <strong>{aiState.resolution?.[0]} x {aiState.resolution?.[1]} px</strong>
              </span>
              <div className="flex items-center gap-3">
                <span>
                  Luồng: <strong className="text-purple-400 font-mono">/api/ai/video_feed</strong>
                </span>
                <button
                  onClick={handleManualReload}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px] font-bold transition flex items-center gap-1 border border-slate-700"
                  title="Tải lại luồng video"
                >
                  <RefreshCw className="w-3 h-3" /> Tải lại luồng
                </button>
              </div>
            </div>
          </div>

          {/* Window 2: Person / Customer Re-ID Camera */}
          {(aiConfigForm.dual_cam || aiState.dual_cam) && (
            <div className="bg-slate-950 rounded-3xl p-4 border border-amber-500/30 shadow-xl flex flex-col justify-between">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2 text-xs text-slate-300">
                <span className="font-bold flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                  Cửa Sổ 2: Camera Theo Dõi Khách Hàng (Định Danh Dáng / Áo / Mặt)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleCameraFlip && toggleCameraFlip('person_mirror')}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition inline-flex items-center gap-1 border ${
                      aiState.person_mirror
                        ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                    }`}
                    title="Lật gương trái - phải Camera Khách Hàng"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" /> Lật ngang
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleCameraFlip && toggleCameraFlip('person_flip_v')}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition inline-flex items-center gap-1 border ${
                      aiState.person_flip_v
                        ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                    }`}
                    title="Lật ngược trên - dưới Camera Khách Hàng"
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" /> Lật dọc
                  </button>
                  <span className="font-mono text-[11px] text-amber-300 ml-1">
                    SRC {aiState.person_source ?? aiConfigForm.person_source}
                  </span>
                </div>
              </div>
              <div className="relative rounded-2xl overflow-hidden bg-black aspect-video flex items-center justify-center">
                {aiState.running && aiState.dual_cam && !personErr ? (
                  <>
                    <img
                      key={`admin-person-${streamKey}`}
                      src={personFeedSrc}
                      alt="Person Re-ID Video Feed"
                      className="w-full h-full object-contain block"
                      onLoad={() => setPersonLoaded(true)}
                      onError={() => {
                        setPersonLoaded(false);
                        setPersonErr(true);
                      }}
                    />
                    {!personLoaded && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 text-slate-300 text-xs gap-2 pointer-events-none">
                        <RefreshCw className="w-5 h-5 animate-spin text-amber-400" />
                        <span>Đang kết nối luồng Camera Khách Hàng...</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center p-8 text-slate-500">
                    <Users className="w-10 h-10 mx-auto mb-2 opacity-30" />
                    <p className="text-sm font-bold text-slate-400">
                      {aiState.running
                        ? aiState.dual_cam
                          ? 'Đang thử kết nối lại Camera Khách Hàng...'
                          : 'Hãy bấm "Áp Dụng Cài Đặt" để bật Camera Khách Hàng'
                        : 'Camera Theo Dõi Khách Hàng Đang Tạm Dừng'}
                    </p>
                  </div>
                )}

                {aiState.running && aiState.dual_cam && !personErr && (
                  <div className="absolute top-3 left-3 flex items-center gap-2 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-xl border border-amber-500/40 text-[11px] text-white">
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                    <span className="font-bold">PERSON CAM</span>
                    <span className="text-slate-300 font-mono">| {aiState.person_fps || 0} FPS</span>
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between text-xs text-slate-400 px-2 gap-2">
                <span>
                  Độ phân giải:{' '}
                  <strong>
                    {aiState.person_resolution?.[0] || 640} x {aiState.person_resolution?.[1] || 480} px
                  </strong>
                </span>
                <div className="flex items-center gap-3">
                  <span>
                    Luồng: <strong className="text-amber-300 font-mono">/api/ai/video_feed_person</strong>
                  </span>
                  <button
                    onClick={handleManualReload}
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
                title="Đặt lại phiên theo dõi camera và lịch sử chạm món"
              >
                <RefreshCw className="w-3 h-3" /> Làm mới ID
              </button>
            </div>

            <div
              className={`p-4 rounded-2xl border transition flex items-center gap-3.5 ${
                aiState.customer_detected
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-lg ${
                  aiState.customer_detected ? 'bg-emerald-500 text-white animate-bounce' : 'bg-slate-200 text-slate-400'
                }`}
              >
                <Users className="w-5 h-5" />
              </div>
              <div>
                <p className="font-black text-sm">
                  {aiState.customer_detected
                    ? 'Khách Đã Quẹt Thẻ Trước Kệ!'
                    : Number(aiState.store_active_count ?? 0) === 0
                      ? 'Chờ Khách Quẹt Thẻ RFID Vào Cửa Hàng'
                      : 'Khu Vực Kệ Hàng Đang Trống'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {aiState.customer_detected
                    ? `Đang theo dõi ${aiState.customer_count || 1} khách theo tên trên thẻ RFID.`
                    : Number(aiState.store_active_count ?? 0) === 0
                      ? 'Chưa có thẻ RFID nào tap vào — camera không gán ID khách lạ.'
                      : `Có ${aiState.store_active_count} khách trong shop, đang chờ tới gần kệ hàng.`}
                </p>
              </div>
            </div>

            {aiState.customer_detected &&
              Array.isArray(aiState.customers_present) &&
              aiState.customers_present.length > 0 && (
                <div className="mt-3 space-y-2">
                  {aiState.customers_present.map((person, idx) => {
                    const cid = person.customer_id;
                    const assignedName = person.display_name || (cid ? aiState.customer_labels?.[cid] : null);
                    const isEditing = cid && editingAiCustomerId === cid;
                    const isReaching = Boolean(person.reaching);
                    const isNearShelf = person.near_shelf !== false;

                    return (
                      <div key={cid || `pending-${idx}`} className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-2 py-0.5 rounded-lg font-bold text-[10px] shrink-0 ${
                                isReaching
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                  : isNearShelf
                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                    : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {isReaching ? 'Đang bốc hàng' : isNearShelf ? 'Gần kệ' : 'Trong shop'}
                            </span>
                            <div className="truncate">
                              <span className="font-bold text-slate-900">
                                {assignedName || 'Đang xác thực thẻ...'}
                              </span>
                              <span className="ml-1.5 text-[10px] text-slate-500 font-mono">
                                ({Math.round((person.confidence || 0) * 100)}%)
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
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
                                {isEditing ? 'Đóng' : 'Đổi khách'}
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
                                {customers
                                  .filter((u) => u.role !== 'admin')
                                  .map((u) => (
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

          {/* Quick Face ID Enrollment Card (Before Entering Store!) */}
          {customers && customers.filter((u) => u.role !== 'admin').length > 0 && handleEnrollCustomerFace && (
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <ScanFace className="w-4 h-4 text-blue-600" />
                  Đăng Ký Khuôn Mặt (Face ID)
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                  Nhận tên thật
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Cho <strong>đúng 1 khách</strong> nhìn thẳng vào <strong>Camera Khách Hàng</strong> rồi bấm <strong>Chụp Face ID</strong>. Từ sau vào shop camera tự hiện tên thật thay vì <code>C001</code> và tính đúng bill người đó!
              </p>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {customers
                  .filter((u) => u.role !== 'admin')
                  .map((u) => (
                    <div
                      key={u._id}
                      className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{u.name}</p>
                        <p className="text-[10px] text-slate-500">
                          {u.has_face_id ? `✓ Đã lưu Face ID (${u.face_sample_count || 1} mẫu)` : 'Chưa lưu khuôn mặt'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={!aiState.running || enrollingFaceUserId === u._id}
                          onClick={() => handleEnrollCustomerFace(u)}
                          className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition disabled:opacity-40 ${
                            u.has_face_id
                              ? 'bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200'
                              : 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm'
                          }`}
                        >
                          {enrollingFaceUserId === u._id
                            ? 'Đang chụp...'
                            : u.has_face_id
                              ? '+ Thêm góc'
                              : 'Chụp Face ID'}
                        </button>
                        {u.has_face_id && handleDeleteCustomerFace && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomerFace(u)}
                            className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg"
                            title="Xóa Face ID"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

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
              {!aiState.product_counts || Object.keys(aiState.product_counts).length === 0 ? (
                <div className="text-center py-8 text-slate-400 text-xs">
                  <Package className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  Chưa phát hiện sản phẩm nào trong tầm nhìn camera.
                </div>
              ) : (
                Object.entries(aiState.product_counts).map(([name, count]) => (
                  <div
                    key={name}
                    className="p-3 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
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
              {!aiState.recent_interactions || aiState.recent_interactions.length === 0 ? (
                <div className="text-center py-5 text-slate-400 text-xs">
                  Chưa ghi nhận tương tác chạm/cầm sản phẩm nào.
                </div>
              ) : (
                aiState.recent_interactions.map((ev, idx) => (
                  <div
                    key={`${ev.customer_id || 'x'}-${ev.product || idx}`}
                    className="p-2.5 bg-amber-50/70 rounded-xl border border-amber-200 flex items-center justify-between text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-bold text-slate-900">
                        {(ev.customer_id && aiState.customer_labels?.[ev.customer_id]) ||
                          ev.display_name ||
                          'Khách RFID'}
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
  );
}
