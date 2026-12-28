import React from 'react';
import { formatVND } from '../../services/api';
import {
  Radio,
  Wifi,
  FileText,
  Users,
  CreditCard,
  Activity,
  RefreshCw,
  Trash2,
  Plus
} from 'lucide-react';

export default function AdminRfidGateTab({
  rfidPortConnected,
  rfidPortConnecting,
  rfidError,
  setRfidError,
  connectRfidSerial,
  disconnectRfidSerial,
  handleExportGateCsv,
  gateData,
  rfidLastScan,
  fetchGateState,
  handleClearGateEvents,
  gateSearchQuery,
  setGateSearchQuery,
  setShowAddCardModal,
  handleScanCard,
  setEditingCustomer,
  setEditCustomerName,
  setEditCustomerPhone,
  setEditCardUid,
  setShowEditCardModal,
  handleDeleteCard
}) {
  return (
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
          {/* Wireless ESP32 RFID Wi-Fi MQTT Status Badge */}
          {(() => {
            const mr = gateData?.mqttReader;
            if (mr?.online) {
              return (
                <div
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-bold border ${
                    mr.rfid_ready === false
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  }`}
                  title={`ESP32 RFID không dây (${mr.device_id || 'RFID_GATE_01'}) · ${mr.mode || 'MQTT'}${mr.ip ? ` · IP ${mr.ip}` : ''}`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${mr.rfid_ready === false ? 'bg-amber-500' : 'bg-emerald-500 animate-ping'}`} />
                  <Wifi className="w-3.5 h-3.5" />
                  <span>
                    {mr.rfid_ready === false
                      ? `RFID Wi-Fi Online · Kiểm tra dây RC522`
                      : `${String(mr.mode || '').toUpperCase().includes('HTTPS') ? 'RFID Wi-Fi HTTPS' : 'RFID Wi-Fi MQTT'} Online${mr.ip ? ` (${mr.ip})` : ''}`}
                  </span>
                </div>
              );
            }
            return (
              <div
                className="flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-semibold bg-slate-50 border border-slate-200 text-slate-500"
                title="Cắm nguồn cho ESP32 RFID đã nạp firmware MQTT (topic store/gate/rfid) để tự động kết nối không dây"
              >
                <Wifi className="w-3.5 h-3.5 text-slate-400" />
                <span>Wi-Fi MQTT: Chờ ESP32 RFID</span>
              </div>
            );
          })()}

          {/* Optional USB Web Serial Fallback Button */}
          {rfidPortConnected ? (
            <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 px-3.5 py-2 rounded-2xl text-xs font-bold text-blue-800">
              <span className="w-2 h-2 rounded-full bg-blue-500" />
              <span>USB Serial (115200)</span>
              <button
                onClick={disconnectRfidSerial}
                className="ml-1 px-2 py-0.5 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-lg transition"
              >
                Ngắt USB
              </button>
            </div>
          ) : (
            <button
              onClick={connectRfidSerial}
              disabled={rfidPortConnecting}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-blue-600 text-slate-700 hover:text-white rounded-2xl text-xs font-bold transition border border-slate-200"
              title="Chỉ dùng dự phòng nếu muốn cắm cáp USB trực tiếp vào máy tính thay cho Wi-Fi MQTT"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{rfidPortConnecting ? 'Đang kết nối...' : 'Kết nối USB (dự phòng)'}</span>
            </button>
          )}

          {/* Authenticated CSV Export */}
          <button
            type="button"
            onClick={handleExportGateCsv}
            className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl text-xs font-bold transition border border-slate-200 flex items-center gap-1.5"
          >
            <FileText className="w-4 h-4" /> Xuất CSV
          </button>
        </div>
      </div>

      {rfidError && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-semibold flex items-center justify-between">
          <span>⚠️ {rfidError}</span>
          <button onClick={() => setRfidError('')} className="font-bold underline ml-2">
            Đóng
          </button>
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
            <p className="text-2xl font-black text-amber-600 mt-0.5">{gateData.counts?.inside || 0}</p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
            <CreditCard className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Thẻ RFID Đã Đăng Ký</p>
            <p className="text-2xl font-black text-slate-900 mt-0.5">{gateData.customers?.length || 0}</p>
          </div>
        </div>
      </div>

      {/* 2-Column Grid: Left (Last Scan & Events) | Right (Customer Cards Directory) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 5 Cols */}
        <div className="lg:col-span-5 space-y-6">
          {/* Last Scan Result Card */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-600 animate-pulse" />
                <span>Lần Quét Gần Nhất (Ai Đã Vào/Ra)</span>
              </h3>
              {rfidLastScan && (
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider ${
                    rfidLastScan.mode === 'ENTRY' ||
                    rfidLastScan.event?.mode === 'ENTRY' ||
                    rfidLastScan.type === 'ENTRY'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : rfidLastScan.mode === 'EXIT' ||
                        rfidLastScan.event?.mode === 'EXIT' ||
                        rfidLastScan.type === 'EXIT'
                      ? 'bg-blue-100 text-blue-800 border border-blue-300'
                      : rfidLastScan.mode === 'EXIT_CHECKOUT' || rfidLastScan.type === 'EXIT_CHECKOUT'
                      ? 'bg-amber-100 text-amber-800 border border-amber-300'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {rfidLastScan.mode === 'ENTRY' ||
                  rfidLastScan.event?.mode === 'ENTRY' ||
                  rfidLastScan.type === 'ENTRY'
                    ? '🟢 VỪA VÀO CỬA HÀNG'
                    : rfidLastScan.mode === 'EXIT' ||
                      rfidLastScan.event?.mode === 'EXIT' ||
                      rfidLastScan.type === 'EXIT'
                    ? '🔵 VỪA RA CỬA HÀNG'
                    : rfidLastScan.mode === 'EXIT_CHECKOUT' || rfidLastScan.type === 'EXIT_CHECKOUT'
                    ? '🟡 ĐANG THANH TOÁN KIOSK'
                    : 'THẺ ĐÃ QUÉT'}
                </span>
              )}
            </div>

            {rfidLastScan ? (
              <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-50 to-blue-50/40 border border-slate-200 space-y-4">
                <div className="flex items-center gap-4">
                  <div
                    className={`w-14 h-14 rounded-2xl flex items-center justify-center font-black text-2xl shadow-sm ${
                      rfidLastScan.mode === 'ENTRY' ||
                      rfidLastScan.event?.mode === 'ENTRY' ||
                      rfidLastScan.type === 'ENTRY'
                        ? 'bg-emerald-500 text-white'
                        : 'bg-blue-600 text-white'
                    }`}
                  >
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
                        <p className="font-bold">
                          Mã Đơn: #{rfidLastScan.cart.order_code} ({rfidLastScan.cart.items?.length || 0} sản phẩm)
                        </p>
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
                <p className="mt-1">Đưa thẻ RFID vào đầu đọc để ghi nhận lượt vào/ra.</p>
              </div>
            )}
          </div>

          {/* Real-time Events Log */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                Nhật Ký Quẹt Thẻ ({gateData.events?.length || 0})
              </h3>
              <div className="flex items-center gap-3">
                <button
                  onClick={fetchGateState}
                  className="text-xs text-blue-600 font-bold hover:underline flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Làm mới
                </button>
                <button
                  onClick={handleClearGateEvents}
                  disabled={!gateData.events || gateData.events.length === 0}
                  className="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-600 text-xs font-bold flex items-center gap-1 transition"
                  title="Xóa nhật ký quẹt thẻ"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Xóa
                </button>
              </div>
            </div>

            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {!gateData.events || gateData.events.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">Chưa có lịch sử sự kiện.</p>
              ) : (
                gateData.events.slice(0, 20).map((evt) => (
                  <div
                    key={evt.id}
                    className="p-3 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-7 h-7 rounded-xl flex items-center justify-center font-bold text-xs ${
                          evt.mode === 'ENTRY' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {evt.mode === 'ENTRY' ? '↘' : '↗'}
                      </span>
                      <div>
                        <p className="font-bold text-slate-900">{evt.customerName || 'Thẻ Lạ'}</p>
                        <p className="text-[10px] text-slate-400 font-mono">
                          UID: {evt.uid} • {evt.source}
                        </p>
                      </div>
                    </div>

                    <div className="text-right">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[9px] ${
                          evt.result === 'GRANTED' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}
                      >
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
                Danh Sách Thẻ RFID &amp; Khách Hàng ({gateData.customers?.length || 0})
              </h3>
              <p className="text-xs text-slate-500">
                Mỗi thẻ được định danh 1:1 với khách hàng và tự động mở cổng.
              </p>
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
                    [c.name, c.uid, c.phone_number, c.note]
                      .join(' ')
                      .toLowerCase()
                      .includes(gateSearchQuery.toLowerCase())
                  )
                  .map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3 px-3">
                        <p className="font-bold text-slate-900">{c.name}</p>
                        <p className="text-[10px] text-slate-400 font-mono">
                          SĐT: {c.phone_number} {c.note ? `• ${c.note}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-blue-600">{c.uid}</td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            c.is_in_store
                              ? 'bg-emerald-100 text-emerald-800 animate-pulse'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              c.is_in_store ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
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
  );
}
